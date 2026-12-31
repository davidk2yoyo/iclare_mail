import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
const node =
  process.platform === "win32"
    ? resolve(cwd, "node.exe")
    : process.platform === "darwin"
      ? resolve(cwd, "node")
      : process.execPath;
// Startup intentionally does not import providers and message parsers.
// Exercise the shipped dependency graph separately, without credentials.
execFileSync(
  node,
  [
    "--input-type=module",
    "-e",
    `
  await Promise.all([
    import("imapflow"), import("node-pop3"), import("nodemailer"),
    import("libmime"), import("./server/mail/eml.mjs"),
  ]);
`,
  ],
  { cwd, timeout: 30000 },
);
const server = spawn(node, ["server/local.mjs"], {
  cwd,
  env: { ...process.env, ICLARE_DESKTOP: "1" },
  timeout: process.env.ICLARE_VOICE_FIXTURE ? 150000 : 15000,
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
  for (const path of [
    "/api/mail/status",
    "/api/mail/inbox",
    "/api/ai/profile",
  ]) {
    assert.equal(
      (await fetch(url + path, { headers: { "x-iclare": "1" } })).status,
      403,
    );
  }
  // The sheet of a message: only this window can hold it, and it has no network.
  const sheet = await fetch(url + "/mail-frame.html");
  const policy = sheet.headers.get("content-security-policy");
  assert.equal(sheet.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.match(policy, /^default-src 'none';/);
  assert.match(policy, /sandbox allow-scripts$/);
  assert.match(policy, /img-src data:;/);
  const apart = (path) => fetch(url + path, { headers: { origin: "null" } });
  const font = await apart("/fonts/roboto.woff2");
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("access-control-allow-origin"), "*");
  for (const path of ["/", "/api/mail/inbox", "/desktop-ready"])
    assert.equal((await apart(path)).status, 403);
  const mail = await (
    await fetch(url + "/api/mail/inbox", {
      headers: {
        "x-iclare": "1",
        "sec-fetch-site": "same-origin",
        "x-iclare-launch": launch,
      },
    })
  ).json();
  assert.equal(mail.desktop, true);
  assert.deepEqual(mail.accounts, []);
  assert.deepEqual(mail.windows, {});
  assert.equal(
    (await (await fetch(url + "/desktop-ready")).json()).connected,
    true,
  );
  if (process.platform === "win32" && process.env.ICLARE_VOICE_FIXTURE) {
    const headers = {
      "x-iclare": "1",
      "x-iclare-launch": launch,
      "sec-fetch-site": "same-origin",
    };
    const p = await (await fetch(url + "/api/ai/profile", { headers })).json();
    assert.equal(p.nativeVoice, true);
    const sample = readFileSync(process.env.ICLARE_VOICE_FIXTURE);
    const i = sample.indexOf("data");
    const res = await fetch(url + "/api/ai/transcribe", {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "audio/pcm",
        "x-iclare-language": "en",
        "x-iclare-approve": "once",
        "x-iclare-viewer": p.viewer,
        "x-iclare-revision": p.revision,
      },
      body: sample.subarray(i + 8, i + 8 + sample.readUInt32LE(i + 4)),
    });
    assert.equal(res.status, 200);
    assert.match((await res.json()).text, /country/i);
    console.log("Verified local speech through the packaged desktop service");
  }
  server.stdin.end();
  assert.equal((await once(server, "exit"))[0], 0);
} finally {
  server.kill();
}
