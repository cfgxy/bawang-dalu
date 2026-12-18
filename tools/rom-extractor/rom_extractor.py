"""Local M1 tooling; JSON is the only successful stdout output."""

import argparse
import json
from pathlib import Path
import sys

from redacted_contract import FIELDS, load_contract, validate_contract
from rom_image import DEFAULT_INPUT, DEFAULT_OUTPUT, inspect, read_baseline, write_banks


ROOT = Path(__file__).resolve().parents[2]
RESEARCH = ROOT / "research" / "rom-analysis"
PRG_BANK_BYTES = 8192
OFFICER_STRIDE = 12
SCHEDULE_STRIDE = 20


def _verified_zero():
    return {"status": "verified", "value": 0}


def _row(collection, identifier):
    return {"id": identifier, **dict.fromkeys(FIELDS[collection], "unverified")}


def _decode_officer_table(bank, count):
    rows = []
    allowed_word_a = {0, 1000, 2000, 3500, 5000}
    allowed_word_b = {0, 200, 300, 500, 700, 800, 1000}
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
        if word_a not in allowed_word_a or word_b not in allowed_word_b:
            raise ValueError("officer scalar outside verified domain")
        if row[10] > 181 or not 1 <= row[11] <= 70:
            raise ValueError("officer trailing scalar outside verified domain")
        values = {f"attribute-{column + 1:03d}": row[column] for column in range(5)}
        values["reserved-006"] = _verified_zero()
        values["word-001"] = word_a if word_a else _verified_zero()
        values["word-002"] = word_b if word_b else _verified_zero()
        values["byte-011"] = row[10] if row[10] else _verified_zero()
        values["byte-012"] = row[11]
        record = _row("officers", f"officer-{index + 1:03d}")
        record["base_attributes"] = values
        rows.append(record)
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
    bank = prg[17 * PRG_BANK_BYTES:(17 + 1) * PRG_BANK_BYTES]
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


def extract_batch1(prg):
    tables = _discover_static_tables(prg)
    cities = []
    nodes = []
    for index in range(len(tables["schedule"])):
        city_id = f"city-{index + 1:03d}"
        cities.append(_row("cities", city_id))
        node = _row("topology_nodes", f"node-{index + 1:03d}")
        node["node_kind"] = "city"
        node["city"] = city_id
        nodes.append(node)
    manifest = {name: "unverified" for name in FIELDS}
    manifest["contract_version"] = "m1-redacted-v1"
    manifest["officers"] = tables["officers"]
    manifest["cities"] = cities
    manifest["topology_nodes"] = nodes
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
        if path.exists() and path.is_symlink():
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
            manifest, _ = extract_batch1(prg)
            write_manifest(args.out, manifest, allow_external=args.allow_external_out_for_test)
            result = validate_contract(manifest)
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
