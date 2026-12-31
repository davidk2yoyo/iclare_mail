// SPDX-License-Identifier: Apache-2.0
// Test packaging decisions only. Never call a real keychain or Apple service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const pkg = "iClare-Mail-macOS.pkg";
const signed = {
  ICLARE_SIGN_MACOS: "1",
  ICLARE_APP_IDENTITY: "Developer ID Application: Example (TEST123456)",
  ICLARE_PKG_IDENTITY: "Developer ID Installer: Example (TEST123456)",
  ICLARE_NOTARY_PROFILE: "dummy",
};
function pack(t, options) {
  const cwd = mkdtempSync(join(tmpdir(), "mac-package-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["bin", "desktop-out/runtime/server", "src-tauri/icons"])
    mkdirSync(join(cwd, dir), { recursive: true });
  for (const name of [
    "desktop-out/iclare-mail",
    "desktop-out/runtime/server/local.mjs",
    "desktop-out/runtime/node",
    "src-tauri/icons/icon.icns",
  ])
    writeFileSync(join(cwd, name), "fixture", { mode: 0o755 });
  const stub = `#!/bin/bash
set -eu
cmd=$(basename "$0")
echo "$cmd $*" >> calls
case "$cmd" in
  uname) if [[ $1 == -s ]]; then echo Darwin; else echo arm64; fi ;;
  node) if [[ $1 == -p ]]; then echo 0.36.0; elif [[ $1 == -e ]]; then exec "$REAL_NODE" "$@"; fi ;;
  pkgbuild) touch iClare-Mail-macOS.pkg ;;
  xcrun) if [[ $1 == notarytool ]]; then printf '{"status":"%s"}' "$ANSWER"; fi ;;
esac
`;
  for (const tool of [
    "uname",
    "node",
    "codesign",
    "plutil",
    "pkgbuild",
    "pkgutil",
    "spctl",
    "xcrun",
  ])
    writeFileSync(join(cwd, "bin", tool), stub, { mode: 0o755 });
  const result = spawnSync("bash", [resolve("distribution/package.sh")], {
    cwd,
    env: {
      PATH: join(cwd, "bin") + ":/usr/bin:/bin",
      REAL_NODE: process.execPath,
      ANSWER: "Accepted",
      ...options,
    },
    encoding: "utf8",
  });
  return {
    code: result.status,
    log: readFileSync(join(cwd, "calls"), "utf8"),
    error: result.stderr,
    output: existsSync(join(cwd, "packages", pkg)),
    native: existsSync(
      join(cwd, "package-root/iClare Mail.app/Contents/MacOS/iclare-mail"),
    ),
  };
}

const skip = process.platform === "win32";
test(
  "macOS unsigned builds stay local and never invoke the signing tools",
  { skip },
  (t) => {
    const r = pack(t, {});
    assert.equal(r.code, 0, r.error);
    assert.ok(r.output && r.native);
    assert.doesNotMatch(r.log, /codesign|xcrun|--sign/);
    assert.match(r.log, /BundleIsRelocatable -bool NO/);
  },
);
test(
  "macOS signing requires matching identities and an accepted notarization",
  { skip },
  (t) => {
    for (const opts of [
      { ICLARE_SIGN_MACOS: "1" },
      {
        ...signed,
        ICLARE_PKG_IDENTITY: "Developer ID Installer: Other (TEAM123456)",
      },
      { ...signed, ANSWER: "Invalid" },
    ]) {
      const r = pack(t, opts);
      assert.notEqual(r.code, 0);
      assert.equal(r.output, false);
      assert.doesNotMatch(r.log, /stapler/);
    }
    const ok = pack(t, signed);
    assert.equal(ok.code, 0, ok.error);
    assert.equal(ok.output, true);
    assert.match(
      ok.log,
      /codesign --verify .*HX7739G8FX.*runtime\/node.*codesign .*--options runtime.*--timestamp.*--entitlements .*Developer ID Application.*pkgbuild .*--sign Developer ID Installer.*notarytool submit.*stapler staple.*stapler validate.*spctl --assess/s,
    );
  },
);
