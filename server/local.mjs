// Single-user local runtime. No public listener or plaintext key on disk.
import { localSpeech } from "./speech.mjs";
import { desktopAi, localAi } from "./ai-store.mjs";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import worker from "../site-build/server/index.js";
import { mailGateway } from "./mail/gateway.mjs";
import { once } from "node:events";
import { checkpoints } from "./mail/cache.mjs";
async function savedSessions() {
  // Set by the native parent once the system store (DPAPI, Keychain or Secret
  // Service) has returned the key.
  const path = process.env.ICLARE_SESSIONS;
  if (!path || process.env.ICLARE_DESKTOP !== "1") return;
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
      return {
        store,
        ai: localAi(join(dirname(path), "ai-profiles.sqlite"), key),
      };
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
const protectedStores = await savedSessions();
const vault = protectedStores?.store;
const { env } = protectedStores?.ai ?? localAi();
const mail = mailGateway(
  process.env,
  undefined,
  undefined,
  vault,
  desktopAi(env),
);
const origin = "http://127.0.0.1:4198";
// Sent once to the native parent via its private stdout pipe, never via a URL.
const launch =
  process.env.ICLARE_DESKTOP === "1" ? randomBytes(32).toString("hex") : "";
if (launch) env.dictate = localSpeech();
let connected = false;
createServer(async (req, res) => {
  try {
    if (
      req.headers.host !== "127.0.0.1:4198" ||
      (req.headers.origin &&
        req.headers.origin !== origin &&
        // The isolated sheet of a message has no origin and only asks for fonts.
        !(
          req.headers.origin === "null" &&
          req.method === "GET" &&
          /^\/fonts\/[a-z0-9-]+\.woff2$/.test(req.url)
        ))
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
    if (path === "/mcp") {
      const response = await mail.mcp(
        new Request(origin + req.url, {
          method: req.method,
          headers: req.headers,
          ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
        }),
      );
      res
        .writeHead(response.status, Object.fromEntries(response.headers))
        .end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (
      launch &&
      path.startsWith("/api/") &&
      !(
        req.method === "GET" &&
        ["/api/mail/callback", "/api/mail/connected"].includes(path)
      ) &&
      req.headers["x-iclare-launch"] !== launch
    ) {
      res.writeHead(403).end();
      return;
    }
    const controller = new AbortController();
    res.once("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    const request = new Request(origin + req.url, {
      signal: controller.signal,
      method: req.method,
      headers: req.headers,
      ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
    });
    const response = path.startsWith("/api/mail/")
      ? await mail.request(request)
      : path.startsWith("/api/ai/")
        ? await mail.requestAi(request)
        : await worker.fetch(request, env);
    if (
      (path === "/api/mail/status" || path === "/api/mail/inbox") &&
      response.ok
    )
      connected = true;
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      "x-frame-options": path === "/mail-frame.html" ? "SAMEORIGIN" : "DENY",
    });
    if (
      response.body &&
      response.headers.get("content-type") === "application/x-ndjson"
    ) {
      const reader = response.body.getReader();
      try {
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      } finally {
        res.end();
      }
    } else res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500).end();
  }
}).listen(4198, "127.0.0.1", () =>
  console.log(launch ? origin + " " + launch : origin),
);
// Exit if the desktop parent disappears, including an unexpected termination.
if (process.env.ICLARE_DESKTOP === "1")
  process.stdin.resume().on("end", () => process.exit());
