// SPDX-License-Identifier: Apache-2.0
// Tools from other services that the person connects to Clara, through MCP.
// Nothing is connected until they add it. Each tool asks before it is used,
// unless the person chose otherwise for one that only reads. Keys stay in the
// encrypted store and never travel to the screen or to the AI.
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, extname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { version } from "../../src/desktop-version.ts";
const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const modern = "2026-07-28";
const meta = "io.modelcontextprotocol/";
const self = { name: "iclare-mail", title: "iClare Mail", version };
const most = 2 * 1024 * 1024;
const fail = (code) => {
  throw Error("link:" + code);
};
const clean = (s, max) =>
  String(s ?? "")
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .trim()
    .slice(0, max);
const line = (s, max) =>
  clean(s, max * 2)
    .replace(/\s+/g, " ")
    .slice(0, max);
const loopback = (u) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
/** Only encrypted addresses, or a program on this same computer. */
export function safeUrl(value, local = true) {
  let u;
  try {
    u = new URL(value);
  } catch {
    fail("address");
  }
  if (
    String(value).length > 2000 ||
    u.username ||
    u.password ||
    !(
      u.protocol === "https:" ||
      (local && u.protocol === "http:" && loopback(u))
    )
  )
    fail("address");
  u.hash = "";
  return u;
}
const trimmed = (s) => String(s).replace(/\/$/, "");
/** Reads JSON, or the event stream some servers answer with. */
async function messages(r, wanted) {
  const type = r.headers.get("content-type") ?? "";
  if (!r.body) return;
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    size = 0;
  const events = type.includes("text/event-stream");
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) {
        size += value.length;
        if (size > most) fail("size");
        text += decoder.decode(value, { stream: true });
      }
      if (events) {
        const parts = (done ? text + "\n\n" : text).split(/\r?\n\r?\n/);
        text = parts.pop();
        for (const p of parts) {
          const data = p
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""))
            .join("\n");
          if (!data) continue;
          let m;
          try {
            m = JSON.parse(data);
          } catch {
            continue;
          }
          if (m?.id === wanted && (m.result || m.error)) return m;
        }
      }
      if (done) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  if (events || !text.trim()) return;
  try {
    return JSON.parse(text);
  } catch {
    fail("answer");
  }
}
// A program gets what it needs to start, never this app's own settings.
const passed =
  process.platform === "win32"
    ? "APPDATA COMSPEC HOMEDRIVE HOMEPATH LOCALAPPDATA PATH PATHEXT PROCESSOR_ARCHITECTURE PROGRAMDATA PROGRAMFILES SYSTEMDRIVE SYSTEMROOT TEMP TMP USERNAME USERPROFILE WINDIR"
    : "HOME LANG LOGNAME PATH SHELL TERM TMPDIR USER";
function surroundings(extra) {
  const keep = new Set(passed.split(" "));
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([k]) => keep.has(k.toUpperCase())),
    ),
    ...extra,
  };
}
/** Where the program is, so that no shell has to look for it. */
export function locateProgram(command, env, platform = process.platform) {
  const windows = platform === "win32";
  const path = Object.entries(env).find(([k]) => /^path$/i.test(k))?.[1] ?? "";
  const folders =
    isAbsolute(command) || /[\\/]/.test(command)
      ? [""]
      : path.split(delimiter).filter(isAbsolute);
  const ends =
    windows && !extname(command) ? [".exe", ".cmd", ".bat", ".com"] : [""];
  for (const f of folders)
    for (const e of ends) {
      const file = f ? join(f, command + e) : command + e;
      if (existsSync(file)) return file;
    }
  fail("missing");
}
const digest = (t) =>
  createHash("sha256")
    .update(JSON.stringify([t.description, t.input, t.reads]))
    .digest("base64url")
    .slice(0, 16);
/** "query*: string, limit: integer" for the AI, from a JSON Schema. */
export function shape(schema) {
  const all = schema?.properties;
  if (!all || typeof all !== "object") return "";
  const must = new Set(Array.isArray(schema.required) ? schema.required : []);
  return Object.entries(all)
    .slice(0, 24)
    .map(([k, v]) => {
      const type = Array.isArray(v?.enum)
        ? v.enum.slice(0, 8).join("|")
        : Array.isArray(v?.type)
          ? v.type[0]
          : (v?.type ?? "any");
      const about = line(v?.description, 60);
      return (
        line(k, 60) +
        (must.has(k) ? "*" : "") +
        ": " +
        line(type, 80) +
        (about ? " (" + about + ")" : "")
      );
    })
    .join(", ");
}
export function toolLinks({
  store,
  send = fetch,
  open,
  redirect,
  launch = spawn,
  patience = 60000,
}) {
  let items = store.feature("links", "app")?.items ?? [];
  const live = new Map(),
    pending = new Map();
  const save = () => store.writeFeature("links", "app", { items });
  const get = (id) => items.find((i) => i.id === id) ?? fail("unknown");
  const view = (i) => ({
    id: i.id,
    name: i.name,
    kind: i.kind,
    where: i.kind === "web" ? new URL(i.url).host : i.command,
    on: i.on,
    needs: i.needs,
    tools: i.tools.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      input: shape(t.input),
      reads: t.reads,
      use: t.use,
    })),
    uses: i.uses ?? [],
  });
  const list = () => ({ items: items.map(view), persistent: store.persistent });

  // ---- Talking to a service on the web
  async function post(item, body, { session, extra = {}, retried } = {}) {
    if (item.auth?.access && item.auth.expires < Date.now() + 30000)
      await renew(item);
    const secret = item.auth?.access
      ? ["authorization", "Bearer " + item.auth.access]
      : item.key &&
        (item.header
          ? [item.header, item.key]
          : ["authorization", "Bearer " + item.key]);
    let r;
    try {
      r = await send(item.url, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(session?.id ? { "mcp-session-id": session.id } : {}),
          ...(session?.version
            ? { "mcp-protocol-version": session.version }
            : {}),
          ...extra,
          ...(secret ? { [secret[0]]: secret[1] } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(patience),
      });
    } catch (e) {
      fail(e.name === "TimeoutError" ? "timeout" : "offline");
    }
    if (r.status === 401 && item.auth?.refresh && !retried) {
      r.body?.cancel().catch(() => {});
      await renew(item);
      return post(item, body, { session, extra, retried: true });
    }
    return r;
  }
  class Sign extends Error {
    constructor(header) {
      super("link:sign");
      this.header = header ?? "";
    }
  }
  async function exchange(item, session, method, params) {
    const id = randomUUID();
    const now = session.modern;
    const r = await post(
      item,
      {
        jsonrpc: "2.0",
        id,
        method,
        params: now
          ? {
              ...params,
              _meta: {
                [meta + "protocolVersion"]: modern,
                [meta + "clientInfo"]: self,
                [meta + "clientCapabilities"]: {},
              },
            }
          : params,
      },
      {
        session,
        extra: now
          ? {
              "mcp-method": method,
              ...(params?.name ? { "mcp-name": params.name } : {}),
            }
          : {},
      },
    );
    if (r.status === 401) {
      r.body?.cancel().catch(() => {});
      throw new Sign(r.headers.get("www-authenticate"));
    }
    if (r.status === 404 && session.id) {
      r.body?.cancel().catch(() => {});
      fail("session");
    }
    if (r.status === 403) fail("denied");
    if (r.status === 429) fail("busy");
    if (r.status >= 500) fail("offline");
    const m = await messages(r, id);
    if (!m || (!m.result && !m.error)) fail("answer");
    return { m, r };
  }
  const old = {
    protocolVersion: versions[0],
    capabilities: {},
    clientInfo: self,
  };
  async function openWeb(item) {
    const { m, r } = await exchange(item, {}, "initialize", old);
    if (m.error) {
      // A server of the newest generation has no greeting.
      if (
        [-32022, -32601].includes(m.error.code) ||
        JSON.stringify(m.error.data ?? "").includes(modern)
      )
        return { modern: true, version: modern };
      fail("answer");
    }
    if (!versions.includes(m.result.protocolVersion)) fail("version");
    const session = {
      version: m.result.protocolVersion,
      id: r.headers.get("mcp-session-id") ?? undefined,
    };
    const ready = await post(
      item,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { session },
    );
    ready.body?.cancel().catch(() => {});
    return session;
  }

  // ---- Talking to a program on this computer
  async function openProgram(item) {
    const env = surroundings(item.env);
    const file = locateProgram(item.command, env);
    const batch = /\.(?:cmd|bat)$/i.test(file);
    // Windows runs these through its shell, which would interpret such signs.
    if (batch && [file, ...item.args].some((a) => /["&|<>^%!\r\n]|\\$/.test(a)))
      fail("signs");
    const child = launch(
      batch ? '"' + file + '"' : file,
      batch ? item.args.map((a) => '"' + a + '"') : item.args,
      {
        env,
        shell: batch,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    const waiting = new Map();
    const session = { child, idle: undefined };
    const end = () => {
      if (live.get(item.id) === session) live.delete(item.id);
      clearTimeout(session.idle);
      for (const w of waiting.values()) w.reject(Error("link:closed"));
      waiting.clear();
    };
    child.on("error", end);
    child.on("exit", end);
    child.stdin.on("error", () => {});
    const write = (m) => child.stdin.write(JSON.stringify(m) + "\n");
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on("line", (raw) => {
      if (raw.length > most) return child.kill();
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (m?.method && m.id !== undefined)
        return write(
          m.method === "ping"
            ? { jsonrpc: "2.0", id: m.id, result: {} }
            : {
                jsonrpc: "2.0",
                id: m.id,
                error: { code: -32601, message: "Not available" },
              },
        );
      const w = waiting.get(m?.id);
      if (!w) return;
      waiting.delete(m.id);
      w.resolve(m);
    });
    session.ask = (method, params) => {
      clearTimeout(session.idle);
      session.idle = setTimeout(() => stop(item.id), 600000);
      session.idle.unref?.();
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(Error("link:timeout"));
        }, patience);
        const over = (f) => (v) => {
          clearTimeout(timer);
          f(v);
        };
        waiting.set(id, { resolve: over(resolve), reject: over(reject) });
        write({ jsonrpc: "2.0", id, method, params });
      });
    };
    try {
      const m = await session.ask("initialize", old);
      if (m.error) fail("answer");
      write({ jsonrpc: "2.0", method: "notifications/initialized" });
    } catch (e) {
      child.stdin.end();
      child.kill();
      throw e;
    }
    return session;
  }
  function stop(id) {
    const s = live.get(id);
    live.delete(id);
    clearTimeout(s?.idle);
    s?.child?.stdin.end();
    s?.child?.kill();
  }
  async function ask(item, method, params, again = true) {
    let session = live.get(item.id);
    if (!session) {
      session =
        item.kind === "web" ? await openWeb(item) : await openProgram(item);
      live.set(item.id, session);
    }
    try {
      const m = session.ask
        ? await session.ask(method, params)
        : (await exchange(item, session, method, params)).m;
      if (m.error) {
        if (method === "tools/call")
          return {
            isError: true,
            content: [{ type: "text", text: String(m.error.message ?? "") }],
          };
        fail("answer");
      }
      return m.result;
    } catch (e) {
      // An expired session never reached the tool, so it is safe to repeat.
      if (e.message === "link:session" && again) {
        live.delete(item.id);
        return ask(item, method, params, false);
      }
      throw e;
    }
  }
  /** What the service offers now. A tool that changed asks again. */
  async function learn(item) {
    const found = [];
    let cursor;
    for (let page = 0; page < 10 && found.length < 200; page++) {
      const r = await ask(item, "tools/list", cursor ? { cursor } : {});
      for (const t of Array.isArray(r.tools) ? r.tools : []) {
        if (!/^[\w./:-]{1,128}$/.test(t?.name ?? "") || found.length >= 200)
          continue;
        const input =
          JSON.stringify(t.inputSchema ?? {}).length <= 16000
            ? (t.inputSchema ?? {})
            : { properties: {} };
        const tool = {
          name: t.name,
          title: line(t.title ?? t.annotations?.title ?? t.name, 80),
          description: line(t.description, 400),
          input,
          reads: t.annotations?.readOnlyHint === true,
        };
        tool.mark = digest(tool);
        const before = item.tools.find((x) => x.name === tool.name);
        tool.use =
          before?.use === "auto" && before.mark !== tool.mark
            ? "ask"
            : (before?.use ?? "ask");
        found.push(tool);
      }
      cursor = typeof r.nextCursor === "string" ? r.nextCursor : undefined;
      if (!cursor) break;
    }
    item.tools = found;
    delete item.needs;
  }

  // ---- Signing in, for services that ask for it
  async function json(url, options = {}) {
    let r;
    try {
      r = await send(String(url), {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        ...options,
        headers: { accept: "application/json", ...options.headers },
      });
    } catch {
      return;
    }
    if (!r.ok) {
      r.body?.cancel().catch(() => {});
      return;
    }
    return messages(r).catch(() => undefined);
  }
  async function discover(item, header) {
    const url = new URL(item.url);
    const local = loopback(url);
    const path = url.pathname === "/" ? "" : trimmed(url.pathname);
    const named = /resource_metadata="?([^",\s]+)/i.exec(header)?.[1];
    const places = [
      ...(named ? [safeUrl(named, local)] : []),
      new URL("/.well-known/oauth-protected-resource" + path, url),
      new URL("/.well-known/oauth-protected-resource", url),
    ];
    let about;
    for (const p of places)
      if ((about = await json(p))?.authorization_servers?.length) break;
    if (about?.resource) {
      const r = safeUrl(about.resource, local);
      // A service can only ask for access to itself.
      if (
        r.origin !== url.origin ||
        !(url.pathname + "/").startsWith(trimmed(r.pathname) + "/")
      )
        fail("auth");
    }
    const issuer = safeUrl(
      about?.authorization_servers?.[0] ?? url.origin,
      local,
    );
    const at = issuer.pathname === "/" ? "" : trimmed(issuer.pathname);
    let server;
    for (const p of [
      "/.well-known/oauth-authorization-server" + at,
      "/.well-known/openid-configuration" + at,
      at + "/.well-known/openid-configuration",
    ])
      if ((server = await json(new URL(p, issuer)))?.token_endpoint) break;
    if (
      !server?.token_endpoint ||
      !server.authorization_endpoint ||
      (about && trimmed(server.issuer) !== trimmed(issuer.href)) ||
      !server.code_challenge_methods_supported?.includes("S256")
    )
      fail("auth");
    const scopes =
      /scope="([^"]*)"/i.exec(header)?.[1] ??
      about?.scopes_supported?.join(" ") ??
      "";
    return {
      issuer: server.issuer,
      strict: server.authorization_response_iss_parameter_supported === true,
      resource: about?.resource ?? trimmed(url.href),
      authorize: safeUrl(server.authorization_endpoint, local).href,
      token: safeUrl(server.token_endpoint, local).href,
      register:
        server.registration_endpoint &&
        safeUrl(server.registration_endpoint, local).href,
      methods: server.token_endpoint_auth_methods_supported ?? [
        "client_secret_basic",
      ],
      scope: [
        ...new Set([
          ...scopes.split(" ").filter(Boolean),
          ...(server.scopes_supported?.includes("offline_access")
            ? ["offline_access"]
            : []),
        ]),
      ].join(" "),
    };
  }
  /** Opens the service's own page. The password never passes through here. */
  async function sign(item, header = "", own) {
    const site = await discover(item, header);
    let client = own?.client_id
      ? {
          id: clean(own.client_id, 500),
          secret: clean(own.client_secret, 2000),
        }
      : item.auth?.issuer === site.issuer && item.auth.client;
    if (!client) {
      if (!site.register) {
        item.needs = "client";
        return;
      }
      const method = ["none", "client_secret_post", "client_secret_basic"].find(
        (m) => site.methods.includes(m),
      );
      const made = await json(site.register, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "iClare Mail",
          redirect_uris: [redirect],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: method ?? "none",
          application_type: "native",
        }),
      });
      if (typeof made?.client_id !== "string") {
        item.needs = "client";
        return;
      }
      client = {
        id: made.client_id,
        secret:
          typeof made.client_secret === "string" ? made.client_secret : "",
        method: made.token_endpoint_auth_method ?? method,
      };
    }
    const verifier = randomBytes(48).toString("base64url"),
      state = randomBytes(32).toString("base64url");
    for (const [k, p] of pending)
      if (p.item === item.id || p.until < Date.now()) pending.delete(k);
    pending.set(state, {
      item: item.id,
      verifier,
      client,
      site,
      until: Date.now() + 600000,
    });
    const url = new URL(site.authorize);
    for (const [k, v] of Object.entries({
      response_type: "code",
      client_id: client.id,
      redirect_uri: redirect,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      state,
      resource: site.resource,
      ...(site.scope ? { scope: site.scope } : {}),
    }))
      url.searchParams.set(k, v);
    item.needs = "sign";
    await open(url.href);
  }
  async function tokens(site, client, fields) {
    const body = new URLSearchParams({ ...fields, resource: site.resource });
    const headers = { "content-type": "application/x-www-form-urlencoded" };
    const basic =
      client.secret &&
      (client.method
        ? client.method === "client_secret_basic"
        : !site.methods.includes("client_secret_post"));
    if (basic)
      headers.authorization =
        "Basic " +
        Buffer.from(
          encodeURIComponent(client.id) +
            ":" +
            encodeURIComponent(client.secret),
        ).toString("base64");
    else {
      body.set("client_id", client.id);
      if (client.secret) body.set("client_secret", client.secret);
    }
    const r = await json(site.token, { method: "POST", headers, body });
    if (
      typeof r?.access_token !== "string" ||
      !r.access_token ||
      !/^bearer$/i.test(r.token_type ?? "bearer")
    )
      return;
    return {
      ...site,
      client,
      access: r.access_token,
      refresh:
        typeof r.refresh_token === "string"
          ? r.refresh_token
          : fields.refresh_token,
      expires:
        Number(r.expires_in) > 0
          ? Date.now() + Number(r.expires_in) * 1000
          : Number.MAX_SAFE_INTEGER,
    };
  }
  const renewing = new Map();
  async function renew(item) {
    const running = renewing.get(item.id);
    if (running) return running;
    const job = (async () => {
      const { client, refresh, access, expires, ...site } = item.auth;
      const next =
        refresh &&
        (await tokens(site, client, {
          grant_type: "refresh_token",
          refresh_token: refresh,
        }));
      if (!next) {
        item.auth = { ...site, client };
        item.needs = "sign";
        save();
        throw Error("link:sign");
      }
      item.auth = next;
      save();
    })().finally(() => renewing.delete(item.id));
    renewing.set(item.id, job);
    return job;
  }
  /** The service sends the browser back here, once. */
  async function finish(params) {
    const p = pending.get(params.get("state"));
    pending.delete(params.get("state"));
    const code = params.get("code"),
      iss = params.get("iss");
    if (
      !p ||
      p.until < Date.now() ||
      !code ||
      params.has("error") ||
      (iss ? trimmed(iss) !== trimmed(p.site.issuer) : p.site.strict)
    )
      fail("auth");
    const item = get(p.item);
    const auth = await tokens(p.site, p.client, {
      grant_type: "authorization_code",
      code,
      code_verifier: p.verifier,
      redirect_uri: redirect,
    });
    if (!auth) fail("auth");
    item.auth = auth;
    live.delete(item.id);
    await learn(item);
    save();
    return item.name;
  }
  /** Reads the tools, or starts signing in when the service asks for it. */
  async function connect(item, own) {
    try {
      if (own) throw new Sign("");
      await learn(item);
    } catch (e) {
      if (item.kind === "web" && e.message === "link:sign") {
        if (item.key && !own) fail("key");
        return sign(item, e.header, own);
      }
      throw e;
    }
  }
  const pairs = (v) => {
    if (v === undefined) return {};
    if (!v || typeof v !== "object" || Array.isArray(v)) fail("invalid");
    const all = Object.entries(v);
    if (
      all.length > 20 ||
      all.some(
        ([k, x]) =>
          !/^[A-Za-z_]\w{0,80}$/.test(k) ||
          typeof x !== "string" ||
          x.length > 4000 ||
          /[\0\r\n]/.test(x),
      )
    )
      fail("invalid");
    return Object.fromEntries(all);
  };
  function fresh(b) {
    const name = line(b.name, 40);
    if (!name || items.length >= 20) fail(name ? "many" : "invalid");
    const base = { id: randomUUID(), name, on: true, tools: [], uses: [] };
    if (b.url !== undefined) {
      const key = b.key === undefined ? "" : String(b.key).trim();
      const header = b.header ? String(b.header).trim().toLowerCase() : "";
      if (
        key.length > 8000 ||
        /[^\x20-\x7e]/.test(key) ||
        (header &&
          (!/^[a-z][a-z0-9-]{1,60}$/.test(header) ||
            /^(?:host|content-|mcp-|accept|cookie|connection|transfer-)/.test(
              header,
            )))
      )
        fail("invalid");
      return {
        ...base,
        kind: "web",
        url: safeUrl(String(b.url).trim()).href,
        ...(key ? { key } : {}),
        ...(header ? { header } : {}),
      };
    }
    const command = String(b.command ?? "").trim();
    const args = b.args ?? [];
    if (
      !command ||
      command.length > 500 ||
      /[\0\r\n]/.test(command) ||
      !Array.isArray(args) ||
      args.length > 40 ||
      args.some(
        (a) => typeof a !== "string" || a.length > 2000 || /[\0\r\n]/.test(a),
      )
    )
      fail("invalid");
    return { ...base, kind: "program", command, args, env: pairs(b.env) };
  }
  /** The app's own screen is the only caller. */
  async function admin(b) {
    if (b.op === "list") return list();
    if (b.op === "add") {
      const item = fresh(b);
      try {
        await connect(item);
      } catch (e) {
        stop(item.id);
        throw e;
      }
      items = [...items, item];
      save();
      return { ...list(), added: item.id };
    }
    const item = get(b.id);
    if (b.op === "remove") {
      stop(item.id);
      items = items.filter((i) => i !== item);
      for (const [k, p] of pending) if (p.item === item.id) pending.delete(k);
    } else if (b.op === "refresh" || b.op === "sign") {
      stop(item.id);
      const own =
        b.op === "sign" && b.client_id
          ? { client_id: b.client_id, client_secret: b.client_secret }
          : undefined;
      await connect(item, own);
    } else if (b.op === "set") {
      if (typeof b.on === "boolean") {
        item.on = b.on;
        if (!b.on) stop(item.id);
      }
      if (b.tool !== undefined || b.use !== undefined) {
        const all = b.tool === "*";
        const tools = all
          ? item.tools
          : item.tools.filter((t) => t.name === b.tool);
        if (!tools.length || !["off", "ask", "auto"].includes(b.use))
          fail("invalid");
        // Without asking, only what says it does not change anything.
        if (b.use === "auto" && (all || !tools[0].reads)) fail("invalid");
        for (const t of tools) t.use = b.use;
      }
    } else if (b.op === "call") return call(item, b);
    else fail("invalid");
    save();
    return list();
  }
  async function call(item, b) {
    const tool = item.tools.find((t) => t.name === b.tool);
    if (!item.on || !tool || tool.use === "off") fail("unknown");
    if (tool.use !== "auto" && b.confirmed !== true) fail("confirm");
    if (
      !b.args ||
      typeof b.args !== "object" ||
      Array.isArray(b.args) ||
      JSON.stringify(b.args).length > 60000
    )
      fail("invalid");
    const use = {
      tool: tool.name,
      title: tool.title,
      at: Date.now(),
      ok: false,
    };
    item.uses = [use, ...(item.uses ?? [])].slice(0, 30);
    try {
      const r = await ask(item, "tools/call", {
        name: tool.name,
        arguments: b.args,
      });
      const texts = (Array.isArray(r?.content) ? r.content : [])
        .map((c) =>
          c?.type === "text"
            ? c.text
            : c?.type === "resource"
              ? (c.resource?.text ?? "")
              : c?.type === "resource_link"
                ? c.title || c.name || ""
                : "",
        )
        .filter((s) => typeof s === "string" && s);
      const text = clean(
        texts.join("\n") ||
          (r?.structuredContent ? JSON.stringify(r.structuredContent) : ""),
        12000,
      );
      use.ok = !r?.isError;
      return { ok: use.ok, text };
    } catch (e) {
      if (e.message === "link:sign") item.needs = "sign";
      throw e;
    } finally {
      save();
    }
  }
  return {
    admin,
    finish,
    discover,
    close() {
      for (const id of [...live.keys()]) stop(id);
    },
  };
}
