"""Create a public tree using only reviewed blobs from the private Git index."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIRST = 'b391096027041cfbb1a2ea9337b052017628c05e'
SEMVER = r'v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'


def version(tag):
    match = re.fullmatch(SEMVER, tag)
    if not match:
        raise ValueError('Expected a stable vX.Y.Z tag')
    return tuple(map(int, match.groups()))


def git(repo, *args, data=None):
    return subprocess.run(['git', *args], cwd=repo, input=data,
                          stdout=subprocess.PIPE, check=True).stdout


def tree(repo, ref):
    result = {}
    for entry in git(repo, 'ls-tree', '-rz', ref).split(b'\0'):
        if entry:
            meta, name = entry.decode().split('\t', 1)
            mode, _, oid = meta.split()
            result[name] = mode, oid
    return result


def transform(name, content):
    if name in ('package.json', 'package-lock.json', 'sbom.json'):
        content = content.replace(b'davidk2yoyo/iclare_mail', b'davidk2yoyo/iclare-mail-free')
        content = content.replace(b'iclare_mail', b'iclare-mail')
    if b'davidk2yoyo/iclare_mail' in content:
        raise ValueError('Private repository reference in ' + name)
    return content


def export(repo, tag):
    if tag != 'v' + json.loads((ROOT/'src-tauri/tauri.conf.json').read_text())['version']:
        raise ValueError('Version does not match Tauri')
    current = version(tag)
    tags = git(repo, 'tag', '-l', 'v*').decode().splitlines()
    stable = [t for t in tags if re.fullmatch(SEMVER, t)]
    base = max(stable, key=version) if stable else FIRST
    if stable and current <= version(base):
        raise ValueError('Already released or older version')
    git(repo, 'merge-base', '--is-ancestor', base, 'HEAD')
    previous, public, source = tree(repo, base), tree(repo, 'HEAD'), tree(ROOT, 'HEAD')
    files = set((ROOT/'distribution/files.txt').read_text().splitlines())
    # Detect additions instead of accidentally releasing new files or a broken subset.
    for name in source:
        if name.split('/')[0] in {'src', 'src-tauri', 'server', 'scripts', 'plugins',
                                   'tests', 'db', 'licenses', 'public'} and name not in files:
            raise ValueError('Review new path before release: ' + name)
    for name in sorted(files):
        if name.startswith('.') or '..' in name.split('/') or name.startswith('website/'):
            raise ValueError('Invalid path: ' + name)
        mode, oid = source[name]
        if mode not in ('100644', '100755'):
            raise ValueError('Expected regular file: ' + name)
        blob = transform(name, git(ROOT, 'cat-file', 'blob', oid))
        digest = git(repo, 'hash-object', '-w', '--stdin', data=blob).decode().strip()
        if public.get(name) not in (previous.get(name), (mode, digest)):
            raise ValueError('Review community changes before release: ' + name)
        git(repo, 'update-index', '--add', '--cacheinfo', mode, digest, name)
    git(repo, 'diff', '--cached', '--stat')
    # The worktree remains untouched. Export the exact staged snapshot for scanning.
    target = repo.parent/'scan'
    target.mkdir()
    git(repo, 'checkout-index', '--all', '--prefix=' + str(target) + os.sep)


if __name__ == '__main__':
    export(Path(sys.argv[1]).resolve(), sys.argv[2])
