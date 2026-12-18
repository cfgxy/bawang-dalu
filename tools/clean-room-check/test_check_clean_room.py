import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from check_clean_room import PROHIBITED, scan


class CleanRoomTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git('init', '--quiet')

    def git(self, *args):
        subprocess.run(['git', '-C', str(self.repo), *args], check=True, capture_output=True)

    def put(self, path, content, *, track=True):
        file = self.repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(content)
        if track:
            self.git('add', '-f', '--', path)
        return file

    def test_compliant_and_ignored(self):
        self.put('.gitignore', b'research/\n')
        self.put('research/rom-analysis/synthetic.nes', b'fake', track=False)
        self.put('tools/example.py', b'path = "research/rom-analysis"')
        self.put('packages/example/test.ts', b'import "./user-research/example"')
        self.assertEqual(scan(self.repo), [])

    def test_tracked_path_and_all_prohibited_extensions(self):
        self.put('research/private.txt', b'synthetic')
        for ext in PROHIBITED:
            self.put(f'elsewhere/an unusual\nname{ext.decode().upper()}', b'synthetic')
        hits = scan(self.repo)
        self.assertEqual(len(hits), 11)
        self.assertIn("'research/private.txt': tracked research path", hits)
        self.assertEqual(sum('prohibited extension' in hit for hit in hits), 10)
        self.assertTrue(all('\n' not in hit for hit in hits))

    def test_checks_both_index_and_worktree(self):
        self.put('packages/test/fixture.ts', b'ok\n"../../research/rom-analysis"').write_bytes(b'clean')
        self.put('apps/config.json', b'{}').write_bytes(rb'{"path":"..\\Research\\rom-analysis"}')
        self.put('apps/utf16.cfg', 'root=research/rom-analysis'.encode('utf-16')).unlink()
        self.assertEqual(scan(self.repo), [
            "'apps/config.json':1: research path reference (working tree)",
            "'apps/utf16.cfg':1: research path reference (index)",
            "'packages/test/fixture.ts':2: research path reference (index)",
        ])

    def test_checks_unstaged_sources_but_not_ignored_build_output(self):
        self.put('.gitignore', b'dist/\n')
        self.put('apps/example/dist/bundle.js', b'"research/output"', track=False)
        self.put('apps/example/new-test.js', b'"research/output"', track=False)
        self.assertEqual(scan(self.repo), ["'apps/example/new-test.js':1: research path reference (working tree)"])

    def test_checks_symlink_target_without_opening_it(self):
        (self.repo / 'apps').mkdir()
        os.symlink('../research/rom-analysis/file', self.repo / 'apps/resource')
        self.git('add', 'apps/resource')
        self.assertEqual(len(scan(self.repo)), 2)

    def test_cli_exit_and_hits(self):
        path = self.repo / 'tools/clean-room-check/check_clean_room.py'
        path.parent.mkdir(parents=True)
        shutil.copyfile(Path(__file__).with_name(path.name), path)
        run = lambda: subprocess.run([sys.executable, str(path)], capture_output=True, text=True)
        self.assertEqual(run().returncode, 0)
        self.put('research/data.txt', b'synthetic')
        result = run()
        self.assertEqual(result.returncode, 1)
        self.assertIn('research/data.txt', result.stderr)


if __name__ == '__main__':
    unittest.main()
