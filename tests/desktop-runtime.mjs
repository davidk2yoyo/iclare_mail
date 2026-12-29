// The Windows package copies an explicit list of files. A new module that is
// not on it leaves the installed app without a server.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import { serverFiles } from "../scripts/desktop-runtime.mjs";
test("Every file the desktop server imports is packaged", () => {
  const seen = new Set();
  function follow(file) {
    if (seen.has(file)) return;
    seen.add(file);
    // Compiled by the build step. It has no local imports of its own.
    if (file.startsWith("site-build/")) return;
    assert.ok(existsSync(file), file);
    for (const [, path] of readFileSync(file, "utf8").matchAll(
      /(?:^|\n)\s*(?:import|export)\s(?!type\b)[^;]*?from\s*"(\.[^"]+)"/g,
    ))
      follow(posix.join(posix.dirname(file), path));
  }
  follow("server/local.mjs");
  assert.ok(seen.has("server/mail/store.mjs"));
  assert.deepEqual(
    [...seen].filter((f) => !serverFiles.includes(f)),
    [],
  );
});
