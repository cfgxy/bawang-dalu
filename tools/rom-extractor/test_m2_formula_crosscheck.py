"""Offline tests: only generated inputs, with the real compiled TypeScript bridge."""

from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import m2_formula_crosscheck as crosscheck
from test_m1_exit_audit import synthetic_image


class FormulaCrosscheckTests(unittest.TestCase):
    def test_all_fourteen_formulas_match_in_both_modes(self):
        report = crosscheck.run_formula_crosscheck()
        self.assertEqual(report['formulas_checked'], 14)
        self.assertGreaterEqual(report['samples_total'], 60)
        self.assertEqual(report['passed'], report['samples_total'])
        self.assertEqual(report['failed'], 0)
        self.assertEqual(report['diffs'], [])
        self.assertEqual(report['safety_checks']['failed'], 0)
        self.assertEqual(set(report['formula_samples']), {
            'strategy-01', 'strategy-02', 'strategy-05', 'strategy-09', 'strategy-13', 'strategy-16',
            'tactical-02', 'tactical-06', 'tactical-09', 'tactical-11', 'tactical-12', 'tactical-13', 'ai-01', 'ai-03',
        })
        self.assertEqual(set(case.category for case in crosscheck.samples()), {'normal', 'boundary', 'fixed-random'})


class CliTests(unittest.TestCase):
    def setUp(self):
        tree = tempfile.TemporaryDirectory()
        self.addCleanup(tree.cleanup)
        self.root = Path(tree.name).resolve()
        self.proof = self.root / 'research/rom-analysis/m2-proof'
        self.image = self.root / 'synthetic.nes'
        self.data = synthetic_image()
        self.image.write_bytes(self.data)
        self.digest = sha256(self.data).hexdigest()
        patcher = patch.object(crosscheck, 'PROOF_DIR', self.proof)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.invocations = 0

    def ready(self, prg):
        self.invocations += 1
        self.assertEqual(prg, bytes(256 * 1024))
        return {'m2_01_passed': True}

    def args(self, out, digest=None, extra=()):
        return ['verify-m2-01', str(self.image), '--expected-sha256', digest or self.digest, '--out', str(out), *extra]

    def run_cli(self, out, *, runner=None, digest=None, extra=()):
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            code = crosscheck.main(self.args(out, digest, extra), _synthetic_runner=runner or self.ready)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_mismatch_is_redacted_and_written_without_stdout(self):
        core_results = crosscheck._core_results

        def mismatched(rows):
            values = core_results(rows)
            values[0] = 'not for output'
            return values

        def compare(_prg):
            report = crosscheck.run_formula_crosscheck()
            return {**report, 'm2_01_passed': report['failed'] == 0}

        dest = self.proof / 'mismatch.json'
        with patch.object(crosscheck, '_core_results', mismatched):
            code, stdout, stderr = self.run_cli(dest, runner=compare)
        self.assertEqual((code, stdout), (1, ''))
        self.assertIn('comparison failed', stderr)
        text = dest.read_text(encoding='ascii')
        self.assertNotIn('not for output', text)
        self.assertNotIn(self.digest, text + stderr)
        report = json.loads(text)
        self.assertIs(report['m2_01_passed'], False)
        self.assertEqual(report['failed'], 1)
        self.assertEqual(report['diffs'], [dict(formula='strategy-01', sample=1, mode='classic', category='boundary')])

    def test_wrong_hash_does_not_create_proof_directory(self):
        code, stdout, stderr = self.run_cli(self.proof / 'bad.json', digest='0' * 64)
        self.assertEqual((code, stdout, self.invocations), (1, '', 0))
        self.assertNotIn(self.digest, stderr)
        self.assertFalse(self.proof.exists())

    def test_external_path_requires_injected_flag(self):
        dest = self.root / 'outside.json'
        self.assertEqual(self.run_cli(dest)[:2], (1, ''))
        self.assertEqual(self.invocations, 0)
        self.assertFalse(dest.exists())
        code, stdout, stderr = self.run_cli(dest, extra=('--allow-external-out-for-test',))
        self.assertEqual((code, stderr, self.invocations), (0, '', 1))
        self.assertEqual(dest.read_bytes(), stdout.encode('ascii'))

    def test_real_cli_rejects_external_test_flag(self):
        dest = self.root / 'external.json'
        result = subprocess.run([sys.executable, str(Path(crosscheck.__file__)),
                                 *self.args(dest, extra=('--allow-external-out-for-test',))], capture_output=True)
        self.assertEqual((result.returncode, result.stdout), (1, b''))
        self.assertIn(b'injected synthetic', result.stderr)
        self.assertFalse(dest.exists())

    def test_proof_directory_symlink_is_rejected(self):
        outside = self.root / 'outside'
        outside.mkdir()
        self.proof.parent.mkdir(parents=True)
        self.proof.symlink_to(outside, target_is_directory=True)
        self.assertEqual(self.run_cli(self.proof / 'escape.json')[:2], (1, ''))
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(self.invocations, 0)

    def test_research_ancestor_symlink_is_rejected(self):
        outside = self.root / 'outside'
        outside.mkdir()
        (self.root / 'research').symlink_to(outside, target_is_directory=True)
        self.assertEqual(self.run_cli(self.proof / 'escape.json')[:2], (1, ''))
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(self.invocations, 0)

    def test_parent_traversal_and_input_replacement_are_rejected(self):
        dest = self.proof / 'sub' / '..' / 'traversal.json'
        self.assertEqual(self.run_cli(dest)[:2], (1, ''))
        self.assertEqual(self.run_cli(self.image, extra=('--allow-external-out-for-test',))[:2], (1, ''))
        self.assertEqual(self.image.read_bytes(), self.data)
        self.assertEqual(self.invocations, 0)
        self.assertFalse(self.proof.exists())

    def test_atomic_replacement_preserves_hardlinked_sentinel(self):
        self.proof.mkdir(parents=True)
        dest = self.proof / 'proof.json'
        sentinel = self.root / 'sentinel'
        sentinel.write_bytes(b'untouched')
        dest.hardlink_to(sentinel)
        inode = sentinel.stat().st_ino
        code, stdout, stderr = self.run_cli(dest)
        self.assertEqual((code, stderr), (0, ''))
        self.assertEqual(dest.read_bytes(), stdout.encode('ascii'))
        self.assertEqual(sentinel.read_bytes(), b'untouched')
        self.assertEqual(sentinel.stat().st_ino, inode)
        self.assertNotEqual(dest.stat().st_ino, inode)


if __name__ == '__main__':
    unittest.main()
