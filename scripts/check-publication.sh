#!/usr/bin/env bash
# Run from a trusted, full checkout. Never print matched material.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ $(git rev-parse --is-shallow-repository) != false ]]; then
  echo "Full history required" >&2
  exit 1
fi
for tool in node npm gitleaks osv-scanner; do
  command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done
git fsck --connectivity-only --no-dangling
git rev-list --all --count
gitleaks git --redact=100 --log-opts="--all --full-history -m" .
git log --all --format=%B | gitleaks stdin --redact=100
npm run licenses
git diff --exit-code HEAD -- DEPENDENCIES.md THIRD_PARTY_LICENSES.md public/licenses.txt
npm audit --audit-level=high
npm sbom --package-lock-only --sbom-format=cyclonedx | node -e '
 const fs = require("node:fs");
 const ids = doc => doc.components.map(c => c.purl).sort();
 require("node:assert/strict").deepEqual(ids(JSON.parse(fs.readFileSync(0))), ids(require("./sbom.json")));
'
osv-scanner scan source --offline --download-offline-databases --offline-vulnerabilities --lockfile src-tauri/Cargo.lock
echo "Automated checks complete. Review OPEN_SOURCE.md before any visibility or release change."
