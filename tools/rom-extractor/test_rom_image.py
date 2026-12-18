import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from rom_image import ImageError, read_baseline, write_banks


CLI = Path(__file__).with_name('rom_extractor.py')


def synthetic_image(*, nes2=False, exponent=False, trainer=False):
    header = bytearray(b'NES\x1a' + bytes(12))
    header[4:8] = bytes([16, 32, 0x32 | (4 if trainer else 0), 0x18 if nes2 else 0x10])
    if nes2:
        header[10] = 0x70  # 64 << 7 bytes of PRG NVRAM.
    if exponent:
        header[4] = header[5] = 18 << 2
        header[9] = 0xff
    payload = b'\xfe' * 512 if trainer else b''
    payload += b''.join(bytes([bank]) * 8192 for bank in range(32))
    payload += b''.join(bytes([255 - bank]) * 1024 for bank in range(256))
    return bytes(header) + payload


class RomImageTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.image = self.root / 'synthetic.nes'

    def cli(self, *args):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)],
                              cwd=self.root, capture_output=True, text=True)

    def test_inspect_ines_and_nes2_json(self):
        for nes2, exponent, trainer in ((False, False, False), (True, False, False), (True, True, True)):
            with self.subTest(nes2=nes2, exponent=exponent, trainer=trainer):
                data = synthetic_image(nes2=nes2, exponent=exponent, trainer=trainer)
                self.image.write_bytes(data)
                digest = hashlib.sha256(data).hexdigest()
                result = self.cli('inspect', self.image, '--expected-sha256', digest.upper())
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), {
                    'format': 'NES 2.0' if nes2 else 'iNES 1.0', 'mapper': 19,
                    'submapper': 0 if nes2 else None, 'battery': True, 'trainer_bytes': 512 if trainer else 0,
                    'sha256': digest, 'prg_rom_bytes': 262144, 'chr_rom_bytes': 262144,
                    'prg_ram_bytes': 0, 'prg_nvram_bytes': 8192,
                    'prg_bank_bytes': 8192, 'prg_bank_count': 32, 'chr_bank_bytes': 1024, 'chr_bank_count': 256,
                })

    def test_inspect_failure_cases(self):
        ines = synthetic_image()
        nes2 = synthetic_image(nes2=True)
        for data, message in ((b'bad', 'header'), (b'NOPE' + ines[4:], 'header'),
                              (ines[:6] + b'\x22' + ines[7:], 'Mapper 19'),
                              (nes2[:8] + b'\x01' + nes2[9:], 'Mapper 19'),
                              (ines[:4] + b'\x0f' + ines[5:], 'PRG ROM'),
                              (nes2[:9] + b'\x10' + nes2[10:], 'CHR ROM'),
                              (ines[:6] + b'\x30' + ines[7:], 'battery-backed'),
                              (ines[:8] + b'\x02' + ines[9:], 'battery-backed'),
                              (nes2[:10] + b'\x07' + nes2[11:], 'battery-backed'),
                              (ines[:-1], 'truncated'), (ines + b'x', 'trailing')):
            with self.subTest(message=message):
                self.image.write_bytes(data)
                with self.assertRaisesRegex(ImageError, message):
                    read_baseline(self.image, None)

    def test_strict_sha_failures(self):
        self.image.write_bytes(synthetic_image())
        for digest, message in (('0' * 64, 'SHA-256 mismatch'), ('bad', '64 hex digits')):
            with self.subTest(digest=digest):
                result = self.cli('inspect', self.image, '--expected-sha256', digest)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')
                self.assertIn(message, result.stderr)

    def test_split_requires_sha_and_rejects_external_output_by_default(self):
        data = synthetic_image()
        self.image.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        output = self.root / 'output'
        for extra, message in (([], 'required'), (['--expected-sha256', digest], 'below the local research root'),
                               (['--expected-sha256', '0' * 64, '--allow-external-out-for-test'], 'mismatch')):
            with self.subTest(message=message):
                result = self.cli('split', self.image, '--out', output, *extra)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse(output.exists())

    def test_split_slices_all_banks_and_preserves_existing_output(self):
        data = synthetic_image(nes2=True, trainer=True)
        self.image.write_bytes(data)
        output = self.root / 'output'
        digest = hashlib.sha256(data).hexdigest()
        args = ('split', self.image, '--expected-sha256', digest, '--out', output, '--allow-external-out-for-test')
        result = self.cli(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {'prg_banks_written': 32, 'chr_banks_written': 256, 'sha256': digest})
        for prefix, count, size, offset in (('prg', 32, 8192, 528), ('chr', 256, 1024, 528 + 262144)):
            self.assertEqual(len(list(output.glob(f'{prefix}-*'))), count)
            for bank in range(count):
                start = offset + bank * size
                self.assertEqual((output / f'{prefix}-{bank:03d}.bin').read_bytes(), data[start:start + size])
        self.assertNotEqual(self.cli(*args).returncode, 0)
        self.assertEqual(len(list(output.iterdir())), 288)

    def test_split_containment_blocks_symlinks_and_parent_path(self):
        self.image.write_bytes(synthetic_image())
        header, payload, _ = read_baseline(self.image, None)
        research = self.root / 'research/rom-analysis'
        research.mkdir(parents=True)
        external = self.root / 'elsewhere'
        external.mkdir()
        (research / 'link').symlink_to(external, target_is_directory=True)
        for output in (research, research / 'link/escape', research / '../escape', self.root / 'escape'):
            with self.subTest(output=output):
                with self.assertRaisesRegex(ImageError, 'below the local research root'):
                    write_banks(self.root, output, header, payload)
        self.assertEqual(list(external.iterdir()), [])
        output = research / 'output/banks'
        write_banks(self.root, output, header, payload)
        self.assertEqual(len(list(output.iterdir())), 288)

    def test_split_rejects_relocated_research_root(self):
        self.image.write_bytes(synthetic_image())
        header, payload, _ = read_baseline(self.image, None)
        (self.root / 'research').symlink_to(self.root / 'outside', target_is_directory=True)
        with self.assertRaisesRegex(ImageError, 'below the local research root'):
            write_banks(self.root, self.root / 'research/rom-analysis/output', header, payload)
        self.assertFalse((self.root / 'outside').exists())


if __name__ == '__main__':
    unittest.main()
