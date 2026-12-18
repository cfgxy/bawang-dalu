"""Check tracked paths and Git index/working-tree sources for Tier 0 references."""

import os
from pathlib import Path
import re
import subprocess
import sys


PROHIBITED = {b'.nes', b'.unf', b'.fds', b'.chr', b'.prg', b'.sav', b'.cdl', b'.mlb', b'.tbl', b'.nsf'}
RESEARCH_REFERENCE = re.compile(rb'(?<![\w.-])research[/\\]', re.IGNORECASE)


def git(repo, *args):
    return subprocess.check_output(['git', '-C', str(repo), *args])


def reference_lines(content):
    # Most product sources are UTF-8; include UTF-16 files with a BOM.
    if content.startswith((b'\xff\xfe', b'\xfe\xff')):
        content = content.decode('utf-16', errors='replace').encode('utf-8')
    return (i for i, line in enumerate(content.splitlines(), 1) if RESEARCH_REFERENCE.search(line))


def working_hits(repo, path):
    working = repo / path
    label = repr(path)
    if any(parent.is_symlink() for parent in working.parents if parent.is_relative_to(repo)):
        return [f'{label}: cannot audit working-tree file through symlinked directory']
    try:
        working.lstat()
        if working.is_symlink():
            content = os.fsencode(os.readlink(working))
        elif working.is_file():
            content = working.read_bytes()
        else:
            return [f'{label}: working-tree path is not a regular file or symlink']
    except FileNotFoundError:
        return []  # Staged content is checked independently.
    except OSError as exc:
        return [f'{label}: cannot audit working-tree file: {exc.strerror}']
    return [f'{label}:{line}: research path reference (working tree)' for line in reference_lines(content)]


def scan(repo):
    hits = []
    source_paths = set(git(repo, 'ls-files', '--others', '--exclude-standard', '-z', '--',
                           'packages/', 'apps/').split(b'\0')) - {b''}
    for entry in git(repo, 'ls-files', '--stage', '-z').split(b'\0'):
        if not entry:
            continue
        metadata, raw_path = entry.split(b'\t', 1)
        mode, oid, stage = metadata.split()
        path = os.fsdecode(raw_path)
        label = repr(path)
        if raw_path == b'research' or raw_path.startswith(b'research/'):
            hits.append(f'{label}: tracked research path')
        if any(raw_path.lower().endswith(ext) for ext in PROHIBITED):
            hits.append(f'{label}: prohibited extension')
        if not raw_path.startswith((b'packages/', b'apps/')):
            continue
        if stage != b'0' or mode == b'160000':
            hits.append(f'{label}: cannot audit unmerged entry or submodule')
            continue
        source_paths.add(raw_path)
        for line in reference_lines(git(repo, 'cat-file', 'blob', oid.decode('ascii'))):
            hits.append(f'{label}:{line}: research path reference (index)')
    for raw_path in source_paths:
        hits.extend(working_hits(repo, os.fsdecode(raw_path)))
    return sorted(set(hits))


def main():
    try:
        hits = scan(Path(__file__).resolve().parents[2])
    except (OSError, subprocess.CalledProcessError) as exc:
        print(f'Clean-room audit failed: {exc}', file=sys.stderr)
        return 2
    if hits:
        print('Clean-room violations:', *hits, sep='\n', file=sys.stderr)
        return 1
    print('Clean-room check passed (0 violations).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
