"""Audit the shipped web bundle without following symlinks."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

from check_clean_room import PROHIBITED

ROM_EXTENSIONS = {ext.decode('ascii') for ext in PROHIBITED}
MEDIA_EXTENSIONS = set('''
.png .jpg .jpeg .gif .bmp .ico .mp3 .wav .ogg .flac .ttf .otf .woff .woff2
'''.split())
PORTRAIT_COUNT = 96
PORTRAIT_MAX_BYTES = 100_000
PORTRAITS_MAX_BYTES = 6_000_000
FONT_MAX_BYTES = 650 * 1024
PORTRAIT_ID_RE = re.compile(r'^officer-(?:0[0-9]{2}|[1-9][0-9])$')
TEXT_RULES = {
    'research path reference': re.compile(r'(?<![\w.-])research[/\\]', re.I),
    'external URL': re.compile(r'https?://', re.I),
    'embedded font data URI': re.compile(r'data:font/', re.I),
    'prohibited title': re.compile(r'霸王|namco', re.I),
    'placeholder residue': re.compile('占位'),
    'Japanese kana': re.compile(r'[\u3040-\u30ff]'),
    'ROM SHA reference': re.compile('8e7b722e', re.I),
    'host path': re.compile(r'/home/|/Users/|C:\\+Users\\+', re.I),
}
DEFAULT_DIST = Path(__file__).resolve().parents[2] / 'apps' / 'web' / 'dist'
DIR_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
PORTRAIT_MANIFEST = Path('portraits/portrait-manifest.json')
FONT_MANIFEST_SOURCE = Path(__file__).resolve().parents[2] / 'apps' / 'web' / 'src' / 'assets' / 'fontManifest.ts'
FONT_PATH = Path('fonts/lxgw-wenkai-subset.woff2')


def open_directory(path):
    # Do not resolve() or normalize '..' first: this would hide symlink components.
    parent_fd = os.open(path.anchor, DIR_FLAGS)
    try:
        for component in path.parts[1:]:
            child_fd = os.open(component, DIR_FLAGS, dir_fd=parent_fd)
            os.close(parent_fd)
            parent_fd = child_fd
    except BaseException:
        os.close(parent_fd)
        raise
    return parent_fd


def text_hits(label, text, hits):
    for reason, pattern in TEXT_RULES.items():
        match = pattern.search(text)
        if match:
            line = text.count('\n', 0, match.start()) + 1
            hits.append(f'{label}:{line}: {reason}')


def portrait_path(path):
    return bool(re.fullmatch(r'portraits/officer-[0-9]{3}\.webp', path.as_posix()))


def scan_directory(fd, prefix, files, directories, hits):
    for name in sorted(os.listdir(fd)):
        path = prefix / name
        label = repr(str(path))
        mode = os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode
        if stat.S_ISLNK(mode):
            hits.append(f'{label}: symlink prohibited')
        elif stat.S_ISDIR(mode):
            directories.add(path)
            child_fd = os.open(name, DIR_FLAGS, dir_fd=fd)
            try:
                scan_directory(child_fd, path, files, directories, hits)
            finally:
                os.close(child_fd)
        elif stat.S_ISREG(mode):
            files.add(path)
            text_hits(label, path.as_posix(), hits)
            if path == FONT_PATH:
                continue
            # Path.suffix would miss a dotfile named exactly after a prohibited suffix.
            extension = '.' + name.lower().rsplit('.', 1)[1] if '.' in name else ''
            if extension in ROM_EXTENSIONS:
                hits.append(f'{label}: prohibited ROM/emulation extension')
            elif extension in MEDIA_EXTENSIONS or (extension == '.webp' and not portrait_path(path)):
                hits.append(f'{label}: prohibited binary media/font extension')
            elif portrait_path(path):
                # WebP is binary by design; validate it in validate_portraits instead of
                # trying to decode it as auditable text.
                continue
            else:
                # Recheck what we opened; do not follow a link swapped in during an audit.
                with os.fdopen(os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd), 'rb') as artifact:
                    if not stat.S_ISREG(os.fstat(artifact.fileno()).st_mode):
                        hits.append(f'{label}: not a regular file')
                        continue
                    content = artifact.read()
                encoding = 'utf-16' if content.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig'
                try:
                    text_hits(label, content.decode(encoding), hits)
                except UnicodeDecodeError:
                    hits.append(f'{label}: artifact is not auditable text')
        else:
            hits.append(f'{label}: not a regular file or directory')


def read_regular_file(root_fd, relative, hits, max_bytes=PORTRAITS_MAX_BYTES):
    parts = relative.parts
    fd = root_fd
    opened = []
    try:
        for part in parts[:-1]:
            fd = os.open(part, DIR_FLAGS, dir_fd=fd)
            opened.append(fd)
        file_fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        try:
            if not stat.S_ISREG(os.fstat(file_fd).st_mode):
                hits.append(f'{str(relative)!r}: not a regular file')
                return None
            chunks = []
            remaining = max_bytes + 1
            while remaining > 0:
                chunk = os.read(file_fd, min(65_536, remaining))
                if not chunk:
                    break
                chunks.append(chunk)
                remaining -= len(chunk)
            return b''.join(chunks)
        finally:
            os.close(file_fd)
    except OSError:
        return None
    finally:
        for child in reversed(opened):
            os.close(child)


def webp_dimensions(content):
    if len(content) < 20 or content[:4] != b'RIFF' or content[8:12] != b'WEBP':
        return None
    offset = 12
    while offset + 8 <= len(content):
        kind = content[offset:offset + 4]
        size = int.from_bytes(content[offset + 4:offset + 8], 'little')
        start = offset + 8
        end = start + size
        if end > len(content):
            return None
        chunk = content[start:end]
        if kind == b'VP8 ':
            marker = chunk.find(b'\x9d\x01\x2a')
            if marker >= 0 and marker + 7 < len(chunk):
                return (int.from_bytes(chunk[marker + 3:marker + 5], 'little') & 0x3fff,
                        int.from_bytes(chunk[marker + 5:marker + 7], 'little') & 0x3fff)
            return None
        if kind == b'VP8L' and len(chunk) >= 5 and chunk[0] == 0x2f:
            bits = int.from_bytes(chunk[1:5], 'little')
            return ((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
        if kind == b'VP8X' and len(chunk) >= 10:
            width = int.from_bytes(chunk[4:7] + b'\0', 'little') + 1
            height = int.from_bytes(chunk[7:10] + b'\0', 'little') + 1
            return width, height
        offset = end + (size & 1)
    return None


def validate_portraits(root_fd, files, hits):
    manifest_bytes = read_regular_file(root_fd, PORTRAIT_MANIFEST, hits)
    if manifest_bytes is None:
        hits.append("'portraits/portrait-manifest.json': missing or unreadable portrait manifest")
        return
    try:
        manifest_text = manifest_bytes.decode('utf-8')
        manifest = json.loads(manifest_text)
    except (UnicodeDecodeError, json.JSONDecodeError):
        hits.append("'portraits/portrait-manifest.json': invalid UTF-8 JSON")
        return
    if not isinstance(manifest, dict) or manifest.get('count') != PORTRAIT_COUNT or not isinstance(manifest.get('portraits'), list):
        hits.append("'portraits/portrait-manifest.json': count must be 96")
        return
    entries = manifest['portraits']
    expected_ids = [f'officer-{index:03d}' for index in range(1, PORTRAIT_COUNT + 1)]
    ids = [entry.get('id') if isinstance(entry, dict) else None for entry in entries]
    if len(entries) != PORTRAIT_COUNT or ids != expected_ids or len(set(ids)) != PORTRAIT_COUNT:
        hits.append("'portraits/portrait-manifest.json': portrait IDs must be officer-001..officer-096")
        return
    digests = set()
    total_bytes = 0
    for entry in entries:
        identifier = entry['id']
        prefix = f"'portraits/{identifier}.webp'"
        valid = (entry.get('source') in {'original-generated-illustration', 'original-revised-illustration'}
                 and type(entry.get('width')) is int and entry['width'] == 256
                 and type(entry.get('height')) is int and entry['height'] == 256
                 and isinstance(entry.get('sha256'), str) and bool(re.fullmatch(r'[0-9a-f]{64}', entry['sha256']))
                 and type(entry.get('sizeBytes')) is int and entry['sizeBytes'] > 0
                 and isinstance(entry.get('alt'), str) and bool(entry['alt'].strip()))
        if not valid:
            hits.append(f"'portraits/portrait-manifest.json': invalid record {identifier}")
            continue
        content = read_regular_file(root_fd, Path('portraits') / f'{identifier}.webp', hits)
        if content is None:
            hits.append(f'{prefix}: missing portrait')
            continue
        digest = hashlib.sha256(content).hexdigest()
        size = len(content)
        total_bytes += size
        if webp_dimensions(content) != (256, 256):
            hits.append(f'{prefix}: portrait dimensions must be 256x256')
        if size != entry['sizeBytes']:
            hits.append(f'{prefix}: sizeBytes mismatch')
        if digest != entry['sha256']:
            hits.append(f'{prefix}: sha256 mismatch')
        if size > PORTRAIT_MAX_BYTES:
            hits.append(f'{prefix}: portrait exceeds 100000 bytes')
        if digest in digests:
            hits.append(f'{prefix}: duplicate sha256 digest')
        digests.add(digest)
    if total_bytes > PORTRAITS_MAX_BYTES:
        hits.append("'portraits': portrait package exceeds 6000000 bytes")
    allowed = {PORTRAIT_MANIFEST} | {Path('portraits') / f'officer-{index:03d}.webp' for index in range(1, PORTRAIT_COUNT + 1)}
    for path in sorted(path for path in files if path.parts and path.parts[0] == 'portraits'):
        if path not in allowed:
            hits.append(f"'{path}': unregistered portrait artifact")


def load_font_manifest(hits):
    try:
        source = FONT_MANIFEST_SOURCE.read_text(encoding='utf-8')
    except OSError:
        hits.append(f"{str(FONT_MANIFEST_SOURCE)!r}: missing or unreadable font manifest")
        return None
    values = {}
    for field in ('file', 'bytes', 'sha256'):
        pattern = rf"\b{field}:\s*(?:'([^']*)'|([0-9]+))"
        match = re.search(pattern, source)
        if match:
            values[field] = match.group(1) or match.group(2)
    if values.get('file') != FONT_PATH.as_posix() or not values.get('bytes') or not re.fullmatch(r'[0-9a-f]{64}', values.get('sha256', '')):
        hits.append(f"{str(FONT_MANIFEST_SOURCE)!r}: invalid allowlisted font manifest")
        return None
    try:
        values['bytes'] = int(values['bytes'])
    except ValueError:
        hits.append(f"{str(FONT_MANIFEST_SOURCE)!r}: invalid byte count")
        return None
    return values


def validate_font(root_fd, files, manifest, hits):
    if FONT_PATH not in files:
        hits.append(f"'{FONT_PATH}': missing allowlisted OFL font")
        return False
    content = read_regular_file(root_fd, FONT_PATH, hits, FONT_MAX_BYTES)
    if content is None:
        hits.append(f"'{FONT_PATH}': missing or unreadable allowlisted OFL font")
        return False
    if len(content) > FONT_MAX_BYTES:
        hits.append(f"'{FONT_PATH}': font exceeds 665600 bytes")
    if content[:4] != b'wOF2':
        hits.append(f"'{FONT_PATH}': WOFF2 magic mismatch")
    if len(content) != manifest['bytes']:
        hits.append(f"'{FONT_PATH}': byte count mismatch")
    if hashlib.sha256(content).hexdigest() != manifest['sha256']:
        hits.append(f"'{FONT_PATH}': sha256 mismatch")
    return len(content) <= FONT_MAX_BYTES and content[:4] == b'wOF2' and len(content) == manifest['bytes'] and hashlib.sha256(content).hexdigest() == manifest['sha256']


def scan(dist_dir, require_portraits=False):
    manifest_hits = []
    font_manifest = load_font_manifest(manifest_hits)
    try:
        fd = open_directory(dist_dir.absolute())
    except OSError:
        return ['dist directory must exist with no symlink or non-directory path components']
    files, directories, hits = set(), set(), manifest_hits
    try:
        scan_directory(fd, Path(), files, directories, hits)
        has_portraits = Path('portraits') in directories or any(path.parts[:1] == ('portraits',) for path in files)
        if require_portraits or has_portraits:
            validate_portraits(fd, files, hits)
        if font_manifest is not None:
            validate_font(fd, files, font_manifest, hits)
    finally:
        os.close(fd)
    if not files:
        hits.append('dist directory is empty (no regular files)')
    if Path('index.html') not in files:
        hits.append('missing index.html')
    if font_manifest is None:
        hits.append('allowlisted OFL font could not be verified')
    for extension in ('.js', '.css'):
        if not any(path.is_relative_to('assets') and path.suffix == extension for path in files):
            hits.append(f'missing {extension} asset under assets/')
    return hits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist-dir', type=Path, default=DEFAULT_DIST)
    parser.add_argument('--require-portraits', action='store_true')
    args = parser.parse_args()
    try:
        hits = scan(args.dist_dir, require_portraits=args.require_portraits)
    except OSError as exc:
        print(f'Dist clean-room audit failed: {exc}', file=sys.stderr)
        return 2
    if hits:
        print('Dist clean-room violations:', *hits, sep='\n', file=sys.stderr)
        return 1
    print('Dist clean-room audit passed (0 violations, 96/96 portraits, 1/1 allowlisted OFL font verified).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
