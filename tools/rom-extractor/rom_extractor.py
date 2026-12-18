"""Local M1 tooling; JSON is the only successful stdout output."""

import argparse
import json
from pathlib import Path
import sys

from redacted_contract import BATCH1, FIELDS, OFFICER_WORDS, VERSION, load_contract, validate_contract
from rom_image import DEFAULT_INPUT, DEFAULT_OUTPUT, PRG_BANK_BYTES, RESEARCH as RESEARCH_DIR
from rom_image import inspect, read_baseline, write_banks


ROOT = Path(__file__).resolve().parents[2]
RESEARCH = ROOT / RESEARCH_DIR
OFFICER_STRIDE = 12
SCHEDULE_STRIDE = 20
CITY_STRIDE = 32
NEIGHBOR_STRIDE = 8
FILL = 0xff


def _number(value):
    return value if value else {"status": "verified", "value": 0}


def _id(kind, index):
    return f"{kind}-{index + 1:03d}"


def _row(collection, identifier, **values):
    return {"id": identifier, **dict.fromkeys(FIELDS[collection], "unverified"), **values}


def _read(data, start, size):
    if start < 0 or start + size > len(data):
        raise ValueError("PRG read out of bounds")
    return data[start:start + size]


def _word(data, start):
    return int.from_bytes(_read(data, start, 2), "little")


def _operand(bank, offset, opcode, size=1):
    """Read an operand at a traced instruction boundary, not a ROM byte signature."""
    raw = _read(bank, offset, size + 1)
    if raw[0] != opcode:
        raise ValueError(f"could not locate expected layout instruction at bank offset {offset:#06x}")
    return int.from_bytes(raw[1:], "little")


def _load_store(bank, offset, address):
    value = _operand(bank, offset, 0xa9)  # load immediate
    if _operand(bank, offset + 2, 0x8d, 2) != address:  # store absolute
        raise ValueError("initialization store has unexpected destination")
    return value


def _bank(prg, index):
    return _read(prg, index * PRG_BANK_BYTES, PRG_BANK_BYTES)


def _decode_officer_table(bank, count):
    rows = []
    for index in range(count):
        row = bank[index * OFFICER_STRIDE:(index + 1) * OFFICER_STRIDE]
        if len(row) != OFFICER_STRIDE:
            raise ValueError("truncated officer record")
        if not all(8 <= row[column] <= 100 for column in range(5)):
            raise ValueError("officer attribute outside verified bounds")
        if row[5] != 0:
            raise ValueError("officer reserved byte is not verified zero")
        word_a = row[6] | (row[7] << 8)
        word_b = row[8] | (row[9] << 8)
        if word_a not in OFFICER_WORDS["word-001"] or word_b not in OFFICER_WORDS["word-002"]:
            raise ValueError("officer scalar outside verified domain")
        if row[10] > 181 or not 1 <= row[11] <= 70:
            raise ValueError("officer trailing scalar outside verified domain")
        values = {f"attribute-{column + 1:03d}": row[column] for column in range(5)}
        values["reserved-006"] = _number(row[5])
        values["word-001"] = _number(word_a)
        values["word-002"] = _number(word_b)
        values["byte-011"] = _number(row[10])
        values["byte-012"] = row[11]
        rows.append(_row("officers", _id("officer", index), base_attributes=values))
    return rows


def _decode_schedule(bank, position, officer_count):
    """Decode contiguous 20-byte city appearance blocks.

    A valid pair is either ff/ff padding or an officer index followed by a
    year byte in the observed 189..210 domain. Every block must contain at
    least one non-padding pair. The run length, rather than a fixed count,
    determines the anonymous city count.
    """
    blocks = []
    cursor = position
    while cursor + SCHEDULE_STRIDE <= len(bank):
        raw = bank[cursor:cursor + SCHEDULE_STRIDE]
        pairs = [(raw[i], raw[i + 1]) for i in range(0, SCHEDULE_STRIDE, 2)]
        if not any(identifier != 0xFF for identifier, _ in pairs):
            break
        valid = True
        for identifier, year in pairs:
            if identifier == 0xFF and year == 0xFF:
                continue
            if identifier >= officer_count or not 0xBD <= year <= 0xD2:
                valid = False
                break
        if not valid:
            break
        blocks.append(pairs)
        cursor += SCHEDULE_STRIDE
    return blocks


def _discover_static_tables(prg):
    """Find the strongest officer+schedule structural candidate in PRG bank 17."""
    bank = _bank(prg, 17)
    candidates = []
    for schedule_position in range(OFFICER_STRIDE, len(bank) - SCHEDULE_STRIDE + 1, OFFICER_STRIDE):
        officer_count = schedule_position // OFFICER_STRIDE
        if officer_count < 2 or officer_count > len(bank) // OFFICER_STRIDE:
            continue
        try:
            officers = _decode_officer_table(bank, officer_count)
        except ValueError:
            continue
        schedule = _decode_schedule(bank, schedule_position, officer_count)
        if len(schedule) < 2:
            continue
        # Prefer the candidate with the most mutually validating schedule blocks;
        # ties prefer the larger officer table and then the earliest position.
        candidates.append((len(schedule), officer_count, schedule_position, officers, schedule))
    if not candidates:
        raise ValueError("could not locate a verified officer table and city schedule")
    _, officer_count, schedule_position, officers, schedule = max(
        candidates, key=lambda item: (item[0], item[1], -item[2]))
    return {
        "officers": officers,
        "schedule": schedule,
        "officer_count": officer_count,
        "officer_start": 0,
        "officer_end": schedule_position,
        "schedule_start": schedule_position,
        "schedule_end": schedule_position + len(schedule) * SCHEDULE_STRIDE,
    }


def _copy_layout(bank, entry, mapper_bank, target):
    # These copy loops count complete pages and the remaining bytes independently.
    if (_operand(bank, entry, 0xa0) != mapper_bank or
            _operand(bank, entry + 2, 0x20, 2) != 0xf25f):
        raise ValueError("initial copy does not select the expected PRG bank")
    setup = entry + 5
    lo, hi, dest_lo, dest_hi = (_load_store(bank, setup + i * 5, i) for i in range(4))
    src = (hi << 8 | lo) - 0x8000
    if not 0 <= src < PRG_BANK_BYTES or (dest_hi << 8 | dest_lo) != target:
        raise ValueError("initial copy has out-of-bounds source or unexpected destination")
    size = _operand(bank, setup + 56, 0xc9) * 256 + _operand(bank, setup + 60, 0xe0)
    if not size or src + size > PRG_BANK_BYTES:
        raise ValueError("initial copy range is out of bounds")
    return src, size


def _decode_factions(fixed, bank, officers, scenario_id):
    pointer_table = _operand(fixed, 0x136c, 0xb9, 2) - 0xe000
    if _operand(fixed, 0x1372, 0xb9, 2) - 0xe001 != pointer_table:
        raise ValueError("faction pointer table has mismatched byte pointers")
    start_of_next = 0x1387  # next routine, not part of the pointer table
    if not 0x1379 <= pointer_table < start_of_next or (start_of_next - pointer_table) % 2:
        raise ValueError("faction pointer table has invalid extent")
    if _operand(fixed, start_of_next, 0xa0) != 0x31:
        raise ValueError("could not locate end of faction pointer table")
    count = (start_of_next - pointer_table) // 2
    init = _operand(bank, 0x173a, 0x20, 2) - 0xc000
    factions = []
    for i in range(count):
        address = _word(fixed, pointer_table + 2 * i)
        if address != 0x6f07 + 8 * i:
            raise ValueError("invalid faction WRAM pointer")
        ruler, _, _, control = (_load_store(bank, init + 5 * j, address + j) for j in range(4))
        init += 4 * 5
        if ruler >= len(officers):
            raise ValueError("faction ruler has out-of-range officer ID")
        if control != 3:
            raise ValueError("faction does not start in the unselected control state")
        factions.append(_row("factions", _id("faction", i), scenario=scenario_id,
                             ruler=officers[ruler]["id"], initial_control="unselected", capital="unverified"))
    _operand(bank, init, 0x60, 0)  # return ends the immediate-store initializer
    menu = _operand(bank, 0x17c9, 0xb9, 2) - 0xc000
    if menu != init + 1:
        raise ValueError("invalid faction selection pointer")
    seats = list(_read(bank, menu, count))
    if sorted(seats) != list(range(count)):
        raise ValueError("faction selection is not a permutation of the faction IDs")
    return factions, [factions[index]["id"] for index in seats]


def _decode_cities(bank, start, count, officers, factions):
    cities = []
    for i in range(count):
        city_id = _id("city", i)
        row = _read(bank, start + i * CITY_STRIDE, CITY_STRIDE)
        owner = row[0]
        if owner > len(factions):
            raise ValueError("city has out-of-range faction ID")
        faction = None if owner == len(factions) else factions[owner]["id"]
        roster = []
        seen_padding = False
        for index in row[17:27]:
            if index == FILL:
                seen_padding = True
                continue
            if index >= len(officers):
                raise ValueError("city has out-of-range stationed officer ID")
            if seen_padding:
                raise ValueError("city roster contains a hole before a stationed officer")
            officer = officers[index]
            if officer["city"] != "unverified":
                raise ValueError("duplicate stationed officer")
            roster.append(officer["id"])
            officer.update(city=city_id, faction=faction)
        cities.append(_row("cities", city_id, faction=faction, stationed_officers=roster,
                           population=_number(_word(row, 6) & 0x7fff),
                           inventory={"money": _number(_word(row, 2)), "food": _number(_word(row, 4)),
                                      "trade-stock": _number(row[16])},
                           production_indices={"money": _number(_word(row, 14) & 0x03ff),
                                               "food": _number(_word(row, 8) & 0x03ff)},
                           event_cooldown=_number(row[27])))
    return cities


def _apply_schedule(officers, schedule):
    for i, block in enumerate(schedule):
        padding = False
        previous_year = 0
        for index, year in block:
            if index == FILL:
                padding = True
                continue
            if padding or year < previous_year:
                raise ValueError("appearance schedule has a hole or decreasing year")
            previous_year = year
            officer = officers[index]
            if "appearance_year" in officer:
                raise ValueError("duplicate officer in appearance schedule")
            officer.update(appearance_city=_id("city", i), appearance_year=year)
    for officer in officers:
        stationed = officer["city"] != "unverified"
        state = officer["base_attributes"]["byte-012"] & 3
        if state != (2 if stationed else 1) or (stationed and "appearance_year" in officer):
            raise ValueError("officer initial state conflicts with city roster or appearance schedule")
        officer["status"] = "stationed" if stationed else "inactive"
        officer["expedition_unit"] = None
        if not stationed:
            officer.update(city=None, faction=None)
        officer.setdefault("appearance_city", None)
        officer.setdefault("appearance_year", None)


def _decode_topology(city_bank, caller, cities):
    start = _operand(caller, 0x19f8, 0xb9, 2) - 0x8000
    stride = _operand(caller, 0x1a00, 0xe0)
    if stride != NEIGHBOR_STRIDE or not 0 <= start < PRG_BANK_BYTES or len(cities) * stride > 256:
        raise ValueError("invalid topology table pointer or stride")
    nodes = [_row("topology_nodes", _id("node", i), node_kind="city", city=city["id"])
             for i, city in enumerate(cities)]
    arcs = set()
    for source in range(len(nodes)):
        row = _read(city_bank, start + source * stride, stride)
        if FILL not in row or any(x != FILL for x in row[row.index(FILL):]):
            raise ValueError("topology record has invalid sentinel or padding")
        for target in row[:row.index(FILL)]:
            if target >= len(nodes) or target == source or (source, target) in arcs:
                raise ValueError("invalid topology neighbor")
            arcs.add((source, target))
    if any((b, a) not in arcs for a, b in arcs):
        raise ValueError("topology adjacency is not reciprocal")
    edges = [_row("topology_edges", _id("edge", index), from_node=nodes[a]["id"],
                  to_node=nodes[b]["id"], direction="bidirectional")
             for index, (a, b) in enumerate(sorted((a, b) for a, b in arcs if a < b))]
    return nodes, edges, start


def _decode_tactics(bank, dispatch_bank):
    # The consumer masks to a dispatch ID; this is not a cost or effect table.
    mask = _operand(dispatch_bank, 0x0da7, 0x29)
    if mask != 0x0f or _operand(dispatch_bank, 0x0da9, 0x20, 2) != 0xeade:
        raise ValueError("could not locate tactics dispatch")
    dispatch = 0x0dac
    for i in range(mask + 1):
        handler = _word(dispatch_bank, dispatch + 2 * i) - 0xa000
        if not dispatch + 2 * (mask + 1) <= handler < PRG_BANK_BYTES:
            raise ValueError("invalid tactics handler pointer")
    table = _operand(bank, 0x14e9, 0xb9, 2) - 0xc000
    if not 0x1509 <= table < 0x157b or _operand(bank, 0x14ef, 0xb9, 2) - 0xc001 != table:
        raise ValueError("invalid tactics list pointer table")
    first = _word(bank, table) - 0xc000
    end = 0x157b  # start of next routine
    if not table < first < end or (first - table) % 2:
        raise ValueError("invalid tactics list extent")
    profiles = [{} for _ in range(mask + 1)]
    next_list = first
    profile_count = (first - table) // 2
    for profile in range(profile_count):
        start = _word(bank, table + 2 * profile) - 0xc000
        if start != next_list or not start < end:
            raise ValueError("invalid tactics profile pointer")
        stop = bank.find(bytes([FILL]), start, end)
        if stop <= start:
            raise ValueError("tactics profile has an empty or unterminated list")
        codes = bank[start:stop]
        if len(codes) != len(set(codes)) or any(code > mask for code in codes):
            raise ValueError("tactics profile contains a duplicate or out-of-range code")
        for slot, code in enumerate(codes, start=1):
            profiles[code][_id("profile", profile)] = slot
        next_list = stop + 1
    if next_list != end or any(not members for members in profiles):
        raise ValueError("tactics profiles do not cover the verified region or dispatch domain")
    return [_row("tactics_statuses", _id("tactic", i), category="tactic",
                 availability_profiles=members) for i, members in enumerate(profiles)]


def _decode_terrain(bank):
    # The map-tile lookup and its normalized battle wrapper share classes.
    start = (_load_store(bank, 0x1b72, 2) | _load_store(bank, 0x1b77, 3) << 8) - 0xc000
    size = _operand(bank, 0x1b94, 0xc9)
    cutoff = _operand(bank, 0x1b49, 0xc9)
    fallback = _operand(bank, 0x1b4d, 0xa9)
    if not 0x1b9e <= start < 0x1c1e or start + size != 0x1c1e or not 0 <= fallback < cutoff:
        raise ValueError("invalid terrain lookup pointer, extent or fallback")
    classes = {}
    for tile, category in enumerate(_read(bank, start, size)):
        classes.setdefault(category, []).append(_number(tile))
    if set(classes) != set(range(len(classes))) or not cutoff <= len(classes) < size:
        raise ValueError("terrain classes are outside the verified lookup domain")
    return [_row("terrain", _id("terrain", category), category="tile-class", tile_codes=classes[category],
                 battle_category=_id("terrain", category if category < cutoff else fallback))
            for category in sorted(classes)]


def extract_batch1(prg):
    tables = _discover_static_tables(prg)
    bank9, bank16, bank25, bank30, bank31 = (_bank(prg, i) for i in (9, 16, 25, 30, 31))
    city_start, city_bytes = _copy_layout(bank30, 0x1dcd, 0x30, 0x6000)
    officer_start, officer_bytes = _copy_layout(bank30, 0x1e12, 0x31, 0x6000 + city_bytes)
    city_count = len(tables["schedule"])
    if (city_bytes != city_count * CITY_STRIDE or city_count != _operand(bank25, 0x0202, 0xe0)
            or officer_start != tables["officer_start"] or
            not tables["officer_end"] <= officer_bytes < tables["schedule_end"] or
            0x6000 + city_bytes + officer_bytes > 0x6f00):
        raise ValueError("initial copy crossing does not match the static officer/city boundaries")
    year = 100 + _load_store(bank30, 0x1e57, 0x6f00)
    month = 1 + _load_store(bank30, 0x1e5c, 0x6f01)
    scenario_id = f"scenario-{year:03d}-{month:02d}"
    officers = tables["officers"]
    factions, seats = _decode_factions(bank31, bank9, officers, scenario_id)
    if len(factions) != _operand(bank25, 0x0b51, 0xc9):
        raise ValueError("faction count does not match the neutral city sentinel")
    cities = _decode_cities(bank16, city_start, city_count, officers, factions)
    _apply_schedule(officers, tables["schedule"])
    nodes, edges, neighbor_start = _decode_topology(bank16, bank25, cities)
    neighbor_end = neighbor_start + city_count * NEIGHBOR_STRIDE
    if neighbor_start < city_start + city_bytes and city_start < neighbor_end:
        raise ValueError("topology table overlaps initial city records")
    tactics = _decode_tactics(bank9, _bank(prg, 12))
    terrain = _decode_terrain(_bank(prg, 13))
    scenarios = [_row("scenarios", scenario_id, scenario_version=BATCH1, year=year, month=month,
                      factions=[faction["id"] for faction in factions], player_seats=seats)]
    manifest = {**dict.fromkeys(FIELDS, "unverified"), "contract_version": VERSION,
                "officers": officers, "cities": cities, "factions": factions, "scenarios": scenarios,
                "topology_nodes": nodes, "topology_edges": edges, "tactics_statuses": tactics, "terrain": terrain}
    tables.update(summary=validate_contract(manifest), city_start=city_start, city_end=city_start + city_bytes,
                  neighbor_start=neighbor_start, neighbor_end=neighbor_end)
    return manifest, tables


def _check_manifest_output(path, *, allow_external=False):
    path = Path(path)
    if allow_external:
        return path
    try:
        root = RESEARCH.resolve(strict=False)
        resolved = path.resolve(strict=False)
        if resolved == root or not resolved.is_relative_to(root):
            raise ValueError("output must be below the local research root")
        current = path.parent
        while current != current.parent:
            if current.is_symlink():
                raise ValueError("output must be a non-symlinked path below the local research root")
            current = current.parent
        if path.is_symlink():
            raise ValueError("output must be a non-symlinked path below the local research root")
    except OSError as exc:
        raise ValueError(f"cannot inspect output path: {exc}") from exc
    return path


def write_manifest(path, manifest, *, allow_external=False):
    path = _check_manifest_output(path, allow_external=allow_external)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, ensure_ascii=True, sort_keys=True, indent=2) + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("inspect", "split"):
        command = commands.add_parser(name)
        command.add_argument("image", type=Path, nargs="?", default=ROOT / DEFAULT_INPUT)
        command.add_argument("--expected-sha256", required=name == "split")
        if name == "split":
            command.add_argument("--out", type=Path, default=ROOT / DEFAULT_OUTPUT)
            command.add_argument("--allow-external-out-for-test", action="store_true")
    extract = commands.add_parser("extract-batch1")
    extract.add_argument("image", type=Path, nargs="?", default=ROOT / DEFAULT_INPUT)
    extract.add_argument("--expected-sha256", required=True)
    extract.add_argument("--out", type=Path, required=True)
    extract.add_argument("--allow-external-out-for-test", action="store_true")
    commands.add_parser("validate-contract").add_argument("manifest", type=Path)
    args = parser.parse_args(argv)
    try:
        if args.command == "validate-contract":
            result = validate_contract(load_contract(args.manifest))
        elif args.command == "extract-batch1":
            header, payload, _ = read_baseline(args.image, args.expected_sha256)
            prg = payload[header.trainer_bytes:header.trainer_bytes + header.prg_rom_bytes]
            manifest, tables = extract_batch1(prg)
            result = tables["summary"]
            write_manifest(args.out, manifest, allow_external=args.allow_external_out_for_test)
        else:
            header, payload, digest = read_baseline(args.image, args.expected_sha256)
            result = inspect(header, digest)
            if args.command == "split":
                write_banks(ROOT, args.out, header, payload, allow_external=args.allow_external_out_for_test)
                result = {"prg_banks_written": result["prg_bank_count"],
                          "chr_banks_written": result["chr_bank_count"], "sha256": digest}
    except OSError as exc:
        print(f"error: file operation failed: {exc.strerror}", file=sys.stderr)
        return 1
    except (ValueError, RuntimeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
