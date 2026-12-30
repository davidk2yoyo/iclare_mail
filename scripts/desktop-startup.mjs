// SPDX-License-Identifier: Apache-2.0
// Timings cover a fresh local process through the decrypted inbox response.
// No provider connections, WebView, native shell or OS keychain involved.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkpoints, identity } from "../server/mail/cache.mjs";

const folder = mkdtempSync(join(tmpdir(), "iclare-cold-"));
const env = {
  ...process.env,
  ICLARE_WINDOWS_SESSIONS: "",
  ICLARE_DESKTOP: "1",
  ICLARE_MAIL_HOSTS: "imap.example.test",
  ICLARE_CACHE_PATH: join(folder, "fixture.sqlite"),
  ICLARE_CACHE_KEY: randomBytes(32).toString("base64"),
};
const legacy = process.argv.includes("--status-first");
async function run() {
  const start = performance.now();
  const server = spawn(process.execPath, ["server/local.mjs"], {
    env,
    timeout: 15000,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exit = once(server, "exit");
  try {
    const [line] = await Promise.race([once(server.stdout, "data"), exit]);
    const ready = performance.now() - start;
    const [url, token] = String(line).trim().split(" ");
    assert.equal(url, "http://127.0.0.1:4198");
    const get = async (path) => {
      const res = await fetch(url + "/api/mail/" + path, {
        headers: { "x-iclare": "1", "x-iclare-launch": token },
      });
      assert.equal(res.status, 200);
      return res.json();
    };
    if (legacy) await get("status");
    const { accounts, windows } = await get("inbox");
    const inbox = performance.now() - start;
    assert.equal(accounts.length, 4);
    for (const { id, address } of accounts) {
      assert.equal(windows[id].rows.length, 100);
      assert.equal(windows[id].rows[0].subject, "Mail for " + address);
    }
    server.stdin.end();
    assert.equal((await exit)[0], 0);
    return { ready, inbox };
  } finally {
    server.kill();
  }
}

try {
  const db = checkpoints(env.ICLARE_CACHE_PATH, env.ICLARE_CACHE_KEY);
  for (let i = 0; i < 4; i++) {
    const address = "reader" + i + "@example.test";
    const a = {
      kind: "imap",
      host: env.ICLARE_MAIL_HOSTS,
      address,
      password: "fictional",
      remember: true,
    };
    const id = identity(a);
    db.remember(id, a);
    db.commit(id, undefined, {
      epoch: "1",
      rows: Array.from({ length: 100 }, (_, n) => ({
        id: String(100 - n),
        date: Date.now(),
        from: "sender@example.test",
        subject: "Mail for " + address,
        unread: true,
      })),
    });
  }
  db.close();
  const samples = [];
  for (let i = 0; i < 9; i++) samples.push(await run());
  const median = (key) =>
    Math.round(samples.map((s) => s[key]).sort((a, b) => a - b)[4]);
  console.log({
    processes: samples.length,
    legacy,
    readyMs: median("ready"),
    inboxMs: median("inbox"),
  });
} finally {
  rmSync(folder, { recursive: true, force: true });
}
