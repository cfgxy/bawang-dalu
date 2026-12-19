"""Cross-check applicable frozen M1 formula projections against the built simulator."""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass
import json
from pathlib import Path
import subprocess
import sys
from tempfile import NamedTemporaryFile

import batch2a_oracle as strategic
import batch2b_oracle as tactical
from m1_exit_audit import ORIGINAL_DECISION_REGISTRY, _json_text, _oracle_gate
from rom_extractor import ROOT, _bank
from rom_image import ImageError, RESEARCH, read_baseline

PROOF_DIR = ROOT / RESEARCH / 'm2-proof'
DIST = ROOT / 'packages/core-sim/dist/index.js'
FORMULA_IDS = (
    'strategy-01', 'strategy-02', 'strategy-05', 'strategy-09', 'strategy-13', 'strategy-16',
    'tactical-02', 'tactical-06', 'tactical-09', 'tactical-11', 'tactical-12', 'tactical-13', 'ai-01', 'ai-03',
)
MODES = ('classic', 'modernized')

# The bridge takes only numbers/arrays. CPU memory, image paths, and fingerprints
# never reach Node. Adapters translate shapes, not expected arithmetic.
NODE_BRIDGE = '''
import * as core from './packages/core-sim/dist/index.js';
const input = [];
for await (const chunk of process.stdin) input.push(chunk);
const point = ([x, y]) => ({ x, y });
const id = n => n < 0 ? null : String(n);
const evaluate = [
  ([y, m, s, n]) => { const r = core.advanceCalendar(y, m, s, n); return [r.year, r.month0, r.seat]; },
  ([m, b, l]) => { const r = core.seasonalBranch(m, !!b, !!l); return [['wait', 'advance', 'commerce', 'food', 'routine'].indexOf(r.branch), +r.latched]; },
  ([p, i, f, stock, kind, base, divisor], mode) => core.calculateCityOutput(p, i, f, stock, kind ? 'food' : 'gold', 0, mode, { base, divisor }),
  ([a]) => core.tacticTierForIntellect(a),
  ([s, g]) => core.creditCityInventory(s, g),
  ([g, f]) => core.paidDevelopmentLots(g, f),
  ([a, b], mode) => +core.isFourWayAdjacent(point(a), point(b), mode),
  ([d, a, t, al, tl, bonus, rate, roll], mode) => { const p = core.tacticChancePercent(d, a, t, al, tl, bonus, mode, rate); return [p, +(roll < p)]; },
  ([a, t, r, c], mode) => core.tacticDamage(a, t, r, c, mode),
  ([hp, r]) => core.duelStrikeDamage(hp, r),
  ([a, b]) => ['ongoing', 'challenger-win', 'challenged-win', 'tie'].indexOf(core.duelRoundResolution(a, b)),
  ([x, l, d, thresholds, a]) => { const r = core.applyExperienceGain(x, l, d, thresholds, a); return [r.experience, r.level, r.attribute, +r.leveledUp]; },
  ([rows, faction]) => +(core.aiSelectNeighborCity(rows.map(([n, owner, score]) => ({ id: id(n), factionId: id(owner), occupiedSlotScore: score })), id(faction)) ?? -1),
  ([o, e, t, r]) => { const v = core.aiShouldTriggerTacticalRetreat(o, e, t, r); return [v.chance, +v.shouldAttempt]; },
];
const rows = JSON.parse(Buffer.concat(input).toString('utf8'));
console.log(JSON.stringify(rows.map(([formula, mode, args]) => evaluate[formula](args, mode ? 'modernized' : 'classic'))));
'''


@dataclass(frozen=True)
class Sample:
    formula: str
    category: str
    args: list
    expected: int | list


def samples(prg: bytes | None = None):
    # Offline samples use synthetic coefficients. Locked runs read only the
    # relevant parameters already used by the M1 oracles, in memory.
    for seat, month, year in ((3, 3, 90), (5, 11, 90), (6, 10, 90), (6, 11, 90), (6, 12, 90), (7, 11, 90)):
        next_seat, next_year, next_month, _ = strategic.turn_cursor(seat, year, month, 1)
        yield Sample('strategy-01', 'boundary', [year, month, seat, 7], [next_year, next_month, next_seat])
    stages = {'wait': 0, 'next': 1, 'money': 2, 'food': 3, 'other': 4}
    for month in (0, 2, 3, 4, 8, 9, 10):
        for busy, latch in ((0, 0), (0, 1), (1, 0), (1, 1)):
            stage = 'wait' if busy else strategic.month_stage(month, latch)
            yield Sample('strategy-02', 'boundary', [month, busy, latch], [stages[stage], latch if busy else 1 - latch])

    bank = _bank(prg, 25) if prg is not None else None
    bands = [t + offset for t in (51, 71, 81, 91, 100) for offset in (-1, 0, 1)]
    for kind, position, scale in ((0, 0x524, 80), (1, 0x6e9, 60)):
        for selector in range(3):
            base = bank[position + selector] if bank is not None else 1 + selector
            divisor = bank[position + 3 + selector] if bank is not None else 10 + selector
            for factor in bands:
                args = [4501, 413, factor, 120, kind, base, divisor]
                yield Sample('strategy-05', 'boundary', args, strategic.production_inventory(4501, 413, factor, 120, base, divisor, scale))
            for population, index, stock in ((0, 950, 17), (2301, 185, 380), (2329, 123, 9998)):
                args = [population, index, 65, stock, kind, base, divisor]
                yield Sample('strategy-05', 'normal', args, strategic.production_inventory(population, index, 65, stock, base, divisor, scale))
    for attribute in (0, 39, 40, 41, 59, 60, 61, 74, 75, 76, 84, 85, 86, 100):
        yield Sample('strategy-09', 'boundary', [attribute], strategic.tactic_profile(attribute))
    for stock, gain in ((31, 15), (9900, 98), (9900, 99), (9900, 100), (9999, 0), (65534, 1)):
        yield Sample('strategy-13', 'boundary', [stock, gain], strategic.inventory_credit(stock, gain))
    for gold, field in ((211, 330), (19, 500), (20, 500), (21, 500), (799, 9899), (799, 9900), (799, 9901), (799, 10000), (799, 10001)):
        yield Sample('strategy-16', 'boundary', [gold, field], 100 * strategic.paid_development_limit(gold, field))

    def point(x, y):
        return [x, y - int(y >= 16)]

    for origin, target in (((2, 7), (2, 7)), ((2, 7), (1, 7)), ((2, 7), (3, 7)), ((2, 7), (2, 6)),
                           ((2, 7), (2, 8)), ((2, 7), (3, 8)), ((2, 7), (2, 9)), ((3, 14), (3, 16)), ((3, 16), (3, 14))):
        yield Sample('tactical-02', 'boundary', [point(*origin), point(*target)], int(tactical.adjacent(origin, target)))
    rates = tuple(tactical._byte(prg, 12, 0xb85a + index) for index in range(6)) if prg is not None else (28, 22, 18, 12, 9, 5)
    for d, actor, target, mode, selector in ((5, (70, 4), (50, 2), 0, 0), (6, (70, 4), (50, 2), 0, 0),
                                             (7, (70, 4), (50, 2), 0, 0), (0, (0, 0), (100, 7), 3, 0),
                                             (0, (72, 4), (10, 2), 3, 2), (1, (60, 5), (42, 0), 3, 1)):
        bonus = 10 if mode != 3 or selector == 1 else 20 if selector == 2 else 5
        threshold = tactical.tactic_threshold(actor, target, d, rates, mode, selector)
        # The distance bias is signed; decode just that input, never wrap the total score.
        coefficient = rates[d] if d < len(rates) else 0
        if coefficient >= 128:
            coefficient -= 256
        for margin in (-1, 0, 1) if threshold is not None else (0,):
            roll = tactical.first_accepted((255, 100, threshold + margin), 100)[0] if threshold is not None else 0
            yield Sample('tactical-06', 'fixed-random', [d, actor[0], target[0], actor[1], target[1], bonus, coefficient, roll], [threshold or 0, int(threshold is not None and roll < threshold)])
    for terrain, stat, roll, troops in ((3, 41, 1, 769), (2, 50, 0, 149), (2, 50, 0, 150), (2, 50, 0, 151), (4, 50, 5, 200), (2, 0, 3, 0), (5, 90, 5, 200)):
        remaining, _ = tactical.field_damage(terrain, stat, roll, troops, 0)
        yield Sample('tactical-09', 'fixed-random', [stat, troops, roll, terrain], troops - remaining)
    for hp, roll in ((80, 2), (13, 9), (14, 9), (15, 9), (0, 0), (137, 5)):
        yield Sample('tactical-11', 'fixed-random', [hp, roll], tactical.duel_strike(hp, roll, 1)[0])
    for side, hp in ((0, (1, 1)), (1, (20, 40)), (0, (0, 1)), (0, (1, 0)), (1, (0, 1)), (1, (1, 0))):
        _, empty = tactical.duel_round(side, hp, False)
        yield Sample('tactical-12', 'normal', list(hp), 0 if empty is None else 2 - empty)
    thresholds = [tactical._prg_word(prg, 15, tactical.RANK_TABLE + 2 * index) for index in range(7)] if prg is not None else [100, 200, 350, 500, 800, 1300, 2100]
    limit = thresholds[0]
    xp_cases = [(limit - 1 + offset, 0, attr, 2) for offset in (-1, 0, 1) for attr in (50, 51, 70, 71, 80, 81, 89, 90)]
    xp_cases += [(limit, 7, 40, 0), (49998, 7, 40, 0), (49998, 7, 40, 2), (49998, 7, 40, 4), (10, 0, 50, 1)]
    for xp, level, attr, damage in xp_cases:
        exp, flags, growth, advanced = tactical.experience(xp, level << 4, attr, damage, thresholds)
        yield Sample('tactical-13', 'boundary', [xp, level, damage, thresholds, attr], [exp, flags >> 4, growth, int(bool(advanced))])

    for owners, scores in (((7, 2, 2, 7), (0, 8, 4, 0)), ((2, 2, 5, 7), (4, 4, 0, 0)),
                           ((2, 7, 7, 3), (9, 0, 0, 0)), ((2, 7, 7, 3), (10, 0, 0, 0)),
                           ((2, 7, 7, 3), (11, 0, 0, 0)), ((3, 5, 4, 6), (0, 0, 0, 0))):
        _, _, _, destination = tactical.neighbor_selection(range(4), owners, scores, 2)
        rows = [[index, -1 if owner == 7 else owner, score] for index, (owner, score) in enumerate(zip(owners, scores))]
        yield Sample('ai-01', 'boundary', [rows, 2], -1 if destination == 255 else destination)
    for own, opposing in ((199, 600), (200, 601), (201, 602), (100, 499), (100, 500), (100, 501)):
        for roll in (44, 45, 46):
            attempt, _ = tactical.ai_tactical_attempt(False, [(0, own)], [(0, opposing)], 45, (255, 100, roll))
            yield Sample('ai-03', 'fixed-random', [own, opposing, 45, roll], [0 if attempt == 'not_attempted' else 45, int(attempt == 'success')])


def _core_results(rows):
    if not DIST.is_file():
        raise ValueError('built simulator missing; run pnpm build first')
    result = subprocess.run(['node', '--input-type=module', '-e', NODE_BRIDGE], cwd=ROOT,
                            input=json.dumps(rows, allow_nan=False), capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        raise ValueError('built simulator formula runner failed')
    values = json.loads(result.stdout)
    if not isinstance(values, list) or len(values) != len(rows):
        raise ValueError('built simulator returned incomplete formula results')
    return values


# These are separate M2 safety regressions, never credited as M1 parity.
SAFETY_CASES = (
    Sample('strategy-01', 'year-wrap', [255, 11, 6, 7], [256, 0, 0]),
    Sample('strategy-05', 'production-overflow', [32767, 305, 100, 0, 1, 3, 1], 9999),
    Sample('strategy-13', 'inventory-overflow', [65535, 1], 9999),
    Sample('tactical-02', 'coordinate-wrap', [[0, 0], [255, 0]], 0),
    Sample('tactical-06', 'chance-sign-flip', [0, 230, 50, 0, 0, 10, 10, 50], [95, 1]),
    Sample('tactical-11', 'duel-hp-sign-flip', [138, 5], 128),
    Sample('tactical-12', 'explicit-m2-tie', [0, 0], 3),
    Sample('tactical-13', 'experience-overflow', [65535, 7, 3, [100], 40], [49999, 7, 40, 0]),
)


def run_formula_crosscheck(prg: bytes | None = None) -> dict:
    reference = list(samples(prg))
    coverage = Counter(case.formula for case in reference)
    if len(reference) < 60 or set(coverage) != set(FORMULA_IDS):
        raise ValueError('incomplete core formula coverage')
    cases = [(mode, case) for mode in range(len(MODES)) for case in reference + list(SAFETY_CASES)]
    values = _core_results([[FORMULA_IDS.index(case.formula), mode, case.args] for mode, case in cases])
    diffs, safety_diffs = [], []
    for index, ((mode, case), actual) in enumerate(zip(cases, values), 1):
        if json.dumps(actual) == json.dumps(case.expected):
            continue
        diff = dict(formula=case.formula, sample=index, mode=MODES[mode], category=case.category)
        (safety_diffs if case in SAFETY_CASES else diffs).append(diff)
    total = len(reference) * len(MODES)
    return dict(formulas_checked=len(coverage), formula_samples={key: count * len(MODES) for key, count in coverage.items()},
                samples_total=total, passed=total - len(diffs), failed=len(diffs), diffs=diffs,
                safety_checks=dict(total=len(SAFETY_CASES) * len(MODES), failed=len(safety_diffs), diffs=safety_diffs))


def _oracle_summary(result, count, formulas, domains, *, execution=False):
    counts = {name: result[name] for name in ('total_cases', 'passed', 'failed')}
    return {**counts, 'locked_pass': counts == dict(total_cases=count, passed=count, failed=0)
            and len(result.get('cases', [])) == count and set(formulas) <= set(result.get('checked_formulas', []))
            and _oracle_gate(result, domains, execution=execution)}


def run_crosscheck(prg: bytes) -> dict:
    first = _oracle_summary(strategic.run_oracle(prg), 194, FORMULA_IDS[:6], ('INIT', 'R01', 'R02', 'R03', 'R06', 'R08'))
    second = _oracle_summary(tactical.run_oracle(prg), 211, FORMULA_IDS[6:], ('R03', 'R04', 'R05', 'R07', 'R08'), execution=True)
    original_decisions = sorted(row['decision_key'] for row in ORIGINAL_DECISION_REGISTRY.values())
    result = run_formula_crosscheck(prg) if first['locked_pass'] and second['locked_pass'] else dict(
        formulas_checked=0, formula_samples={}, samples_total=0, passed=0, failed=0, diffs=[], safety_checks=None)
    passed = (first['locked_pass'] and second['locked_pass'] and len(set(original_decisions)) == 43
              and result['formulas_checked'] == len(FORMULA_IDS) and result['samples_total'] >= 60
              and result['samples_total'] == result['passed'] and not result['failed'] and not result['diffs']
              and not result['safety_checks']['failed'])
    return {
        **result, 'oracle_batch2a': first, 'oracle_batch2b': second,
        'm2_01_passed': passed,
        'approved_exceptions': {
            'modes': list(MODES),
            'r08_anti_bug': ['calendar-and-command-wrap', 'inventory-and-development-wrap', 'obstacle-borrow',
                             'coordinate-wrap', 'chance-sign-flip', 'damage-and-experience-overflow',
                             'duel-score-wrap', 'duel-hp-sign-flip', 'supply-underflow',
                             'truncated-display', 'duplicate-settlement'],
            'original_m2_decisions': {'count': len(original_decisions), 'ids': original_decisions,
                                      'source': 'docs/specs/m1-exit-traceability-and-decisions.md'},
        },
    }


def _output_path(path: Path, image: Path, *, external: bool) -> Path:
    path = path.absolute()
    if ('..' in path.parts or any(part.is_symlink() for part in (path, *path.parents))
            or path != path.resolve() or (not external and (path == PROOF_DIR or not path.is_relative_to(PROOF_DIR)))):
        raise ValueError('output must be a non-symlinked file below the local M2 proof directory')
    if path == image.resolve() or (path.exists() and image.exists() and path.samefile(image)):
        raise ValueError('output must not replace the input image')
    return path


def _write_summary(path: Path, image: Path, text: str, *, external: bool) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path = _output_path(path, image, external=external)
    with NamedTemporaryFile(mode='w', encoding='ascii', dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(text)
            stream.close()
            temporary.replace(_output_path(path, image, external=external))
        finally:
            temporary.unlink(missing_ok=True)


def main(argv=None, *, _synthetic_runner=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    verify = parser.add_subparsers(dest='command', required=True).add_parser('verify-m2-01')
    verify.add_argument('image', type=Path)
    verify.add_argument('--expected-sha256', required=True)
    verify.add_argument('--out', type=Path, required=True)
    verify.add_argument('--allow-external-out-for-test', action='store_true')
    args = parser.parse_args(argv)
    try:
        external = args.allow_external_out_for_test
        if external and _synthetic_runner is None:
            raise ValueError('external output is available only to injected synthetic unit tests')
        path = _output_path(args.out, args.image, external=external)
        try:
            header, payload, _ = read_baseline(args.image, args.expected_sha256)
        except ImageError:
            raise ValueError('image header or expected SHA-256 verification failed') from None
        runner = run_crosscheck if _synthetic_runner is None else _synthetic_runner
        start = header.trainer_bytes
        try:
            result = runner(payload[start:start + header.prg_rom_bytes])
        except (ValueError, RuntimeError, KeyError, IndexError, TypeError, subprocess.SubprocessError) as error:
            reason = 'built simulator missing; run pnpm build first' if not DIST.is_file() and _synthetic_runner is None else 'M2-01 comparison could not execute'
            raise ValueError(reason) from error
        text = _json_text(result)
        _write_summary(path, args.image, text, external=external)
        if not result['m2_01_passed']:
            raise ValueError('M2-01 comparison failed; see local redacted summary')
        print(text, end='')
        return 0
    except (OSError, RuntimeError, KeyError, IndexError, TypeError):
        # Do not propagate paths, oracle state, subprocess output, or fingerprints.
        print('error: M2-01 execution or file operation failed', file=sys.stderr)
    except ValueError as error:
        print(f'error: {error}', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
