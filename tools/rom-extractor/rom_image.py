"""Validate a local baseline image and split it without exporting Tier 0 metadata."""

from dataclasses import asdict, dataclass
from hashlib import sha256
from pathlib import Path
import re


HEADER_BYTES = 16
TRAINER_BYTES = 512
PRG_BANK_BYTES = 8192
CHR_BANK_BYTES = 1024
PRG_BANKS = 32
CHR_BANKS = 256
WRAM_BYTES = 8192
RESEARCH = Path('research/rom-analysis')
DEFAULT_INPUT = (RESEARCH / 'baseline').with_suffix('.nes')
DEFAULT_OUTPUT = RESEARCH / 'output/banks'


class ImageError(ValueError):
    pass


@dataclass(frozen=True)
class Header:
    format: str
    mapper: int
    submapper: int | None
    prg_rom_bytes: int
    chr_rom_bytes: int
    battery: bool
    prg_ram_bytes: int
    prg_nvram_bytes: int
    trainer_bytes: int


def nes2_rom_size(low, high, unit):
    if high == 15:
        return (1 << (low >> 2)) * (2 * (low & 3) + 1)
    return (low | (high << 8)) * unit


def nes2_ram_size(shift):
    return (64 << shift) if shift else 0


def parse_header(data):
    if len(data) != HEADER_BYTES or data[:4] != b'NES\x1a':
        raise ImageError('missing or invalid iNES header')
    flags6, flags7 = data[6:8]
    nes2 = flags7 & 0x0c == 0x08
    if not nes2 and flags7 & 0x0c:
        raise ImageError('unsupported iNES header variant')
    mapper = (flags7 & 0xf0) | (flags6 >> 4)
    battery = bool(flags6 & 2)
    if nes2:
        mapper |= (data[8] & 15) << 8
        submapper = data[8] >> 4
        prg = nes2_rom_size(data[4], data[9] & 15, 16384)
        chr_ = nes2_rom_size(data[5], data[9] >> 4, 8192)
        ram, nvram = nes2_ram_size(data[10] & 15), nes2_ram_size(data[10] >> 4)
    else:
        submapper = None
        prg, chr_ = data[4] * 16384, data[5] * 8192
        # iNES 1.0 byte 8 == 0 means one 8 KiB unit for compatibility.
        wram = (data[8] or 1) * WRAM_BYTES
        ram, nvram = (0, wram) if battery else (wram, 0)
    return Header('NES 2.0' if nes2 else 'iNES 1.0', mapper, submapper, prg, chr_,
                  battery, ram, nvram, TRAINER_BYTES if flags6 & 4 else 0)


def read_baseline(path, expected_sha256):
    if expected_sha256 is not None and not re.fullmatch(r'[a-fA-F0-9]{64}', expected_sha256):
        raise ImageError('expected SHA-256 must contain exactly 64 hex digits')
    with path.open('rb') as stream:
        raw_header = stream.read(HEADER_BYTES)
        header = parse_header(raw_header)
        if header.mapper != 19:
            raise ImageError('expected Mapper 19')
        if header.prg_rom_bytes != PRG_BANKS * PRG_BANK_BYTES:
            raise ImageError('expected 256 KiB PRG ROM')
        if header.chr_rom_bytes != CHR_BANKS * CHR_BANK_BYTES:
            raise ImageError('expected 256 KiB CHR ROM')
        if not header.battery or header.prg_nvram_bytes != WRAM_BYTES or header.prg_ram_bytes:
            raise ImageError('expected 8 KiB battery-backed PRG WRAM and no extra volatile PRG RAM')
        expected = header.trainer_bytes + header.prg_rom_bytes + header.chr_rom_bytes
        payload = stream.read(expected + 1)
        if len(payload) != expected:
            raise ImageError('truncated image' if len(payload) < expected else 'unexpected trailing bytes')
    digest = sha256(raw_header + payload).hexdigest()
    if expected_sha256 is not None and digest != expected_sha256.lower():
        raise ImageError(f'SHA-256 mismatch (computed {digest})')
    return header, payload, digest


def inspect(header, digest):
    return {**asdict(header), 'sha256': digest, 'prg_bank_count': PRG_BANKS,
            'prg_bank_bytes': PRG_BANK_BYTES, 'chr_bank_count': CHR_BANKS,
            'chr_bank_bytes': CHR_BANK_BYTES}


def write_banks(repo, output, header, payload, *, allow_external=False):
    if not allow_external:
        # Do not turn a symlinked research root into an approved location.
        approved = repo.resolve() / RESEARCH
        absolute = output.absolute()
        resolved = output.resolve()
        if resolved == approved or not resolved.is_relative_to(approved) or absolute != resolved:
            raise ImageError('output must be a new, non-symlinked directory below the local research root')
    output.mkdir(parents=True, exist_ok=False)
    offset = header.trainer_bytes
    for name, count, size in (('prg', PRG_BANKS, PRG_BANK_BYTES), ('chr', CHR_BANKS, CHR_BANK_BYTES)):
        for bank in range(count):
            with (output / f'{name}-{bank:03d}.bin').open('xb') as stream:
                stream.write(payload[offset:offset + size])
            offset += size
