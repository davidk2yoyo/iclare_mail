"""Propose public updates without executing public code or joining Git histories."""
from pathlib import Path
import subprocess
import sys
from export import FIRST, SEMVER, ROOT, git, tree, version
import re

repo = Path(sys.argv[1]).resolve()
tags = git(repo, 'tag', '-l', 'v*').decode().splitlines()
base = max((t for t in tags if re.fullmatch(SEMVER,t)), key=version, default=FIRST)
git(repo, 'merge-base', '--is-ancestor', base, 'HEAD')
paths = set((ROOT/'distribution/files.txt').read_text().splitlines())
public, previous, private = tree(repo,'HEAD'), tree(repo,base), tree(ROOT,'HEAD')
changed = []
for name in sorted(paths):
    if public.get(name) in (previous.get(name), private.get(name)):
        continue
    if name in ('package.json','package-lock.json','sbom.json') or private.get(name) != previous.get(name):
        raise ValueError('Manual reconciliation required for ' + name)
    if name not in public or public[name][0] not in ('100644','100755'):
        raise ValueError('Review removal or file type: ' + name)
    changed.append(name)
if changed:
    patch = git(repo, 'diff', '--no-renames', '--binary', base, 'HEAD', '--', *changed)
    subprocess.run(['git','apply','--index','-'], cwd=ROOT, input=patch, check=True)
