"""Local M1 tooling; JSON is the only successful stdout output."""

import argparse
import json
from pathlib import Path
import sys

from redacted_contract import load_contract, validate_contract
from rom_image import DEFAULT_INPUT, DEFAULT_OUTPUT, inspect, read_baseline, write_banks


ROOT = Path(__file__).resolve().parents[2]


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
    commands.add_parser('validate-contract').add_argument('manifest', type=Path)
    args = parser.parse_args(argv)
    try:
        if args.command == 'validate-contract':
            result = validate_contract(load_contract(args.manifest))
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
