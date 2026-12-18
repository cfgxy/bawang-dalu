import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from rom_extractor import CITY_STRIDE, OFFICER_STRIDE, PRG_BANK_BYTES, SCHEDULE_STRIDE


CLI = Path(__file__).with_name("rom_extractor.py")
CITY_START = 0x1000
NEIGHBOR_START = 0x1800
SEATS = 7
CITIES = SEATS + 1
OFFICERS = SEATS + CITIES


def synthetic_image():
    """Hand-built data and sparse instruction operands, not executable game code."""
    header = bytearray(b"NES\x1a" + bytes(12))
    header[4:8] = bytes([16, 32, 0x32, 0x10])
    prg = bytearray(b"\xff" * (32 * PRG_BANK_BYTES))

    def put(bank, offset, values):
        pos = bank * PRG_BANK_BYTES + offset
        prg[pos:pos + len(values)] = values

    def operand(bank, offset, opcode, value=0, size=1):
        put(bank, offset, bytes([opcode]) + value.to_bytes(size, "little"))

    def set_ram(bank, offset, address, value):
        operand(bank, offset, 0xa9, value)
        operand(bank, offset + 2, 0x8d, address, 2)

    def copy(bank_key, at, source, target, size):
        operand(30, at, 0xa0, bank_key)
        operand(30, at + 2, 0x20, 0xf25f, 2)
        for i, value in enumerate(source.to_bytes(2, "little") + target.to_bytes(2, "little")):
            set_ram(30, at + 5 + 5 * i, i, value)
        operand(30, at + 61, 0xc9, size // 256)
        operand(30, at + 65, 0xe0, size % 256)

    city_size = CITY_STRIDE * CITIES
    copy(0x30, 0x1dcd, 0x8000 + CITY_START, 0x6000, city_size)
    copy(0x31, 0x1e12, 0x8000, 0x6000 + city_size, OFFICERS * OFFICER_STRIDE + 6)
    set_ram(30, 0x1e57, 0x6f00, 189 - 100)
    set_ram(30, 0x1e5c, 0x6f01, 0)
    operand(25, 0x0202, 0xe0, CITIES)
    operand(25, 0x0b51, 0xc9, SEATS)
    operand(25, 0x19f8, 0xb9, 0x8000 + NEIGHBOR_START, 2)
    operand(25, 0x1a00, 0xe0, 8)

    for index in range(OFFICERS):
        state = 2 if index < SEATS else 1
        row = [30 + index, 40, 50, 60, 70, 0, 0, 0, 0, 0, index + 1, state]
        put(17, index * OFFICER_STRIDE, bytes(row))
    for city in range(CITIES):
        # One scheduled officer per city, all absent from every opening roster.
        position = OFFICERS * OFFICER_STRIDE + city * SCHEDULE_STRIDE
        put(17, position, bytes([SEATS + city, 189 + city]) + bytes([255] * 18))
        row = bytearray(CITY_STRIDE)
        row[0] = city  # last record is neutral
        row[2:4] = (257 + city).to_bytes(2, "little")
        row[6:8] = (0x8000 | (33 + city)).to_bytes(2, "little")
        row[8:10] = (0x0400 | (7 + city)).to_bytes(2, "little")
        row[14] = 1 + city
        row[17:27] = bytes([255] * 10)
        if city < SEATS:
            row[17] = city
        put(16, CITY_START + city * CITY_STRIDE, row)
        neighbors = [n for n in (city - 1, city + 1) if 0 <= n < CITIES]
        put(16, NEIGHBOR_START + city * 8, bytes(neighbors))

    operand(31, 0x136c, 0xb9, 0xf379, 2)
    operand(31, 0x1372, 0xb9, 0xf37a, 2)
    operand(31, 0x1387, 0xa0, 0x31)
    init = 0x1020
    operand(9, 0x173a, 0x20, 0xc000 + init, 2)
    for faction in range(SEATS):
        address = 0x6f07 + faction * 8
        put(31, 0x1379 + 2 * faction, address.to_bytes(2, "little"))
        for i, value in enumerate((faction, 80 + faction, 90 + faction, 3)):
            set_ram(9, init + 5 * i, address + i, value)
        init += 20
    operand(9, init, 0x60, size=0)
    operand(9, 0x17c9, 0xb9, 0xc000 + init + 1, 2)
    put(9, init + 1, bytes(reversed(range(SEATS))))

    operand(12, 0x0da7, 0x29, 15)
    operand(12, 0x0da9, 0x20, 0xeade, 2)
    for i in range(16):
        put(12, 0x0dac + 2 * i, (0xbc00 + 3 * i).to_bytes(2, "little"))
    operand(9, 0x14e9, 0xb9, 0xd568, 2)
    operand(9, 0x14ef, 0xb9, 0xd569, 2)
    put(9, 0x1568, (0xd56a).to_bytes(2, "little"))
    put(9, 0x156a, bytes(reversed(range(16))) + bytes([255]))

    set_ram(13, 0x1b72, 2, 0x9e)
    set_ram(13, 0x1b77, 3, 0xdb)
    operand(13, 0x1b94, 0xc9, 128)
    operand(13, 0x1b49, 0xc9, 6)
    operand(13, 0x1b4d, 0xa9, 2)
    put(13, 0x1b9e, bytes((tile * 2) % 9 for tile in range(128)))
    return bytes(header) + bytes(prg) + bytes(256 * 1024)


class Batch1ExtractorTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.image = self.root / "synthetic.nes"
        self.image.write_bytes(synthetic_image())
        self.output = self.root / "out.json"

    def cli(self, *args):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)], cwd=self.root,
                              capture_output=True, text=True)

    def extract(self, output=None, digest=None):
        return self.cli("extract-batch1", self.image, "--expected-sha256",
                        digest or hashlib.sha256(self.image.read_bytes()).hexdigest(),
                        "--out", output or self.output, "--allow-external-out-for-test")

    def rejected(self, result, message):
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(result.stdout, "")
        self.assertIn(message, result.stderr)

    def mutate(self, bank, offset, replacement):
        image = bytearray(synthetic_image())
        start = 16 + bank * PRG_BANK_BYTES + offset
        image[start:start + len(replacement)] = replacement
        self.image.write_bytes(image)

    def test_bank_layout_extract_validate_and_repeatability(self):
        outputs = [self.output, self.root / "again.json"]
        for path in outputs:
            extracted = self.extract(path)
            self.assertEqual(extracted.returncode, 0, extracted.stderr)
            validated = self.cli("validate-contract", path)
            self.assertEqual(validated.returncode, 0, validated.stderr)
            self.assertEqual(extracted.stdout, validated.stdout)
        self.assertEqual(outputs[0].read_bytes(), outputs[1].read_bytes())
        summary = json.loads(validated.stdout)
        counts = summary["counts"]
        for table, size in (("cities", CITIES), ("officers", OFFICERS), ("topology_nodes", CITIES),
                            ("topology_edges", CITIES - 1), ("factions", SEATS), ("scenarios", 1),
                            ("tactics_statuses", 16), ("terrain", 9), ("equipment", "unverified"),
                            ("troop_types", "unverified")):
            self.assertEqual(counts[table], size)
        self.assertEqual(summary["dangling_references"], 0)
        self.assertRegex(summary["sha256"], r"^[0-9a-f]{64}$")
        manifest = json.loads(self.output.read_text())
        self.assertEqual(manifest["cities"][0]["stationed_officers"], ["officer-001"])
        self.assertEqual(manifest["cities"][0]["population"], 33)
        self.assertEqual(manifest["cities"][0]["inventory"],
                         {"money": 257, "food": {"status": "verified", "value": 0},
                          "trade-stock": {"status": "verified", "value": 0}})
        self.assertEqual(manifest["cities"][0]["production_indices"], {"money": 1, "food": 7})
        self.assertIsNone(manifest["cities"][-1]["faction"])
        self.assertEqual(manifest["cities"][-1]["stationed_officers"], [])
        self.assertEqual(manifest["officers"][SEATS]["appearance_year"], 189)
        self.assertIsNone(manifest["officers"][SEATS]["city"])
        self.assertEqual(manifest["officers"][0]["status"], "stationed")
        self.assertEqual(manifest["scenarios"][0]["id"], "scenario-189-01")
        self.assertEqual(manifest["scenarios"][0]["player_seats"][0], "faction-007")
        self.assertEqual(manifest["factions"][0]["ruler"], "officer-001")
        self.assertEqual(manifest["factions"][0]["initial_control"], "unselected")
        self.assertEqual(manifest["topology_nodes"][1]["city"], "city-002")
        self.assertEqual(manifest["topology_edges"][0]["direction"], "bidirectional")
        self.assertEqual(manifest["tactics_statuses"][-1]["availability_profiles"], {"profile-001": 1})
        self.assertEqual(manifest["terrain"][-1]["battle_category"], "terrain-003")

    def test_expected_sha_mismatch_and_bad_format_rejected_before_write(self):
        self.rejected(self.extract(digest="0" * 64), "SHA-256 mismatch")
        self.rejected(self.extract(digest="wrong-length"), "64 hex digits")
        self.assertFalse(self.output.exists())

    def test_output_containment_rejected_without_test_escape(self):
        digest = hashlib.sha256(self.image.read_bytes()).hexdigest()
        (self.root / "link").symlink_to(self.root, target_is_directory=True)
        for path in (self.output, self.root / "link" / "escape.json"):
            self.rejected(self.cli("extract-batch1", self.image, "--expected-sha256", digest,
                                  "--out", path), "below the local research root")
            self.assertFalse(path.exists())

    def test_rejects_bad_prg_layout_pointers_and_cross_table_conflicts(self):
        mutations = (
            (17, OFFICER_STRIDE + 5, b"\x01", "could not locate a verified officer table"),
            (30, 0x1dcd, b"\x00", "could not locate"),
            (30, 0x1de2, b"\x70", "unexpected destination"),
            (31, 0x1379, b"\x00", "invalid faction WRAM pointer"),
            (9, 0x1021, bytes([OFFICERS]), "faction ruler has out-of-range"),
            (16, CITY_START + 17, bytes([OFFICERS]), "out-of-range stationed officer"),
            (16, CITY_START + CITY_STRIDE + 17, b"\x00", "duplicate stationed officer"),
            (17, OFFICERS * OFFICER_STRIDE, b"\x00", "conflicts with city roster"),
            (16, CITY_START, bytes([SEATS + 1]), "out-of-range faction"),
            (16, NEIGHBOR_START, bytes([CITIES]), "invalid topology neighbor"),
            (16, NEIGHBOR_START, b"\xff", "not reciprocal"),
            (9, 0x1569, b"\xef", "tactics list extent"),
            (9, 0x156a, bytes([16]), "out-of-range code"),
            (13, 0x1b73, b"\xff", "invalid terrain lookup pointer"),
            (13, 0x1b9e, b"\xff", "outside the verified lookup domain"),
        )
        for bank, offset, value, error in mutations:
            with self.subTest(bank=bank, offset=offset):
                self.mutate(bank, offset, value)
                self.rejected(self.extract(), error)
                self.assertFalse(self.output.exists())

    def test_validate_contract_rejects_semantic_mutations(self):
        result = self.extract()
        self.assertEqual(result.returncode, 0, result.stderr)
        original = self.output.read_text()
        cases = (
            ("officers", 0, "appearance_year", 189, "schedule conflicts"),
            ("officers", 0, "city", "city-002", "officer city or faction"),
            ("cities", 1, "stationed_officers", ["officer-001"], "duplicate stationed officer"),
            ("cities", 0, "stationed_officers", ["officer-999"], "dangling references"),
            ("cities", 0, "inventory", {"money": 10000, "food": 4, "trade-stock": 3}, "outside verified"),
            ("factions", 0, "ruler", "officer-002", "faction ruler"),
            ("scenarios", 0, "player_seats", ["faction-001"] * SEATS, "list each faction"),
            ("topology_edges", 0, "to_node", "node-001", "distinct nodes"),
            ("topology_edges", 0, "from_node", "node-004", "disconnected"),
            ("tactics_statuses", 0, "availability_profiles", {}, "invalid tactic"),
            ("tactics_statuses", 0, "availability_profiles", {"profile-001": 1}, "slots must be unique"),
            ("terrain", 0, "tile_codes", [1, 1], "duplicate terrain"),
        )
        for collection, index, field, value, error in cases:
            with self.subTest(collection=collection, field=field):
                doc = json.loads(original)
                doc[collection][index][field] = value
                self.output.write_text(json.dumps(doc))
                self.rejected(self.cli("validate-contract", self.output), error)
        doc = json.loads(original)
        del doc["officers"][0]["appearance_year"]
        self.output.write_text(json.dumps(doc))
        self.rejected(self.cli("validate-contract", self.output), "missing batch-1b fields")


if __name__ == "__main__":
    unittest.main()
