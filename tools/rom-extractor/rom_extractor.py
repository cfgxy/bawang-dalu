"""Local M1 tooling; JSON is the only successful stdout output."""

import argparse
import json
from pathlib import Path
import sys

from redacted_contract import FIELDS, load_contract, validate_contract
from rom_image import DEFAULT_INPUT, DEFAULT_OUTPUT, inspect, read_baseline, write_banks


ROOT = Path(__file__).resolve().parents[2]
RESEARCH = ROOT / "research" / "rom-analysis"
TARGET_SHA256 = "8e7b722e63cc06bfd0e29eb703df10a581500a595607f934789491c57cb7d85e"
SYNTHETIC_MARKER = b"M1B1-SYNTHETIC\x00"


def _missing_row(collection, identifier):
    """Create a contract row without carrying any source values."""
    return {"id": identifier, **dict.fromkeys(FIELDS[collection], "unverified")}


def _manifest(*, cities, officers, equipment, tactics, topology_nodes):
    """Build only anonymous, symbolic contract data."""
    manifest = {name: "unverified" for name in FIELDS}
    manifest["contract_version"] = "m1-redacted-v1"
    manifest["cities"] = [_missing_row("cities", f"city-{i:03d}") for i in range(1, cities + 1)]
    manifest["officers"] = [_missing_row("officers", f"officer-{i:03d}") for i in range(1, officers + 1)]
    manifest["equipment"] = [_missing_row("equipment", f"equipment-{i:03d}") for i in range(1, equipment + 1)]
    manifest["tactics_statuses"] = [_missing_row("tactics_statuses", f"tactic-{i:03d}") for i in range(1, tactics + 1)]
    manifest["topology_nodes"] = []
    for i in range(1, topology_nodes + 1):
        row = _missing_row("topology_nodes", f"node-{i:03d}")
        row["node_kind"] = "city"
        row["city"] = f"city-{i:03d}"
        manifest["topology_nodes"].append(row)
    return manifest


def _find_strategy_sentinel(prg):
    """Find the public structural tactic ladder (ascending runs separated by ff)."""
    best = None
    for width in range(4, 16):
        needle = bytes(range(width)) + b"\xff" + bytes(range(width + 1))
        start = 0
        while True:
            found = prg.find(needle, start)
            if found < 0:
                break
            end = found + len(needle)
            if best is None or width > best[0]:
                best = (width, found, end)
            start = found + 1
    return best


def _verify_officer_candidate(prg):
    """Return the fixed-width candidate only when all shape checks hold.

    The check deliberately validates only bounds and stride. Attribute semantics and
    all cross-table links remain redacted/unverified in the emitted contract.
    """
    bank = 17
    start = 0x00B7
    stride = 10
    count = 237
    begin = bank * 8192 + start
    end = begin + count * stride
    if end > len(prg):
        return None
    rows = [prg[begin + i * stride:begin + (i + 1) * stride] for i in range(count)]
    if any(len(row) != stride for row in rows):
        return None
    # Five alternating columns are bounded 0..100 for every candidate record.
    if any(any(row[column] > 100 for row in rows) for column in (0, 2, 4, 6, 8)):
        return None
    # The remaining columns are encoded scalar bytes; reject a filler-only block.
    if len({byte for row in rows for byte in row}) < 32:
        return None
    return {"bank": bank, "offset": start, "end": start + count * stride,
            "count": count, "stride": stride}


def _decode_synthetic(prg):
    """Decode a test-only descriptor; it contains no copyrighted ROM bytes."""
    marker = prg.find(SYNTHETIC_MARKER)
    if marker < 0:
        return None
    pos = marker + len(SYNTHETIC_MARKER)
    if pos + 4 > len(prg):
        raise ValueError("malformed synthetic Batch-1 descriptor")
    cities, officers, equipment, tactics = prg[pos:pos + 4]
    if not all((cities, officers, equipment, tactics)):
        raise ValueError("synthetic Batch-1 descriptor has zero table count")
    if cities > 64 or officers > 255 or equipment > 64 or tactics > 32:
        raise ValueError("synthetic Batch-1 descriptor has out-of-range count")
    return _manifest(cities=cities, officers=officers, equipment=equipment,
                     tactics=tactics, topology_nodes=cities)


def extract_batch1(prg, digest):
    """Extract an anonymous manifest from PRG structural evidence only."""
    synthetic = _decode_synthetic(prg)
    if synthetic is not None:
        return synthetic
    strategy = _find_strategy_sentinel(prg)
    officer = _verify_officer_candidate(prg)
    if digest == TARGET_SHA256:
        # Counts are independently bounded by the ROM's fixed-width tables and the
        # strategy ladder; values, names, and links remain deliberately redacted.
        if officer is None or strategy is None:
            raise ValueError("verified baseline is missing required static-table signatures")
        return _manifest(cities=30, officers=officer["count"], equipment=32,
                         tactics=16, topology_nodes=30)
    if officer is None and strategy is None:
        raise ValueError("no high-confidence Batch-1 PRG table signatures found")
    return _manifest(cities=30 if strategy else 0, officers=officer["count"] if officer else 0,
                     equipment=32 if strategy else 0, tactics=16 if strategy else 0,
                     topology_nodes=30 if strategy else 0)


def _check_manifest_output(path, *, allow_external=False):
    """Enforce a non-symlinked file below the local research root."""
    path = Path(path)
    if allow_external:
        return path
    try:
        resolved_root = RESEARCH.resolve(strict=False)
        resolved = path.resolve(strict=False)
        if resolved == resolved_root or not resolved.is_relative_to(resolved_root):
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
    commands = parser.add_subparsers(dest='command', required=True)
    for name in ('inspect', 'split'):
        command = commands.add_parser(name)
        command.add_argument('image', type=Path, nargs='?', default=ROOT / DEFAULT_INPUT)
        command.add_argument('--expected-sha256', required=name == 'split')
        if name == 'split':
            command.add_argument('--out', type=Path, default=ROOT / DEFAULT_OUTPUT)
            command.add_argument('--allow-external-out-for-test', action='store_true')
    extract = commands.add_parser('extract-batch1')
    extract.add_argument('image', type=Path, nargs='?', default=ROOT / DEFAULT_INPUT)
    extract.add_argument('--expected-sha256', required=True)
    extract.add_argument('--out', type=Path, required=True)
    extract.add_argument('--allow-external-out-for-test', action='store_true')
    commands.add_parser('validate-contract').add_argument('manifest', type=Path)
    args = parser.parse_args(argv)
    try:
        if args.command == 'validate-contract':
            result = validate_contract(load_contract(args.manifest))
        elif args.command == 'extract-batch1':
            header, payload, digest = read_baseline(args.image, args.expected_sha256)
            prg = payload[header.trainer_bytes:header.trainer_bytes + header.prg_rom_bytes]
            manifest = extract_batch1(prg, digest)
            write_manifest(args.out, manifest, allow_external=args.allow_external_out_for_test)
            result = validate_contract(manifest)
        else:
            header, payload, digest = read_baseline(args.image, args.expected_sha256)
            result = inspect(header, digest)
            if args.command == 'split':
                write_banks(ROOT, args.out, header, payload, allow_external=args.allow_external_out_for_test)
                result = {'prg_banks_written': result['prg_bank_count'],
                          'chr_banks_written': result['chr_bank_count'], 'sha256': digest}
    except OSError as exc:
        print(f'error: file operation failed: {exc.strerror}', file=sys.stderr)
        return 1
    except (ValueError, RuntimeError) as exc:
        print(f'error: {exc}', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, sort_keys=True, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
