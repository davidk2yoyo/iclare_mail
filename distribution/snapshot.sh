#!/usr/bin/env bash
set -euo pipefail
work=$1
tag=$2
git clone --quiet --branch main https://github.com/davidk2yoyo/iclare-mail-free.git "$work/public"
python3 distribution/export.py "$work/public" "$tag"
gitleaks dir --redact=100 "$work/scan"
git -C "$work/public" -c user.name='INNOVALY BUSINESS' -c user.email=noreply@users.noreply.github.com commit --allow-empty -m "iClare Mail $tag"
