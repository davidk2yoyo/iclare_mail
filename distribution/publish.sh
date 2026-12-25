#!/usr/bin/env bash
# Only run after snapshot, native tests, hash generation and distribution review.
set -euo pipefail
repo=davidk2yoyo/iclare-mail-free
work=$1
tag=$2
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
test "$tag" = "v$(node -p 'require("./src-tauri/tauri.conf.json").version')"
test "$(gh repo view "$repo" --json visibility --jq .visibility)" = PUBLIC
test "$(git -C "$work/public" remote get-url origin)" = "https://github.com/$repo.git"
cd "$work/packages"
sha256sum --check --strict SHA256SUMS.txt
files=(iClare-Mail-Setup.exe iClare-Mail-macOS.pkg iClare-Mail-Linux.deb SHA256SUMS.txt)
for f in "${files[@]}"; do test -s "$f"; done
test "$(head -c 2 iClare-Mail-Setup.exe)" = MZ
test "$(head -c 4 iClare-Mail-macOS.pkg)" = xar!
dpkg-deb --info iClare-Mail-Linux.deb
test "$(dpkg-deb -f iClare-Mail-Linux.deb Version)" = "${tag#v}"
# A concurrent change to the public branch aborts this push. Never export private refs.
commit=$(git -C "$work/public" rev-parse HEAD)
git -C "$work/public" -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin HEAD:refs/heads/main
gh release create "$tag" -R "$repo" --draft --target "$commit" --title "iClare Mail $tag" \
  --notes-file "$work/notes.md" "${files[@]}"
# Verify server-side digests before making the release visible.
gh api "repos/$repo/releases?per_page=100" --jq ".[] | select(.tag_name == \"$tag\" and .draft)" > "$work/upload.json"
python3 - "$work/upload.json" "$commit" "${files[@]}" <<'PY'
import hashlib, json, pathlib, sys
release = json.loads(pathlib.Path(sys.argv[1]).read_text())
expected = {f: 'sha256:'+hashlib.sha256(pathlib.Path(f).read_bytes()).hexdigest() for f in sys.argv[3:]}
actual = {a["name"]: a["digest"] for a in release["assets"] if a["state"].lower()=="uploaded"}
if not release['draft'] or release['target_commitish'] != sys.argv[2] or actual != expected:
    raise SystemExit("Draft verification failed")
PY
gh release edit "$tag" -R "$repo" --draft=false --latest
test "$(gh api "repos/$repo/releases/latest" --jq .tag_name)" = "$tag"
for f in "${files[@]}"; do
  curl -fsSL --retry 5 --retry-all-errors "https://github.com/$repo/releases/latest/download/$f" -o "$work/$f"
  cmp "$f" "$work/$f"
done
