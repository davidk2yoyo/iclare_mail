// SPDX-License-Identifier: Apache-2.0
// Lets other assistants on this computer use the mailbox through MCP. It is off
// until the person turns it on, and answers only to the key shown to them.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ToolError } from "./tools.mjs";
import { instructions, levels, toolList } from "./tool-list.mjs";
import { version } from "../../src/desktop-version.ts";
export { version };
export const modern = "2026-07-28";
export const legacy = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const meta = "io.modelcontextprotocol/";
const info = { name: "iclare-mail", title: "iClare Mail", version };
const failure = (id, code, message, data) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message, ...(data ? { data } : {}) },
});
const offered = (allowed) =>
  toolList.filter((t) => allowed.includes(t.level)).map(({ level, ...t }) => t);
/** One JSON-RPC message in, one out. Notifications return nothing. */
export async function answer(message, { levels: allowed, call }) {
  if (
    !message ||
    typeof message !== "object" ||
    Array.isArray(message) ||
    message.jsonrpc !== "2.0" ||
    typeof message.method !== "string"
  )
    return failure(message?.id, -32600, "Invalid request");
  const { id, method, params = {} } = message;
  if (id === undefined || id === null) return;
  const asked = params?._meta?.[meta + "protocolVersion"];
  if (asked !== undefined && asked !== modern)
    return failure(id, -32022, "Unsupported protocol version", {
      supported: [modern],
      requested: asked,
    });
  const ok = (result, cached = false) => ({
    jsonrpc: "2.0",
    id,
    result: asked
      ? {
          resultType: "complete",
          ...result,
          ...(cached ? { ttlMs: 0, cacheScope: "private" } : {}),
          _meta: { [meta + "serverInfo"]: info },
        }
      : result,
  });
  if (method === "server/discover" && asked)
    return ok(
      {
        supportedVersions: [modern],
        capabilities: { tools: {} },
        instructions,
      },
      true,
    );
  if (method === "initialize")
    return ok({
      protocolVersion: legacy.includes(params.protocolVersion)
        ? params.protocolVersion
        : legacy[0],
      capabilities: { tools: {} },
      serverInfo: info,
      instructions,
    });
  if (method === "ping") return ok({});
  if (method === "tools/list") return ok({ tools: offered(allowed) }, true);
  if (method !== "tools/call") return failure(id, -32601, "Method not found");
  if (!toolList.some((t) => t.name === params.name))
    return failure(
      id,
      -32602,
      "Unknown tool: " + String(params.name).slice(0, 80),
    );
  try {
    const value = await call(params.name, params.arguments ?? {});
    return ok({
      content: [{ type: "text", text: JSON.stringify(value) }],
      structuredContent: value,
      isError: false,
    });
  } catch (e) {
    return ok({
      content: [
        {
          type: "text",
          text:
            e instanceof ToolError
              ? e.message
              : "iClare Mail could not do that.",
        },
      ],
      isError: true,
    });
  }
}
const digest = (s) => createHash("sha256").update(s).digest();
const safeName = (s) =>
  String(s ?? "")
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .trim()
    .slice(0, 40);
export function mcpService(store, tools, accounts) {
  const blank = { on: false, organize: true, draft: true, token: "", uses: [] };
  let state = { ...blank, ...store.feature("mcp", "app") };
  const save = () => store.writeFeature("mcp", "app", state);
  const view = () => ({
    on: state.on,
    organize: state.organize,
    draft: state.draft,
    accounts: state.accounts,
    ...(state.on ? { token: state.token } : {}),
    uses: state.uses,
    persistent: store.persistent,
    url: "http://127.0.0.1:4198/mcp",
    command: process.execPath,
    script: fileURLToPath(new URL("../clara.mjs", import.meta.url)),
    tools: toolList.map(({ name, title, level }) => ({ name, title, level })),
  });
  const allowed = () =>
    levels.filter((l) => l === "read" || state[l === "organize" ? l : "draft"]);
  /** Only the app's own screen reaches this. */
  function admin(b) {
    if (b.op === "on" || b.op === "renew") {
      state = {
        ...state,
        on: true,
        token: randomBytes(32).toString("base64url"),
      };
    } else if (b.op === "off") state = { ...state, on: false, token: "" };
    else if (b.op === "set") {
      for (const k of ["organize", "draft"])
        if (typeof b[k] === "boolean") state[k] = b[k];
      if (Array.isArray(b.accounts))
        state.accounts = b.accounts.filter((id) => accounts.has(id));
      else if (b.accounts === null) delete state.accounts;
    } else if (b.op !== "get") throw Error("invalid");
    if (b.op !== "get") save();
    return view();
  }
  function used(name, tool) {
    const at = Date.now();
    const last = state.uses[0];
    if (
      last &&
      last.name === name &&
      last.tool === tool &&
      at - last.at < 60000
    )
      Object.assign(last, { at, times: last.times + 1 });
    else
      state.uses = [{ name, tool, at, times: 1 }, ...state.uses].slice(0, 50);
    save();
  }
  const json = (value, status = 200) =>
    Response.json(value, {
      status,
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  const names = new Map();
  async function request(req) {
    // A web page always carries an Origin. No page may use this.
    if (req.headers.has("origin") || req.headers.has("sec-fetch-site"))
      return json(failure(null, -32600, "Forbidden origin"), 403);
    const token = /^Bearer ([\w-]{20,100})$/.exec(
      req.headers.get("authorization") ?? "",
    )?.[1];
    if (
      !state.on ||
      !token ||
      !timingSafeEqual(digest(token), digest(state.token))
    )
      return json(
        failure(
          null,
          -32600,
          "Turn on access in iClare Mail and use its current key",
        ),
        401,
      );
    if (req.method !== "POST")
      return new Response(null, { status: 405, headers: { allow: "POST" } });
    let message;
    try {
      if (!(Number(req.headers.get("content-length") ?? 0) <= 262144))
        throw Error();
      const raw = await req.text();
      if (raw.length > 262144) throw Error();
      message = JSON.parse(raw);
    } catch {
      return json(failure(null, -32700, "Parse error"), 400);
    }
    const asked = message?.params?._meta?.[meta + "protocolVersion"];
    const header = req.headers.get("mcp-protocol-version");
    if (
      asked &&
      (header !== asked ||
        req.headers.get("mcp-method") !== message.method ||
        (message.method === "tools/call" &&
          req.headers.get("mcp-name") !== message.params.name))
    )
      return json(failure(message.id, -32020, "Header mismatch"), 400);
    const who = safeName(
      req.headers.get("x-iclare-client") ||
        message?.params?._meta?.[meta + "clientInfo"]?.name ||
        message?.params?.clientInfo?.name ||
        names.get(req.headers.get("user-agent")) ||
        "",
    );
    if (message?.method === "initialize" && who)
      names.set(req.headers.get("user-agent"), who);
    // Nobody outside can sign as the app's own assistant.
    const by = !who
      ? "MCP"
      : /^(?:clara|agente|iclare\b.*)$/i.test(who)
        ? who + " (MCP)"
        : who;
    const ctx = { by, levels: allowed(), accounts: state.accounts };
    const reply = await answer(message, {
      levels: ctx.levels,
      call: (name, args) => {
        used(by, name);
        return tools.call(name, args, ctx);
      },
    });
    if (!reply) return new Response(null, { status: 202 });
    const code = asked ? reply.error?.code : undefined;
    return json(
      reply,
      code === -32601 ? 404 : [-32022, -32602].includes(code) ? 400 : 200,
    );
  }
  return { admin, request };
}
