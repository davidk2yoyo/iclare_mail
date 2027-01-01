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
  test -x desktop-out/runtime/node
  test -s desktop-out/runtime/NODE-LICENSE.txt
  root=package-root
  mkdir -p "$root"/{DEBIAN,opt,usr/share/applications,usr/share/icons/hicolor/512x512/apps}
  cp -R desktop-out "$root/opt/iclare-mail"
  cp public/brand/app-512.png "$root/usr/share/icons/hicolor/512x512/apps/iclare-mail.png"
  cat > "$root/DEBIAN/control" <<META
Package: iclare-mail
Version: $version
Architecture: amd64
Maintainer: INNOVALY BUSINESS <noreply@users.noreply.github.com>
Installed-Size: $(du -sk "$root/opt" "$root/usr" | awk '{size += $1} END {print size}')
Depends: libsecret-1-0, libwebkit2gtk-4.1-0, libayatana-appindicator3-1, libstdc++6, libgtk-3-0 | libgtk-3-0t64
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
  test -x desktop-out/runtime/node
  # Signing is an explicit operation. Never offer an unsigned fallback.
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
  here=$(dirname "$0")
  cp -R desktop-out "$app/Resources"
  mv "$app/Resources/iclare-mail" "$app/MacOS/iclare-mail"
  cp src-tauri/icons/icon.icns "$app/Resources/icon.icns"
  cat > "$app/Info.plist" <<META
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDevelopmentRegion</key><string>es</string>
<key>CFBundleExecutable</key><string>iclare-mail</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleIdentifier</key><string>com.innovaly.iclaremail</string>
<key>CFBundleName</key><string>iClare Mail</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>LSMinimumSystemVersion</key><string>13.5</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSHighResolutionCapable</key><true/>
<key>NSMicrophoneUsageDescription</key><string>Para dictar tus correos cuando pulses el micrófono.</string>
</dict></plist>
META
  plutil -lint "$app/Info.plist"
  mkdir "$app/Resources/es.lproj" "$app/Resources/en.lproj"
  echo 'NSMicrophoneUsageDescription = "Para dictar tus correos cuando pulses el micrófono.";' > "$app/Resources/es.lproj/InfoPlist.strings"
  echo 'NSMicrophoneUsageDescription = "To dictate your email when you press the microphone.";' > "$app/Resources/en.lproj/InfoPlist.strings"
  plutil -lint "$app"/Resources/*.lproj/InfoPlist.strings
  # The installer sets root as the owner. Everyone else must be able to read it.
  chmod -R u+rwX,go+rX,go-w package-root
  # Always install in Applications, even if another copy exists on the Mac.
  pkgbuild --analyze --root package-root component.plist
  plutil -replace 0.BundleIsRelocatable -bool NO component.plist
  pkg="iClare-Mail-macOS.pkg"
  build=(pkgbuild --root package-root --component-plist component.plist --install-location /Applications --identifier com.innovaly.iclaremail --version "$version")
  if (( signed )); then
    # Node keeps the signature of its publisher. Refuse any other build.
    codesign --verify --strict -R='anchor apple generic and certificate leaf[subject.OU] = "HX7739G8FX"' "$app/Resources/runtime/node"
    codesign --force --options runtime --timestamp --entitlements "$here/macos.entitlements" --sign "$ICLARE_APP_IDENTITY" "$bundle"
    codesign --verify --strict --verbose=2 "$bundle"
    build+=(--sign "$ICLARE_PKG_IDENTITY" --timestamp)
  fi
  "${build[@]}" "$pkg"
  pkgutil --expand-full "$pkg" unpacked
  node scripts/check-desktop.mjs "unpacked/Payload/iClare Mail.app/Contents/Resources/runtime"
  if (( signed )); then
    pkgutil --check-signature "$pkg"
    notary=(--keychain-profile "$ICLARE_NOTARY_PROFILE")
    if [[ -n "${ICLARE_NOTARY_KEYCHAIN:-}" ]]; then notary+=(--keychain "$ICLARE_NOTARY_KEYCHAIN"); fi
    xcrun notarytool submit "$pkg" "${notary[@]}" --wait --output-format json > notary-result.json
    if ! node -e 'process.exit(require("./notary-result.json").status === "Accepted" ? 0 : 1)'; then
      echo "Notarization not accepted. Review notary-result.json." >&2
      xcrun notarytool log "$(node -p 'require("./notary-result.json").id')" "${notary[@]}" >&2 || true
      exit 1
    fi
    xcrun stapler staple "$pkg"
    xcrun stapler validate "$pkg"
    spctl --assess --type install --verbose=2 "$pkg"
  fi
  mv "$pkg" packages/
  ;;
*) exit 1 ;;
esac
