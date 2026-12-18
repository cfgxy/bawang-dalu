"""M1 Batch-2b: headless comparison of local PRG tactical and AI subroutines."""

import argparse
from collections import deque
from dataclasses import dataclass
from itertools import takewhile
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from nes_harness import BANK_BYTES, C, CPU6502, HarnessError, Mapper19
from rom_extractor import ROOT
from rom_image import PRG_BANKS, RESEARCH, read_baseline


QUESTIONS = ('R03', 'R04', 'R05', 'R07', 'R08')
UNVERIFIED = {
    'R03': ['experience-source-coverage-and-growth-other-fields'],
    'R04': ['complete-movement-cost-matrix', 'pathfinding-and-live-slot-collision',
            'siege-elimination-retreat-and-city-settlement'],
    'R05': ['end-to-end-validation-and-failure-charging', 'tactic-traversal-and-composite-resolution',
            'status-tick-and-expiry', 'challenge-eligibility-and-player-confirmation',
            'response-reachability-and-full-duel-flow', 'simultaneous-zero-global-tie-retreat-and-post-duel-settlement'],
    'R07': ['full-tactical-ai-round-and-action-execution', 'strategic-ai-multi-city-coordination',
            'ai-dispatch-side-effects-beyond-tested-branches', 'prng-distribution-and-replay'],
    'R08': ['other-tactical-extremes-and-duplicate-settlement-reachability'],
}
X_POS, Y_POS, SIDE, STATUS, OFFICER_ID = 0x0600, 0x0614, 0x0628, 0x0650, 0x0664
TARGET, ACTOR, TURN = 0x0509, 0x050a, 0x0504
OFFICER, CITY = 0x63c0, 0x6000
RANK_TABLE = 0xd85b


def _byte(prg, bank, addr):
    return prg[(bank % PRG_BANKS) * BANK_BYTES + (addr & (BANK_BYTES - 1))]


def _prg_word(prg, bank, addr):
    return _byte(prg, bank, addr) | _byte(prg, bank, addr + 1) << 8


def _word(mem, addr):
    return mem[addr] | mem[addr + 1] << 8


def _set_word(mem, addr, word):
    mem[addr], mem[addr + 1] = word & 255, (word >> 8) & 255


def terrain_raw(prg, selector, x, y):
    base = _prg_word(prg, 23, 0xa642 + 2 * selector)
    bank = _byte(prg, 23, 0xa822 + selector)
    tile = _byte(prg, bank, base + (y % 16) * 16 + x % 16)
    return _byte(prg, 13, 0xdb9e + tile) if tile < 128 else 0


def terrain_class(raw):
    return raw if raw < 6 else 2


def adjacent(origin, target):
    x, y = origin
    horizontal = {((x + dx) & 255, y) for dx in (-1, 1)}
    vertical = {(x, (y + (2 if y + dy == 15 else 1) * dy) & 255) for dy in (-1, 1)}
    return target in horizontal | vertical


def hostile(turn, flags):
    return bool((turn ^ flags) & 128)


def clear_empty_slots(slots):
    return [(key, 255, 255) if key == 255 else (key, x, y) for key, x, y in slots]


def tactic_gate(index, terrain, actor_terrain, target, troops, obstacle):
    if index == 0:
        return terrain in (0, 2)
    if index in (1, 2, 3):
        return terrain in (0, 4)
    if index == 4:
        return terrain == 3
    if index == 5:
        return target in (0, 10)
    if index == 8:
        return terrain != 5
    if index == 11:
        return actor_terrain == 0 and troops >= 100 and obstacle == 255
    if index == 15:
        return terrain not in (3, 5)
    raise ValueError('not a direct tactic gate selector')


def _normalized_y(y):
    return y - int(y >= 16)


def surrounding_cells(position):
    x, raw_y = position
    y = _normalized_y(raw_y)
    return tuple((a, b + int(b >= 15)) for a, b in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
                 if 0 <= a < 32 and 0 <= b < 20)


def neighbor_tactic_gate(index, terrain, actor_terrain, close, opposing_classes):
    if index == 6:
        return terrain == 5 and close
    if index == 7:
        return terrain in (0, 4) and bool(opposing_classes)
    if index == 9:
        return terrain != 5 and actor_terrain in (4, 5) and close
    if index in (10, 12):
        return terrain == 3 and 3 in opposing_classes
    if index == 13:
        return actor_terrain == 5 and close
    if index == 14:
        return terrain != 5 and any(kind != 5 for kind in opposing_classes)
    raise ValueError('not a neighboring tactic gate selector')


def tactic_threshold(actor, target, distance, by_distance, mode, selector):
    if distance >= len(by_distance):
        return None
    actor_stat, actor_level = actor
    target_stat, target_level = target
    bonus = 10 if mode != 3 or selector == 1 else 20 if selector == 2 else 5
    adjusted = (by_distance[distance] + max(0, actor_stat - target_stat)
                + 2 * max(0, actor_level - target_level) + bonus) & 255
    return min(95, max(5, adjusted if adjusted < 128 else 0))


def water_status(terrain, turn, roll, old):
    return old if terrain != 3 else 3 + roll + int(bool(turn & 128))


def obstacle_commit(slot, coord, troops, phase):
    return (slot, *coord, 5), (troops - 100) & 65535, (phase + 1) & 255


def experience(word, level_flags, attribute, damage, thresholds):
    raw = (word + damage // 2) & 65535
    level = level_flags >> 4
    advanced = 0
    if level < len(thresholds) and raw >= thresholds[level]:
        advanced = (level + 1) << 4
        level_flags = (level_flags & 15) | advanced
        attribute += 6 if attribute < 51 else 5 if attribute < 71 else 4 if attribute < 81 else 2 if attribute < 90 else 0
    return min(raw, 49999), level_flags, attribute, advanced


def field_damage(terrain, attribute, roll, target_word, accumulated):
    if terrain == 5:
        return target_word, accumulated
    delta = min(target_word & 1023, attribute * (30 + roll) // 10)
    return (target_word & 1023) - delta, (accumulated + delta) & 65535


def first_accepted(stream, limit, mask=255, *, nonzero=False):
    consumed = []
    for raw in stream:
        consumed.append(raw)
        value = raw & mask
        if value < limit and (not nonzero or value != 0):
            return value, tuple(consumed)
    raise ValueError('fixture needs an accepted random value')


def duel_response(actor_stat, bonus, other_stat, draws):
    roll, first = first_accepted(draws, 10, 15)
    score = (max(0, ((actor_stat + bonus) & 255) - other_stat) + 1 + roll) & 255
    if score < 110:
        return 0x2f, None, first
    mode, second = first_accepted(draws[len(first):], 4, 3, nonzero=True)
    return 0x2e, mode + 2, first + second


def duel_strike(hp, roll, phase):
    damage = 5 + roll
    remaining = (hp - damage) & 255
    return remaining if remaining < 128 else 0, damage, (phase + 1) & 255


def duel_round(current, hp, busy):
    if busy:
        return None, None
    empty = next((side for side in (current, current ^ 1) if hp[side] == 0), None)
    return (1, None) if empty is None else (13, empty)


def neighbor_selection(neighbors, owners, scores, faction):
    best, score, neutral = 255, 255, 255
    for city in neighbors:
        if owners[city] & 7 == 7:
            neutral = city
        elif owners[city] & 7 == faction and scores[city] < min(score, 10):
            best, score = city, scores[city]
    return score, best, neutral, best if best != 255 else neutral


def fallback_city(city, neighbors, draws):
    used = []
    for raw in draws:
        used.append(raw)
        i = raw & 7
        if i == 0:
            return city, tuple(used)
        if i <= len(neighbors):
            return neighbors[i - 1], tuple(used)
    raise ValueError('fixture needs a valid fallback destination')


def ai_supply(size, draws):
    adjustment, used = first_accepted(draws, 100)
    sign = 1 if draws[len(used)] & 128 else -1
    return size * 100 + sign * adjustment, used + (draws[len(used)],)


def ai_tactical_attempt(holding, own, opposing, threshold, draws):
    own_sum, opposing_sum = (sum(value for flags, value in side if flags < 128) for side in (own, opposing))
    if holding or own_sum >= 200 or own_sum + 400 >= opposing_sum:
        return 'not_attempted', ()
    roll, used = first_accepted(draws, 100)
    return ('success' if roll < threshold else 'legal_attempt_failed'), used


@dataclass(frozen=True)
class Case:
    id: str
    formula: str
    branch: str
    actual: object
    expected: object
    bank: int
    entry: int
    steps: int


def _new(prg, bank_a=12, bank_c=13):
    bus = Mapper19(prg, banks=(16, bank_a, bank_c))
    bus[0xe2] = bank_a  # far-call restoration selector
    bus[0xf800] = 0x40
    return CPU6502(bus, decimal=False), bus


def _case(cpu, entry, case_id, formula, branch, observe, expected, *, hooks=None, traps=()):
    window = (entry - 0x8000) // BANK_BYTES
    bank = cpu.bus.banks[window] & cpu.bus.bank_mask if window < 3 else cpu.bus.bank_mask
    result = cpu.call(entry, hooks=hooks, traps=traps)
    if not result.steps:
        raise HarnessError('empty execution at comparison boundary')
    return Case(case_id, formula, branch, observe(result), expected, bank, entry, result.steps)


class Draws:
    """Inject a stream at an RNG boundary; never make a game decision in a hook."""

    def __init__(self, address, values):
        self.address = address
        self.pending = deque(values)
        self.used = []

    def hook(self, cpu):
        if not self.pending:
            raise HarnessError('unexpected random draw')
        value = self.pending.popleft()
        bound = cpu.a if self.address == 0xe862 else None
        if bound is not None and not 0 <= value < bound:
            raise HarnessError('bounded random fixture out of range')
        self.used.append((bound, value))
        cpu.a = cpu._nz(value)
        cpu.rts()

    @property
    def hooks(self):
        return {self.address: self.hook}

    def observed(self):
        return tuple(self.used)


def _raw(values):
    return tuple((None, value) for value in values)


def _officer(bus, slot, key, fields):
    bus[OFFICER_ID + slot] = key
    addr = OFFICER + key * 12
    for offset, value in fields.items():
        bus[addr + offset] = value
    return addr


def _coord(bus, slot, coord):
    bus[X_POS + slot], bus[Y_POS + slot] = coord


# Four independent map selectors; only the pointers and class table in the
# supplied PRG determine tile values. These are synthetic quadrant assignments.
_MAPS = (1, 2, 10, 0)


def _map_setup(bus):
    _set_word(bus, 0xa8, 0x0440)
    for i, selector in enumerate(_MAPS):
        bus[0x0440 + i] = selector


def _map_value(prg, x, y):
    return terrain_raw(prg, _MAPS[int(x >= 16) + 2 * int(y >= 16)], x, y)


def _adjacency_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R04'
    for branch, origin, target in [
        ('west', (5, 7), (4, 7)), ('east', (5, 7), (6, 7)), ('north', (5, 7), (5, 6)),
        ('south', (5, 7), (5, 8)), ('same', (5, 7), (5, 7)), ('diagonal', (5, 7), (6, 8)),
        ('far', (5, 7), (7, 7)), ('down-gap', (5, 14), (5, 16)), ('up-gap', (5, 16), (5, 14)),
        ('gap-not-adjacent', (5, 14), (5, 15)), ('wrap-x', (0, 7), (255, 7)),
        ('wrap-y', (0, 0), (0, 255)),
    ]:
        if extremes and not branch.startswith('wrap-'):
            continue
        cpu, bus = _new(prg)
        cpu.y = 19
        bus[ACTOR] = 2
        _coord(bus, 2, origin)
        _coord(bus, 19, target)
        yield _case(cpu, 0xa368, f'{domain}-adjacent-{branch}', 'tactical-02', branch,
                    lambda _: cpu.x, 2 if adjacent(origin, target) else 255)


def _r04_cases(prg):
    coords = [('origin', (0, 0)), ('x-below', (15, 4)), ('x-equal', (16, 4)), ('x-above', (17, 4)),
              ('y-below', (4, 15)), ('y-equal', (4, 16)), ('y-above', (4, 17)), ('both-upper', (31, 31))]
    for raw in (4, 5, 6, 7, 8):
        coord = next(((x, y) for y in range(32) for x in range(32) if _map_value(prg, x, y) == raw), None)
        if coord is None:
            raise ValueError('missing terrain-class boundary sample')
        coords.append((f'class-{raw}', coord))
    for branch, coord in coords:
        cpu, bus = _new(prg)
        _map_setup(bus)
        bus[TARGET], bus[0x0544] = 19, 0xfd
        _coord(bus, 19, coord)
        selector = _MAPS[int(coord[0] >= 16) + 2 * int(coord[1] >= 16)]
        bank = _byte(prg, 23, 0xa822 + selector) & bus.bank_mask
        expected = terrain_class(_map_value(prg, *coord))
        yield _case(cpu, 0xa354, f'R04-terrain-{branch}', 'tactical-01', branch,
                    lambda _: (cpu.a, bus[0x0544], bus.banks[0] & bus.bank_mask, tuple(bus.banks[1:])),
                    (expected, expected, bank, (12, 13)))
    yield from _adjacency_cases(prg)
    for turn, side in [(0, 0), (0, 128), (128, 0), (128, 128), (127, 127), (127, 128), (255, 127)]:
        cpu, bus = _new(prg)
        slot = cpu.y = 5
        bus[TURN], bus[SIDE + slot], bus[OFFICER_ID + slot] = turn, side, 255
        branch = 'opposite' if hostile(turn, side) else 'same'
        yield _case(cpu, 0xdc4b, f'R04-side-{turn:02x}-{side:02x}', 'tactical-03', branch,
                    lambda _: (cpu.a, bus[SIDE + slot]), (255 if hostile(turn, side) else 0, side))
    for branch, empty in [('none', ()), ('first', (0,)), ('last', (19,)), ('mixed', (2, 10, 18)),
                          ('all', tuple(range(20)))]:
        cpu, bus = _new(prg)
        slots = [(255 if i in empty else i + 1, i, 19 - i) for i in range(20)]
        for i, (key, x, y) in enumerate(slots):
            bus[OFFICER_ID + i], bus[X_POS + i], bus[Y_POS + i] = key, x, y
            bus[SIDE + i], bus[STATUS + i] = 3, 4
        def observe(_):
            return ([(bus[OFFICER_ID + i], bus[X_POS + i], bus[Y_POS + i]) for i in range(20)],
                    [(bus[SIDE + i], bus[STATUS + i]) for i in range(20)])
        yield _case(cpu, 0xdc1e, f'R04-empty-{branch}', 'tactical-04', branch, observe,
                    (clear_empty_slots(slots), [(3, 4)] * 20))


def _terrain_locations(prg):
    locations = {}
    positions = [(x, y) for y in range(21) if y != 15 for x in range(32)]
    land_by_position = {pos: terrain_class(_map_value(prg, *pos)) for pos in positions}
    for pos, land in land_by_position.items():
        locations.setdefault(land, pos)
    return locations, land_by_position


def _r05_cases(prg):
    locations, land_by_position = _terrain_locations(prg)
    gates = [(i, land, 0, 9, 100, 255) for i in (0, 1, 2, 3, 4, 8, 15) for land in (0, 2, 3, 4, 5)]
    gates += [(5, 0, 0, slot, 100, 255) for slot in (0, 1, 9, 10, 11)]
    gates += [(11, 2, land, 9, troops, obstacle) for land, troops, obstacle in
              [(0, 99, 255), (0, 100, 255), (0, 101, 255), (2, 100, 255), (0, 100, 2), (0, 256, 255)]]
    for i, (selector, terrain, actor_terrain, target, troops, obstacle) in enumerate(gates):
        cpu, bus = _new(prg)
        _map_setup(bus)
        actor = 17
        bus[TARGET], bus[ACTOR], bus[0x0543] = target, actor, selector | 0x40
        bus[TURN] = 0x81 if i % 2 else 0x01
        bus[0x04d8 + (4 if bus[TURN] & 128 else 0)] = obstacle
        _coord(bus, target, locations[terrain])
        _coord(bus, actor, locations[actor_terrain])
        bus[0x10], bus[0x11] = locations[terrain]
        record = _officer(bus, actor, 2, {})
        _set_word(bus, record + 8, troops)
        eligible = tactic_gate(selector, terrain, actor_terrain, target, troops, obstacle)
        previous = bytes(bus.wram)
        yield _case(cpu, 0xad8d, f'R05-gate-{selector:02d}-{i:02d}', 'tactical-05',
                    'eligible' if eligible else 'illegal_command', lambda _: (bool(cpu.p & C), bytes(bus.wram)),
                    (eligible, previous))

    # Find anonymous samples from the same real map lookup; do not snapshot any tiles.
    pairs = {}
    for center, land in land_by_position.items():
        for neighbor in surrounding_cells(center):
            pairs.setdefault((land, land_by_position[neighbor]), (center, neighbor))
    water, near_water = pairs[3, 3]
    dry_water, near_dry = pairs[3, 2]
    blocked, next_to_blocked = next(pair for (land, _), pair in pairs.items() if land == 5)
    open_pos, near_open = next(pair for (land, _), pair in pairs.items() if land in (0, 4))
    gate_neighbors = [
        (6, blocked, next_to_blocked, None, False), (6, blocked, blocked, None, False),
        (6, water, near_water, None, False),
        (7, open_pos, open_pos, near_open, True), (7, open_pos, open_pos, near_open, False),
        (7, open_pos, open_pos, None, False), (7, water, water, near_water, True),
        (9, next_to_blocked, blocked, None, False), (9, blocked, blocked, None, False),
        (9, water, near_water, None, False),
        (10, water, water, near_water, True), (10, water, water, near_water, False),
        (10, dry_water, dry_water, near_dry, True), (10, water, water, None, False),
        (12, water, water, near_water, True), (12, dry_water, dry_water, near_dry, True),
        (12, next_to_blocked, next_to_blocked, blocked, True),
        (13, next_to_blocked, blocked, None, False), (13, water, blocked, None, False),
        (13, water, near_water, None, False),
        (14, next_to_blocked, next_to_blocked, blocked, True), (14, water, water, near_water, True),
        (14, water, water, near_water, False), (14, blocked, blocked, next_to_blocked, True),
    ]
    for i, (selector, target, actor, bystander, opposite) in enumerate(gate_neighbors):
        cpu, bus = _new(prg)
        _map_setup(bus)
        bus[TARGET], bus[ACTOR], bus[0x0543] = 5, 8, selector
        turn = bus[TURN] = 128 if i % 2 else 0
        for j in range(20):
            _coord(bus, j, (255, 255))
        bus[0x10], bus[0x11] = target
        _coord(bus, 5, target)
        _coord(bus, 8, actor)
        bus[SIDE + 5], bus[SIDE + 8] = turn ^ 128, turn
        if bystander is not None:
            _coord(bus, 19, bystander)
            bus[SIDE + 19] = (turn ^ 128) if opposite else turn
        around = surrounding_cells(target)
        eligible = neighbor_tactic_gate(selector, land_by_position[target], land_by_position[actor], actor in around,
                                        [land_by_position[bystander]] if opposite and bystander in around else [])
        yield _case(cpu, 0xad8d, f'R05-near-gate-{selector:02d}-{i:02d}', 'tactical-14',
                    'eligible' if eligible else 'illegal_command', lambda _: (bool(cpu.p & C), bytes(bus.wram)),
                    (eligible, bytes(bus.wram)))

    yield from _chance_cases(prg)
    yield from _water_cases(prg, locations)
    yield from _obstacle_cases(prg)
    yield from _damage_cases(prg, locations)
    yield from _duel_response_cases(prg)
    yield from _duel_strike_cases(prg)
    yield from _duel_round_cases(prg)


def _chance_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R05'
    chances = [(5, (70, 4), (50, 2), 0, 0, -1), (5, (70, 4), (50, 2), 0, 0, 0),
               (5, (70, 4), (50, 2), 0, 0, 1), (6, (70, 4), (50, 2), 0, 0, 0),
               (7, (70, 4), (50, 2), 0, 0, 0), (0, (0, 0), (100, 7), 3, 0, 0),
               (0, (72, 4), (10, 2), 3, 2, -1), (1, (60, 5), (42, 0), 3, 1, 0),
               (0, (230, 0), (50, 0), 0, 0, 1)]
    rates = tuple(_byte(prg, 12, 0xb85a + i) for i in range(6))
    for i, (distance, act, tgt, mode, selector, margin) in enumerate(chances):
        if extremes and act[0] - tgt[0] < 128:
            continue
        cpu, bus = _new(prg)
        bus[TARGET], bus[ACTOR], bus[0x050f], bus[0x6f02] = 1, 16, mode, selector
        _coord(bus, 1, (3, 14))
        _coord(bus, 16, (3 + distance, 16 if i < 5 else 14))
        norm_distance = max(distance, 1) if i < 5 else distance
        _officer(bus, 16, 5, {2: act[0], 11: act[1] << 4})
        _officer(bus, 1, 6, {2: tgt[0], 11: tgt[1] << 4})
        threshold = tactic_threshold(act, tgt, norm_distance, rates, mode, selector)
        draws = () if threshold is None else (255, 100, threshold + margin)
        rng = Draws(0xe87a, draws)
        success = bool(draws and draws[-1] < threshold)
        branch = 'no_attempt' if threshold is None else 'success' if success else 'legal_attempt_failed'
        expected = (success, _raw(draws), 0 if threshold is None else threshold, bytes(bus.wram))
        yield _case(cpu, 0xb7be, f'{domain}-chance-{i:02d}', 'tactical-06', branch,
                    lambda _: (bool(cpu.p & C), rng.observed(), bus[0] if rng.used else 0, bytes(bus.wram)),
                    expected, hooks=rng.hooks)


def _water_cases(prg, locations):
    for i, (terrain, turn, roll) in enumerate([(3, 0, 0), (3, 0, 1), (3, 128, 0), (3, 255, 1),
                                               (2, 0, 0), (4, 128, 1), (5, 0, 0)]):
        cpu, bus = _new(prg)
        _map_setup(bus)
        cpu.y = 3
        _coord(bus, 3, locations[terrain])
        bus[0x12], bus[TURN], bus[STATUS + 16] = 16, turn, 0xab
        rng = Draws(0xe862, (roll,) if terrain == 3 else ())
        yield _case(cpu, 0xb400, f'R05-water-{i:02d}', 'tactical-07', 'applied' if terrain == 3 else 'skipped',
                    lambda _: (bus[STATUS + 16], bus[STATUS + 3], rng.observed()),
                    (water_status(terrain, turn, roll, 0xab), 0, ((2, roll),) if terrain == 3 else ()),
                    hooks=rng.hooks)


def _obstacle_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R05'
    for i, (troops, turn, phase) in enumerate([(200, 0, 1), (99, 128, 1), (100, 127, 1),
                                               (101, 255, 1), (0, 0, 255), (512, 128, 2)]):
        if extremes and troops >= 100:
            continue
        cpu, bus = _new(prg)
        bus[ACTOR], bus[TURN], bus[0x0501] = 18, turn, phase
        coord = (32, 15) if i == 4 else (5, 16)
        _coord(bus, 18, coord)
        record = _officer(bus, 18, 9, {})
        _set_word(bus, record + 8, troops)
        for address in range(0x04d8, 0x04e0):
            bus[address] = 0xff
        marker, remaining, next_phase = obstacle_commit(18, coord, troops, phase)
        blocks = ((255,) * 4, marker) if turn & 128 else (marker, (255,) * 4)
        yield _case(cpu, 0xb42a, f'{domain}-obstacle-{i:02d}', 'tactical-08',
                    'bypassed_precheck' if troops < 100 else 'commit',
                    lambda _: ((tuple(bus[j] for j in range(0x04d8, 0x04dc)),
                                tuple(bus[j] for j in range(0x04dc, 0x04e0))),
                               _word(bus, record + 8), bus[0x0501]), (blocks, remaining, next_phase))


def _damage_cases(prg, locations, *, extremes=False):
    domain = 'R08' if extremes else 'R05'
    thresholds = tuple(_prg_word(prg, 15, RANK_TABLE + 2 * i) for i in range(7))
    for i, (terrain, stat, roll, troops, prior) in enumerate([
        (3, 41, 1, 0x301, 2), (2, 50, 0, 149, 0), (2, 50, 0, 150, 0), (2, 50, 0, 151, 0),
        (4, 50, 5, 0xac05, 65534), (2, 0, 3, 0x8000, 0), (5, 90, 5, 200, 4), (4, 255, 5, 0x03ff, 99),
    ]):
        if extremes and prior != 65534:
            continue
        cpu, bus = _new(prg)
        _map_setup(bus)
        cpu.y = 4
        _coord(bus, 4, locations[terrain])
        bus[TARGET], bus[ACTOR], bus[0x12] = 8, 18, 4
        src = _officer(bus, 18, 2, {1: 40, 2: stat, 6: 9, 11: 0x79})
        dest = _officer(bus, 4, 3, {})
        _set_word(bus, dest + 8, troops)
        _set_word(bus, 0x042c, prior)
        bus[0x042e] = 0x9d
        rng = Draws(0xe862, () if terrain == 5 else (roll,))
        remaining, damage = field_damage(terrain, stat, roll, troops, prior)
        xp, flags, attribute, _ = experience(9, 0x79, 40, damage if terrain != 5 else 0, thresholds)
        yield _case(cpu, 0xb53a, f'{domain}-damage-{i:02d}', 'tactical-09', 'skipped' if terrain == 5 else 'settled',
                    lambda _: (_word(bus, dest + 8), _word(bus, 0x042c), bus[0x042e], bus[TARGET],
                               _word(bus, src + 6), bus[src + 11], bus[src + 1], rng.observed()),
                    (remaining, damage, 0x9d if terrain == 5 else 0, 8, xp, flags, attribute,
                     () if terrain == 5 else ((6, roll),)), hooks=rng.hooks)


def _experience_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R03'
    thresholds = tuple(_prg_word(prg, 15, RANK_TABLE + 2 * i) for i in range(7))
    limit = thresholds[0]
    for i, (word, flags, attr, damage) in enumerate([
        (limit - 2, 5, 50, 2), (limit - 1, 5, 51, 2), (limit, 5, 71, 2),
        (limit, 5, 81, 0), (limit, 5, 90, 0), (limit, 0x7a, 40, 0),
        (49998, 0x7a, 40, 0), (49998, 0x7a, 40, 2), (49998, 0x7a, 40, 4),
        (65535, 0x7a, 40, 3), (10, 0, 50, 1),
    ]):
        if extremes and word < 49998:
            continue
        cpu, bus = _new(prg, 14, 15)
        record = _officer(bus, 19, 4, {1: attr, 11: flags})
        _set_word(bus, record + 6, word)
        bus[0x0a] = 4
        _set_word(bus, 0x0b, damage)
        expected = experience(word, flags, attr, damage, thresholds)
        def observe(_):
            state = (_word(bus, record + 6), bus[record + 11], bus[record + 1], bus[0x0f])
            return (*state, _word(bus, 0x0d)) if extremes else state
        comparison = (*expected, (word + damage // 2) & 65535) if extremes else expected
        yield _case(cpu, 0xd7fb, f'{domain}-experience-{i:02d}', 'tactical-13',
                    'advance' if expected[-1] else 'no_advance', observe, comparison)


def _duel_response_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R05'
    for i, (stat, bonus, other, draws) in enumerate([
        (60, 20, 50, (5,)), (100, 8, 0, (0,)), (100, 9, 0, (0, 0, 1)),
        (100, 10, 0, (0, 4, 3)), (100, 1, 0, (0xff, 10, 8, 2)),
        (0, 0, 100, (9,)), (250, 10, 0, (9,)), (255, 0, 0, (0,)),
    ]):
        if extremes and stat + bonus < 256:
            continue
        cpu, bus = _new(prg, 23, 24)
        current = bus[0x04aa] = i % 2
        bus[0x04ad + current], bus[0x04ad + (current ^ 1)] = 2, 4
        _officer(bus, 0, 2, {2: stat, 4: bonus})
        _officer(bus, 1, 4, {2: other})
        bus[0x04b5 + (current ^ 1)], bus[0x04c3 + (current ^ 1)] = 0x42, 0x43
        rng = Draws(0xe87a, draws)
        response, mode, used = duel_response(stat, bonus, other, draws)
        expected = (response, 0x80, 0x42 if mode is None else mode, 0x43 if mode is None else 2,
                    (9, 0, 0x2d, 0), _raw(used), bytes(bus.wram))
        yield _case(cpu, 0xc08a, f'{domain}-duel-response-{i:02d}', 'tactical-10',
                    'response_default' if mode is None else 'response_alternate',
                    lambda _: (bus[0x04be], bus[0x04b5 + current], bus[0x04b5 + (current ^ 1)],
                               bus[0x04c3 + (current ^ 1)], tuple(bus[j] for j in (0x04a8, 0x04a9, 0x04bd, 0x04bf)),
                               rng.observed(), bytes(bus.wram)), expected, hooks=rng.hooks)

def _duel_strike_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R05'
    for i, (hp, roll, phase) in enumerate([(80, 2, 1), (13, 9, 1), (14, 9, 1), (15, 9, 1),
                                           (0, 0, 255), (137, 5, 1), (138, 5, 1), (139, 5, 1)]):
        if extremes and abs(hp - (5 + roll) - 128) > 1:
            continue
        cpu, bus = _new(prg, 24, 23)
        current = bus[0x04aa] = i % 2
        bus[0x04ad + current], bus[0x04ad + (current ^ 1)], bus[0x04a9] = 4, 6, phase
        actor = _officer(bus, 0, 4, {0: 70})
        defender = _officer(bus, 1, 6, {0: hp})
        bus[0x04b1 + (current ^ 1)] = 40
        bus[0x0430], bus[0x0431] = 0xfe, 0xff
        rng = Draws(0xe862, (roll,))
        remaining, damage, next_phase = duel_strike(hp, roll, phase)
        yield _case(cpu, 0xdb5b, f'{domain}-duel-strike-{i:02d}', 'tactical-11', 'zero' if remaining == 0 else 'damaged',
                    lambda _: (bus[defender], bus[actor], bus[0x04b1 + (current ^ 1)], bus[0x042f],
                               bus[0x042c], bus[0x0430], bus[0x0431], bus[0x04a9], rng.observed()),
                    (remaining, 70, 40, damage, 6, 0, 0, next_phase, ((10, roll),)), hooks=rng.hooks)


def _duel_round_cases(prg):
    for i, (current, hp, busy) in enumerate([(0, (1, 1), False), (1, (20, 40), False),
                                              (0, (0, 1), False), (0, (1, 0), False),
                                              (1, (0, 0), False), (0, (0, 0), False), (1, (0, 0), True)]):
        cpu, bus = _new(prg, 24, 23)
        bus[0x04aa], bus[0x04b1], bus[0x04b2] = current, *hp
        bus[0x007e] = 0x05 if busy else 0x01
        bus[0x04a8], bus[0x04a9], bus[0x042c], bus[0x0515], bus[0x0517] = 6, 7, 255, 8, 9
        bus[0x04ad], bus[0x04ae] = 2, 4
        phase, empty = duel_round(current, hp, busy)
        if phase is None:
            expected = (6, 7, current, 255, 8, 9)
        elif empty is None:
            expected = (phase, 0, current, 255, 8, 9)
        else:
            expected = (phase, 0, empty, (2, 4)[empty], 0 if empty else 2, 2 if empty else 0)
        yield _case(cpu, 0xd9c8, f'R05-duel-round-{i:02d}', 'tactical-12',
                    'busy' if busy else 'continue' if empty is None else 'local_defeat',
                    lambda _: tuple(bus[j] for j in (0x04a8, 0x04a9, 0x04aa, 0x042c, 0x0515, 0x0517)), expected)


def _neighbor_row(prg):
    for city in range(32):
        row = tuple(takewhile(lambda value: value < 128,
                              (_byte(prg, 16, 0x9d72 + city * 8 + j) for j in range(8))))
        if 4 <= len(row) <= 6 and all(value < 30 for value in row) and len(set(row)) == len(row):
            return city, row
    raise ValueError('no suitable anonymous neighbor row')


def _city_record(city):
    return CITY + city * 32


def _r07_cases(prg):
    origin, neighbors = _neighbor_row(prg)
    scenarios = [
        ('strict-better', (7, 2, 2, 7), (0, 8, 4, 0), ()), ('score-tie', (2, 2, 5, 7), (4, 4, 0, 0), ()),
        ('below-full', (2, 7, 7, 3), (9, 0, 0, 0), ()), ('equal-full', (2, 7, 7, 3), (10, 0, 0, 0), ()),
        ('above-scanned-range', (2, 7, 7, 3), (11, 0, 0, 0), ()), ('zero', (2, 7, 7, 3), (0, 0, 0, 0), ()),
        ('stay', (3, 3, 3, 3), (0, 0, 0, 0), (0,)), ('redirect', (3, 3, 3, 3), (0, 0, 0, 0), (0xa2,)),
        ('reject-redirect', (2, 3, 3, 3), (10, 0, 0, 0), (len(neighbors) + 1, 1)),
    ]
    for name, factions, roster_sizes, draws in scenarios:
        cpu, bus = _new(prg, 10, 11)
        officer = _officer(bus, 0, 31, {5: 0xcb, 11: 0x6b})
        for i, city in enumerate(neighbors):
            size = roster_sizes[i] if i < 4 else 0
            base = _city_record(city)
            bus[base] = 0x98 | (factions[i] if i < 4 else 4)
            for j in range(12):
                bus[base + 17 + j] = 3 if j < size else 255
        bus[0x38], bus[0x40], bus[0x41], bus[0x42] = origin, 2, 31, 1
        owners = {city: bus[_city_record(city)] for city in neighbors}
        sizes = {city: min(roster_sizes[i], 10) if i < 4 else 0 for i, city in enumerate(neighbors)}
        score, best, neutral, destination = neighbor_selection(neighbors, owners, sizes, 2)
        if destination == 255:
            backup, used = fallback_city(origin, neighbors, draws)
            bus_expected = bytearray(bus.wram)
            bus_expected[officer + 5 - CITY], bus_expected[officer + 11 - CITY] = backup, 0x68
        else:
            used = ()
            base = _city_record(destination) - CITY
            bus_expected = bytearray(bus.wram)
            bus_expected[base] = (owners[destination] & 0xf8) | 2
            bus_expected[base + 17 + sizes[destination]] = 31
        rng = Draws(0xe89a, draws)
        yield _case(cpu, 0xaba3, f'R07-neighbor-{name}', 'ai-01', name,
                    lambda _: (bus[0x2b], bus[0x2c], bus[0x2d], bus.banks[0] & bus.bank_mask,
                               rng.observed(), bytes(bus.wram)),
                    (score, best, neutral, 16, _raw(used), bytes(bus_expected)), hooks=rng.hooks)

    yield from _supply_cases(prg)

    threshold = _byte(prg, 15, 0xd327)
    for i, (side, holding, own, other, draws) in enumerate([
        (0, False, 199, 600, (255, 100, threshold - 1)), (1, False, 199, 600, (threshold,)),
        (0, False, 199, 600, (threshold + 1,)), (0, False, 200, 601, ()), (1, False, 201, 602, ()),
        (0, False, 199, 598, ()), (1, False, 199, 599, ()), (0, True, 199, 600, ()),
        (1, False, 0, 401, (0,)), (0, False, 15, 416, (99,)),
    ]):
        cpu, bus = _new(prg, 14, 15)
        y = cpu.y = 11 * side
        bus[0x0550 + 4 * side] = 1 if holding else 0
        entries = []
        for s in range(2):
            total = own if s == side else other
            included = [(1, min(220, max(0, total - 220 * j))) for j in range(3)]
            entries.append(included + [(128, 255)] * 7)
            for j, (flags, value) in enumerate(entries[-1]):
                bus[0x0581 + 11 * s + j], bus[0x05ad + 11 * s + j] = flags, value
        rng = Draws(0xe87a, draws)
        branch, used = ai_tactical_attempt(holding, entries[side], entries[side ^ 1], threshold, draws)
        # On selection the real caller discards two stack frames. Stop just
        # before the unwind; this card is the decision, not action writeback.
        yield _case(cpu, 0xd2d4, f'R07-tactical-{i:02d}', 'ai-03', branch,
                    lambda result: (result.reason, bus[0x0545], rng.observed(), bytes(bus.wram)),
                    ('trap' if branch == 'success' else 'rts', y, _raw(used), bytes(bus.wram)),
                    hooks=rng.hooks, traps=(0xd300,))


def _supply_cases(prg, *, extremes=False):
    domain = 'R08' if extremes else 'R07'
    for i, (size, draws) in enumerate([(4, (99, 127)), (4, (100, 99, 128)), (4, (101, 99, 129)),
                                       (10, (0, 255)), (0, (3, 0)), (255, (255, 18, 0x80))]):
        if extremes and size != 0:
            continue
        cpu, bus = _new(prg, 10, 11)
        bus[0x37] = size
        rng = Draws(0xe88a, draws)
        value, used = ai_supply(size, draws)
        yield _case(cpu, 0xa760, f'{domain}-supply-{i:02d}', 'ai-02', 'subtract' if used[-1] < 128 else 'add',
                    lambda _: (_word(bus, 0x3d), rng.observed(), bytes(bus.wram)),
                    (value & 65535, _raw(used), bytes(bus.wram)), hooks=rng.hooks)


def _r08_cases(prg):
    # Re-execute focused fixtures on fresh CPUs; do not duplicate verdict rows.
    yield from _adjacency_cases(prg, extremes=True)
    yield from _chance_cases(prg, extremes=True)
    yield from _obstacle_cases(prg, extremes=True)
    locations, _ = _terrain_locations(prg)
    yield from _damage_cases(prg, locations, extremes=True)
    yield from _experience_cases(prg, extremes=True)
    yield from _duel_response_cases(prg, extremes=True)
    yield from _duel_strike_cases(prg, extremes=True)
    yield from _supply_cases(prg, extremes=True)


def build_summary(cases, *, unverified):
    coverage = {r: dict(total_cases=0, passed=0, failed=0) for r in QUESTIONS}
    rows, ids, formulas = [], set(), set()
    for case in cases:
        if case.id in ids or case.steps <= 0:
            raise ValueError('duplicate ID or missing execution evidence')
        ids.add(case.id)
        formulas.add(case.formula)
        count = coverage[case.id.split('-')[0]]
        passed = case.actual == case.expected
        count['total_cases'] += 1
        count['passed' if passed else 'failed'] += 1
        rows.append(dict(id=case.id, formula=case.formula, branch=case.branch, passed=passed,
                         execution=dict(core='CPU6502', bank=case.bank, entry=f'{case.entry:04X}', steps=case.steps)))
    if not rows:
        raise ValueError('empty case set')
    return dict(total_cases=len(rows), passed=sum(row['passed'] for row in rows),
                failed=sum(not row['passed'] for row in rows), coverage=coverage,
                checked_formulas=sorted(formulas), unverified=unverified, cases=rows)


def run_oracle(prg):
    if len(prg) != PRG_BANKS * BANK_BYTES:
        raise ValueError('expected 32 PRG banks')

    def cases():
        yield from _experience_cases(prg)
        yield from _r04_cases(prg)
        yield from _r05_cases(prg)
        yield from _r07_cases(prg)
        yield from _r08_cases(prg)

    result = build_summary(cases(), unverified=UNVERIFIED)
    if any(not row['total_cases'] for row in result['coverage'].values()):
        raise ValueError('missing required execution coverage')
    return result


def _output_path(path, *, external):
    if external:
        return path
    allowed = ROOT / RESEARCH / 'm1-batch2b-proof'
    path = path.absolute()
    if (path == allowed or not path.is_relative_to(allowed) or '..' in path.parts
            or any(part.is_symlink() for part in (path, *path.parents)) or path != path.resolve()):
        raise ValueError('output must be a non-symlinked file below the local Batch-2b research directory')
    return path


def _write_summary(path, text, *, external):
    path = _output_path(path, external=external)
    path.parent.mkdir(parents=True, exist_ok=True)
    _output_path(path, external=external)
    # Do not open the destination inode; it might be hard-linked elsewhere.
    with NamedTemporaryFile(mode='w', encoding='ascii', dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(text)
            stream.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def main(argv=None, *, _synthetic_runner=None):
    parser = argparse.ArgumentParser(description=__doc__)
    command = parser.add_subparsers(dest='command', required=True).add_parser('run-oracle')
    command.add_argument('image', type=Path)
    command.add_argument('--expected-sha256', required=True)
    command.add_argument('--out', type=Path, required=True)
    command.add_argument('--allow-external-out-for-test', action='store_true')
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:
        return 1 if exc.code else 0
    try:
        external = args.allow_external_out_for_test
        if external and _synthetic_runner is None:
            raise ValueError('external output is available only to injected synthetic unit tests')
        path = _output_path(args.out, external=external)
        if path.resolve() == args.image.resolve():
            raise ValueError('output must not replace the input image')
        header, payload, _ = read_baseline(args.image, args.expected_sha256)
        start = header.trainer_bytes
        runner = run_oracle if _synthetic_runner is None else _synthetic_runner
        result = runner(payload[start:start + header.prg_rom_bytes])
        failed = result['failed']
        text = json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2) + '\n'
        _write_summary(path, text, external=external)
    except OSError as exc:
        print(f'error: file operation failed: {exc.strerror}', file=sys.stderr)
        return 1
    except (ValueError, RuntimeError, KeyError, IndexError) as exc:
        print(f'error: {exc}', file=sys.stderr)
        return 1
    if failed:
        print('error: tactical comparisons failed; see local summary', file=sys.stderr)
        return 1
    print(text, end='')
    return 0


if __name__ == '__main__':
    sys.exit(main())
