#!/usr/bin/env bash
# Test synchronization against throwaway local clones, never push.
set -euo pipefail
work=$(mktemp -d)
git clone -q --no-local "$1" "$work/public"
git clone -q --no-local . "$work/private"
cd "$work/private"
tag=v$(node -p 'require("./src-tauri/tauri.conf.json").version')
python3 -B distribution/export.py "$work/public" "$tag"
test ! -e "$work/scan/AGENTS.md"
test ! -e "$work/scan/website"
test -e "$work/scan/src-tauri/src/vault.rs"
grep -q iclare-mail-free "$work/scan/package.json"
git -C "$work/public" -c user.name=test -c user.email=test@example.org commit -qm sync --allow-empty
git -C "$work/public" checkout-index --force --all
git -C "$work/public" tag "$tag"
if python3 -B distribution/export.py "$work/public" "$tag" 2>/dev/null; then exit 1; fi
echo '// contribution' >> "$work/public/src/assistant.ts"
git -C "$work/public" -c user.name=test -c user.email=test@example.org commit -qam contribute
python3 -B distribution/community.py "$work/public"
test "$(git diff --cached --name-only)" = src/assistant.ts
cmp src/assistant.ts "$work/public/src/assistant.ts"
echo 'Export boundaries, duplicate tag protection and community import passed.'
