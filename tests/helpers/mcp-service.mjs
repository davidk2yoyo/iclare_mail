// SPDX-License-Identifier: Apache-2.0
// A fictional service with tools, over HTTP, for the tests and journeys.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
const tools = () => [
  {
    name: "find_note",
    title: "Buscar notas",
    description: "Busca\u202e una nota",
    inputSchema: {
      type: "object",
      properties: { words: { type: "string", description: "Qué buscar" } },
      required: ["words"],
    },
    annotations: { readOnlyHint: true },
  },
  { name: "add_note", description: "Crea una nota", inputSchema: {} },
  { name: "bad name", inputSchema: {} },
];
/** A fictional service. `mode` changes how it behaves. */
export async function service(t, mode = {}) {
  const seen = [];
  const state = { tools: tools(), token: "access-1", sessions: 0, seen };
  const server = createServer(async (req, res) => {
    const base = "http://127.0.0.1:" + server.address().port;
    const { pathname, searchParams } = new URL(req.url, base);
    let raw = "";
    for await (const c of req) raw += c;
    const json = (v, status = 200, headers = {}) =>
      res
        .writeHead(status, { "content-type": "application/json", ...headers })
        .end(JSON.stringify(v));
    if (pathname === "/.well-known/oauth-protected-resource/mcp" && mode.oauth)
      return json({
        resource: mode.resource ?? base + "/mcp",
        authorization_servers: [base],
        scopes_supported: ["notes"],
      });
    if (pathname === "/.well-known/oauth-authorization-server" && mode.oauth)
      return json({
        issuer: base,
        authorization_endpoint: mode.authorize ?? base + "/authorize",
        token_endpoint: base + "/token",
        ...(mode.fixed ? {} : { registration_endpoint: base + "/register" }),
        code_challenge_methods_supported: mode.plain ? ["plain"] : ["S256"],
        token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
        authorization_response_iss_parameter_supported: true,
      });
    if (pathname === "/register") {
      state.registered = JSON.parse(raw);
      return json({ client_id: "made-for-iclare" }, 201);
    }
    if (pathname === "/token") {
      const f = new URLSearchParams(raw);
      state.form = Object.fromEntries(f);
      if (f.get("grant_type") === "refresh_token") {
        if (f.get("refresh_token") !== "refresh-1" || mode.revoked)
          return json({ error: "invalid_grant" }, 400);
        state.token = "access-2";
      } else if (
        createHash("sha256")
          .update(f.get("code_verifier"))
          .digest("base64url") !== state.challenge ||
        f.get("resource") !== base + "/mcp"
      )
        return json({ error: "invalid_grant" }, 400);
      return json({
        access_token: state.token,
        refresh_token: "refresh-1",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (pathname !== "/mcp") return res.writeHead(404).end();
    const auth = req.headers.authorization;
    const allowed = mode.oauth
      ? auth === "Bearer " + state.token
      : mode.key
        ? req.headers["x-api-key"] === mode.key
        : true;
    if (!allowed)
      return json({ error: "no" }, 401, { "www-authenticate": "Bearer" });
    const m = JSON.parse(raw);
    seen.push({ method: m.method, headers: req.headers, params: m.params });
    if (m.id === undefined) return res.writeHead(202).end();
    const ok = (result) => {
      const out = { jsonrpc: "2.0", id: m.id, result };
      if (!mode.stream) return json(out);
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": hello\n\n");
      res.write(
        'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n',
      );
      // The stream stays open: the answer is enough.
      res.write("event: message\ndata: " + JSON.stringify(out) + "\n\n");
    };
    if (mode.modern) {
      const v = m.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
      if (v !== "2026-07-28" || req.headers["mcp-method"] !== m.method)
        return json(
          {
            jsonrpc: "2.0",
            id: m.id,
            error: {
              code: -32022,
              message: "Unsupported protocol version",
              data: { supported: ["2026-07-28"] },
            },
          },
          400,
        );
    } else if (m.method === "initialize") {
      state.sessions++;
      res.setHeader("mcp-session-id", "s" + state.sessions);
      return ok({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "notes", version: "1" },
      });
    } else if (req.headers["mcp-session-id"] !== "s" + state.sessions)
      return json({ error: "gone" }, 404);
    if (m.method === "tools/list")
      return m.params?.cursor
        ? ok({ tools: state.tools.slice(1) })
        : ok({ tools: state.tools.slice(0, 1), nextCursor: "2" });
    state.called = m.params;
    return ok(
      m.params.arguments.words === "fallo"
        ? { isError: true, content: [{ type: "text", text: "No existe" }] }
        : {
            content: [
              { type: "text", text: "Nota: " + m.params.arguments.words },
            ],
          },
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  state.base = "http://127.0.0.1:" + server.address().port;
  state.url = state.base + "/mcp";
  return state;
}
