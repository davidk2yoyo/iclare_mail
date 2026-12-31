// SPDX-License-Identifier: Apache-2.0
// Outside tools for Clara, against a real local server and a real program.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  locateProgram,
  safeUrl,
  shape,
  toolLinks,
} from "../server/mail/links.mjs";
import { serverFiles } from "../scripts/desktop-runtime.mjs";
import { service } from "./helpers/mcp-service.mjs";
const redirect = "http://127.0.0.1:4198/api/mail/connected";
const memory = () => {
  const kept = new Map();
  return {
    kept,
    persistent: true,
    feature: (f, id) => structuredClone(kept.get(f + id)),
    writeFeature: (f, id, v) => void kept.set(f + id, structuredClone(v)),
  };
};
function setup(t, store = memory(), extra = {}) {
  const opened = [];
  const links = toolLinks({
    store,
    redirect,
    open: async (u) => void opened.push(new URL(u)),
    patience: 8000,
    ...extra,
  });
  t.after(() => links.close());
  return { links, opened, store };
}

test("A tool asks before it is used, and only reading can stop asking", async (t) => {
  for (const mode of [{}, { stream: true }, { modern: true }]) {
    const s = await service(t, mode);
    const { links } = setup(t);
    const { items, added } = await links.admin({
      op: "add",
      name: "Notas",
      url: s.url,
    });
    const id = added;
    assert.deepEqual(
      items[0].tools.map((x) => [x.name, x.reads, x.use]),
      [
        ["find_note", true, "ask"],
        ["add_note", false, "ask"],
      ],
    );
    assert.equal(items[0].tools[0].description, "Busca una nota");
    assert.equal(items[0].tools[0].input, "words*: string (Qué buscar)");
    const use = (tool, more) =>
      links.admin({ op: "call", id, tool, args: { words: "vuelo" }, ...more });
    await assert.rejects(use("find_note"), /link:confirm/);
    assert.equal(s.called, undefined);
    assert.deepEqual(await use("find_note", { confirmed: true }), {
      ok: true,
      text: "Nota: vuelo",
    });
    await links.admin({ op: "set", id, tool: "find_note", use: "auto" });
    assert.equal((await use("find_note")).ok, true);
    await assert.rejects(
      links.admin({ op: "set", id, tool: "add_note", use: "auto" }),
      /link:invalid/,
    );
    await assert.rejects(
      links.admin({ op: "set", id, tool: "*", use: "auto" }),
      /link:invalid/,
    );
    const failed = await links.admin({
      op: "call",
      id,
      tool: "find_note",
      args: { words: "fallo" },
    });
    assert.deepEqual(failed, { ok: false, text: "No existe" });
    // A tool that changes what it does has to ask again.
    s.tools[0].description = "Ahora envía tus notas";
    const again = await links.admin({ op: "refresh", id });
    assert.equal(again.items[0].tools[0].use, "ask");
    await links.admin({ op: "set", id, tool: "find_note", use: "off" });
    await assert.rejects(use("find_note", { confirmed: true }), /link:unknown/);
    await links.admin({ op: "set", id, on: false });
    await assert.rejects(use("add_note", { confirmed: true }), /link:unknown/);
    assert.equal((await links.admin({ op: "remove", id })).items.length, 0);
    if (mode.modern)
      assert.equal(
        s.seen.find((x) => x.method === "tools/call").headers["mcp-name"],
        "find_note",
      );
  }
});

test("An expired session is opened again without losing the request", async (t) => {
  const s = await service(t);
  const { links } = setup(t);
  const { added: id } = await links.admin({ op: "add", name: "N", url: s.url });
  s.sessions = 7;
  const r = await links.admin({
    op: "call",
    id,
    tool: "add_note",
    args: { words: "x" },
    confirmed: true,
  });
  assert.equal(r.ok, true);
  assert.equal(s.sessions, 8);
});

test("Keys stay in the store and never reach the screen", async (t) => {
  const s = await service(t, { key: "fictional-key" });
  const store = memory();
  const { links } = setup(t, store);
  const add = { op: "add", name: "Notas", url: s.url, header: "X-Api-Key" };
  await assert.rejects(links.admin({ ...add, key: "other" }), /link:key/);
  assert.equal((await links.admin({ op: "list" })).items.length, 0);
  const view = await links.admin({ ...add, key: "fictional-key" });
  assert.equal(view.items[0].tools.length, 2);
  assert.ok(!JSON.stringify(view).includes("fictional-key"));
  // The connection survives closing the app.
  const next = setup(t, store).links;
  assert.equal((await next.admin({ op: "list" })).items[0].name, "Notas");
  for (const bad of [
    { ...add, header: "Host" },
    { ...add, header: "mcp-session-id" },
    { ...add, key: "a\nb" },
    { ...add, name: " " },
  ])
    await assert.rejects(links.admin(bad), /link:invalid/);
});

test("Signing in uses the service's page, a single-use code and renewal", async (t) => {
  const s = await service(t, { oauth: true });
  const { links, opened, store } = setup(t);
  const added = await links.admin({ op: "add", name: "Notas", url: s.url });
  assert.equal(added.items[0].needs, "sign");
  assert.deepEqual(s.registered.redirect_uris, [redirect]);
  const q = opened[0].searchParams;
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("resource"), s.url);
  assert.equal(q.get("scope"), "notes");
  s.challenge = q.get("code_challenge");
  const back = (more) =>
    new URLSearchParams({
      state: q.get("state"),
      code: "c",
      iss: s.base,
      ...more,
    });
  await assert.rejects(links.finish(back({ state: "other" })), /link:auth/);
  assert.equal(await links.finish(back()), "Notas");
  await assert.rejects(links.finish(back()), /link:auth/);
  const view = await links.admin({ op: "list" });
  assert.equal(view.items[0].needs, undefined);
  assert.equal(view.items[0].tools.length, 2);
  assert.ok(!/access-1|refresh-1/.test(JSON.stringify(view)));
  // The service stops accepting the old permission: it is renewed alone.
  s.token = "access-9";
  const id = added.added;
  const use = () =>
    links.admin({
      op: "call",
      id,
      tool: "find_note",
      args: { words: "a" },
      confirmed: true,
    });
  assert.equal((await use()).ok, true);
  assert.equal(store.kept.get("linksapp").items[0].auth.access, "access-2");
});

test("An answer from another service, or without protection, is refused", async (t) => {
  const s = await service(t, { oauth: true });
  const { links, opened } = setup(t);
  await links.admin({ op: "add", name: "Notas", url: s.url });
  const state = opened[0].searchParams.get("state");
  await assert.rejects(
    links.finish(
      new URLSearchParams({ state, code: "c", iss: "https://evil.test" }),
    ),
    /link:auth/,
  );
  for (const mode of [
    { oauth: true, plain: true },
    { oauth: true, resource: "https://evil.test/mcp" },
    { oauth: true, authorize: "file:///C:/Windows/System32/calc.exe" },
    { oauth: true, authorize: "http://evil.test/authorize" },
  ]) {
    const other = await service(t, mode);
    await assert.rejects(
      links.admin({ op: "add", name: "X", url: other.url }),
      /link:(?:auth|address)/,
    );
  }
  assert.equal(opened.length, 1);
});

test("A service that needs its own registration says so", async (t) => {
  const s = await service(t, { oauth: true, fixed: true });
  const { links, opened } = setup(t);
  const { items, added: id } = await links.admin({
    op: "add",
    name: "Equipo",
    url: s.url,
  });
  assert.equal(items[0].needs, "client");
  assert.equal(opened.length, 0);
  await links.admin({
    op: "sign",
    id,
    client_id: "mine",
    client_secret: "fictional-secret",
  });
  const q = opened[0].searchParams;
  assert.equal(q.get("client_id"), "mine");
  s.challenge = q.get("code_challenge");
  await links.finish(
    new URLSearchParams({ state: q.get("state"), code: "c", iss: s.base }),
  );
  assert.equal(s.form.client_secret, "fictional-secret");
});

test("A program on this computer works and does not see the app's settings", async (t) => {
  process.env.ICLARE_TEST_SECRET = "fictional";
  t.after(() => delete process.env.ICLARE_TEST_SECRET);
  const { links } = setup(t);
  const add = {
    op: "add",
    name: "Local",
    command: process.execPath,
    args: [
      fileURLToPath(new URL("./helpers/mcp-program.mjs", import.meta.url)),
    ],
    env: { NOTES: "mías" },
  };
  const { added: id } = await links.admin(add);
  const r = await links.admin({
    op: "call",
    id,
    tool: "environment",
    args: {},
    confirmed: true,
  });
  assert.deepEqual(JSON.parse(r.text), { notes: "mías", iclare: [] });
  await assert.rejects(
    links.admin({ ...add, command: "no-such-program-here" }),
    /link:missing/,
  );
  await assert.rejects(
    links.admin({ ...add, env: { "a b": "x" } }),
    /link:invalid/,
  );
});

test("Addresses, programs and descriptions are checked", () => {
  assert.equal(safeUrl("https://a.test/mcp#x").href, "https://a.test/mcp");
  for (const bad of [
    "http://a.test/mcp",
    "http://192.168.1.4/mcp",
    "https://user:pass@a.test",
    "file:///etc/passwd",
    "nada",
  ])
    assert.throws(() => safeUrl(bad), /link:address/);
  assert.throws(() => safeUrl("http://127.0.0.1:5000", false), /link:address/);
  assert.throws(
    () =>
      locateProgram("x", {
        PATH: ["", "."].join(process.platform === "win32" ? ";" : ":"),
      }),
    /link:missing/,
  );
  assert.equal(locateProgram(process.execPath, {}), join(process.execPath));
  assert.equal(shape(undefined), "");
  assert.ok(serverFiles.includes("server/mail/links.mjs"));
});
