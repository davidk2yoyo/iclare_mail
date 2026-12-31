// SPDX-License-Identifier: Apache-2.0
// Open the real application three times on a disposable runner: it creates its
// key, finds it again, and leaves saved data alone when the key is missing.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

assert.ok(
  process.env.GITHUB_ACTIONS === "true" &&
    process.env.RUNNER_ENVIRONMENT === "github-hosted",
  "Run only on a GitHub-hosted runner",
);
const mac = process.platform === "darwin";
assert.ok(mac || process.platform === "linux");
const [exe] = process.argv.slice(2);
assert.ok(existsSync(exe), "Missing application: " + exe);
const app = "com.innovaly.iclaremail";
const data = join(
  homedir(),
  mac ? "Library/Application Support" : ".local/share",
  app,
);
const file = join(data, "mail-sessions.sqlite");
const url = "http://127.0.0.1:4198";
const answers = () =>
  fetch(url + "/desktop-ready", { signal: AbortSignal.timeout(2000) })
    .then((res) => res.json())
    .catch(() => undefined);

async function open(vault) {
  assert.equal(await answers(), undefined, "Port 4198 is busy");
  // A person's Mac has no Node on PATH. The application must bring its own.
  const env = { ...process.env };
  if (mac) env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  const child = spawn(exe, [], { env, stdio: "inherit" });
  let code;
  child.once("exit", (status, signal) => (code = status ?? signal));
  try {
    let state;
    for (const end = Date.now() + 90000; Date.now() < end; await sleep(500)) {
      assert.equal(code, undefined, "The application closed: " + code);
      state = await answers();
      if (state?.connected) break;
    }
    assert.equal(state?.connected, true, "The window did not load the inbox");
    assert.equal(state.vault, vault, "Protected storage: " + state.vault);
  } finally {
    child.kill();
  }
  // The local service has to end with its window.
  for (let i = 0; i < 40 && (await answers()); i++) await sleep(250);
  assert.equal(await answers(), undefined, "The local service kept running");
}
const digest = () =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

assert.ok(!existsSync(file), "This test needs a clean profile");
await open(true);
assert.ok(existsSync(file));
assert.equal(statSync(data).mode & 0o77, 0, "The folder must be private");
console.log("Created the key in the system store");
await open(true);
console.log("Found the same key after a restart");
const before = digest();
execFileSync(
  mac ? "security" : "secret-tool",
  mac ? ["delete-generic-password", "-s", app] : ["clear", "application", app],
  { stdio: "ignore" },
);
await open(false);
assert.equal(digest(), before);
console.log("Without the key the saved data stays untouched");
