// Folder operations against the real IMAP client and an in-memory server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ImapFlow } from "imapflow";
import { imapServer } from "./helpers/imap.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { folderTree } from "../src/mail-tools.ts";

const letters = (n, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({
    from: "ana@example.test",
    to: "alex@example.test",
    subject: "Mensaje " + (i + 1),
    ...extra,
  }));
async function setup(t, options) {
  const server = await imapServer(options);
  const pool = connectionPool(2000);
  const socket = (a, previous, op, size) =>
    a.kind === "smtp"
      ? Promise.resolve({ epoch: "verify", rows: [] })
      : pool.use(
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
  const mail = mailGateway({ ICLARE_DESKTOP: "1" }, undefined, socket);
  t.after(() => {
    mail.close();
    pool.drain();
    server.close();
  });
  async function call(route, body) {
    const text = JSON.stringify(body);
    const r = await mail.request(
      new Request("http://127.0.0.1:4198/api/mail/" + route, {
        method: "POST",
        headers: {
          origin: "http://127.0.0.1:4198",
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
  });
  return {
    server,
    call,
    id,
    folder: (body) => call("folder", { id, ...body }),
    subjects: (path) => server.boxes.get(path).messages.map((m) => m.subject),
    inbox: async () => {
      const r = await mail.request(
        new Request("http://127.0.0.1:4198/api/mail/inbox", {
          headers: { "x-iclare": "1" },
        }),
      );
      return (await r.json()).windows[id];
    },
  };
}
const standard = () => ({
  INBOX: { messages: letters(3) },
  Enviados: { use: "\\Sent", messages: letters(1, { to: "luz@example.test" }) },
  Papelera: { use: "\\Trash" },
  Spam: { use: "\\Junk", messages: letters(2) },
  Archivo: { use: "\\Archive" },
  Clientes: { noselect: true },
  "Clientes/Norte": { messages: letters(130) },
});

test("Folders list, tree, counts, paging, reading and search work over the real protocol", async (t) => {
  const { server, folder } = await setup(t, { folders: standard() });
  const { folders } = await folder({ kind: "folders" });
  const { main, own } = folderTree(folders);
  assert.deepEqual(
    main.map((f) => f.role),
    ["inbox", "sent", "archive", "junk", "trash"],
  );
  assert.deepEqual(
    own.map((f) => [f.label, f.depth, !!f.closed]),
    [
      ["Clientes", 0, true],
      ["Norte", 1, false],
    ],
  );
  const { counts } = await folder({ kind: "counts" });
  assert.deepEqual(counts, {
    INBOX: 3,
    Archivo: 0,
    Spam: 2,
    "Clientes/Norte": 130,
  });
  const path = "Clientes/Norte";
  const first = await folder({ kind: "view", folder: path });
  assert.equal(first.rows.length, 100);
  assert.equal(first.total, 130);
  assert.equal(first.rows[0].subject, "Mensaje 130");
  const second = await folder({
    kind: "view",
    folder: path,
    before: first.cursor,
    epoch: first.epoch,
  });
  assert.equal(second.rows.length, 30);
  assert.equal(second.hasMore, false);
  // An action from the page shown just before still resolves.
  const body = await folder({
    kind: "body",
    folder: path,
    view: first.view,
    epoch: first.epoch,
    message: first.rows[0].id,
  });
  assert.equal(body.runs.map((r) => r.text).join(""), "Hola");
  const found = await folder({
    kind: "view",
    folder: path,
    filters: { text: "mensaje 77" },
  });
  assert.deepEqual(
    found.rows.map((r) => r.subject),
    ["Mensaje 77"],
  );
  const sent = await folder({ kind: "view", folder: "Enviados" });
  assert.equal(sent.rows[0].to, "luz");
  await assert.rejects(folder({ kind: "view", folder: "Clientes" }), /changed/);
  assert.ok(server.logins() <= 2, "connections are reused");
});

test("Archive, trash, spam, undo and permanent delete reach the server and the saved inbox", async (t) => {
  const { server, folder, subjects, inbox, call, id } = await setup(t, {
    folders: standard(),
  });
  let page = await inbox();
  const pick = (n) => page.rows.find((r) => r.subject === "Mensaje " + n).id;
  const { undo } = await folder({
    kind: "edit",
    epoch: page.epoch,
    ids: [pick(1), pick(2)],
    action: "move",
    role: "archive",
  });
  assert.deepEqual(subjects("Archivo"), ["Mensaje 1", "Mensaje 2"]);
  assert.equal((await inbox()).rows.length, 1);
  await folder({ kind: "undo", key: undo });
  await call("sync", { id });
  page = await inbox();
  assert.equal(page.rows.length, 3);
  // A message already removed on a phone does not block the others.
  const ids = [pick(1), pick(3)];
  server.boxes.get("INBOX").messages = server.boxes
    .get("INBOX")
    .messages.filter((m) => m.subject !== "Mensaje 1");
  await folder({
    kind: "edit",
    epoch: page.epoch,
    ids,
    action: "move",
    role: "trash",
  });
  assert.deepEqual(subjects("Papelera"), ["Mensaje 3"]);
  // Permanent deletion is refused outside Trash and Spam.
  page = await inbox();
  await assert.rejects(
    folder({
      kind: "edit",
      epoch: page.epoch,
      ids: [page.rows[0].id],
      action: "delete",
    }),
    /invalid/,
  );
  const trash = await folder({ kind: "view", folder: "Papelera" });
  await folder({
    kind: "edit",
    folder: "Papelera",
    view: trash.view,
    epoch: trash.epoch,
    ids: [trash.rows[0].id],
    action: "delete",
  });
  assert.deepEqual(subjects("Papelera"), []);
  const spam = await folder({ kind: "view", folder: "Spam" });
  server.boxes.get("Spam").messages.push({
    ...letters(1, { subject: "Nuevo", uid: 9, date: 0, flags: new Set() })[0],
  });
  await folder({
    kind: "empty",
    folder: "Spam",
    view: spam.view,
    epoch: spam.epoch,
  });
  assert.deepEqual(subjects("Spam"), ["Nuevo"]);
  await folder({ kind: "seen", folder: "INBOX" });
  assert.ok((await inbox()).rows.every((r) => !r.unread));
});

test("Folders can be created, renamed and removed only when empty", async (t) => {
  const { server, folder } = await setup(t, { folders: standard() });
  const { path } = await folder({ kind: "create", name: "Facturas" });
  assert.equal(path, "Facturas");
  await assert.rejects(
    folder({ kind: "create", name: "facturas" }),
    /duplicate/,
  );
  for (const name of ["", "a/b", "INBOX", "x*"])
    await assert.rejects(folder({ kind: "create", name }), /invalid/);
  await folder({ kind: "rename", folder: "Facturas", name: "Facturas 2026" });
  assert.ok(server.boxes.has("Facturas 2026"));
  await assert.rejects(
    folder({ kind: "remove", folder: "Papelera" }),
    /invalid/,
  );
  await assert.rejects(
    folder({ kind: "remove", folder: "Clientes/Norte" }),
    /notEmpty/,
  );
  const { folders } = await folder({ kind: "remove", folder: "Facturas 2026" });
  assert.ok(!folders.some((f) => f.path.startsWith("Facturas")));
});

test("Servers without MOVE, without Trash or using Gmail names still archive and delete", async (t) => {
  const old = await setup(t, {
    move: false,
    folders: { INBOX: { messages: letters(2) } },
  });
  let page = await old.inbox();
  await old.folder({
    kind: "edit",
    epoch: page.epoch,
    ids: [page.rows[0].id],
    action: "move",
    role: "trash",
  });
  assert.deepEqual(old.subjects("Trash"), ["Mensaje 2"]);
  assert.deepEqual(old.subjects("INBOX"), ["Mensaje 1"]);
  const gmail = await setup(t, {
    folders: {
      INBOX: { messages: letters(1) },
      "[Gmail]": { noselect: true },
      "[Gmail]/Todos": { use: "\\All" },
      "[Gmail]/Papelera": { use: "\\Trash" },
      Viajes: {},
    },
  });
  const { folders } = await gmail.folder({ kind: "folders" });
  assert.deepEqual(
    folderTree(folders).own.map((f) => f.label),
    ["Viajes"],
  );
  page = await gmail.inbox();
  await gmail.folder({
    kind: "edit",
    epoch: page.epoch,
    ids: [page.rows[0].id],
    action: "move",
    role: "archive",
  });
  assert.deepEqual(gmail.subjects("[Gmail]/Todos"), ["Mensaje 1"]);
});

test("Clicks wait for a running sync and a dropped connection reconnects", async (t) => {
  const { server, folder, call, id } = await setup(t, { folders: standard() });
  const all = await Promise.all([
    call("sync", { id }),
    folder({ kind: "folders" }),
    folder({ kind: "view", folder: "Enviados" }),
    folder({ kind: "view", folder: "Spam" }),
  ]);
  assert.equal(all[2].rows.length, 1);
  server.cut();
  assert.equal((await folder({ kind: "view", folder: "Spam" })).rows.length, 2);
});

test("Personal folders use the server separator, reparent, count and rescue mail before removal", async (t) => {
  for (const delimiter of ["/", "."]) {
    const { folder, subjects } = await setup(t, {
      delimiter,
      folders: {
        INBOX: {},
        Clientes: {},
        Proyectos: {},
        Pagos: { messages: letters(3) },
      },
    });
    await folder({ kind: "folders" });
    const made = await folder({
      kind: "create",
      parent: "Clientes",
      name: "Bogotá",
    });
    assert.equal(made.path, "Clientes" + delimiter + "Bogotá");
    await assert.rejects(
      folder({ kind: "create", parent: "Clientes", name: "Bogotá" }),
    );
    const moved = await folder({
      kind: "rename",
      folder: made.path,
      name: "Bogotá",
      parent: "Proyectos",
    });
    assert.ok(
      moved.folders.some((x) => x.path === "Proyectos" + delimiter + "Bogotá"),
    );
    const check = await folder({ kind: "inspect", folder: "Pagos" });
    assert.equal(check.count, 3);
    await assert.rejects(
      folder({
        kind: "rescue",
        folder: "Pagos",
        target: "Clientes",
        ticket: "wrong",
      }),
    );
    await folder({
      kind: "rescue",
      folder: "Pagos",
      target: "Clientes",
      ticket: check.ticket,
    });
    assert.equal(subjects("Clientes").length, 3);
  }
});
