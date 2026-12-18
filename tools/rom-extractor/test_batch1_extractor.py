import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from redacted_contract import validate_contract
from rom_extractor import SYNTHETIC_MARKER


CLI = Path(__file__).with_name("rom_extractor.py")


def synthetic_image(*, descriptor=(3, 5, 2, 4), truncate=False):
    header = bytearray(b"NES\x1a" + bytes(12))
    header[4:8] = bytes([16, 32, 0x32, 0x10])
    prg = bytearray(b"\x00" * (32 * 8192))
    marker = 32
    prg[marker:marker + len(SYNTHETIC_MARKER)] = SYNTHETIC_MARKER
    values = bytes(descriptor)
    if truncate:
        values = values[:2]
    prg[marker + len(SYNTHETIC_MARKER):marker + len(SYNTHETIC_MARKER) + len(values)] = values
    chr_rom = b"\x00" * (256 * 1024)
    return bytes(header) + bytes(prg) + chr_rom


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

    def test_extract_validate_roundtrip_and_repeatability(self):
        first = self.root / "one.json"
        second = self.root / "two.json"
        for output in (first, second):
            result = self.cli("extract-batch1", self.image, "--expected-sha256", self.digest,
                              "--out", output, "--allow-external-out-for-test")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(validate_contract(json.loads(output.read_text())), json.loads(result.stdout))
        self.assertEqual(first.read_bytes(), second.read_bytes())
        summary = json.loads(self.cli("validate-contract", first).stdout)
        self.assertEqual(summary["counts"]["cities"], 3)
        self.assertEqual(summary["counts"]["officers"], 5)
        self.assertEqual(summary["counts"]["equipment"], 2)
        self.assertEqual(summary["counts"]["tactics_statuses"], 4)
        self.assertEqual(summary["dangling_references"], 0)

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

    def test_malformed_descriptor_and_unknown_table_rejected(self):
        malformed = self.root / "malformed.nes"
        malformed.write_bytes(synthetic_image(truncate=True))
        digest = hashlib.sha256(malformed.read_bytes()).hexdigest()
        result = self.cli("extract-batch1", malformed, "--expected-sha256", digest,
                          "--out", self.root / "malformed.json", "--allow-external-out-for-test")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("zero table count", result.stderr)

        corrupt = self.root / "corrupt.nes"
        corrupt.write_bytes(synthetic_image(descriptor=(0, 5, 2, 4)))
        digest = hashlib.sha256(corrupt.read_bytes()).hexdigest()
        result = self.cli("extract-batch1", corrupt, "--expected-sha256", digest,
                          "--out", self.root / "corrupt.json", "--allow-external-out-for-test")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("zero table count", result.stderr)


if __name__ == "__main__":
    unittest.main()
