"""M1 Batch-2a: compare local PRG execution with redacted strategic formulas."""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from nes_harness import C, CPU6502, HarnessError, Mapper19, Z
from rom_extractor import ROOT, _bank, _copy_layout, _decode_cities, _decode_officer_table, _load_store, extract_batch1
from rom_image import RESEARCH, read_baseline


QUESTIONS = ('R01', 'R02', 'R03', 'R06', 'R08')
UNVERIFIED = {
    'R01': ['illegal-command-end-to-end', 'legal-attempt-failure-charging',
            'other-cancellations-and-quota-special-overrides', 'all-command-dispatch-and-monthly-event-order'],
    'R02': ['garrison-consumption-and-starvation', 'capture-month-income-order', 'in-transit-loss',
            'all-development-trade-eligibility-and-settlement'],
    'R03': ['experience-award-and-level-thresholds', 'growth-and-ability-caps',
            'wide-field-semantic-identity-equipment-and-modifiers', 'officer-specific-tactic-exceptions'],
    'R06': ['recruit-identity-exceptions-other-entrypoints-and-full-roster-edge', 'prisoner-disposition',
            'alliance-encoding-expiry-effects', 'last-city-and-succession-order', 'victory-defeat-tie-break'],
    'R08': ['other-extremes-and-ui-paths', 'duplicate-reward-reachability-and-replay-idempotency'],
}
CITY, OFFICER, FACTION = 0x6000, 0x63c0, 0x6f07


def turn_cursor(seat, year, month, latch):
    seat, next_month = (seat + 1) & 255, (month + 1) & 255
    if seat < 7:
        return seat, year, month, latch
    return 0, (year + int(next_month >= 12)) & 255, 0 if next_month >= 12 else next_month, 0


def month_stage(month, handled):
    # Abstract stage keys, not UI text. The initial branch tests the latch.
    return 'next' if handled else 'money' if month == 3 else 'food' if month == 9 else 'other'


def allowance(owners, faction, by_city_count):
    return by_city_count[sum(owner & 15 == faction for owner in owners)]


def consume_at_completion(remaining, skip_debit):
    return (remaining - int(not skip_debit)) & 255


def production_inventory(population, index, factor, stock, base, divisor, scale):
    rate = (index & 1023) // divisor + base
    modifier = 50 + 10 * sum((factor & 127) >= threshold for threshold in (51, 71, 81, 91, 100))
    intermediate = ((population & 32767) * rate // scale) * modifier
    amount = (intermediate & 0xffffff) // 100  # divider reads a 24-bit dividend
    return inventory_credit(stock, amount)


def inventory_credit(stock, gain):
    return min(9999, (stock + gain) & 65535)


def stock_credit(stock, gain):
    return min(99, (stock + gain) & 255)


def develop_factor(factor, proposed):
    total = (factor + proposed) & 255
    return min(100, total), proposed if total < 100 else (proposed - (total - 100)) & 255


def trade_sale(stock, sold, money, proceeds):
    return (stock - sold) & 255, inventory_credit(money, proceeds)


def paid_development_limit(money, city_field):
    return max(0, min(10000 - city_field, money // 20 * 100)) // 100


def paid_development(money, city_field, lots):
    return money - lots * 20, city_field + lots * 100


def wide_field_top_up(word, balance):
    # Valid balance range is 0..10,000; the slot gate reads all 16 bits.
    if word >= 1000:
        return word, balance
    returned = min(word % 100, 10000 - balance)
    available = balance + returned
    delta = min(100, available)
    return word - returned + delta, available - delta


def ruler_slot_exit(control, phase, scratch):
    unselected = control & 3 == 3
    return (phase + 1 + int(unselected)) & 255, 0 if unselected else scratch


def tactic_profile(attribute):
    return sum(attribute >= threshold for threshold in (40, 60, 75, 85))


def wide_field_settlement(available, count, entries):
    included = [word & 1023 for side, present, word in entries if not side and present]
    return max(0, available - sum(included)), max(0, count - len(included))


def tick_packed_counter(value):
    return max(0, (value >> 4) - 1) * 16 + max(0, (value & 15) - 1)


def recruitment(owner_matches, city_roll, free_slot, year, eligible_year, state, candidate_roll):
    """One eligible entry in the ordinary (non-exception) recruitment branch.

    Roll parameters are streams of bytes; reject 100..255 without mapping them.
    The city gate is after owner check, before checking available space.
    """
    if not owner_matches or next(n for n in city_roll if n < 100) >= 10 or not free_slot:
        return False
    return year >= eligible_year and state & 3 == 1 and next(n for n in candidate_roll if n < 100) < 10


def quota_display_digits(value):
    return value % 100 // 10, value % 10


def _word(bus, address):
    return bus[address] | bus[address + 1] << 8


def _set_word(bus, address, value):
    bus[address], bus[address + 1] = value & 255, value >> 8


def _new(prg, bank_a=25, bank_c=26):
    bus = Mapper19(prg, banks=(17, bank_a, bank_c))
    bus[0xf800] = 0x40
    return CPU6502(bus, decimal=False), bus


def _slice(cpu, entry, stop, **options):
    result = cpu.call(entry, traps=(stop,), **options)
    if result.reason != 'trap':
        raise HarnessError('subroutine returned before the comparison boundary')


@dataclass(frozen=True)
class Case:
    id: str
    formula: str
    branch: str
    actual: object
    expected: object


def _sanity(prg, manifest, tables):
    cpu, bus = _new(prg, 29, 30)
    # Power-on WRAM is not assumed outside the explicitly initialized fields.
    cpu.call(0xddcd)
    bus[0xf000] = 9
    cpu.call(0xd97a)
    city_end = tables['city_end'] - tables['city_start']
    officer_end = tables['officer_end']
    city_prg = _bank(prg, 16)[tables['city_start']:tables['city_end']]
    officer_prg = _bank(prg, 17)[:officer_end]
    city_wram = bytes(bus.wram[:city_end])
    officer_wram = bytes(bus.wram[OFFICER - CITY:OFFICER - CITY + officer_end])
    scenario, = manifest['scenarios']
    yield Case('INIT-01', 'init-city', 'initial', city_wram, city_prg)
    yield Case('INIT-02', 'init-officer', 'initial', officer_wram, officer_prg)
    yield Case('INIT-03', 'init-calendar', 'initial', (bus[0x6f00] + 100, bus[0x6f01] + 1),
               (scenario['year'], scenario['month']))
    expected = bytearray()
    for i, faction in enumerate(manifest['factions']):
        address = FACTION + 8 * i
        fields = [_load_store(_bank(prg, 9), 0x197a + 20 * i + 5 * j, address + j) for j in range(4)]
        if 'unselected' != faction['initial_control'] or fields[3] != 3:
            raise ValueError('static faction projection disagrees with initializer layout')
        # Compare all eight bytes, including untouched zero-fill. Read the
        # unpublished stored fields independently from the traced PRG operands.
        expected.extend((int(faction['ruler'].split('-')[1]) - 1, *fields[1:], 0, 0, 0, 0))
    start = FACTION - CITY
    yield Case('INIT-04', 'init-faction', 'initial', bytes(bus.wram[start:start + len(expected)]), bytes(expected))
    # Independently check that read-back gives the same public city/officer projection.
    officers = _decode_officer_table(officer_wram, tables['officer_count'])
    cities = _decode_cities(city_wram, 0, len(manifest['cities']), officers, manifest['factions'])
    yield Case('INIT-05', 'init-projection', 'initial', (cities, [o['base_attributes'] for o in officers]),
               (manifest['cities'], [o['base_attributes'] for o in manifest['officers']]))
    # Also check the portion of the copy outside the officer-record range.
    _, size = _copy_layout(_bank(prg, 30), 0x1e12, 0x31, OFFICER)
    yield Case('INIT-06', 'init-copy-tail', 'initial', bytes(bus.wram[0x3c0 + officer_end:0x3c0 + size]),
               _bank(prg, 17)[officer_end:size])


def _calendar_cases(prg):
    for suffix, seat, month, year in [('normal', 6, 3, 90), ('seat-below', 5, 3, 90),
                                       ('seat-above', 7, 3, 90), ('month-below', 6, 10, 90),
                                       ('month-equal', 6, 11, 90), ('month-above', 6, 12, 90),
                                       ('year-wrap', 6, 11, 255), ('seat-wrap', 255, 11, 90)]:
        cpu, bus = _new(prg)
        bus[0x6f04], bus[0x6f01], bus[0x6f00], bus[0x6f06] = seat, month, year, 1
        bus[FACTION + 4] = 0x21
        calls = []
        def observe(core):
            calls.append((bus[0x6f00], bus[0x6f01]))
        _slice(cpu, 0xa041, 0xa06b, hooks={0xa209: observe})
        cursor = turn_cursor(seat, year, month, 1)
        yield Case(f'R01-calendar-{suffix}', 'strategy-01', suffix,
                   (tuple(bus[a] for a in (0x6f04, 0x6f00, 0x6f01, 0x6f06)), calls, bus[FACTION + 4]),
                   (cursor, [cursor[1:3]] if (seat + 1) & 255 >= 7 else [],
                    0x10 if (seat + 1) & 255 >= 7 else 0x21))
    for month, handled, pending in [(2, 0, False), (3, 0, False), (4, 0, False), (8, 0, False),
                                    (9, 0, False), (10, 0, False), (3, 1, False), (9, 0, True)]:
        cpu, bus = _new(prg)
        bus[0x6f01], bus[0x6f06], bus[0x400], bus[0x401], bus[0x402] = month, handled, 15, 1, 42
        bus[0x300], bus[0x304] = (0 if pending else 255), 255
        cpu.call(0xa2bc)
        stages = {1: 'wait', 2: 'next', 6: 'money', 7: 'food', 15: 'other'}
        stage = 'wait' if pending else month_stage(month, handled)
        new_stage = stage in ('money', 'food', 'other')
        yield Case(f'R01-stage-{month}-{handled}-{int(pending)}', 'strategy-02', stage,
                   (stages.get(bus[0x401]), bus[0x6f06], bus[0x402]),
                   (stage, handled + int(new_stage), 0 if new_stage else 42))
    quota = _bank(prg, 25)[0xe4:0xe4 + 31]
    for faction, count in [(0, 0), (1, 1), (2, 3), (3, 4), (4, 14), (5, 30)]:
        cpu, bus = _new(prg)
        bus[0x6f03], bus[0x6f05] = faction, 217
        owners = [0x80 | faction] * count + [(faction + 1) % 7] * (30 - count)
        for i, owner in enumerate(owners):
            bus[CITY + i * 32] = owner
        snapshot = bytearray(bus.wram)
        snapshot[0x6f05 - CITY] = allowance(owners, faction, quota)
        _slice(cpu, 0xa0a5, 0xa0b6)
        yield Case(f'R01-quota-{count}', 'strategy-03', 'city-count', bus.wram, snapshot)
    for remaining, skip in [(5, False), (1, False), (0, False), (5, True), (0, True)]:
        cpu, bus = _new(prg, 27, 28)
        bus[0x6f05], bus[0x046c] = remaining, 1
        if skip:
            cpu.p &= ~Z
        else:
            cpu.p |= Z
        cpu.call(0xd634)
        yield Case(f'R01-debit-{remaining}-{int(skip)}', 'strategy-04', 'completion-gate',
                   (bus[0x6f05], bus[0x046c]), (consume_at_completion(remaining, skip), 0))
    for ready, buttons in [(True, 2), (True, 0), (True, 1), (False, 2), (True, 3)]:
        cpu, bus = _new(prg, 27, 28)
        bus[0x0081], bus[0x0401], bus[0x6f05], bus[0x0402] = buttons, 9, 1, 0
        snapshot = bytes(bus.wram)
        def input_ready(core):
            core.p = core.p | C if ready else core.p & ~C
            core.rts()
        result = cpu.call(0xb278, hooks={0xddad: input_ready, 0xd543: lambda core: core.rts()}, traps=(0xb294,))
        branch = 'confirm' if ready and buttons & 1 else 'cancelled' if ready and buttons & 2 else 'no-input'
        yield Case(f'R01-input-{int(ready)}-{buttons}', 'strategy-15', branch,
                   (result.reason, bus[0x0401], bus.wram),
                   ('trap' if branch == 'confirm' else 'rts', 0 if branch == 'cancelled' else 9, snapshot))


def _economy_cases(prg):
    # Runtime coefficient selection is separate from the arithmetic model. No
    # production or faction lookup table is shipped with this verifier.
    for food, entry, base_pos, scale in [(False, 0xa429, 0x524, 80), (True, 0xa5ee, 0x6e9, 60)]:
        resource, amount_offset, index_offset = ('food', 4, 8) if food else ('money', 2, 14)
        params = [(2301, 185, 65, 380, 0, 1), (0, 950, 100, 17, 1, 7),
                  (32768 + 2329, 0xfc00 | 123, 128 | 73, 9998, 2, 3),
                  (4501, 413, 70, 120, 2, 1), (4501, 413, 71, 120, 2, 1), (4501, 413, 72, 120, 2, 1),
                  (4501, 413, 50, 120, 1, 1), (4501, 413, 51, 120, 1, 1), (4501, 413, 52, 120, 1, 1),
                  (4501, 413, 80, 120, 0, 1), (4501, 413, 81, 120, 0, 1), (4501, 413, 82, 120, 0, 1),
                  (4501, 413, 90, 120, 0, 1), (4501, 413, 91, 120, 0, 1), (4501, 413, 92, 120, 0, 1),
                  (4501, 413, 99, 120, 0, 1), (4501, 413, 100, 120, 0, 1), (4501, 413, 101, 120, 0, 1),
                  (2301, 185, 65, 380, 0, 2), (32767, 1023, 100, 65000, 2, 1)]
        for i, (population, index, factor, stock, mode, owner) in enumerate(params):
            cpu, bus = _new(prg)
            row = CITY + 32 * (i % 30)
            bus[row], bus[row + 11], bus[0x6f02] = owner, factor, mode
            _set_word(bus, row + 6, population)
            _set_word(bus, row + index_offset, index)
            _set_word(bus, row + amount_offset, stock)
            data = _bank(prg, 25)
            expected = production_inventory(population, index, factor, stock, data[base_pos + mode],
                                            data[base_pos + 3 + mode], scale)
            snapshot = bytearray(bus.wram)
            offset = row + amount_offset - CITY
            snapshot[offset:offset + 2] = expected.to_bytes(2, 'little')
            cpu.call(entry)
            yield Case(f'R02-{resource}-{i:02d}', 'strategy-05', 'inventory', bus.wram, snapshot)
    for stock, gain in [(31, 15), (91, 7), (91, 8), (91, 9), (99, 0), (99, 190)]:
        cpu, bus = _new(prg, 27, 28)
        bus[CITY + 16], bus[0x042c] = stock, gain
        cpu.call(0xa951)
        yield Case(f'R02-stock-{stock}-{gain}', 'strategy-06', 'write-back', bus[CITY + 16], stock_credit(stock, gain))
    for factor, gain in [(49, 5), (94, 5), (95, 5), (96, 5), (100, 5), (250, 9)]:
        cpu, bus = _new(prg, 27, 28)
        _set_word(bus, 0, CITY)
        bus[CITY + 11], bus[0x042c] = factor, gain
        _slice(cpu, 0xbec2, 0xbee9)
        yield Case(f'R02-develop-{factor}-{gain}', 'strategy-07', 'write-back',
                   (bus[CITY + 11], bus[0x042c]), develop_factor(factor, gain))
    for i, (stock, sold, money, proceeds) in enumerate([(50, 4, 200, 188), (6, 6, 9900, 98), (6, 6, 9900, 99),
                                                         (6, 6, 9900, 100), (8, 0, 10, 0), (1, 2, 15, 0)]):
        cpu, bus = _new(prg, 27, 28)
        bus[CITY + 16], bus[0x048e] = stock, sold
        _set_word(bus, CITY + 2, money)
        _set_word(bus, 0x042c, proceeds)
        _slice(cpu, 0xc4de, 0xc502)
        yield Case(f'R02-sale-{i}', 'strategy-08', 'settlement-only',
                   (bus[CITY + 16], _word(bus, CITY + 2)), trade_sale(stock, sold, money, proceeds))
    for i, (money, field, lots) in enumerate([(211, 330, 10), (19, 500, 0), (20, 500, 1), (21, 500, 1),
                                             (799, 9899, 1), (799, 9900, 1), (799, 9901, 0), (799, 9999, 0),
                                             (799, 10000, 0), (799, 10001, 0)]):
        cpu, bus = _new(prg, 27, 28)
        _set_word(bus, CITY + 2, money)
        _set_word(bus, CITY + 12, field)
        snapshot = bytes(bus.wram)
        _slice(cpu, 0xb297, 0xb325)
        yield Case(f'R02-paid-limit-{i}', 'strategy-16', 'preflight',
                   (_word(bus, 0), bus.wram), (paid_development_limit(money, field), snapshot))
        if field <= 9999:
            _set_word(bus, 0x048e, lots)
            bus[0x0402] = 0
            _slice(cpu, 0xb37f, 0xb3ed)
            yield Case(f'R02-paid-apply-{i}', 'strategy-16', 'settlement-only',
                       (_word(bus, CITY + 2), _word(bus, CITY + 12), _word(bus, 0x042c)),
                       (*paid_development(money, field, lots), field + lots * 100))


def _officer_cases(prg, manifest):
    for attribute in (0, 39, 40, 41, 59, 60, 61, 74, 75, 76, 84, 85, 86, 100):
        cpu, bus = _new(prg, 8, 9)
        bus[OFFICER + 2], bus[OFFICER + 11], bus[0x0664] = attribute, 0x62, 0
        profile = f'profile-{tactic_profile(attribute) + 1:03d}'
        tactics = [(row['availability_profiles'][profile], i) for i, row in enumerate(manifest['tactics_statuses'])
                   if profile in row['availability_profiles']]
        slots = [i for _, i in sorted(tactics)]
        cpu.call(0xd3ee)
        yield Case(f'R03-tactic-{attribute}', 'strategy-09', 'ordinary-profile',
                   (list(bus.ram[0x580:0x590]), bus[0x0542]),
                   (slots + [255] * (16 - len(slots)), len(slots) - 1))
    for i, (available, count, entries) in enumerate([
        (421, 4, [(False, True, 233), (True, True, 101), (False, False, 525)]),
        (232, 1, [(False, True, 233)]), (233, 1, [(False, True, 233)]), (234, 1, [(False, True, 233)]),
        (234, 0, [(False, True, 0xfc00 | 233)]), (444, 6, [(True, True, 200), (False, False, 300)]),
        (555, 2, [(False, True, 150), (False, True, 243)]),
    ]):
        cpu, bus = _new(prg, 12, 13)
        bus.ram[0x664:0x678] = bytes([255]) * 20
        for j, (side, present, word) in enumerate(entries):
            bus[0x0628 + j] = 128 if side else 0
            bus[0x0664 + j] = j if present else 255
            _set_word(bus, OFFICER + 12 * j + 8, word)
        _set_word(bus, 0x051a, available)
        bus[0x051e] = count
        snapshot = bytes(bus.wram)
        _slice(cpu, 0xcb6e, 0xcbcb)
        a, b = wide_field_settlement(available, count, entries)
        yield Case(f'R03-wide-{i}', 'strategy-10', 'settlement-only', (_word(bus, 0x051a), bus[0x051e], bus.wram),
                   (a, b, snapshot))
    for i, (word, balance) in enumerate([(389, 50), (0, 0), (998, 201), (999, 201), (1000, 201),
                                         (1001, 201), (217, 82), (217, 83), (217, 84), (99, 2),
                                         (217, 9982), (217, 9983), (217, 9984), (217, 10000)]):
        cpu, bus = _new(prg, 27, 28)
        bus[0x0081], bus[CITY + 17] = 128, 1
        field = OFFICER + 12 + 8
        _set_word(bus, field, word)
        _set_word(bus, 0x042c, balance)
        expected = bytearray(bus.wram)
        a, b = wide_field_top_up(word, balance)
        expected[field - CITY:field - CITY + 2] = a.to_bytes(2, 'little')
        _slice(cpu, 0xd808, 0xd8b4)
        yield Case(f'R03-top-up-{i}', 'strategy-17', 'increase-branch',
                   (bus.wram, _word(bus, 0x042c)), (expected, b))


def _roll_hook(stream, consumed):
    values = iter(stream)
    def hook(cpu):
        try:
            cpu.a = next(values)
        except StopIteration as exc:
            raise HarnessError('deterministic roll stream exhausted') from exc
        consumed.append(cpu.a)
        cpu.rts()
    return hook


def _personnel_cases(prg, tables):
    for first in (0, 1, 2, 0x10, 0x21, 0xf0, 0xff):
        cpu, bus = _new(prg)
        expected = bytearray(bus.wram)
        for faction in range(7):
            addr = FACTION + 8 * faction
            for off in range(8):
                value = (first + faction * 24 + off * 17) & 255 if faction else first
                bus[addr + off] = value
                expected[addr + off - CITY] = value if off < 4 else tick_packed_counter(value)
        cpu.call(0xa209)
        yield Case(f'R06-counter-{first:02x}', 'strategy-11', 'packed-lanes', bus.wram, expected)
    # One first scheduled candidate; disable all other candidates using state 0.
    # No identities or original table contents are emitted by the oracle.
    city = 1
    candidate, date = tables['schedule'][city][0]
    for i, (age, state, owner_ok, full, city_roll, candidate_roll) in enumerate([
        (0, 1, True, False, (4,), (5,)), (-1, 1, True, False, (4,), ()),
        (1, 1, True, False, (9,), (9,)), (1, 1, True, False, (10,), ()),
        (1, 1, True, False, (11,), ()), (0, 1, True, False, (9,), (10,)),
        (0, 1, True, False, (9,), (11,)), (0, 2, True, False, (9,), ()),
        (0, 0x81, True, False, (100, 9), (255, 9)), (0, 1, False, False, (), ()),
        (0, 1, True, True, (4,), ()),
    ]):
        cpu, bus = _new(prg, 10, 11)
        row, status = CITY + city * 32, OFFICER + candidate * 12 + 11
        bus[0x36], bus[0x6f00], bus[0x6f03] = city, date - 100 + age, 0
        bus[row], bus[status] = int(not owner_ok), state
        for offset in range(17, 27):
            bus[row + offset] = 0 if full or offset < 19 else 255
        expected = bytearray(bus.wram)
        success = recruitment(owner_ok, city_roll, not full, date + age, date, state, candidate_roll)
        if success:
            expected[status - CITY] = (state & 252) | 2
            expected[row + 19 - CITY] = candidate
        branch = ('eligibility-rejected' if not owner_ok or full else
                  'legal_attempt_failed' if candidate_roll and not success else 'success' if success else 'gate-rejected')
        seen_city, seen_candidate = [], []
        cpu.call(0xc5d2, hooks={0xe88a: _roll_hook(city_roll, seen_city), 0xe89a: _roll_hook(candidate_roll, seen_candidate)})
        yield Case(f'R06-recruit-{i:02d}', 'strategy-12', branch,
                   (bus.wram, seen_city, seen_candidate), (expected, list(city_roll), list(candidate_roll)))
    for i, (control, phase, ruler) in enumerate([(1, 2, 10), (2, 2, 0), (3, 2, 20),
                                                (4, 2, 30), (7, 2, 40), (1, 255, 255)]):
        cpu, bus = _new(prg)
        faction = i % 7
        address = FACTION + 8 * faction
        bus[address], bus[address + 3] = ruler, control
        bus[0x040a], bus[0x0402], bus[0x04d0] = faction, phase, 12
        expected = bytearray(bus.wram)
        expected[address - CITY] = 255
        cpu.call(0xc394)
        a, b = ruler_slot_exit(control, phase, 12)
        yield Case(f'R06-ruler-exit-{i}', 'strategy-18', 'local-slot-only',
                   (bus.wram, bus[0x042c], bus[0x0402], bus[0x04d0]), (expected, ruler, a, b))


def _extreme_cases(prg):
    for i, (stock, gain) in enumerate([(15, 41), (9998, 0), (9998, 1), (9998, 2),
                                       (65000, 535), (65000, 536), (65000, 537)]):
        cpu, bus = _new(prg, 8, 9)
        _set_word(bus, 0, CITY)
        _set_word(bus, CITY + 2, stock)
        _set_word(bus, CITY + 4, stock)
        _set_word(bus, 0x0526, gain)
        _set_word(bus, 0x0522, gain)
        expected = bytearray(bus.wram)
        for offset in (2, 4):
            expected[offset:offset + 2] = inventory_credit(stock, gain).to_bytes(2, 'little')
        cpu.call(0xc07a)
        yield Case(f'R08-inventory-{i}', 'strategy-13', 'wram', bus.wram, expected)
    bank = _bank(prg, 29)
    zero_tile, pad_tile = bank[0x7e9], bank[0x7f6 + 0x2a]  # decode UI parameters locally
    for value in (0, 8, 72, 99, 100, 101, 109, 199, 200, 255):
        cpu, bus = _new(prg, 29, 30)
        bus[0x6f05] = value
        expected = bytes(bus.wram)
        cpu.call(0xa7b2)
        tens, ones = quota_display_digits(value)
        yield Case(f'R08-display-{value}', 'strategy-14', 'presentation-only',
                   (bus.wram, bus[0x03aa], bus[0x03ab]),
                   (expected, zero_tile + tens if tens else pad_tile, zero_tile + ones))
    for stock, gain in [(100, 0), (100, 55), (9980, 10), (9999, 20)]:
        cpu, bus = _new(prg, 8, 9)
        _set_word(bus, 0, CITY)
        _set_word(bus, CITY + 2, stock)
        _set_word(bus, 0x0526, gain)
        observed = []
        for _ in range(2):
            cpu.call(0xc07a)
            observed.append(_word(bus, CITY + 2))
        once = inventory_credit(stock, gain)
        yield Case(f'R08-reentry-{stock}-{gain}', 'strategy-19', 'helper-reentry-only',
                   observed, [once, inventory_credit(once, gain)])


def build_summary(cases, *, unverified):
    coverage = {key: dict(total_cases=0, passed=0, failed=0) for key in ('INIT', *QUESTIONS)}
    rows, checked, seen = [], set(), set()
    for case in cases:
        if case.id in seen:
            raise ValueError('duplicate case ID')
        seen.add(case.id)
        ok = case.actual == case.expected
        category = case.id.split('-', 1)[0]
        stats = coverage[category]
        stats['total_cases'] += 1
        stats['passed' if ok else 'failed'] += 1
        rows.append(dict(id=case.id, formula=case.formula, branch=case.branch, passed=ok))
        if category != 'INIT':
            checked.add(case.formula)
    if not rows:
        raise ValueError('empty verifier suite')
    return dict(total_cases=len(rows), passed=sum(row['passed'] for row in rows),
                failed=sum(not row['passed'] for row in rows), coverage=coverage,
                checked_formulas=sorted(checked), unverified=unverified, cases=rows)


def run_oracle(prg):
    manifest, tables = extract_batch1(prg)
    def cases():
        sanity = list(_sanity(prg, manifest, tables))
        if any(row.actual != row.expected for row in sanity):
            raise ValueError('initial WRAM disagrees with Batch-1b; strategic comparisons aborted')
        yield from sanity
        yield from _calendar_cases(prg)
        yield from _economy_cases(prg)
        yield from _officer_cases(prg, manifest)
        yield from _personnel_cases(prg, tables)
        yield from _extreme_cases(prg)
    return build_summary(cases(), unverified=UNVERIFIED)


def _output_path(path, *, external):
    if external:
        return path
    allowed = ROOT / RESEARCH / 'm1-batch2a-proof'
    path = path.absolute()
    resolved = path.resolve()
    if path != resolved or not resolved.is_relative_to(allowed) or resolved == allowed:
        raise ValueError('output must be a non-symlinked file below the local Batch-2a research directory')
    # resolve() equality alone misses self-referential or equivalent links.
    if any(part.is_symlink() for part in (path, *path.parents)):
        raise ValueError('output must not use symlinks')
    return path


def _write_summary(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Replace rather than follow an existing hard link; never leave a partial JSON.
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
    args = parser.parse_args(argv)
    try:
        if args.allow_external_out_for_test and _synthetic_runner is None:
            raise ValueError('external output is available only to injected synthetic unit tests')
        path = _output_path(args.out, external=args.allow_external_out_for_test)
        if path.resolve() == args.image.resolve():
            raise ValueError('output must not replace the input image')
        header, payload, _ = read_baseline(args.image, args.expected_sha256)
        start = header.trainer_bytes
        result = (_synthetic_runner or run_oracle)(payload[start:start + header.prg_rom_bytes])
        text = json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2) + '\n'
        _write_summary(path, text)
    except OSError as exc:
        print(f'error: file operation failed: {exc.strerror}', file=sys.stderr)
        return 1
    except (ValueError, RuntimeError) as exc:
        print(f'error: {exc}', file=sys.stderr)
        return 1
    if result['failed']:
        print('error: strategic comparisons failed; see local summary', file=sys.stderr)
        return 1
    print(text, end='')
    return 0


if __name__ == '__main__':
    sys.exit(main())
