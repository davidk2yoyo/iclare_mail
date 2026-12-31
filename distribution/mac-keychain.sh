#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Load the Apple identities in a temporary keychain of a disposable GitHub runner.
# Values are never printed. "clean" removes everything this script created.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
  echo "Run only on a GitHub-hosted runner" >&2
  exit 1
}
keychain="$RUNNER_TEMP/iclare-sign.keychain-db"
if [[ "${1:-}" == clean ]]; then
  if [[ -f "$keychain" ]]; then security delete-keychain "$keychain"; fi
  exit 0
fi
fail() {
  echo "::error title=Firma de macOS::$1"
  exit 1
}
for name in MAC_APP_P12 MAC_INSTALLER_P12 MAC_P12_PASSWORD APPLE_API_KEY_P8 APPLE_API_KEY_ID APPLE_API_ISSUER_ID; do
  [[ -n "${!name:-}" ]] || fail "Falta el secreto $name"
done
umask 077
work=$(mktemp -d "$RUNNER_TEMP/sign.XXXXXX")
trap 'rm -rf "$work"' EXIT
# Pasting a value in a form can add spaces or line breaks.
trim() { printf %s "$1" | tr -d '[:space:]'; }
password=$(trim "$MAC_P12_PASSWORD")
id=$(trim "$APPLE_API_KEY_ID")
issuer=$(trim "$APPLE_API_ISSUER_ID")
[[ "$id" =~ ^[A-Z0-9]{10}$ ]] || fail "APPLE_API_KEY_ID debe tener 10 letras y números"
[[ "$issuer" =~ ^[0-9a-f-]{36}$ ]] || fail "APPLE_API_ISSUER_ID no tiene el formato esperado"
printf %s "$APPLE_API_KEY_P8" | tr -d '\r' > "$work/key.p8"
grep -q -- '-----BEGIN PRIVATE KEY-----' "$work/key.p8" || fail "APPLE_API_KEY_P8 debe empezar por BEGIN PRIVATE KEY"

lock=$(openssl rand -hex 24)
security create-keychain -p "$lock" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$lock" "$keychain"
curl -fsSL --retry 3 https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer -o "$work/g2.cer"
echo "f16cd3c54c7f83cea4bf1a3e6a0819c8aaa8e4a1528fd144715f350643d2df3a  $work/g2.cer" | shasum -a 256 -c - >/dev/null
security import "$work/g2.cer" -k "$keychain" >/dev/null
for name in MAC_APP_P12 MAC_INSTALLER_P12; do
  trim "${!name}" | base64 -D > "$work/id.p12" 2>/dev/null || fail "$name no es un archivo p12 en base64"
  security import "$work/id.p12" -f pkcs12 -k "$keychain" -P "$password" \
    -T /usr/bin/codesign -T /usr/bin/pkgbuild -T /usr/bin/productsign >/dev/null 2>&1 ||
    fail "No se pudo abrir $name con MAC_P12_PASSWORD"
done
security set-key-partition-list -S apple-tool:,apple: -s -k "$lock" "$keychain" >/dev/null
# Add the keychain to the search list. The default one stays as it was.
known=()
while IFS= read -r line; do known+=("$line"); done < <(security list-keychains -d user | sed 's/^ *"//;s/"$//')
security list-keychains -d user -s "$keychain" "${known[@]}"
for kind in Application Installer; do
  found=$(security find-identity -v "$keychain" | sed -n "s/.*\"\(Developer ID $kind: .*\)\"$/\1/p" | sort -u)
  [[ -n "$found" && "$found" != *$'\n'* ]] || fail "Se esperaba un certificado válido Developer ID $kind"
  if [[ $kind == Application ]]; then name=ICLARE_APP_IDENTITY; else name=ICLARE_PKG_IDENTITY; fi
  echo "$name=$found" >> "$GITHUB_ENV"
done
# Apple checks the key now, before the slow part.
xcrun notarytool store-credentials iclare-mail --key "$work/key.p8" --key-id "$id" --issuer "$issuer" --keychain "$keychain" >/dev/null 2>&1 ||
  fail "Apple no aceptó la clave de App Store Connect. Revisa APPLE_API_KEY_P8, APPLE_API_KEY_ID y APPLE_API_ISSUER_ID"
{
  echo "ICLARE_NOTARY_PROFILE=iclare-mail"
  echo "ICLARE_NOTARY_KEYCHAIN=$keychain"
} >> "$GITHUB_ENV"
echo "Identidades y clave de notarización preparadas"
