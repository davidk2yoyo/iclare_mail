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
  app="package-root/iClare Mail.app/Contents"
  mkdir -p "$app/Resources"
  cp -R desktop-out "$app/MacOS"
  cp src-tauri/icons/icon.icns "$app/Resources/icon.icns"
  cat > "$app/MacOS/launch" <<'LAUNCH'
#!/bin/sh
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
exec "$(dirname "$0")/iclare-mail"
LAUNCH
  chmod 755 "$app/MacOS/launch"
  cat > "$app/Info.plist" <<META
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleIdentifier</key><string>com.innovaly.iclaremail</string>
<key>CFBundleName</key><string>iClare Mail</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
</dict></plist>
META
  plutil -lint "$app/Info.plist"
  pkgbuild --root package-root --install-location /Applications --identifier com.innovaly.iclaremail --version "$version" packages/iClare-Mail-macOS.pkg
  pkgutil --expand-full packages/iClare-Mail-macOS.pkg unpacked
  node scripts/check-desktop.mjs "unpacked/Payload/iClare Mail.app/Contents/MacOS/runtime"
  ;;
*) exit 1 ;;
esac
