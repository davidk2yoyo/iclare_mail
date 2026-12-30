#!/usr/bin/env bash
set -euo pipefail
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
test -x desktop-out/iclare-mail
test -f desktop-out/runtime/server/local.mjs
mkdir packages
case $(uname -s) in
Linux)
  test "$(dpkg --print-architecture)" = amd64
  root=package-root
  mkdir -p "$root"/{DEBIAN,opt,usr/share/applications,usr/share/icons/hicolor/512x512/apps}
  cp -R desktop-out "$root/opt/iclare-mail"
  cp public/brand/app-512.png "$root/usr/share/icons/hicolor/512x512/apps/iclare-mail.png"
  cat > "$root/DEBIAN/control" <<META
Package: iclare-mail
Version: $version
Architecture: amd64
Maintainer: INNOVALY BUSINESS <noreply@users.noreply.github.com>
Depends: nodejs (>= 24), libwebkit2gtk-4.1-0, libayatana-appindicator3-1, libgtk-3-0t64
Description: iClare Mail desktop client
META
  cat > "$root/usr/share/applications/iclare-mail.desktop" <<META
[Desktop Entry]
Type=Application
Name=iClare Mail
Exec=/opt/iclare-mail/iclare-mail
Icon=iclare-mail
Categories=Network;Email;
Terminal=false
META
  chmod -R a+rX "$root"
  dpkg-deb --root-owner-group --build "$root" packages/iClare-Mail-Linux.deb
  dpkg-deb -x packages/iClare-Mail-Linux.deb unpacked
  node scripts/check-desktop.mjs unpacked/opt/iclare-mail/runtime
  ;;
Darwin)
  test "$(uname -m)" = arm64
  # Signing is a local, explicit operation. Never offer an unsigned fallback.
  case "${ICLARE_SIGN_MACOS:-0}" in
    0) signed=0 ;;
    1)
      signed=1
      : "${ICLARE_APP_IDENTITY:?Missing Developer ID Application identity}"
      : "${ICLARE_PKG_IDENTITY:?Missing Developer ID Installer identity}"
      : "${ICLARE_NOTARY_PROFILE:?Missing notarytool keychain profile}"
      team="${ICLARE_APP_IDENTITY#Developer ID Application: }"
      [[ "$team" != "$ICLARE_APP_IDENTITY" && -n "$team" && "$ICLARE_PKG_IDENTITY" == "Developer ID Installer: $team" ]] || {
        echo "Expected Developer ID identities for the same team" >&2
        exit 1
      }
      ;;
    *) echo "ICLARE_SIGN_MACOS must be 0 or 1" >&2; exit 1 ;;
  esac
  mkdir package-root
  bundle="package-root/iClare Mail.app"
  app="$bundle/Contents"
  mkdir -p "$app/MacOS"
  cp -R desktop-out "$app/Resources"
  mv "$app/Resources/iclare-mail" "$app/MacOS/iclare-mail"
  cp src-tauri/icons/icon.icns "$app/Resources/icon.icns"
  cat > "$app/Info.plist" <<META
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>iclare-mail</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleIdentifier</key><string>com.innovaly.iclaremail</string>
<key>CFBundleName</key><string>iClare Mail</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
</dict></plist>
META
  plutil -lint "$app/Info.plist"
  pkg="iClare-Mail-macOS.pkg"
  build=(pkgbuild --root package-root --install-location /Applications --identifier com.innovaly.iclaremail --version "$version")
  if (( signed )); then
    codesign --force --options runtime --timestamp --sign "$ICLARE_APP_IDENTITY" "$bundle"
    codesign --verify --strict --verbose=2 "$bundle"
    build+=(--sign "$ICLARE_PKG_IDENTITY" --timestamp)
  fi
  "${build[@]}" "$pkg"
  pkgutil --expand-full "$pkg" unpacked
  node scripts/check-desktop.mjs "unpacked/Payload/iClare Mail.app/Contents/Resources/runtime"
  if (( signed )); then
    pkgutil --check-signature "$pkg"
    xcrun notarytool submit "$pkg" --keychain-profile "$ICLARE_NOTARY_PROFILE" --wait --output-format json > notary-result.json
    node -e 'if (require("./notary-result.json").status !== "Accepted") throw Error("Notarization not accepted. Review notary-result.json.")'
    xcrun stapler staple "$pkg"
    xcrun stapler validate "$pkg"
    spctl --assess --type install --verbose=2 "$pkg"
  fi
  mv "$pkg" packages/
  ;;
*) exit 1 ;;
esac
