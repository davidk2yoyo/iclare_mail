#!/usr/bin/env bash
set -euo pipefail
work=$1
mode=$2
tag=v$(node -p 'require("./src-tauri/tauri.conf.json").version')
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
notes="$PWD/distribution/notes.md"
cd "$work/packages"
sha256sum --check --strict SHA256SUMS.txt
files=(iClare-Mail-Setup.exe iClare-Mail-macOS.pkg iClare-Mail-Linux.deb SHA256SUMS.txt)
for f in "${files[@]}"; do test -s "$f"; done
test "$(head -c 2 iClare-Mail-Setup.exe)" = MZ
test "$(head -c 4 iClare-Mail-macOS.pkg)" = xar!
dpkg-deb --info iClare-Mail-Linux.deb
test "$(dpkg-deb -f iClare-Mail-Linux.deb Version)" = "${tag#v}"
if [[ "$mode" == check ]]; then exit 0; fi
test "$mode" = publish
repo=$GITHUB_REPOSITORY
test "$repo" = davidk2yoyo/iclare_mail
test "$(gh api "repos/$repo" --jq .visibility)" = public
test "$(gh api "repos/$repo/commits/main" --jq .sha)" = "$GITHUB_SHA"
# Never replace or downgrade an existing stable release.
gh api --paginate "repos/$repo/releases?per_page=100" --jq '.[] | select(.prerelease == false) | .tag_name' > "$work/versions"
python3 - "$work/versions" "$tag" <<'PYTHON'
import re, sys
def version(tag):
    return tuple(map(int, tag[1:].split('.')))
for previous in open(sys.argv[1]):
    if re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+', previous.strip()) and version(previous.strip()) >= version(sys.argv[2]):
        raise SystemExit("Version already exists or is older than a release")
PYTHON
args=(--target "$GITHUB_SHA")
if [[ "$GITHUB_REF" == "refs/tags/$tag" ]]; then
  args+=(--verify-tag)
else
  test "$GITHUB_REF" = refs/heads/main
fi
gh release create "$tag" -R "$repo" --draft "${args[@]}" --title "iClare Mail $tag" \
  --notes-file "$notes" "${files[@]}"
# Verify server-side digests before making the release visible.
gh api "repos/$repo/releases?per_page=100" --jq ".[] | select(.tag_name == \"$tag\" and .draft)" > "$work/upload.json"
python3 - "$work/upload.json" "$GITHUB_SHA" "${files[@]}" <<'PY'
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
