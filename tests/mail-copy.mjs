// Mail kept on this device, against the real IMAP client and an in-memory server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImapFlow } from "imapflow";
import { imapServer } from "./helpers/imap.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";

const day = 86400000,
  origin = "http://127.0.0.1:4198";
const letter = (subject, ago, extra = {}) => ({
  from: "ana@example.test",
  to: "alex@example.test",
  subject,
  body: "Texto reservado de " + subject + ".",
  date: Date.now() - ago * day,
  ...extra,
});
async function setup(t, folders, { remember = true } = {}) {
  const server = await imapServer({ folders });
  const pool = connectionPool(2000);
  let offline = false;
  const socket = async (a, previous, op, size) => {
    if (offline) throw Object.assign(Error("offline"), { code: "ENOTFOUND" });
    return pool.use(
      a.address,
      async () => {
        const client = new ImapFlow({
          host: "127.0.0.1",
          port: server.port,
          secure: false,
          doSTARTTLS: false,
          auth: { user: a.address, pass: a.password },
          logger: false,
          disableAutoIdle: true,
        });
        client.on("error", () => client.close());
        await client.connect();
        return client;
      },
      (client) => imapWork(client, previous, op, size),
    );
  };
  const dir = mkdtempSync(join(tmpdir(), "mail-copy-")),
    secret = randomBytes(32).toString("base64");
  let store;
  const make = () =>
    mailGateway(
      { ICLARE_DESKTOP: "1" },
      undefined,
      socket,
      (store = checkpoints(join(dir, "vault.sqlite"), secret)),
    );
  let mail = make();
  t.after(() => {
    mail.close();
    pool.drain();
    server.close();
    rmSync(dir, { recursive: true, force: true });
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
  const { selected: id } = await call("sync", {
    kind: "imap",
    host: "imap.example.test",
    approvedHost: "imap.example.test:993",
    address: "alex@example.test",
    password: "fictional",
    remember,
  });
  return {
    server,
    id,
    call,
    dir,
    setting: (v) => store.writeFeature("copy", "device", v),
    download: () => mail.copy.run(id),
    offline: (v) => (offline = v),
    restart() {
      mail.close();
      mail = make();
    },
    near: (folder, extra) =>
      call("folder", { id, kind: "view", folder, local: true, ...extra }),
    folder: (body) => call("folder", { id, ...body }),
    async inbox() {
      const r = await mail.request(
        new Request(origin + "/api/mail/inbox", {
          headers: { "x-iclare": "1" },
        }),
      );
      return (await r.json()).windows[id];
    },
    on: (path) => server.boxes.get(path).messages,
    // Names of commands sent since the last look.
    sent: () =>
      server.log.splice(0).map((l) => l.split(" ").slice(0, 2).join(" ")),
  };
}
const subjects = (page) => page.rows.map((m) => m.subject);
const folders = () => ({
  INBOX: {
    messages: [
      letter("Antiguo", 200),
      letter("Contrato", 40),
      letter("Reunión", 2, { flags: ["\\Seen"] }),
    ],
  },
  Clientes: { messages: [letter("Presupuesto Norte", 10)] },
  Papelera: { use: "\\Trash", messages: [letter("Tirado", 3)] },
});

test("first download keeps every folder and all its text", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.asked = [...s.server.log];
  assert.ok(s.asked.some((l) => /BODY\.PEEK\[/.test(l)));
  s.sent();
  assert.deepEqual(subjects(await s.near("Clientes")), ["Presupuesto Norte"]);
  assert.deepEqual(subjects(await s.near("Papelera")), ["Tirado"]);
  const inbox = await s.near("INBOX");
  assert.deepEqual(subjects(inbox), ["Reunión", "Contrato", "Antiguo"]);
  assert.deepEqual(
    inbox.rows.map((m) => m.unread),
    [false, true, true],
  );
  const body = await s.call("open", {
    id: s.id,
    epoch: inbox.epoch,
    message: "2",
  });
  assert.match(body.runs[0].text, /reservado de Contrato/);
  assert.equal(body.reply, "ana@example.test");
  assert.deepEqual(s.sent(), [], "nothing was asked to the server");
  // Old mail and the trash are here too, without anyone opening them.
  const state = await s.call("copy", {});
  assert.equal(state.months, 0);
  assert.equal(state.accounts[s.id].texts, 5);
  assert.equal(state.accounts[s.id].waiting, 0);
  assert.equal(state.accounts[s.id].phase, "ready");
  // Downloading never marks a message as read, nor asks in a way that could.
  assert.ok(!s.asked.some((l) => /BODY\[/.test(l) || /STORE/.test(l)));
  assert.deepEqual(
    s.on("INBOX").map((m) => m.flags.has("\\Seen")),
    [false, false, true],
  );
  assert.ok(!s.on("Clientes")[0].flags.has("\\Seen"));
});

test("a copy of three months from before is completed, unless it was chosen", async (t) => {
  const s = await setup(t, folders());
  s.setting({ on: true, limit: 1000, months: 3 });
  assert.equal((await s.call("copy", {})).months, 0);
  const chosen = await s.call("copy", { op: "configure", months: 3 });
  assert.equal(chosen.months, 3);
  await s.download();
  assert.equal((await s.call("copy", {})).accounts[s.id].texts, 4);
  await s.call("copy", { op: "configure", months: 0 });
  await s.download();
  assert.equal((await s.call("copy", {})).accounts[s.id].texts, 5);
});

test("old mail that someone opens stays too", async (t) => {
  const s = await setup(t, folders());
  await s.call("copy", { op: "configure", months: 3 });
  await s.download();
  const { epoch } = await s.near("INBOX");
  const open = () => s.call("open", { id: s.id, epoch, message: "1" });
  await open();
  s.sent();
  assert.match((await open()).runs[0].text, /Antiguo/);
  assert.deepEqual(s.sent(), []);
});

test("later passes only ask for what changed and forget what was deleted", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.sent();
  await s.download();
  assert.ok(
    !s.sent().some((c) => /FETCH|SEARCH|SELECT|EXAMINE/.test(c)),
    "an unchanged mailbox costs only a status check",
  );
  const box = s.server.boxes.get("INBOX");
  box.messages.splice(1, 1);
  box.messages.push({
    ...letter("Nuevo", 0),
    flags: new Set(),
    uid: box.next++,
  });
  s.on("INBOX")[0].flags.add("\\Seen");
  await s.download();
  const page = await s.near("INBOX");
  assert.deepEqual(subjects(page), ["Nuevo", "Reunión", "Antiguo"]);
  assert.equal(page.rows[2].unread, false);
  assert.equal((await s.call("copy", {})).accounts[s.id].texts, 5);
});

test("reading, moving and undoing keep the copy exact without a new download", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  const page = await s.near("INBOX");
  await s.folder({
    kind: "edit",
    view: page.view,
    epoch: page.epoch,
    ids: ["2"],
    action: "read",
  });
  assert.equal((await s.near("INBOX")).rows[1].unread, false);
  const moved = await s.folder({
    kind: "edit",
    view: page.view,
    epoch: page.epoch,
    ids: ["2", "3"],
    action: "move",
    target: "Clientes",
  });
  assert.deepEqual(subjects(await s.near("INBOX")), ["Antiguo"]);
  const there = await s.near("Clientes");
  assert.deepEqual(subjects(there), [
    "Reunión",
    "Contrato",
    "Presupuesto Norte",
  ]);
  assert.equal(there.total, 3);
  s.sent();
  const body = await s.folder({
    kind: "body",
    folder: "Clientes",
    view: there.view,
    epoch: there.epoch,
    message: there.rows[1].id,
  });
  assert.match(body.runs[0].text, /Contrato/);
  assert.deepEqual(s.sent(), []);
  await s.folder({ kind: "undo", key: moved.undo });
  assert.deepEqual(subjects(await s.near("Clientes")), ["Presupuesto Norte"]);
  assert.deepEqual(subjects(await s.near("INBOX")).sort(), [
    "Antiguo",
    "Contrato",
    "Reunión",
  ]);
});

test("reopening saved IMAP headers keeps the actual sync time without an IMAP round trip", async (t) => {
  const s = await setup(t, folders());
  const snapshot = await s.inbox();
  s.sent();
  s.offline(true);
  s.restart();
  const reopened = await s.inbox();
  assert.ok(snapshot.at > 0);
  assert.equal(reopened.at, snapshot.at);
  assert.deepEqual(subjects(reopened), subjects(snapshot));
  assert.deepEqual(s.sent(), []);
});

test("everything opens without connection after a restart", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.restart();
  s.offline(true);
  assert.equal((await s.inbox()).rows.length, 3);
  assert.deepEqual(subjects(await s.near("Clientes")), ["Presupuesto Norte"]);
  const tree = await s.folder({ kind: "folders", local: true });
  assert.ok(tree.folders.some((f) => f.path === "Clientes"));
  await assert.rejects(s.folder({ kind: "view", folder: "Clientes" }), /dns/);
});

test("a list restored after days away is not new mail for automations", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.restart();
  const real = Date.now;
  t.after(() => (Date.now = real));
  Date.now = () => real() + 3 * day;
  s.restart();
  const box = await s.inbox();
  assert.equal(box.rows.length, 3);
  assert.equal(box.restored, true);
  assert.equal(box.at, 0, "recovered list needs a fresh sync");
  await s.call("sync", { id: s.id });
  assert.equal((await s.inbox()).restored, undefined);
});

test("search finds words inside saved mail, with or without accents", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.sent();
  const find = async (filters) => subjects(await s.near("INBOX", { filters }));
  assert.deepEqual(await find({ text: "reunion" }), ["Reunión"]);
  assert.deepEqual(await find({ body: "reservado de contrato" }), ["Contrato"]);
  assert.deepEqual(await find({ person: "ana", unread: true }), [
    "Contrato",
    "Antiguo",
  ]);
  assert.deepEqual(await find({ text: "inexistente" }), []);
  assert.deepEqual(s.sent(), []);
  // The server does not match without the accent. The copy completes its answer.
  const full = await s.folder({ kind: "view", filters: { text: "reunion" } });
  assert.deepEqual(subjects(full), ["Reunión"]);
});

test("older pages extend the saved list without gaps", async (t) => {
  const s = await setup(t, {
    INBOX: {
      messages: Array.from({ length: 330 }, (_, i) =>
        letter("M" + (i + 1), 400),
      ),
    },
  });
  await s.call("copy", { op: "configure", months: 3 });
  await s.download();
  const first = await s.near("INBOX");
  assert.equal(first.rows.length, 100);
  assert.equal(first.total, 330);
  assert.equal(first.hasMore, true);
  const older = { kind: "view", before: first.cursor, epoch: first.epoch };
  assert.deepEqual(await s.folder({ ...older, local: true }), {
    missing: true,
  });
  const second = await s.folder(older);
  assert.equal(second.rows[0].subject, "M230");
  const again = await s.folder({ ...older, local: true });
  assert.deepEqual(subjects(again), subjects(second));
  assert.equal(again.hasMore, true);
});

test("nothing readable reaches the disk and leaving removes it", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  const files = () =>
    readdirSync(s.dir).filter((f) => f.startsWith("mail-copy"));
  assert.ok(files().length);
  for (const f of files()) {
    const raw = readFileSync(join(s.dir, f)).toString("latin1");
    for (const word of ["ana@example", "Presupuesto", "reservado", "Clientes"])
      assert.ok(!raw.includes(word), word + " is readable in " + f);
  }
  assert.ok((await s.call("copy", {})).used > 0);
  await s.call("disconnect", { id: s.id });
  assert.equal((await s.call("copy", {})).used, 0);
});

test("the space limit stops downloads, warns and deletes nothing", async (t) => {
  const s = await setup(t, {
    INBOX: { messages: [letter("Uno", 1), letter("Dos", 1)] },
  });
  await s.download();
  const before = await s.call("copy", {});
  assert.equal(before.full, undefined);
  s.setting({ limit: before.used / 1e6 });
  const box = s.server.boxes.get("INBOX");
  box.messages.push({
    ...letter("Tres", 0),
    flags: new Set(),
    uid: box.next++,
  });
  await s.download();
  const full = await s.call("copy", {});
  assert.equal(full.full, "limit");
  assert.equal(full.accounts[s.id].texts, 2, "saved mail is never removed");
  assert.equal(full.accounts[s.id].waiting, 1);
  assert.deepEqual(subjects(await s.near("INBOX")), ["Tres", "Dos", "Uno"]);
  await assert.rejects(
    s.call("copy", { op: "configure", limit: 0 }),
    /invalid/,
  );
  await s.call("copy", { op: "configure", limit: 500, months: 12 });
  const off = await s.call("copy", { op: "configure", on: false });
  assert.equal(off.accounts[s.id].phase, "off");
  assert.deepEqual(await s.near("INBOX"), { missing: true });
  const on = await s.call("copy", { op: "configure", on: true });
  assert.equal(on.full, undefined);
  assert.equal(on.accounts[s.id].texts, 2, "pausing deletes nothing");
  const cleared = await s.call("copy", { op: "clear" });
  assert.equal(cleared.used, 0);
  assert.equal(s.on("INBOX").length, 3, "the server keeps everything");
  await s.download();
  assert.equal((await s.call("copy", {})).accounts[s.id].texts, 3);
});

test("an account used for this session only is never written", async (t) => {
  const s = await setup(t, folders(), { remember: false });
  await s.download();
  assert.deepEqual(await s.near("INBOX"), { missing: true });
  assert.equal((await s.call("copy", {})).accounts[s.id].phase, "session");
  assert.equal((await s.call("copy", {})).used, 0);
});

test("renaming or removing a folder follows on this device", async (t) => {
  const s = await setup(t, { ...folders(), Vacia: {} });
  await s.download();
  await s.folder({ kind: "folders" });
  await s.folder({ kind: "rename", folder: "Clientes", name: "Cuentas" });
  assert.deepEqual(subjects(await s.near("Cuentas")), ["Presupuesto Norte"]);
  assert.deepEqual(await s.near("Clientes"), { missing: true });
  await s.folder({ kind: "remove", folder: "Vacia" });
  assert.deepEqual(await s.near("Vacia"), { missing: true });
});

test("a mailbox that was rebuilt on the server starts over", async (t) => {
  const s = await setup(t, folders());
  await s.download();
  s.server.boxes.get("Clientes").validity = 900;
  s.on("Clientes")[0].subject = "Otro correo";
  await s.download();
  const page = await s.near("Clientes");
  assert.equal(page.epoch, "900");
  assert.deepEqual(subjects(page), ["Otro correo"]);
});
