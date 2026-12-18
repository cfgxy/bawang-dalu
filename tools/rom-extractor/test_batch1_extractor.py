import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from rom_extractor import OFFICER_STRIDE, PRG_BANK_BYTES, SCHEDULE_STRIDE


CLI = Path(__file__).with_name("rom_extractor.py")


def synthetic_image(*, bad=False, unknown=False):
    header = bytearray(b"NES\x1a" + bytes(12))
    header[4:8] = bytes([16, 32, 0x32, 0x10])
    prg = bytearray(b"\xff" * (32 * PRG_BANK_BYTES))
    bank_start = 17 * PRG_BANK_BYTES
    records = []
    for index in range(3):
        row = bytearray([30 + index, 40 + index, 50 + index, 60 + index, 70 + index, 0,
                         0, 0, 0, 0, index + 1, index + 2])
        if bad and index == 1:
            row[5] = 1
        records.append(row)
    for index, row in enumerate(records):
        start = bank_start + index * OFFICER_STRIDE
        prg[start:start + OFFICER_STRIDE] = row
    schedule_start = bank_start + len(records) * OFFICER_STRIDE
    for city in range(2):
        row = bytearray([0xFF] * SCHEDULE_STRIDE)
        row[0:2] = bytes([city, 0xBD + city])
        row[2:4] = bytes([city + 1, 0xBE + city])
        prg[schedule_start + city * SCHEDULE_STRIDE:schedule_start + (city + 1) * SCHEDULE_STRIDE] = row
    if unknown:
        prg = bytearray(b"\xff" * (32 * PRG_BANK_BYTES))
    return bytes(header) + bytes(prg) + (b"\x00" * (256 * 1024))


class Batch1ExtractorTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.image = self.root / "synthetic.nes"
        self.image.write_bytes(synthetic_image())
        self.digest = hashlib.sha256(self.image.read_bytes()).hexdigest()

    def cli(self, *args):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)], cwd=self.root,
                              capture_output=True, text=True)

    def test_real_layout_extract_validate_and_repeatability(self):
        outputs = [self.root / "one.json", self.root / "two.json"]
        summaries = []
        for output in outputs:
            result = self.cli("extract-batch1", self.image, "--expected-sha256", self.digest,
                              "--out", output, "--allow-external-out-for-test")
            self.assertEqual(result.returncode, 0, result.stderr)
            summary = json.loads(result.stdout)
            summaries.append(summary)
            self.assertEqual(summary["counts"]["cities"], 2)
            self.assertEqual(summary["counts"]["officers"], 3)
            self.assertEqual(summary["counts"]["topology_nodes"], 2)
            self.assertEqual(summary["dangling_references"], 0)
            manifest = json.loads(output.read_text())
            self.assertEqual(manifest["officers"][0]["base_attributes"]["attribute-001"], 30)
            self.assertEqual(manifest["officers"][0]["base_attributes"]["reserved-006"],
                             {"status": "verified", "value": 0})
            self.assertEqual(manifest["topology_nodes"][1]["city"], "city-002")
        self.assertEqual(outputs[0].read_bytes(), outputs[1].read_bytes())
        self.assertEqual(summaries[0], summaries[1])

    def test_expected_sha_mismatch_rejected_before_write(self):
        output = self.root / "mismatch.json"
        result = self.cli("extract-batch1", self.image, "--expected-sha256", "0" * 64,
                          "--out", output, "--allow-external-out-for-test")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SHA-256 mismatch", result.stderr)
        self.assertFalse(output.exists())

    def test_output_containment_rejected_without_test_escape(self):
        output = self.root / "outside.json"
        result = self.cli("extract-batch1", self.image, "--expected-sha256", self.digest, "--out", output)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("below the local research root", result.stderr)
        self.assertFalse(output.exists())

        research = self.root / "research" / "rom-analysis"
        research.mkdir(parents=True)
        external = self.root / "external"
        external.mkdir()
        (research / "link").symlink_to(external, target_is_directory=True)
        result = self.cli("extract-batch1", self.image, "--expected-sha256", self.digest,
                          "--out", research / "link" / "escape.json")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("below the local research root", result.stderr)
        self.assertFalse((external / "escape.json").exists())

    def test_corrupt_record_and_unknown_tables_rejected(self):
        corrupt = self.root / "corrupt.nes"
        corrupt.write_bytes(synthetic_image(bad=True))
        digest = hashlib.sha256(corrupt.read_bytes()).hexdigest()
        result = self.cli("extract-batch1", corrupt, "--expected-sha256", digest,
                          "--out", self.root / "corrupt.json", "--allow-external-out-for-test")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("officer", result.stderr)

        unknown = self.root / "unknown.nes"
        unknown.write_bytes(synthetic_image(unknown=True))
        digest = hashlib.sha256(unknown.read_bytes()).hexdigest()
        result = self.cli("extract-batch1", unknown, "--expected-sha256", digest,
                          "--out", self.root / "unknown.json", "--allow-external-out-for-test")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("could not locate", result.stderr)


if __name__ == "__main__":
    unittest.main()
