import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const server = spawn(process.execPath, ["server/local.mjs"], {
  cwd: "desktop-out/runtime",
  env: { ...process.env, ICLARE_DESKTOP: "1" },
  timeout: 15000,
  stdio: ["pipe", "pipe", "inherit"],
});
try {
  const line = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit"),
  ]);
  assert.equal(String(line[0]).trim(), "http://127.0.0.1:4198");
  const url = "http://127.0.0.1:4198";
  assert.match(await (await fetch(url)).text(), /iClare/);
  const mail = await (
    await fetch(url + "/api/mail/status", {
      headers: { "x-iclare": "1", "sec-fetch-site": "same-origin" },
    })
  ).json();
  assert.equal(mail.desktop, true);
  assert.deepEqual(mail.accounts, []);
  server.stdin.end();
  assert.equal((await once(server, "exit"))[0], 0);
} finally {
  server.kill();
}
