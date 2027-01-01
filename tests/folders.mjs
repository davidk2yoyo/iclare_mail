import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkpoints } from "../server/mail/cache.mjs";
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
      ? op?.draft
        ? options.submit(op.draft)
        : Promise.resolve({ epoch: "verify", rows: [] })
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
  const dir = options.saved
    ? mkdtempSync(join(tmpdir(), "mail-filters-"))
    : undefined;
  const secret = randomBytes(32).toString("base64");
  const make = () =>
    mailGateway(
      { ICLARE_DESKTOP: "1" },
      undefined,
      socket,
      dir ? checkpoints(join(dir, "vault.sqlite"), secret) : undefined,
    );
  let mail = make();
  t.after(() => {
    mail.close();
    pool.drain();
    server.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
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
    remember: !!options.saved,
  });
  return {
    server,
    restart: () => {
      mail.close();
      assert.ok(
        !readFileSync(join(dir, "vault.sqlite")).includes("ana@example.test"),
      );
      mail = make();
    },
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

test("Forward includes the original PDF only on request, never blind recipients or a draft binding", async (t) => {
  const folders = standard();
  const invoice = {
    subject: "Factura 2041",
    attachment: true,
    bcc: "private@example.test",
    pdf: "%PDF-fictional",
  };
  folders.INBOX.messages = letters(1, invoice);
  folders.Archivo.messages = letters(1, invoice);
  const s = await setup(t, { folders });
  const { epoch } = await s.inbox();
  const ask = { id: s.id, epoch, message: "1", kind: "forward" };
  const expected = {
    attachments: [
      { name: "detail.pdf", data: Buffer.from(invoice.pdf).toString("base64") },
    ],
  };
  const body = await s.call("open", { id: s.id, epoch, message: "1" });
  assert.equal(body.files[0].name, "detail.pdf");
  assert.equal(body.attachments, undefined);
  await assert.rejects(s.call("file", { ...ask, epoch: "stale" }));
  await assert.rejects(s.call("file", { ...ask, part: "1" }));
  assert.deepEqual(await s.call("file", ask), expected);
  const page = await s.folder({ kind: "view", folder: "Archivo" });
  const request = {
    ...ask,
    folder: "Archivo",
    view: page.view,
    epoch: page.epoch,
  };
  await assert.rejects(s.folder({ ...request, view: "wrong" }));
  assert.deepEqual(await s.folder(request), expected);
});

async function resumeDraft(t, submit) {
  const folders = standard();
  folders.Borradores = {
    use: "\\Drafts",
    messages: letters(2, {
      cc: "team@example.test",
      bcc: "hidden@example.test",
      eml: "Subject: Attached\r\n\r\nNotes",
    }),
  };
  const s = await setup(t, { folders, submit });
  const { selected: id } = await s.call("sync", {
    kind: "smtp",
    enable: true,
    host: "smtp.example.test",
    approvedHost: "smtp.example.test:465",
    address: "alex@example.test",
    password: "fictional",
  });
  const composeId = "c".repeat(32);
  const { view, epoch } = await s.folder({
    kind: "view",
    folder: "Borradores",
  });
  const source = { view, epoch, folder: "Borradores", message: "2", composeId };
  const body = await s.folder({ ...source, kind: "body" });
  assert.equal(body.bcc, undefined);
  const resumed = await s.folder({ ...source, kind: "resume" });
  assert.equal(resumed.bcc, "hidden@example.test");
  assert.deepEqual(resumed.attachments, [
    {
      name: "original.eml",
      data: Buffer.from(folders.Borradores.messages[1].eml).toString("base64"),
    },
  ]);
  assert.ok(resumed.draftSource);
  const form = {
    id,
    inbox: s.id,
    composeId,
    to: body.to.join(", "),
    cc: body.cc.join(", "),
    subject: "Edited",
    text: "New contents",
    ...resumed,
  };
  const run = (op, changes = {}) =>
    s.call("outgoing", {
      id,
      composeId,
      op,
      form,
      delay: 1,
      at: 0,
      ...changes,
    });
  return { ...s, source, form, run };
}

test("Continuing an IMAP draft preserves Bcc and files and retires only the accepted draft", async (t) => {
  const pending = Promise.withResolvers();
  const submitted = Promise.withResolvers();
  const s = await resumeDraft(t, (draft) => {
    submitted.resolve(draft);
    return pending.promise;
  });
  const { run, form, source } = s;
  await assert.rejects(s.folder({ ...source, kind: "resume", message: "99" }));
  const other = await s.folder({ kind: "view", folder: "Enviados" });
  await assert.rejects(
    s.folder({
      ...source,
      kind: "resume",
      message: "1",
      folder: "Enviados",
      view: other.view,
      epoch: other.epoch,
    }),
  );
  await assert.rejects(run("send", { form: { ...form, inbox: "other" } }));
  await assert.rejects(run("send", { composeId: "b".repeat(32) }));
  await assert.rejects(
    run("send", { form: { ...form, draftSource: "forged" } }),
  );
  await run("save");
  await run("send");
  assert.deepEqual(await run("undo"), form);
  assert.deepEqual(s.subjects("Borradores"), ["Mensaje 1", "Mensaje 2"]);
  await run("send");
  const draft = await submitted.promise;
  assert.deepEqual(draft.bcc, [form.bcc]);
  assert.equal(draft.attachments[0].content, form.attachments[0].data);
  assert.equal(s.subjects("Borradores").length, 2);
  pending.resolve({
    accepted: [...draft.to, ...draft.cc, ...draft.bcc],
    rejected: [],
  });
  // The server changes its mailbox before the MOVE response reaches the queue.
  await t.waitFor(
    async () => assert.equal((await run("list")).items[0].state, "sent"),
    { timeout: 6000 },
  );
  assert.deepEqual(s.subjects("Borradores"), ["Mensaje 1"]);
  assert.deepEqual(s.subjects("Papelera"), ["Mensaje 2"]);
  assert.equal((await run("list")).items[0].draftCleanupFailed, undefined);
});

test("A partial SMTP receipt keeps the server draft", async (t) => {
  const s = await resumeDraft(t, async (draft) => ({
    accepted: draft.to,
    rejected: draft.bcc,
  }));
  await s.run("send");
  await t.waitFor(
    async () => assert.equal((await s.run("list")).items[0].state, "verify"),
    { timeout: 6000 },
  );
  assert.deepEqual(await s.run("get"), s.form);
  assert.equal(s.subjects("Borradores").length, 2);
});

for (const change of ["new epoch", "missing trash", "changed folder role"])
  test(
    "Keep the draft without replay after acceptance: " + change,
    async (t) => {
      let sends = 0;
      const s = await resumeDraft(t, async (draft) => {
        sends++;
        if (change === "new epoch") s.server.boxes.get("Borradores").validity++;
        if (change === "missing trash")
          s.server.boxes.get("Papelera").use = undefined;
        if (change === "changed folder role")
          s.server.boxes.get("Borradores").use = undefined;
        return {
          accepted: [...draft.to, ...draft.cc, ...draft.bcc],
          rejected: [],
        };
      });
      await s.run("send");
      await t.waitFor(
        async () => assert.equal((await s.run("list")).items[0].state, "sent"),
        { timeout: 6000 },
      );
      assert.equal((await s.run("list")).items[0].draftCleanupFailed, true);
      await assert.rejects(s.run("send"));
      assert.equal(sends, 1);
      assert.equal(s.subjects("Borradores").length, 2);
    },
  );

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
    gmail: true,
    folders: {
      INBOX: { messages: letters(1, { labels: ["Viajes"] }) },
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
test("Filters bind exact existing targets, preview all matches, apply in batches and undo one item", async (t) => {
  const { call, id, folder, subjects } = await setup(t, {
    folders: { INBOX: { messages: letters(106) }, Clients: {} },
  });
  const doIt = (op, v = {}) => call("filters", { id, op, ...v });
  const input = {
    from: "ana@example.test",
    mode: "all",
    read: true,
    star: true,
    move: "Clients",
    label: "Test",
  };
  const p = await doIt("preview", { input });
  assert.equal(p.count, 106);
  assert.equal(p.rows.length, 100);
  await assert.rejects(
    doIt("preview", { input: { ...input, move: "Missing" } }),
  );
  await assert.rejects(doIt("preview", { input: { ...input, send: true } }));
  await assert.rejects(doIt("activate", { ticket: p.ticket, apply: true }));
  const v = await doIt("activate", {
    ticket: p.ticket,
    apply: true,
    confirm: true,
  });
  assert.equal(subjects("Clients").length, 106);
  assert.equal(v.events.length, 106);
  await doIt("undo", { key: v.events[0].key });
  assert.equal(subjects("INBOX").length, 1);
  await folder({ kind: "rename", folder: "Clients", name: "New" });
  const state = await doIt("list");
  assert.ok(state.rules[0].paused || state.rules[0].input.move === "New");
});
test("New matching mail moves with the authorized rule, undo is not re-filtered, no MOVE fallback is scoped", async (t) => {
  const { id, server, subjects, call } = await setup(t, {
    move: false,
    folders: { INBOX: { messages: letters(1) }, Saved: {} },
  });
  const run = (op, v = {}) => call("filters", { id, op, ...v });
  const p = await run("preview", {
    input: {
      mode: "all",
      to: "alex",
      contains: "Hola",
      excludes: "ignore",
      subject: "Mensaje",
      star: true,
      move: "Saved",
    },
  });
  assert.equal(p.count, 1);
  await run("activate", { ticket: p.ticket, confirm: true });
  const box = server.boxes.get("INBOX");
  const first = box.messages[0];
  for (const body of ["Hola", "Hola ignore"])
    box.messages.push({
      ...first,
      uid: box.next++,
      subject: "Mensaje " + box.next,
      body,
      flags: new Set(),
    });
  await call("sync", { id });
  assert.equal(subjects("Saved").length, 1);
  assert.equal(subjects("INBOX").length, 2);
  const v = await run("list");
  await run("undo", { key: v.events[0].key });
  await call("sync", { id });
  assert.equal(subjects("Saved").length, 0);
  assert.equal(subjects("INBOX").length, 3);
});
test("A disconnect after a batch was accepted pauses the filter without retry or loss", async (t) => {
  const { id, call, subjects } = await setup(t, {
    disconnectMove: 2,
    folders: { INBOX: { messages: letters(108) }, Saved: {} },
  });
  const run = (op, v = {}) => call("filters", { id, op, ...v });
  const p = await run("preview", {
    input: { mode: "any", subject: "Missing", from: "ana", move: "Saved" },
  });
  const result = await run("activate", {
    ticket: p.ticket,
    confirm: true,
    apply: true,
  });
  assert.equal(result.rules[0].paused, true);
  assert.equal(subjects("Saved").length, 100);
  await call("sync", { id });
  await call("sync", { id });
  assert.equal(subjects("Saved").length, 100);
  assert.equal(new Set([...subjects("Saved"), ...subjects("INBOX")]).size, 108);
  assert.equal(subjects("INBOX").length, 8);
});
test("Scan bounded non-seen snippets and attachment metadata", async (t) => {
  const { inbox, server } = await setup(t, {
    folders: {
      INBOX: {
        messages: letters(2, { body: "Mensaje de muestra", attachment: true }),
      },
    },
  });
  const row = (await inbox()).rows[0];
  assert.ok(server.log.some((line) => /BODY\.PEEK\[1\]<0\.512>/.test(line)));
  assert.match(row.snippet, /Mensaje de muestra/);
  assert.equal(row.hasFile, true);
  assert.ok(
    server.boxes.get("INBOX").messages.every((m) => !m.flags.has("\\Seen")),
  );
});

test("Saved filters survive restart, edit, duplicate, reorder and trash reversibly without sending", async (t) => {
  const { id, restart, call, subjects } = await setup(t, {
    saved: true,
    folders: {
      INBOX: { messages: letters(2, { attachment: true }) },
      Papelera: { use: "\\Trash" },
    },
  });
  const run = (op, v = {}) => call("filters", { id, op, ...v });
  const input = { mode: "any", from: "absent", file: true, trash: true };
  for (const k of ["forward", "delete", "send"])
    await assert.rejects(run("preview", { input: { ...input, [k]: true } }));
  const activate = async (input, rule, apply = false) => {
    const p = await run("preview", { input, rule });
    assert.equal(p.count, 2);
    return run("activate", { ticket: p.ticket, confirm: true, apply, rule });
  };
  const first = await activate(input);
  assert.ok(first.persistent);
  const rule = first.rules[0].id;
  restart();
  assert.equal((await run("list")).rules[0].id, rule);
  await activate({ ...input, read: true }, rule);
  const copy = await activate(input);
  assert.equal(copy.rules.length, 2);
  const other = copy.rules[1].id;
  assert.equal(
    (await run("order", { rule: other, step: -1 })).rules[0].id,
    other,
  );
  await run("pause", { rule: other });
  await run("remove", { rule: other });
  const applied = await activate(input, rule, true);
  assert.equal(subjects("Papelera").length, 2);
  restart();
  await run("undo", { key: applied.events[0].key });
  await call("sync", { id });
  assert.equal(subjects("Papelera").length, 1);
  assert.equal(subjects("INBOX").length, 1);
});

test("Servers denying partial PEEK still return headers and keep mail unread", async (t) => {
  const { inbox } = await setup(t, {
    rejectPeek: true,
    folders: { INBOX: { messages: letters(1) } },
  });
  const [row] = (await inbox()).rows;
  assert.equal(row.subject, "Mensaje 1");
  assert.ok(row.unread);
  assert.equal(row.snippet, undefined);
});
