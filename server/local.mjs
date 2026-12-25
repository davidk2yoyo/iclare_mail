// Single-user local runtime. No public listener or plaintext key on disk.
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { aiRequest } from "./api.ts";
import worker from "../site-build/server/index.js";
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("./0001_ai.sql", import.meta.url), "utf8"));
const env = {
  localRuntime: true,
  ICLARE_VAULT_KEY: randomBytes(32).toString("base64"),
  DB: {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: () => sqlite.prepare(sql).get(...args),
        run: () => ({ meta: sqlite.prepare(sql).run(...args) }),
      }),
    }),
  },
};
import { mailGateway } from "./mail/gateway.mjs";
import { once } from "node:events";
import { checkpoints } from "./mail/cache.mjs";
async function windowsSessions() {
  const path = process.env.ICLARE_WINDOWS_SESSIONS;
  if (
    process.platform !== "win32" ||
    !path ||
    process.env.ICLARE_DESKTOP !== "1"
  )
    return;
  // The native parent provides exactly one 32-byte key over its private pipe.
  let key;
  while (!(key = process.stdin.read(32))) {
    if (process.stdin.readableEnded) throw Error("Missing session key");
    await once(process.stdin, "readable");
  }
  try {
    const store = checkpoints(path, key.toString("base64"));
    try {
      // Validate existing ciphertext before offering to overwrite any records.
      store.sessions();
      return store;
    } catch {
      store.close();
    }
  } catch {
    // The UI explicitly reports unavailable storage and offers session-only use.
    return;
  } finally {
    key.fill(0);
  }
}
const vault = await windowsSessions();
const mail = mailGateway(process.env, undefined, undefined, vault);
const origin = "http://127.0.0.1:4198";
// Sent once to the native parent via its private stdout pipe, never via a URL.
const launch =
  process.env.ICLARE_DESKTOP === "1" ? randomBytes(32).toString("hex") : "";
let connected = false;
createServer(async (req, res) => {
  try {
    if (
      req.headers.host !== "127.0.0.1:4198" ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      res.writeHead(403).end();
      return;
    }
    const path = new URL(origin + req.url).pathname;
    if (launch && path === "/desktop-ready") {
      res
        .writeHead(200, {
          "content-type": "application/json",
          "cache-control": "no-store",
        })
        .end(JSON.stringify({ connected, vault: !!vault }));
      return;
    }
    if (
      launch &&
      path.startsWith("/api/") &&
      !(req.method === "GET" && path === "/api/mail/callback") &&
      req.headers["x-iclare-launch"] !== launch
    ) {
      res.writeHead(403).end();
      return;
    }
    const request = new Request(origin + req.url, {
      method: req.method,
      headers: req.headers,
      ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
    });
    const response = path.startsWith("/api/mail/")
      ? await mail.request(request)
      : path.startsWith("/api/ai/")
        ? await aiRequest(request, env, "local-single-user")
        : await worker.fetch(request, env);
    if (path === "/api/mail/status" && response.ok) connected = true;
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      "x-frame-options": "DENY",
    });
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500).end();
  }
}).listen(4198, "127.0.0.1", () =>
  console.log(launch ? origin + " " + launch : origin),
);
// Exit if the desktop parent disappears, including an unexpected termination.
if (process.env.ICLARE_DESKTOP === "1")
  process.stdin.resume().on("end", () => process.exit());
