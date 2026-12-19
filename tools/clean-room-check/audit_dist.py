"""Audit the shipped web bundle without following symlinks."""

import argparse
import os
from pathlib import Path
import re
import stat
import sys

from check_clean_room import PROHIBITED

ROM_EXTENSIONS = {ext.decode('ascii') for ext in PROHIBITED}
MEDIA_EXTENSIONS = set('''
.png .jpg .jpeg .gif .webp .bmp .ico .mp3 .wav .ogg .flac .ttf .otf .woff .woff2
'''.split())
TEXT_RULES = {
    'research path reference': re.compile(r'(?<![\w.-])research[/\\]', re.I),
    'external URL': re.compile(r'https?://', re.I),
    'prohibited title': re.compile('霸王'),
    'placeholder residue': re.compile('占位'),
    'historical name': re.compile('曹操|刘备|孙权|诸葛亮|关羽|张飞|赵云|吕布|董卓|袁绍|司马懿|许昌|洛阳|长安|建业|成都|荆州'),
    'Japanese kana': re.compile(r'[\u3040-\u30ff]'),
    'ROM SHA reference': re.compile('8e7b722e', re.I),
    'host path': re.compile(r'/home/|/Users/|C:\\+Users\\+', re.I),
}
DEFAULT_DIST = Path(__file__).resolve().parents[2] / 'apps' / 'web' / 'dist'
DIR_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY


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


def scan_directory(fd, prefix, files, hits):
    for name in sorted(os.listdir(fd)):
        path = prefix / name
        label = repr(str(path))
        mode = os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode
        if stat.S_ISLNK(mode):
            hits.append(f'{label}: symlink prohibited')
        elif stat.S_ISDIR(mode):
            child_fd = os.open(name, DIR_FLAGS, dir_fd=fd)
            try:
                scan_directory(child_fd, path, files, hits)
            finally:
                os.close(child_fd)
        elif stat.S_ISREG(mode):
            files.add(path)
            text_hits(label, path.as_posix(), hits)
            # Path.suffix would miss a dotfile named exactly after a prohibited suffix.
            extension = '.' + name.lower().rsplit('.', 1)[1] if '.' in name else ''
            if extension in ROM_EXTENSIONS:
                hits.append(f'{label}: prohibited ROM/emulation extension')
            elif extension in MEDIA_EXTENSIONS:
                hits.append(f'{label}: prohibited binary media/font extension')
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


def scan(dist_dir):
    try:
        fd = open_directory(dist_dir.absolute())
    except OSError:
        return ['dist directory must exist with no symlink or non-directory path components']
    files, hits = set(), []
    try:
        scan_directory(fd, Path(), files, hits)
    finally:
        os.close(fd)
    if not files:
        hits.append('dist directory is empty (no regular files)')
    if Path('index.html') not in files:
        hits.append('missing index.html')
    for extension in ('.js', '.css'):
        if not any(path.is_relative_to('assets') and path.suffix == extension for path in files):
            hits.append(f'missing {extension} asset under assets/')
    return hits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist-dir', type=Path, default=DEFAULT_DIST)
    args = parser.parse_args()
    try:
        hits = scan(args.dist_dir)
    except OSError as exc:
        print(f'Dist clean-room audit failed: {exc}', file=sys.stderr)
        return 2
    if hits:
        print('Dist clean-room violations:', *hits, sep='\n', file=sys.stderr)
        return 1
    print('Dist clean-room audit passed (0 violations).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
