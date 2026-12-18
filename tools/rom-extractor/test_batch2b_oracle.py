"""Pure reference checks and tiny hand-written fixtures; no original image required."""

from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import batch2b_oracle as oracle
from nes_harness import CPU6502, HarnessError, Mapper19
from rom_image import RESEARCH


def synthetic_image():
    # LDA $10; CMP #3; BCS +3; LDA #1; RTS; LDA #0; RTS.
    program = bytes([0xa5, 0x10, 0xc9, 3, 0xb0, 3, 0xa9, 1, 0x60, 0xa9, 0, 0x60])
    header = b'NES\x1a' + bytes([16, 32, 0x36, 0x10, 1, 0, 0, 0, 0, 0, 0, 0])
    size = 256 * 1024
    return header + b'\x7e' * 512 + program + bytes(size - len(program)) + bytes(size)


def synthetic_runner(prg):
    def cases():
        for question, value in zip(oracle.QUESTIONS, (1, 2, 3, 4, 5)):
            cpu = CPU6502(Mapper19(prg), decimal=False)
            cpu.bus[0x10] = value
            yield oracle._case(cpu, 0x8000, f'{question}-test', 'test-gate',
                               'success' if value < 3 else 'legal_attempt_failed', lambda _: cpu.a, int(value < 3))
    return oracle.build_summary(cases(), unverified={})


class ReferenceTests(unittest.TestCase):
    def test_terrain_uses_injected_tables_and_tile_boundary(self):
        synthetic = bytearray(32 * 8192)
        def addr(bank, pc):
            return bank * 8192 + (pc & 8191)
        synthetic[addr(23, 0xa642 + 2 * 4):addr(23, 0xa642 + 2 * 4) + 2] = b'\x03\x81'
        synthetic[addr(23, 0xa822 + 4)] = 2
        synthetic[addr(2, 0x8103 + 0x21):addr(2, 0x8103 + 0x21) + 2] = bytes([127, 128])
        synthetic[addr(13, 0xdb9e + 127)] = 9
        self.assertEqual(oracle.terrain_raw(synthetic, 4, 17, 18), 9)
        self.assertEqual(oracle.terrain_raw(synthetic, 4, 18, 18), 0)
        self.assertEqual([oracle.terrain_class(i) for i in (0, 5, 6, 7)], [0, 5, 2, 2])

    def test_four_way_including_encoded_y_gap(self):
        self.assertTrue(oracle.adjacent((2, 14), (2, 16)))
        self.assertTrue(oracle.adjacent((2, 16), (2, 14)))
        self.assertTrue(oracle.adjacent((0, 3), (255, 3)))
        self.assertFalse(oracle.adjacent((2, 14), (2, 15)))
        self.assertFalse(oracle.adjacent((2, 14), (3, 16)))
        self.assertFalse(oracle.adjacent((2, 14), (2, 14)))
        self.assertEqual(set(oracle.surrounding_cells((31, 14))), {(30, 14), (31, 13), (31, 16)})
        self.assertEqual(set(oracle.surrounding_cells((0, 20))), {(1, 20), (0, 19)})

    def test_side_and_empty_slot_are_separate(self):
        self.assertTrue(oracle.hostile(127, 128))
        self.assertFalse(oracle.hostile(0xfe, 0x81))
        self.assertEqual(oracle.clear_empty_slots([(254, 1, 2), (255, 3, 4)]), [(254, 1, 2), (255, 255, 255)])

    def test_tactic_direct_prechecks(self):
        def gate(index, land=0, source=0, slot=0, troops=100, obstacle=255):
            return oracle.tactic_gate(index, land, source, slot, troops, obstacle)
        for index, allowed in [(0, {0, 2}), (1, {0, 4}), (2, {0, 4}), (3, {0, 4}),
                               (4, {3}), (8, {0, 1, 2, 3, 4}), (15, {0, 1, 2, 4})]:
            self.assertEqual({land for land in range(6) if gate(index, land)}, allowed)
        self.assertEqual([gate(5, slot=i) for i in (0, 1, 9, 10, 11)], [True, False, False, True, False])
        self.assertEqual([gate(11, troops=i) for i in (99, 100, 101, 256)], [False, True, True, True])
        self.assertFalse(gate(11, obstacle=1))
        self.assertFalse(gate(11, source=2))
        with self.assertRaisesRegex(ValueError, 'selector'):
            gate(16)

    def test_neighbor_tactic_prechecks(self):
        gate = oracle.neighbor_tactic_gate
        for index, yes, no in [(6, (5, 0, True, []), (5, 0, False, [])),
                               (7, (4, 0, False, [5]), (4, 0, False, [])),
                               (9, (2, 4, True, []), (5, 5, True, [])),
                               (10, (3, 0, False, [3]), (3, 0, False, [2])),
                               (12, (3, 0, False, [3, 2]), (2, 0, False, [3])),
                               (13, (2, 5, True, []), (2, 4, True, [])),
                               (14, (2, 0, False, [5, 0]), (2, 0, False, [5]))]:
            with self.subTest(index=index):
                self.assertTrue(gate(index, *yes))
                self.assertFalse(gate(index, *no))
        with self.assertRaisesRegex(ValueError, 'selector'):
            gate(16, 0, 0, False, [])

    def test_tactic_chance_and_status(self):
        rates = (10, 10, 10, 10, 10, 10)
        threshold = oracle.tactic_threshold
        self.assertEqual(threshold((12, 3), (2, 2), 5, rates, 0, 2), 32)
        self.assertEqual(threshold((12, 3), (2, 2), 5, rates, 3, 2), 42)
        self.assertEqual(threshold((12, 3), (2, 2), 5, rates, 3, 0), 27)
        self.assertIsNone(threshold((12, 3), (2, 2), 6, rates, 0, 0))
        self.assertEqual(threshold((101, 0), (1, 0), 5, rates, 0, 0), 95)
        self.assertEqual(threshold((109, 0), (1, 0), 5, rates, 0, 0), 5)
        self.assertEqual([oracle.water_status(i, 128, 0, 42) for i in (2, 3, 4)], [42, 4, 42])
        self.assertEqual(oracle.water_status(3, 0, 0, 42), 3)
        self.assertEqual(oracle.water_status(3, 128, 1, 42), 5)

    def test_obstacle_damage_and_experience(self):
        self.assertEqual(oracle.obstacle_commit(2, (3, 4), 100, 1), ((2, 3, 4, 5), 0, 2))
        self.assertEqual(oracle.obstacle_commit(2, (3, 4), 99, 255), ((2, 3, 4, 5), 65535, 0))
        self.assertEqual(oracle.field_damage(5, 7, 3, 0x1011, 2), (0x1011, 2))
        self.assertEqual(oracle.field_damage(2, 7, 3, 0x1019, 2), (2, 25))
        self.assertEqual(oracle.field_damage(2, 7, 3, 0x1011, 65535), (0, 16))
        thresholds = (100, 130, 300)
        self.assertEqual(oracle.experience(99, 5, 50, 1, thresholds), (99, 5, 50, 0))
        for stat, gain in ((50, 6), (51, 5), (70, 5), (71, 4), (80, 4), (81, 2), (89, 2), (90, 0)):
            self.assertEqual(oracle.experience(99, 5, stat, 3, thresholds), (100, 0x15, stat + gain, 0x10))
        self.assertEqual(oracle.experience(50020, 0x15, 40, 0, thresholds), (49999, 0x25, 46, 0x20))
        self.assertEqual(oracle.experience(65535, 0x35, 40, 2, thresholds), (0, 0x35, 40, 0))

    def test_rng_models_and_duel(self):
        self.assertEqual(oracle.first_accepted((255, 0, 10, 0x12, 3), 4, 15, nonzero=True), (2, (255, 0, 10, 0x12)))
        with self.assertRaisesRegex(ValueError, 'accepted'):
            oracle.first_accepted((102, 100), 100)
        self.assertEqual(oracle.duel_response(108, 0, 0, (0,)), (0x2f, None, (0,)))
        self.assertEqual(oracle.duel_response(108, 0, 0, (15, 1, 0, 3)), (0x2e, 5, (15, 1, 0, 3)))
        self.assertEqual(oracle.duel_strike(10, 5, 255), (0, 10, 0))
        self.assertEqual(oracle.duel_strike(11, 5, 5), (1, 10, 6))
        self.assertEqual(oracle.duel_strike(138, 5, 5), (0, 10, 6))
        self.assertEqual(oracle.duel_round(0, (0, 0), True), (None, None))
        self.assertEqual(oracle.duel_round(0, (1, 1), False), (1, None))
        self.assertEqual(oracle.duel_round(0, (1, 0), False), (13, 1))
        self.assertEqual(oracle.duel_round(1, (0, 0), False), (13, 1))

    def test_ai_selection_fallback_and_threshold(self):
        row = (3, 5, 7, 4)
        owners = {3: 2, 5: 0x8a, 7: 7, 4: 7}
        self.assertEqual(oracle.neighbor_selection(row, owners, {3: 9, 5: 9}, 2), (9, 3, 4, 3))
        self.assertEqual(oracle.neighbor_selection(row, owners, {3: 10, 5: 11}, 2), (255, 255, 4, 4))
        self.assertEqual(oracle.neighbor_selection((), {}, {}, 2), (255, 255, 255, 255))
        self.assertEqual(oracle.fallback_city(1, row, (7, 8)), (1, (7, 8)))
        self.assertEqual(oracle.fallback_city(1, row, (5, 0x83)), (7, (5, 0x83)))
        with self.assertRaisesRegex(ValueError, 'fallback'):
            oracle.fallback_city(1, row, (7,))
        self.assertEqual(oracle.ai_supply(5, (100, 99, 127)), (401, (100, 99, 127)))
        self.assertEqual(oracle.ai_supply(5, (101, 99, 128)), (599, (101, 99, 128)))
        attempt = oracle.ai_tactical_attempt
        self.assertEqual(attempt(False, [(0, 199), (128, 255)], [(0, 200)] * 3, 10, (255, 9)),
                         ('success', (255, 9)))
        self.assertEqual(attempt(False, [(0, 199)], [(0, 200)] * 3, 10, (10,)), ('legal_attempt_failed', (10,)))
        self.assertEqual(attempt(False, [(0, 199)], [(0, 200)] * 2 + [(0, 199)], 10, ()), ('not_attempted', ()))
        self.assertEqual(attempt(False, [(0, 200)], [(0, 220)] * 3, 10, ()), ('not_attempted', ()))
        self.assertEqual(attempt(True, [(0, 199)], [(0, 220)] * 3, 10, ()), ('not_attempted', ()))

    def test_case_reports_fixed_last_prg_bank(self):
        bank = 8192
        prg = bytearray(32 * bank)
        # LDA #42; RTS, at the start of the fixed window only.
        prg[-bank:-bank + 3] = bytes([0xa9, 42, 0x60])
        cpu = CPU6502(Mapper19(prg, banks=(1, 2, 3)), decimal=False)
        result = oracle._case(cpu, 0xe000, 'R08-fixed', 'test', 'fixed', lambda _: cpu.a, 42)
        self.assertEqual((result.bank, result.entry, result.actual, result.steps), (31, 0xe000, 42, 2))

    def test_execution_guard_and_rng_hook_errors(self):
        cpu = CPU6502(Mapper19(bytes(8192)), decimal=False)
        with self.assertRaisesRegex(HarnessError, 'empty execution'):
            oracle._case(cpu, 0x8000, 'R04-empty', 'none', 'none', lambda _: None, None, traps=(0x8000,))
        with self.assertRaisesRegex(HarnessError, 'unexpected random draw'):
            oracle.Draws(0xe862, ()).hook(cpu)
        cpu.a = 2
        with self.assertRaisesRegex(HarnessError, 'out of range'):
            oracle.Draws(0xe862, (2,)).hook(cpu)
        with self.assertRaisesRegex(ValueError, '32 PRG banks'):
            oracle.run_oracle(bytes(8192))
        with self.assertRaisesRegex(ValueError, 'empty case'):
            oracle.build_summary([], unverified={})
        bad = oracle.Case('R04-test', 'test', 'test', 0, 0, 0, 0x8000, 0)
        with self.assertRaisesRegex(ValueError, 'missing execution'):
            oracle.build_summary([bad], unverified={})


class OracleCLITests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.repo = self.root / 'workspace'
        self.allowed = self.repo / RESEARCH / 'm1-batch2b-proof'
        self.allowed.mkdir(parents=True)
        repo = patch.object(oracle, 'ROOT', self.repo)
        repo.start()
        self.addCleanup(repo.stop)
        self.image = self.root / 'handwritten.rom'
        data = synthetic_image()
        self.image.write_bytes(data)
        self.digest = sha256(data).hexdigest()

    def invoke(self, args, runner=synthetic_runner):
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            code = oracle.main(args, _synthetic_runner=runner)
        return code, stdout.getvalue(), stderr.getvalue()

    def run_cli(self, out, digest=None, extra=(), runner=synthetic_runner):
        return self.invoke(['run-oracle', str(self.image), '--expected-sha256', digest or self.digest,
                            '--out', str(out), *extra], runner)

    def assert_rejected(self, result, message):
        self.assertEqual(result[:2], (1, ''))
        self.assertIn(message, result[2])

    def fail_runner(self, _):
        self.fail('runner must not execute on invalid input')

    def test_success_is_deterministic_and_trainer_is_skipped(self):
        one = self.allowed / 'nested' / 'first.json'
        two = self.allowed / 'second.json'
        result = self.run_cli(one)
        self.assertEqual(result[0], 0)
        self.assertEqual(result, self.run_cli(two))
        self.assertEqual(one.read_bytes(), two.read_bytes())
        self.assertEqual(result[1].encode('ascii'), one.read_bytes())
        summary = json.loads(result[1])
        domains = ('R03', 'R04', 'R05', 'R07', 'R08')
        self.assertEqual(oracle.QUESTIONS, domains)
        self.assertEqual(set(oracle.UNVERIFIED), set(domains))
        self.assertEqual(summary['total_cases'], 5)
        self.assertEqual(summary['passed'], 5)
        self.assertEqual(summary['failed'], 0)
        self.assertEqual(summary['checked_formulas'], ['test-gate'])
        self.assertEqual(set(summary['coverage']), set(domains))
        self.assertEqual([case['id'] for case in summary['cases']], [f'{r}-test' for r in domains])
        for case in summary['cases']:
            self.assertNotIn('actual', case)
            self.assertEqual(case['execution'], {'bank': 0, 'core': 'CPU6502', 'entry': '8000', 'steps': 5})
            self.assertEqual(summary['coverage'][case['id'].split('-')[0]], {'total_cases': 1, 'passed': 1, 'failed': 0})

    def test_argument_validation(self):
        out = self.allowed / 'must-not-exist.json'
        self.assert_rejected(self.invoke(['run-oracle', str(self.image), '--out', str(out)]), 'required')
        self.assert_rejected(self.invoke(['run-oracle', str(self.image), '--expected-sha256', self.digest]), 'required')
        self.assert_rejected(self.run_cli(out, 'not-a-digest', runner=self.fail_runner), 'hex digits')
        self.assert_rejected(self.run_cli(out, '0' * 64, runner=self.fail_runner), 'SHA-256 mismatch')
        self.assertFalse(out.exists())

    def test_path_edges_symlinks_and_external_test_flag(self):
        out = self.root / 'outside.json'
        nested = self.allowed / 'nested'
        nested.symlink_to(self.root, target_is_directory=True)
        inside = self.allowed / 'in-tree-link.json'
        inside.symlink_to(self.allowed / 'not-created.json')
        broken = self.allowed / 'broken.json'
        broken.symlink_to(out)
        loop = self.allowed / 'loop'
        loop.symlink_to(loop)
        for path in (out, self.allowed, self.allowed / '..' / 'out.json', self.allowed.parent / 'out.json',
                     inside, broken, nested / out.name, loop / 'file.json'):
            with self.subTest(path=path):
                self.assert_rejected(self.run_cli(path, runner=self.fail_runner), 'non-symlinked')
        self.assertFalse(out.exists())
        self.assertFalse((self.allowed / 'not-created.json').exists())
        cli = subprocess.run([sys.executable, oracle.__file__, 'run-oracle', str(self.image), '--expected-sha256',
                              self.digest, '--out', str(out), '--allow-external-out-for-test'], capture_output=True)
        self.assertEqual((cli.returncode, cli.stdout), (1, b''))
        self.assertIn(b'only to injected synthetic', cli.stderr)
        self.assertFalse(out.exists())
        self.assertEqual(self.run_cli(out, extra=('--allow-external-out-for-test',))[0], 0)
        self.assert_rejected(self.run_cli(self.image, extra=('--allow-external-out-for-test',),
                                          runner=self.fail_runner), 'not replace the input')
        self.assertEqual(sha256(self.image.read_bytes()).hexdigest(), self.digest)

    def test_ancestor_symlink_and_hardlink(self):
        source = self.root / 'keep.json'
        source.write_text('untouched')
        out = self.allowed / 'out.json'
        out.hardlink_to(source)
        self.assertEqual(self.run_cli(out)[0], 0)
        self.assertEqual(source.read_text(), 'untouched')
        self.assertNotEqual(source.stat().st_ino, out.stat().st_ino)
        elsewhere = self.root / 'moved'
        self.repo.rename(elsewhere)
        self.repo.symlink_to(elsewhere, target_is_directory=True)
        self.assert_rejected(self.run_cli(self.allowed / 'new.json', runner=self.fail_runner), 'non-symlinked')
        self.assertFalse((self.allowed / 'new.json').exists())

    def test_bad_input_runner_mismatch_and_io_errors(self):
        output = self.allowed / 'failure.json'
        def disagree(prg):
            cpu = CPU6502(Mapper19(prg), decimal=False)
            case = oracle._case(cpu, 0x8000, 'R04-fail', 'test', 'mismatch', lambda _: cpu.a, 2)
            return oracle.build_summary([case], unverified={})
        self.assert_rejected(self.run_cli(output, runner=disagree), 'comparisons failed')
        self.assertEqual(json.loads(output.read_text())['failed'], 1)
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            case = oracle.Case('R04-test', 'test', 'test', 0, 0, 0, 0x8000, 1)
            oracle.build_summary([case, case], unverified={})
        self.assert_rejected(self.run_cli(self.allowed / 'no-output.json', runner=lambda _: oracle.run_oracle(b'')),
                             '32 PRG banks')
        directory = self.allowed / 'destination'
        directory.mkdir()
        listed = set(self.allowed.iterdir())
        self.assert_rejected(self.run_cli(directory), 'file operation failed')
        self.assertEqual(listed, set(self.allowed.iterdir()))
        self.image.write_bytes(b'invalid')
        self.assert_rejected(self.run_cli(self.allowed / 'no-output.json', runner=self.fail_runner), 'invalid iNES')
        self.assertFalse((self.allowed / 'no-output.json').exists())
        self.image.unlink()
        self.assert_rejected(self.run_cli(self.allowed / 'no-output.json', runner=self.fail_runner), 'file operation failed')


if __name__ == '__main__':
    unittest.main()
