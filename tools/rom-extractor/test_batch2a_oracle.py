"""Oracle CLI, reference arithmetic and branch fixtures without any real image."""

from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import batch2a_oracle as oracle
from nes_harness import CPU6502, Mapper19
from rom_image import RESEARCH


def synthetic_image():
    # LDA $10; CMP #10; BCS failure; LDA #1; RTS; failure: LDA #0; RTS.
    program = bytes([0xa5, 0x10, 0xc9, 10, 0xb0, 3, 0xa9, 1, 0x60, 0xa9, 0, 0x60])
    header = b'NES\x1a' + bytes([16, 32, 0x36, 0x10, 1, 0, 0, 0, 0, 0, 0, 0])
    prg = bytearray(256 * 1024)
    prg[:len(program)] = program
    return header + b'\x7e' * 512 + prg + bytes(256 * 1024)


def synthetic_runner(prg):
    def cases():
        for roll in (3, 9, 10, 11, 255):
            bus = Mapper19(prg)
            cpu = CPU6502(bus, decimal=False)
            bus[0x10] = roll
            cpu.call(0x8000)
            expected = oracle.recruitment(True, (0,), True, 20, 20, 1, (roll, 99)) if roll < 100 else False
            yield oracle.Case(f'R06-synthetic-{roll}', 'synthetic-gate',
                              'success' if expected else 'legal_attempt_failed', cpu.a, int(expected))
    return oracle.build_summary(cases(), unverified={})


class OracleCLITests(unittest.TestCase):
    def setUp(self):
        tree = tempfile.TemporaryDirectory()
        self.addCleanup(tree.cleanup)
        self.root = Path(tree.name).resolve()
        self.repo = self.root / 'workspace'
        self.allowed = self.repo / RESEARCH / 'm1-batch2a-proof'
        self.allowed.mkdir(parents=True)
        roo = patch.object(oracle, 'ROOT', self.repo)
        roo.start()
        self.addCleanup(roo.stop)
        self.image = self.root / 'fixture.rom'
        data = synthetic_image()
        self.image.write_bytes(data)
        self.digest = sha256(data).hexdigest()

    def run_cli(self, out, digest=None, extra=(), runner=synthetic_runner):
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            code = oracle.main(['run-oracle', str(self.image), '--expected-sha256', digest or self.digest,
                                '--out', str(out), *extra], _synthetic_runner=runner)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_deterministic_summary_and_independent_case_outcomes(self):
        a, b = self.allowed / 'a.json', self.allowed / 'b.json'
        ra, sa, ea = self.run_cli(a)
        rb, sb, eb = self.run_cli(b)
        self.assertEqual((ra, rb, ea, eb), (0, 0, '', ''))
        self.assertEqual(sa.encode('ascii'), a.read_bytes())
        self.assertEqual(a.read_bytes(), b.read_bytes())
        self.assertEqual(sa, sb)
        result = json.loads(sa)
        self.assertEqual(result['coverage']['R06'], {'total_cases': 5, 'passed': 5, 'failed': 0})
        self.assertEqual(result['checked_formulas'], ['synthetic-gate'])
        self.assertEqual([c['branch'] for c in result['cases']], ['success'] * 2 + ['legal_attempt_failed'] * 3)
        self.assertTrue(all(set(c) == {'id', 'formula', 'branch', 'passed'} for c in result['cases']))

    def test_sha_mismatch_leaves_no_file_or_stdout(self):
        file = self.allowed / 'new' / 'out.json'
        result = self.run_cli(file, '0' * 64, runner=lambda _: self.fail('called runner with bad hash'))
        self.assertEqual(result[:2], (1, ''))
        self.assertIn('SHA-256 mismatch', result[2])
        self.assertFalse(file.parent.exists())

    def test_rejects_external_and_symlinked_targets_before_running(self):
        external = self.root / 'out.json'
        link = self.allowed / 'alias'
        link.symlink_to(self.root, target_is_directory=True)
        direct = self.allowed / 'file-link.json'
        direct.symlink_to(external)
        inside = self.allowed / 'inside-link.json'
        inside.symlink_to(self.allowed / 'inside.json')
        for path in (external, link / 'out.json', direct, inside, self.allowed / '..' / 'out.json'):
            with self.subTest(path=path):
                code, text, error = self.run_cli(path, runner=lambda _: self.fail('ran with unsafe destination'))
                self.assertEqual((code, text), (1, ''))
                self.assertIn('non-symlinked', error)
        self.assertFalse(external.exists())
        self.assertFalse((self.allowed / 'inside.json').exists())
        self.assertEqual(self.run_cli(external, extra=('--allow-external-out-for-test',), runner=None)[:2], (1, ''))
        self.assertEqual(self.run_cli(external, extra=('--allow-external-out-for-test',))[0], 0)

    def test_rejects_a_symlink_in_research_root_ancestry(self):
        other = self.root / 'other'
        (self.repo / 'research').rename(other)
        (self.repo / 'research').symlink_to(other, target_is_directory=True)
        code, stdout, _ = self.run_cli(self.allowed / 'out.json')
        self.assertEqual((code, stdout), (1, ''))
        self.assertFalse((self.allowed / 'out.json').exists())

    def test_replaces_hard_link_without_writing_external_inode(self):
        other = self.root / 'keep.json'
        other.write_text('untouched')
        out = self.allowed / 'out.json'
        out.hardlink_to(other)
        self.assertEqual(self.run_cli(out)[0], 0)
        self.assertEqual(other.read_text(), 'untouched')
        self.assertEqual(json.loads(out.read_text())['failed'], 0)

    def test_failed_comparison_is_not_a_successful_cli_run(self):
        path = self.allowed / 'failed.json'
        def disagree(_):
            return oracle.build_summary([oracle.Case('R08-fixture', 'synthetic-check', 'counterexample', 1, 2)],
                                        unverified={})
        status, output, error = self.run_cli(path, runner=disagree)
        self.assertEqual((status, output), (1, ''))
        self.assertIn('comparisons failed', error)
        self.assertEqual(json.loads(path.read_text())['failed'], 1)
        with self.assertRaisesRegex(ValueError, 'empty'):
            oracle.build_summary([], unverified={})


class ReferenceTests(unittest.TestCase):
    def test_calendar_allowance_and_completion(self):
        self.assertEqual(oracle.turn_cursor(5, 71, 11, 1), (6, 71, 11, 1))
        self.assertEqual(oracle.turn_cursor(6, 71, 11, 1), (0, 72, 0, 0))
        self.assertEqual(oracle.turn_cursor(7, 71, 12, 1), (0, 72, 0, 0))
        self.assertEqual(oracle.month_stage(3, 0), 'money')
        self.assertEqual(oracle.month_stage(9, 1), 'next')
        self.assertEqual(oracle.allowance([0x83, 0x03, 0x13, 7], 3, (6, 5, 4, 3)), 3)
        self.assertEqual([oracle.consume_at_completion(a, b) for a, b in [(1, False), (0, False), (5, True)]],
                         [0, 255, 5])

    def test_inventory_production_and_trade(self):
        # 999 * (123 // 7 + 10) // 89 = 303, then floor(303 * .6).
        self.assertEqual(oracle.production_inventory(999, 123, 51, 100, 10, 7, 89), 281)
        self.assertEqual(oracle.production_inventory(999, 123, 50, 100, 10, 7, 89), 251)
        self.assertEqual(oracle.production_inventory(0x8000, 123, 50, 100, 10, 7, 89), 100)
        self.assertEqual([oracle.inventory_credit(9950, x) for x in (48, 49, 50)], [9998, 9999, 9999])
        self.assertEqual(oracle.inventory_credit(65000, 541), 5)
        self.assertEqual([oracle.stock_credit(88, x) for x in (10, 11, 12)], [98, 99, 99])
        self.assertEqual(oracle.stock_credit(98, 159), 1)
        self.assertEqual([oracle.develop_factor(80, x) for x in (19, 20, 21)], [(99, 19), (100, 20), (100, 20)])
        self.assertEqual(oracle.trade_sale(5, 6, 9850, 150), (255, 9999))
        self.assertEqual([oracle.paid_development_limit(49, x) for x in (9899, 9900, 9901)], [1, 1, 0])
        self.assertEqual(oracle.paid_development(59, 432, 2), (19, 632))

    def test_officer_entries_and_personnel_branches(self):
        self.assertEqual([oracle.tactic_profile(x) for x in (84, 85, 86)], [3, 4, 4])
        self.assertEqual(oracle.wide_field_settlement(253, 3, [(False, True, 0xfc33), (True, True, 42),
                                                              (False, False, 43)]), (202, 2))
        self.assertEqual(oracle.wide_field_top_up(286, 10), (296, 0))
        self.assertEqual(oracle.wide_field_top_up(1000, 10), (1000, 10))
        self.assertEqual([oracle.tick_packed_counter(x) for x in (0, 1, 2, 0x10, 0xf1)], [0, 0, 1, 0, 0xe0])
        self.assertEqual(oracle.ruler_slot_exit(7, 19, 4), (21, 0))
        self.assertEqual(oracle.ruler_slot_exit(4, 19, 4), (20, 4))
        self.assertFalse(oracle.recruitment(False, (), True, 21, 20, 1, ()))
        self.assertFalse(oracle.recruitment(True, (10,), True, 21, 20, 1, ()))
        self.assertTrue(oracle.recruitment(True, (255, 9), True, 20, 20, 0x81, (100, 9)))
        self.assertFalse(oracle.recruitment(True, (9,), True, 20, 20, 1, (10,)))
        self.assertFalse(oracle.recruitment(True, (9,), True, 19, 20, 1, ()))
        self.assertEqual([oracle.quota_display_digits(x) for x in (99, 100, 101)], [(9, 9), (0, 0), (0, 1)])


if __name__ == '__main__':
    unittest.main()
