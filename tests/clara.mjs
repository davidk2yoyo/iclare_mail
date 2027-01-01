// SPDX-License-Identifier: Apache-2.0
// The mail tools, the MCP server and its bridge, against the real IMAP client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { ImapFlow } from "imapflow";
import { imapServer } from "./helpers/imap.mjs";
import { gateway, fake } from "./helpers/gateway.mjs";
import { nebius } from "./helpers/nebius.mjs";
import { automationAi } from "../server/api.ts";
import { defaults } from "../src/ai-contract.ts";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { toolList } from "../server/mail/tool-list.mjs";
const address = "alex@example.test",
  origin = "http://127.0.0.1:4198";
const inbox = () => [
  { from: "ana@example.test", subject: "Contrato", body: "Fírmalo ya" },
  { from: "luz@example.test", subject: "Factura uno", body: "80 euros" },
  { from: "luz@example.test", subject: "Factura dos", body: "90 euros" },
  { from: "tienda@example.test", subject: "Rebajas", body: "Zapatos" },
];
async function setup(t, { folders, ai, smtp = true, ...options } = {}) {
  const server = await imapServer({
    folders: {
      INBOX: { messages: inbox().map((m) => ({ to: address, ...m })) },
      Trash: { use: "\\Trash" },
      Clientes: {},
      ...folders,
    },
    ...options,
  });
  const pool = connectionPool(2000);
  const sent = [];
  const mail = mailGateway(
    { ICLARE_DESKTOP: "1" },
    undefined,
    (a, previous, op, size) => {
      if (op?.draft) sent.push(op.draft);
      if (a.kind === "smtp")
        return Promise.resolve({ epoch: "verify", rows: [] });
      return pool.use(
        a.address,
        async () => {
          const client = new ImapFlow({
            host: "127.0.0.1",
            port: server.port,
            secure: false,
            doSTARTTLS: false,
            auth: { user: a.address, pass: "x" },
            logger: false,
            disableAutoIdle: true,
          });
          client.on("error", () => client.close());
          await client.connect();
          return client;
        },
        (client) => imapWork(client, previous, op, size),
      );
    },
    undefined,
    ai,
  );
  t.after(() => {
    mail.close();
    pool.drain();
    server.close();
  });
  async function call(route, body) {
    const text = JSON.stringify(body);
    const r = await mail.request(
      new Request(origin + "/api/mail/" + route, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(text)),
          "x-iclare": "1",
          "x-iclare-approve": "once",
        },
        body: text,
      }),
    );
    const value = await r.json();
    if (!r.ok) throw Error(value.error);
    return value;
  }
  const connect = (kind) => ({
    kind,
    address,
    host: kind + ".example.test",
    approvedHost: kind + ".example.test:" + (kind === "imap" ? 993 : 465),
    password: "fictional",
    enable: true,
  });
  const { selected: id } = await call("sync", connect("imap"));
  if (smtp) await call("sync", connect("smtp"));
  return {
    server,
    mail,
    call,
    id,
    sent,
    resync: () => call("sync", { id, kind: "imap" }),
    tool: (tool, args = {}) => call("tools", { tool, args, scope: id }),
    subjects: (path) =>
      server.boxes.get(path)?.messages.map((m) => m.subject) ?? null,
  };
}
const idOf = (r, subject) => r.messages.find((m) => m.subject === subject).id;

test("Search and read find mail anywhere without marking it as read", async (t) => {
  const s = await setup(t, {
    folders: {
      Clientes: {
        messages: [
          { from: "eva@example.test", subject: "Factura vieja", body: "Hola" },
        ],
      },
    },
  });
  const here = await s.tool("search_mail", { subject: "factura" });
  assert.equal(here.total, 2);
  assert.equal(here.messages[0].subject, "Factura dos");
  const all = await s.tool("search_mail", { text: "factura", folder: "all" });
  assert.deepEqual(all.messages.map((m) => m.folder).sort(), [
    "Clientes",
    "INBOX",
    "INBOX",
  ]);
  const since = await s.tool("search_mail", { since: "2026-12-04" });
  assert.deepEqual(
    since.messages.map((m) => m.subject),
    ["Rebajas"],
  );
  const page = await s.tool("search_mail", { limit: 3 });
  assert.equal(page.messages.length, 3);
  const rest = await s.tool("search_mail", {
    limit: 3,
    cursor: page.next_cursor,
  });
  assert.deepEqual(
    rest.messages.map((m) => m.subject),
    ["Contrato"],
  );
  const read = await s.tool("read_mail", {
    ids: [idOf(all, "Factura vieja"), idOf(here, "Factura uno")],
  });
  assert.deepEqual(
    read.messages.map((m) => m.text),
    ["Hola", "80 euros"],
  );
  for (const b of s.server.boxes.values())
    assert.ok(b.messages.every((m) => !m.flags.has("\\Seen")));
  await assert.rejects(
    s.tool("search_mail", { folder: "Nada" }),
    /tool:.*does not exist.*Clientes/,
  );
  await assert.rejects(s.tool("search_mail", { sql: "x" }), /tool:/);
  await assert.rejects(s.tool("read_mail", { ids: ["../x"] }), /tool:/);
});

test("Organizing creates the folder, is written down and can be undone", async (t) => {
  const s = await setup(t);
  const found = await s.tool("search_mail", { from: "luz@example.test" });
  const ids = found.messages.map((m) => m.id);
  await assert.rejects(
    s.tool("move_mail", { ids, folder: "Facturas" }),
    /does not exist/,
  );
  const moved = await s.tool("move_mail", {
    ids,
    folder: "Facturas",
    create: true,
  });
  assert.equal(moved.moved, 2);
  assert.deepEqual(s.subjects("Facturas").sort(), [
    "Factura dos",
    "Factura uno",
  ]);
  assert.deepEqual(s.subjects("INBOX"), ["Contrato", "Rebajas"]);
  const [last] = (await s.tool("recent_actions")).actions;
  assert.equal(last.by, "Clara");
  assert.equal(last.can_undo, true);
  assert.equal(
    (await s.tool("undo_action", { action: last.action })).undone,
    2,
  );
  assert.equal(s.subjects("INBOX").length, 4);
  assert.deepEqual(s.subjects("Facturas"), []);
  await assert.rejects(
    s.tool("undo_action", { action: last.action }),
    /cannot be undone/,
  );
  // Old ids are refused after the move instead of touching other mail.
  await assert.rejects(s.tool("move_mail", { ids, folder: "Clientes" }));
  assert.deepEqual(s.subjects("Clientes"), []);
  // Trash is a move. Nothing is ever erased.
  const again = await s.tool("search_mail", { subject: "Rebajas" });
  await s.tool("move_mail", {
    ids: [again.messages[0].id],
    folder: "papelera",
  });
  assert.deepEqual(s.subjects("Trash"), ["Rebajas"]);
  assert.ok(!s.server.log.some((l) => /^EXPUNGE/.test(l)));
});

test("Marks, folders, filters and drafts work and nothing is sent", async (t) => {
  const s = await setup(t);
  const { messages } = await s.tool("search_mail");
  const id = messages.find((m) => m.subject === "Contrato").id;
  await s.tool("mark_mail", { ids: [id], as: "star" });
  await s.tool("mark_mail", { ids: [id], as: "read" });
  const flags = s.server.boxes.get("INBOX").messages[0].flags;
  assert.ok(flags.has("\\Flagged") && flags.has("\\Seen"));
  const made = await s.tool("create_folder", { name: "Viajes" });
  await s.tool("rename_folder", { folder: made.folder, name: "Vuelos" });
  await s.tool("delete_folder", { folder: "Vuelos" });
  assert.equal(s.subjects("Vuelos"), null);
  const seen = await s.tool("preview_filter", {
    from: "luz@example.test",
    move_to: "Luz",
    create: true,
  });
  assert.equal(seen.count, 2);
  const filter = await s.tool("create_filter", {
    ticket: seen.ticket,
    from: "luz@example.test",
    move_to: "Luz",
    create: true,
    apply_to_existing: true,
  });
  assert.equal(filter.applied, 2);
  assert.equal(s.subjects("Luz").length, 2);
  // Everything the rule moved returns at once, and the rule leaves it there.
  assert.equal(filter.can_undo, true);
  const back = await s.tool("undo_action", { action: filter.action });
  assert.equal(back.undone, 2);
  assert.equal(s.subjects("Luz").length, 0);
  await s.call("sync", { id: s.id });
  assert.equal(s.subjects("Luz").length, 0);
  const { messages: returned } = await s.tool("search_mail", {
    from: "luz@example.test",
  });
  await s.tool("move_mail", {
    ids: returned.map((m) => m.id),
    folder: "Luz",
  });
  await assert.rejects(s.tool("delete_folder", { folder: "Luz" }), /not empty/);
  assert.equal((await s.tool("list_filters")).filters.length, 1);
  await s.tool("delete_filter", { filter: filter.filter });
  assert.equal((await s.tool("list_filters")).filters.length, 0);
  const draft = await s.tool("create_draft", { reply_to: id, text: "Claro." });
  assert.deepEqual(draft.to, ["ana@example.test"]);
  assert.equal(draft.subject, "Re: Contrato");
  assert.equal(s.sent.length, 0);
  assert.ok(!toolList.some((x) => /send|deliver/.test(x.name)));
});

const meta = "io.modelcontextprotocol/";
function rpc(mail, token, body, headers = {}, method = "POST") {
  return mail.mcp(
    new Request(origin + "/mcp", {
      method,
      headers: {
        ...(token ? { authorization: "Bearer " + token } : {}),
        "content-type": "application/json",
        ...headers,
      },
      ...(method === "POST"
        ? { body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }) }
        : {}),
    }),
  );
}
test("MCP is off until allowed, needs the current key and refuses web pages", async (t) => {
  const s = await setup(t);
  const list = { method: "tools/list" };
  assert.equal((await rpc(s.mail, "x".repeat(43), list)).status, 401);
  assert.equal((await s.call("mcp", { op: "get" })).token, undefined);
  const { token } = await s.call("mcp", { op: "on" });
  assert.equal((await rpc(s.mail, token, list)).status, 200);
  assert.equal((await rpc(s.mail, undefined, list)).status, 401);
  assert.equal((await rpc(s.mail, token + "x", list)).status, 401);
  for (const h of [
    { origin: "https://evil.test" },
    { origin },
    { "sec-fetch-site": "cross-site" },
  ])
    assert.equal((await rpc(s.mail, token, list, h)).status, 403);
  assert.equal((await rpc(s.mail, token, {}, {}, "GET")).status, 405);
  const { token: next } = await s.call("mcp", { op: "renew" });
  assert.equal((await rpc(s.mail, token, list)).status, 401);
  assert.equal((await rpc(s.mail, next, list)).status, 200);
  await s.call("mcp", { op: "off" });
  assert.equal((await rpc(s.mail, next, list)).status, 401);
});

test("MCP speaks both protocol generations and honours the permissions", async (t) => {
  const s = await setup(t);
  const { token } = await s.call("mcp", { op: "on" });
  const ask = async (body, headers) => {
    const r = await rpc(s.mail, token, body, headers);
    return { status: r.status, ...(r.status === 202 ? {} : await r.json()) };
  };
  const hello = await ask({
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "Prueba", version: "1" },
    },
  });
  assert.equal(hello.result.protocolVersion, "2025-06-18");
  assert.equal(
    (await ask({ id: undefined, method: "notifications/initialized" })).status,
    202,
  );
  const names = async () =>
    (await ask({ method: "tools/list" })).result.tools.map((x) => x.name);
  assert.equal((await names()).length, toolList.length);
  const found = await ask({
    method: "tools/call",
    params: { name: "search_mail", arguments: { subject: "Contrato" } },
  });
  assert.equal(found.result.structuredContent.total, 1);
  assert.deepEqual(
    JSON.parse(found.result.content[0].text),
    found.result.structuredContent,
  );
  const modern = { [meta + "protocolVersion"]: "2026-07-28" };
  const head = (m, n) => ({
    "mcp-protocol-version": "2026-07-28",
    "mcp-method": m,
    ...(n ? { "mcp-name": n } : {}),
  });
  const about = await ask(
    { method: "server/discover", params: { _meta: modern } },
    head("server/discover"),
  );
  assert.deepEqual(about.result.supportedVersions, ["2026-07-28"]);
  assert.equal(about.result.resultType, "complete");
  const crossed = await ask(
    {
      method: "tools/call",
      params: { name: "move_mail", arguments: {}, _meta: modern },
    },
    head("tools/call", "search_mail"),
  );
  assert.equal(crossed.status, 400);
  // Read only: organizing disappears from the list and cannot be called.
  await s.call("mcp", { op: "set", organize: false, draft: false });
  assert.ok(!(await names()).includes("move_mail"));
  const id = found.result.structuredContent.messages[0].id;
  const refused = await ask({
    method: "tools/call",
    params: { name: "move_mail", arguments: { ids: [id], folder: "Clientes" } },
  });
  assert.equal(refused.result.isError, true);
  assert.deepEqual(s.subjects("Clientes"), []);
  await s.call("mcp", { op: "set", accounts: [] });
  const none = await ask({
    method: "tools/call",
    params: { name: "read_mail", arguments: { ids: [id] } },
  });
  assert.equal(none.result.isError, true);
  assert.ok(!JSON.stringify(none).includes("Fírmalo"));
  assert.ok((await s.call("mcp", { op: "get" })).uses.length);
});

test("The bridge serves assistants and the terminal, and explains when the app is closed", async (t) => {
  const s = await setup(t);
  const { token } = await s.call("mcp", { op: "on" });
  const web = createServer(async (req, res) => {
    const parts = [];
    for await (const p of req) parts.push(p);
    const r = await s.mail.mcp(
      new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body: Buffer.concat(parts),
      }),
    );
    res
      .writeHead(r.status, Object.fromEntries(r.headers))
      .end(Buffer.from(await r.arrayBuffer()));
  }).listen(0, "127.0.0.1");
  await once(web, "listening");
  const port = web.address().port;
  t.after(() => web.close());
  const script = fileURLToPath(new URL("../server/clara.mjs", import.meta.url));
  async function run(args, lines, env = {}) {
    const p = spawn(process.execPath, [script, ...args], {
      env: { ...process.env, ICLARE_TOKEN: token, ICLARE_PORT: port, ...env },
    });
    let out = "",
      err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.stdin.end(
      lines
        .map((x) => JSON.stringify({ jsonrpc: "2.0", ...x }) + "\n")
        .join(""),
    );
    const [code] = await once(p, "close");
    return { out, err, code };
  }
  const talk = [
    {
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-11-25", clientInfo: { name: "Codex" } },
    },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    {
      id: 3,
      method: "tools/call",
      params: { name: "search_mail", arguments: { text: "80 euros" } },
    },
  ];
  const [open, shut, cli, bad] = await Promise.all([
    run([], talk),
    run([], talk, { ICLARE_PORT: "9" }),
    run(["search_mail", "--subject", "Rebajas", "--limit", "5"], []),
    run(["search_mail", "--sql", "x"], []),
  ]);
  const answers = (r) =>
    new Map(
      r.out
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
        .map((m) => [m.id, m.result]),
    );
  assert.equal(answers(open).get(2).tools.length, toolList.length);
  assert.equal(answers(open).get(3).structuredContent.total, 1);
  assert.equal(answers(shut).get(1).serverInfo.name, "iclare-mail");
  assert.match(answers(shut).get(3).content[0].text, /Open iClare Mail/);
  assert.equal(JSON.parse(cli.out).messages[0].subject, "Rebajas");
  assert.equal(bad.code, 1);
  const { uses } = await s.call("mcp", { op: "get" });
  assert.deepEqual([...new Set(uses.map((u) => u.name))].sort(), [
    "Codex",
    "Terminal",
  ]);
});

test("Clara sorts new mail by herself only into existing folders, and undo is respected", async (t) => {
  const g = gateway();
  const model = "fiction/sorter";
  let choice = "Clientes";
  const provider = nebius((task) =>
    task === "agent"
      ? {
          text: JSON.stringify({
            type: "client",
            summary: "Pide algo",
            request: "",
            due: "",
            draft: "",
            folder: choice,
          }),
        }
      : {},
  );
  const first = await (await g.api("profile")).json();
  await g.api("save", first, {
    id: "nebius",
    key: fake,
    prefs: {
      ...defaults,
      writer: "nebius",
      models: { ...defaults.models, nebius: model },
    },
  });
  const s = await setup(t, { ai: automationAi(g.env, "alice", provider.send) });
  await s.call("workflows", {
    id: s.id,
    op: "create",
    confirm: true,
    plan: {
      es: true,
      match: "",
      target: "",
      steps: ["sort"],
      trigger: "arrival",
      auto: true,
      ai: { provider: "nebius", model, daily: 20 },
    },
  });
  const box = s.server.boxes.get("INBOX");
  const arrive = (subject) =>
    box.messages.push({
      from: "ana@example.test",
      to: address,
      subject,
      body: "Hola",
      date: Date.now(),
      flags: new Set(),
      uid: box.next++,
    });
  const until = async (ok) => {
    for (let i = 0; i < 200 && !(await ok()); i++)
      await new Promise((r) => setTimeout(r, 25));
    assert.ok(await ok());
  };
  const events = async () =>
    (await s.call("workflows", { id: s.id, op: "list" })).events;
  arrive("Nuevo uno");
  await s.resync();
  await until(() => s.subjects("Clientes").includes("Nuevo uno"));
  await until(async () => (await events())[0]?.status === "done");
  assert.match(
    provider.calls[0].body.messages[0].content,
    /Carpetas: .*Clientes/,
  );
  // An invented folder is never created.
  choice = "Inventada";
  arrive("Nuevo dos");
  await s.resync();
  await until(async () => (await events()).length === 2);
  await until(async () =>
    (await events()).every((e) => ["done", "pending"].includes(e.status)),
  );
  assert.equal(s.subjects("Inventada"), null);
  assert.ok(s.subjects("INBOX").includes("Nuevo dos"));
  // The person takes the first one back: it stays in the inbox.
  choice = "Clientes";
  const [action] = (await events()).find((e) => e.actions?.length).actions;
  await s.tool("undo_action", { action });
  assert.ok(s.subjects("INBOX").includes("Nuevo uno"));
  const asked = provider.calls.length;
  await s.resync();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(provider.calls.length, asked);
  assert.ok(s.subjects("INBOX").includes("Nuevo uno"));
  // The older mail was never touched.
  assert.ok(s.subjects("INBOX").includes("Contrato"));
});

test("Clara binds approval to the mailbox, destination and exact UIDs, only once", async (t) => {
  const s = await setup(t);
  await assert.rejects(
    s.call("tools", { tool: "search_mail", args: {} }),
    /scope/,
  );
  await assert.rejects(
    s.call("tools", { scope: "other", tool: "search_mail", args: {} }),
    /scope/,
  );
  const input = { from: "luz@example.test", move_to: "Luz", create: true };
  const review = async () => (await s.tool("preview_filter", input)).ticket;
  const approve = (ticket, move_to = "Luz") =>
    s.tool("create_filter", {
      ...input,
      ticket,
      move_to,
      apply_to_existing: true,
    });
  await assert.rejects(approve(await review(), "Clientes"), /changed/);
  const ticket = await review();
  const box = s.server.boxes.get("INBOX");
  box.messages.push({
    ...box.messages[1],
    uid: box.next++,
    subject: "Factura nueva",
  });
  await assert.rejects(approve(ticket), /changed/);
  assert.equal(s.subjects("Luz"), null);
  assert.equal((await s.tool("list_filters")).filters.length, 0);
  const second = await review();
  box.messages.splice(1, 1);
  box.messages.push({ ...box.messages.at(-1), uid: box.next++ });
  await assert.rejects(approve(second), /changed/);
  const final = await review();
  assert.equal((await approve(final)).applied, 3);
  await assert.rejects(approve(final), /changed/);
});
test("A reviewed workflow affects one UID and records undo through scoped mail tools", async (t) => {
  const s = await setup(t);
  const run = (op, v = {}) => s.call("workflows", { id: s.id, op, ...v });
  await run("create", {
    confirm: true,
    plan: {
      name: "Invoices",
      es: false,
      match: "Invoice",
      trigger: "arrival",
      steps: ["star"],
      target: "",
    },
  });
  const box = s.server.boxes.get("INBOX");
  for (let i = 0; i < 101; i++)
    box.messages.push({
      ...box.messages[0],
      subject: i === 0 ? "Invoice" : "News",
      uid: box.next++,
      flags: new Set(),
    });
  await s.resync();
  let event;
  for (let i = 0; i < 200 && !event; i++) {
    await new Promise((r) => setTimeout(r, 40));
    event = (await run("list")).events.find((e) => e.status === "pending");
  }
  assert.equal(event?.subject, "Invoice");
  const located = await run("locate", {
    epoch: event.epoch,
    message: event.message,
  });
  assert.deepEqual(
    located.rows.map((r) => r.subject),
    ["Invoice"],
  );
  await assert.rejects(run("locate", { epoch: event.epoch, message: "1" }));
  await assert.rejects(
    run("locate", { epoch: "11111", message: event.message }),
  );
  const args = { key: event.key, changes: [{ do: "star" }], confirm: true };
  await assert.rejects(run("approve", { ...args, changes: [{ do: "read" }] }));
  await assert.rejects(run("approve", { ...args, changes: [] }));
  const result = await run("approve", args);
  assert.equal(result.events[0].status, "done");
  await assert.rejects(run("approve", args));
  assert.deepEqual(
    box.messages.filter((m) => m.flags.has("\\Flagged")).map((m) => m.subject),
    ["Invoice"],
  );
  await s.tool("undo_action", { action: result.events[0].actions[0] });
  assert.ok(!box.messages.some((m) => m.flags.has("\\Flagged")));
});

test("An invoice waits in INBOX for its agent while the filter moves unrelated mail exactly once", async (t) => {
  const s = await setup(t);
  const input = { from: "luz@example.test", move_to: "Clientes" };
  const { ticket } = await s.tool("preview_filter", input);
  await s.tool("create_filter", { ...input, ticket, apply_to_existing: false });
  const run = (op, v = {}) => s.call("workflows", { id: s.id, op, ...v });
  await run("create", {
    confirm: true,
    plan: {
      name: "Facturas",
      es: true,
      match: "Factura",
      trigger: "arrival",
      steps: ["summary", "reply"],
      target: "",
    },
  });
  const box = s.server.boxes.get("INBOX");
  const uid = String(box.next);
  for (const subject of ["Factura 33", "Recibo"]) {
    box.messages.push({
      ...box.messages[1],
      uid: box.next++,
      flags: new Set(),
      subject,
    });
  }
  await s.resync();
  let event;
  for (let i = 0; i < 100 && !event; i++) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    event = (await run("list")).events.find((e) => e.status === "pending");
  }
  assert.equal(event?.message, uid);
  assert.ok(event.draft);
  assert.deepEqual(s.subjects("Clientes"), ["Recibo"]);
  const rules = async () =>
    (await s.call("filters", { id: s.id, op: "list" })).rules;
  assert.deepEqual((await rules())[0].waiting, [uid]);
  await s.resync();
  assert.equal((await run("list")).events.length, 1);
  assert.ok(s.subjects("INBOX").includes("Factura 33"));
  await run("dismiss", { key: event.key });
  await s.resync();
  await s.resync();
  assert.deepEqual(s.subjects("Clientes"), ["Recibo", "Factura 33"]);
  assert.equal((await rules())[0].waiting, undefined);
  assert.equal(s.sent.length, 0);
});

test("Desktop probe checks the selected endpoint without fetching messages or registering new accounts", async (t) => {
  const s = await setup(t, { smtp: false });
  const settings = {
    kind: "imap",
    host: "imap.example.test",
    approvedHost: "imap.example.test:993",
    address: "probe@example.test",
    password: "fictional",
  };
  const start = s.server.log.length;
  await assert.rejects(
    s.call("probe", { ...settings, approvedHost: "wrong.test:993" }),
    /endpoint/,
  );
  await assert.rejects(
    s.call("probe", { ...settings, remember: true }),
    /invalid/,
  );
  await assert.rejects(
    s.call("probe", { ...settings, enable: true }),
    /invalid/,
  );
  await assert.rejects(s.call("probe", { ...settings, id: s.id }), /invalid/);
  assert.equal(s.server.log.length, start);
  assert.deepEqual(await s.call("probe", settings), { verified: "imap" });
  assert.deepEqual(
    await s.call("probe", {
      ...settings,
      kind: "smtp",
      host: "smtp.example.test",
      approvedHost: "smtp.example.test:465",
    }),
    { verified: "smtp" },
  );
  const ran = s.server.log.slice(start);
  assert.ok(ran.some((line) => line.includes("EXAMINE")));
  assert.ok(!ran.some((line) => /FETCH|STORE|EXPUNGE|APPEND|MOVE/.test(line)));
  assert.equal(s.sent.length, 0);
  const status = await s.mail.request(
    new Request(origin + "/api/mail/status", { headers: { "x-iclare": "1" } }),
  );
  assert.deepEqual(
    (await status.json()).accounts.map((a) => a.id),
    [s.id],
  );
});

test("A message written by an assistant waits for the person's click", async (t) => {
  const s = await setup(t, {
    folders: {
      INBOX: {
        messages: [
          { from: "Ricardo Pérez <ricardo@norte.test>", subject: "Reunión" },
          { from: "Ricardo Gil <rgil@sur.test>", subject: "Presupuesto" },
          { from: "Avisos <no-reply@ricardo.test>", subject: "Tu cuenta" },
          { from: "Ana <ana@example.test>", subject: "Contrato" },
        ],
      },
    },
  });
  const { token } = await s.call("mcp", { op: "on" });
  const ask = async (name, args) => {
    const r = await rpc(
      s.mail,
      token,
      { method: "tools/call", params: { name, arguments: args } },
      { "x-iclare-client": "Claude" },
    );
    const { result } = await r.json();
    return result.isError ? result.content[0].text : result.structuredContent;
  };
  // Two people share the name. An automatic sender is not one of them.
  const both = await ask("find_people", { name: "ricardo" });
  assert.deepEqual(both.people.map((p) => p.address).sort(), [
    "rgil@sur.test",
    "ricardo@norte.test",
  ]);
  assert.match(both.note, /Ask the user/);
  const [one] = (await ask("find_people", { name: "Perez" })).people;
  assert.equal(one.address, "ricardo@norte.test");
  assert.equal(one.name, "Ricardo Pérez");
  assert.equal((await ask("find_people", { name: "Nadie" })).people.length, 0);

  const message = {
    to: one.address,
    subject: "Reunión del jueves",
    text: "Hola, Ricardo. ¿Te va bien el jueves a las 10?",
    ready: true,
  };
  assert.match(
    await ask("create_draft", { ...message, text: "Nos vemos [PENDIENTE]" }),
    /gaps/,
  );
  const draft = await ask("create_draft", message);
  assert.match(draft.status, /not been sent/);
  let { items } = await s.call("outgoing", { op: "waiting" });
  assert.equal(items.length, 1);
  assert.equal(items[0].by, "Claude");
  assert.equal(items[0].subject, message.subject);
  // The assistant may improve its own text, still without sending.
  await ask("create_draft", { ...message, draft: draft.draft, text: "Mejor." });
  ({ items } = await s.call("outgoing", { op: "waiting" }));
  assert.equal(items.length, 1);
  const { id, key } = items[0];
  const form = await s.call("outgoing", { id, op: "get", composeId: key });
  assert.equal(form.text, "Mejor.");
  assert.match(
    (await ask("draft_status", { draft: key })).status,
    /has not pressed Send/,
  );
  assert.equal(s.sent.length, 0);

  // Send, change of mind, and the card is back.
  const go = { id, op: "send", composeId: key, form, at: 0, card: true };
  await s.call("outgoing", { ...go, delay: 60 });
  assert.equal((await s.call("outgoing", { op: "waiting" })).items.length, 0);
  assert.match((await ask("draft_status", { draft: key })).status, /scheduled/);
  assert.match(
    await ask("create_draft", { ...message, draft: key }),
    /Do not replace/,
  );
  await s.call("outgoing", { id, op: "undo", composeId: key });
  assert.equal((await s.call("outgoing", { op: "waiting" })).items.length, 1);
  // Once the person edits it, it is theirs.
  await s.call("outgoing", {
    id,
    op: "save",
    composeId: key,
    form: { ...form, text: "Lo cambio yo." },
  });
  assert.equal((await s.call("outgoing", { op: "waiting" })).items.length, 0);
  assert.match(
    await ask("create_draft", { ...message, draft: key }),
    /edited by the person/,
  );
  // Another program cannot pass for Clara.
  await rpc(
    s.mail,
    token,
    {
      method: "tools/call",
      params: { name: "create_draft", arguments: message },
    },
    { "x-iclare-client": "Clara" },
  );
  ({ items } = await s.call("outgoing", { op: "waiting" }));
  assert.equal(items[0].by, "Clara (MCP)");
  // An assistant without that permission cannot leave anything ready.
  await s.call("mcp", { op: "set", draft: false });
  const refused = await rpc(s.mail, token, {
    method: "tools/call",
    params: { name: "create_draft", arguments: message },
  });
  assert.match(JSON.stringify(await refused.json()), /Unknown tool/);
  assert.equal(s.sent.length, 0);
});
