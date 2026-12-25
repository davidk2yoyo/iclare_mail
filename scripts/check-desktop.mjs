import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
const cwd = process.argv[2] ?? "desktop-out/runtime";
const files = readdirSync(join(cwd, "node_modules"), { recursive: true });
for (const file of files) {
  assert.doesNotMatch(
    file.replaceAll("\\", "/"),
    /(^|\/)(?:benchmarks?|tests?|fixtures?|examples?|\.bin|\.github)(\/|$)/i,
    "Development files in desktop runtime: " + file,
  );
}
assert.ok(files.some((f) => f.replaceAll("\\", "/") === "pino/pino.js"));
assert.ok(!files.some((f) => f.endsWith("generate-benchmark-doc.js")));
const node = process.platform === "win32" ? resolve(cwd, "node.exe") : process.execPath;
const server = spawn(node, ["server/local.mjs"], {
  cwd,
  env: { ...process.env, ICLARE_DESKTOP: "1" },
  timeout: 15000,
  stdio: ["pipe", "pipe", "inherit"],
});
try {
  const line = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit"),
  ]);
  const [origin, launch] = String(line[0]).trim().split(" ");
  assert.equal(origin, "http://127.0.0.1:4198");
  assert.match(launch, /^[0-9a-f]{64}$/);
  const url = "http://127.0.0.1:4198";
  assert.match(await (await fetch(url)).text(), /assets\/desktop-/);
  for (const path of ["/api/mail/status", "/api/ai/profile"]) {
    assert.equal((await fetch(url + path, {headers: {"x-iclare":"1"}})).status, 403);
  }
  const mail = await (
    await fetch(url + "/api/mail/status", {
      headers: { "x-iclare": "1", "sec-fetch-site": "same-origin", "x-iclare-launch": launch },
    })
  ).json();
  assert.equal(mail.desktop, true);
  assert.deepEqual(mail.accounts, []);
  server.stdin.end();
  assert.equal((await once(server, "exit"))[0], 0);
} finally {
  server.kill();
}
