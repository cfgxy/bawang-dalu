import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from audit_dist import FONT_PATH, scan


class DistAuditTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.dist = self.root / 'dist'
        self.artifact('index.html', '<!doctype html><title>五城战记</title>')
        self.artifact('assets/chunk/app.js', 'console.log("五城战记");')
        self.artifact('assets/app.css', 'body { margin: 0; }')
        font_source = Path(__file__).resolve().parents[2] / 'apps' / 'web' / 'public' / FONT_PATH
        font_target = self.dist / FONT_PATH
        font_target.parent.mkdir(parents=True, exist_ok=True)
        font_target.write_bytes(font_source.read_bytes())

    def artifact(self, path, content):
        path = self.dist / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8')
        return path

    def portrait_bytes(self, marker):
        packed = (255 | (255 << 14)).to_bytes(4, 'little')
        payload = b'\x2f' + packed + bytes([marker]) * 8
        chunk = b'VP8L' + len(payload).to_bytes(4, 'little') + payload
        return b'RIFF' + (4 + len(chunk)).to_bytes(4, 'little') + b'WEBP' + chunk

    def portrait_bundle(self):
        directory = self.dist / 'portraits'
        directory.mkdir()
        entries = []
        for index in range(1, 97):
            content = self.portrait_bytes(index)
            path = directory / f'officer-{index:03d}.webp'
            path.write_bytes(content)
            entries.append({'id': f'officer-{index:03d}', 'name': f'将领{index}', 'source': 'original-generated-illustration',
                            'width': 256, 'height': 256, 'sha256': hashlib.sha256(content).hexdigest(),
                            'sizeBytes': len(content), 'alt': f'将领{index}肖像'})
        (directory / 'portrait-manifest.json').write_text(json.dumps({'count': 96, 'portraits': entries}, ensure_ascii=False), encoding='utf-8')

    def test_clean_bundle_cli(self):
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audit_dist.py')),
                                 '--dist-dir', str(self.dist)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, 'Dist clean-room audit passed (0 violations, 96/96 portraits, 1/1 allowlisted OFL font verified).\n')
        self.assertEqual(result.stderr, '')

    def test_missing_target_or_non_directory(self):
        for path in (self.root / 'absent', self.dist / 'index.html'):
            with self.subTest(path=path):
                self.assertIn('dist directory must exist', scan(path)[0])

    def test_empty_directory(self):
        empty = self.root / 'empty'
        empty.mkdir()
        self.assertIn('dist directory is empty (no regular files)', scan(empty))

    def test_missing_index_and_both_assets(self):
        (self.dist / 'index.html').unlink()
        (self.dist / 'assets/chunk/app.js').rename(self.dist / 'app.js')
        (self.dist / 'assets/app.css').rename(self.dist / 'app.css')
        self.assertCountEqual(scan(self.dist), ['missing index.html', 'missing .js asset under assets/',
                                               'missing .css asset under assets/'])

    def test_prohibited_rom_extensions(self):
        for extension in 'nes unf fds chr prg sav cdl mlb tbl nsf'.split():
            with self.subTest(extension=extension):
                asset = self.artifact(f'assets/legacy.{extension.upper()}', 'asset')
                self.assertIn(f"'assets/{asset.name}': prohibited ROM/emulation extension", scan(self.dist))
                asset.unlink()

    def test_valid_portrait_bundle_and_required_cli(self):
        self.portrait_bundle()
        self.assertEqual(scan(self.dist), [])
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audit_dist.py')), '--dist-dir', str(self.dist), '--require-portraits'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_portrait_file_is_rejected(self):
        self.portrait_bundle()
        (self.dist / 'portraits/officer-096.webp').unlink()
        self.assertIn("'portraits/officer-096.webp': missing portrait", scan(self.dist))

    def test_required_portraits_directory_missing_cli_failure(self):
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audit_dist.py')),
                                 '--dist-dir', str(self.dist), '--require-portraits'], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('missing or unreadable portrait manifest', result.stderr)

    def test_portrait_boolean_numeric_fields_are_rejected(self):
        self.portrait_bundle()
        manifest_path = self.dist / 'portraits/portrait-manifest.json'
        original = json.loads(manifest_path.read_text(encoding='utf-8'))
        for field in ('width', 'height', 'sizeBytes'):
            with self.subTest(field=field):
                manifest = json.loads(json.dumps(original))
                manifest['portraits'][0][field] = True
                manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
                self.assertIn("'portraits/portrait-manifest.json': invalid record officer-001", scan(self.dist))

    def test_portrait_sha_size_and_dimension_failures(self):
        self.portrait_bundle()
        portrait = self.dist / 'portraits/officer-001.webp'
        portrait.write_bytes(portrait.read_bytes() + b'x')
        self.assertIn("'portraits/officer-001.webp': sizeBytes mismatch", scan(self.dist))
        portrait.write_bytes(b'not-webp')
        self.assertIn("'portraits/officer-001.webp': portrait dimensions must be 256x256", scan(self.dist))

    def test_portrait_duplicate_digest_and_extra_webp(self):
        self.portrait_bundle()
        first = self.dist / 'portraits/officer-001.webp'
        second = self.dist / 'portraits/officer-002.webp'
        second.write_bytes(first.read_bytes())
        self.artifact('assets/extra.webp', 'not allowed')
        hits = scan(self.dist)
        self.assertIn("'portraits/officer-002.webp': duplicate sha256 digest", hits)
        self.assertIn("'assets/extra.webp': prohibited binary media/font extension", hits)

    def test_portrait_symlink_and_unregistered_file(self):
        self.portrait_bundle()
        (self.dist / 'portraits/officer-001.webp').unlink()
        (self.dist / 'portraits/officer-001.webp').symlink_to(self.dist / 'portraits/officer-002.webp')
        self.artifact('portraits/extra.txt', 'unexpected')
        hits = scan(self.dist)
        self.assertIn("'portraits/officer-001.webp': symlink prohibited", hits)
        self.assertIn("'portraits/extra.txt': unregistered portrait artifact", hits)

    def test_prohibited_media_and_font_extensions(self):
        for extension in 'png jpg jpeg gif webp bmp ico mp3 wav ogg flac ttf otf woff woff2'.split():
            with self.subTest(extension=extension):
                asset = self.artifact(f'assets/placeholder.{extension.upper()}', 'asset')
                self.assertIn(f"'assets/{asset.name}': prohibited binary media/font extension", scan(self.dist))
                asset.unlink()

    def test_valid_allowlisted_font_matches_manifest(self):
        self.assertEqual(scan(self.dist), [])

    def test_allowlisted_font_digest_and_magic_are_checked(self):
        font = self.dist / FONT_PATH
        content = font.read_bytes()
        font.write_bytes(content[:-1] + bytes([content[-1] ^ 1]))
        self.assertIn("'fonts/lxgw-wenkai-subset.woff2': sha256 mismatch", scan(self.dist))
        font.write_bytes(b'NOPE' + content[4:])
        hits = scan(self.dist)
        self.assertIn("'fonts/lxgw-wenkai-subset.woff2': WOFF2 magic mismatch", hits)
        self.assertIn("'fonts/lxgw-wenkai-subset.woff2': sha256 mismatch", hits)

    def test_non_allowlisted_font_extensions_are_rejected(self):
        self.artifact('assets/other.woff2', 'font')
        self.artifact('assets/other.ttf', 'font')
        hits = scan(self.dist)
        self.assertIn("'assets/other.woff2': prohibited binary media/font extension", hits)
        self.assertIn("'assets/other.ttf': prohibited binary media/font extension", hits)

    def test_allowlisted_font_symlink_is_rejected(self):
        font = self.dist / FONT_PATH
        target = self.dist / 'assets/chunk/app.js'
        font.unlink()
        font.symlink_to(target)
        hits = scan(self.dist)
        self.assertIn("'fonts/lxgw-wenkai-subset.woff2': symlink prohibited", hits)
        self.assertIn("'fonts/lxgw-wenkai-subset.woff2': missing allowlisted OFL font", hits)

    def test_prohibited_dotfiles(self):
        self.artifact('assets/.nes', 'asset')
        self.artifact('assets/.PNG', 'asset')
        self.assertCountEqual(scan(self.dist), ["'assets/.nes': prohibited ROM/emulation extension",
                                               "'assets/.PNG': prohibited binary media/font extension"])

    def test_public_domain_historical_names_allowed(self):
        self.artifact('assets/historical.js', '曹操 刘备 孙坚 诸葛亮 关羽 张飞 赵云 吕布 董卓 袁绍 司马懿 许昌 洛阳 长安 建业 成都 襄阳 荆州')
        self.assertEqual(scan(self.dist), [])

    def test_prohibited_text(self):
        cases = {
            'research path reference': ('../research/private', r'..\research\private'),
            'external URL': ('http://example.test/', 'HTTPS://example.test/'),
            'embedded font data URI': ('data:font/woff2;base64,AA==',),
            'prohibited title': ('霸王', 'Namco', 'NAMCO', 'namco'),
            'Japanese kana': ('あ', 'ア'),
            'ROM SHA reference': ('8E7B722E',),
            'host path': ('/home/example/', '/Users/example/', 'C:\\Users\\example\\', r'C:\\Users\\example\\'),
        }
        for reason, samples in cases.items():
            for sample in samples:
                with self.subTest(reason=reason, sample=sample):
                    self.artifact('assets/nested/extra.dat', f'first line\n{sample}')
                    self.assertIn(f"'assets/nested/extra.dat':2: {reason}", scan(self.dist))

    def test_prohibited_reference_in_asset_path(self):
        self.artifact('assets/research/content.txt', 'clean body')
        self.assertIn("'assets/research/content.txt':1: research path reference", scan(self.dist))

    def test_utf16_and_undecodable_files(self):
        self.artifact('assets/utf16.txt', '').write_bytes('https://example.test/'.encode('utf-16'))
        self.artifact('assets/unknown.dat', '').write_bytes(b'\x80')
        self.assertCountEqual(scan(self.dist), ["'assets/utf16.txt':1: external URL",
                                               "'assets/unknown.dat': artifact is not auditable text"])

    def test_symlinks_to_outside_inside_and_missing_entries(self):
        outside = self.root / 'outside'
        outside.mkdir()
        (outside / 'do-not-audit.nes').write_text('outside', encoding='utf-8')
        (self.dist / 'escape').symlink_to(outside, target_is_directory=True)
        (self.dist / 'inside').symlink_to('index.html')
        (self.dist / 'dangling').symlink_to('missing')
        (self.dist / 'assets/symlink.js').symlink_to('chunk/app.js')
        self.assertCountEqual(scan(self.dist), [f'{name!r}: symlink prohibited' for name in
                                               ('escape', 'inside', 'dangling', 'assets/symlink.js')])

    def test_symlink_in_target_path_even_before_parent_traversal(self):
        (self.root / 'link-dist').symlink_to(self.dist, target_is_directory=True)
        (self.root / 'link-root').symlink_to(self.root, target_is_directory=True)
        for path in ('link-dist', 'link-root/dist', 'link-dist/../dist'):
            with self.subTest(path=path):
                self.assertIn('no symlink', scan(self.root / path)[0])

    def test_nonregular_file_rejected_without_opening(self):
        os.mkfifo(self.dist / 'assets/pipe')
        self.assertIn("'assets/pipe': not a regular file or directory", scan(self.dist))

    def test_placeholder_residue_rejected(self):
        self.assertEqual(scan(self.dist), [])
        self.artifact('assets/entry.js', 'const label = "占位";')
        self.assertIn("'assets/entry.js':1: placeholder residue", scan(self.dist))
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audit_dist.py')),
                                 '--dist-dir', str(self.dist)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn('placeholder residue', result.stderr)

    def test_cli_failure(self):
        self.artifact('assets/illegal.nes', 'not a real ROM')
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audit_dist.py')),
                                 '--dist-dir', str(self.dist)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn('Dist clean-room violations:', result.stderr)
        self.assertIn('prohibited ROM/emulation extension', result.stderr)


if __name__ == '__main__':
    unittest.main()
