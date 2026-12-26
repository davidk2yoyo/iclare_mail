import { test } from "node:test";
import assert from "node:assert/strict";
import { folderOperation, folderService } from "../server/mail/folders.mjs";
import { humanDate, quiet, thread } from "../src/mail-tools.ts";
test("Server search, archive, undo, trash and recovery bind the exact folder and UID validity", async () => {
  const map = { INBOX: [1, 2], Archive: [], Trash: [] };
  let path;
  const client = {
    capabilities: new Set(["MOVE"]),
    list: async () =>
      Object.keys(map).map((path) => ({ path, specialUse: "\\" + path })),
    mailboxOpen: async (folder, o) => {
      path = folder;
      return { uidValidity: 1, exists: map[path].length, ...o };
    },
    search: async (q) => {
      if (q.body) assert.equal(q.body, "Alex");
      return map[path];
    },
    fetchAll: async (s) =>
      s
        .split(",")
        .map(Number)
        .map((uid) => ({
          uid,
          envelope: { subject: "Studio" },
          flags: new Set(),
        })),
    messageMove: async (s, target) => {
      const ids = s.split(",").map(Number);
      map[path] = map[path].filter((x) => !ids.includes(x));
      map[target].push(...ids);
      return { uidValidity: 1, uidMap: new Map(ids.map((x) => [x, x])) };
    },
  };
  const service = folderService(
    (a, p, op) => folderOperation(client, op),
    { load: () => null },
    new Map(),
  );
  const run = (b) => service.run({ kind: "imap" }, { id: "a", ...b });
  await run({ kind: "folders" });
  const page = await run({ kind: "view", filters: { body: "Alex" } });
  const edit = { kind: "edit", epoch: "1", ids: ["1", "2"], view: page.view };
  for (const target of ["Archive", "Trash"]) {
    const { undo } = await run({ ...edit, target });
    assert.deepEqual(map[target], [1, 2]);
    await run({ kind: "undo", key: undo });
    assert.deepEqual(map.INBOX, [1, 2]);
    await assert.rejects(run({ kind: "undo", key: undo }));
  }
  await assert.rejects(run({ ...edit, epoch: "2", target: "Trash" }));
});
test("Date boundaries and reply graph ignore unrelated matching subjects", () => {
  const now = new Date(2026, 4, 1, 10);
  assert.equal(humanDate(+new Date(2026, 3, 30), "es", false, now), "Ayer");
  assert.match(humanDate(+new Date(2024, 3, 30), "en", false, now), /2024/);
  assert.equal(quiet(0, 22, 7), true);
  const a = { messageId: "a", subject: "X" },
    b = { refs: ["a"], messageId: "b" },
    c = { refs: ["b"] };
  assert.deepEqual(thread([a, b, c, { subject: "X" }], a), [b, c]);
});

import { outgoing } from "../server/mail/outgoing.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("Encrypted draft survives restart, undo sends nothing, accepted or ambiguous submission never repeats", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "draft-"));
  const path = join(dir, "data.sqlite"),
    secret = randomBytes(32).toString("base64");
  let store = checkpoints(path, secret);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const calls = [];
  const accounts = new Map([
    ["a", { kind: "smtp", address: "a@example.test" }],
  ]);
  function start() {
    return outgoing(store, accounts, async (a, p, { draft }) => {
      calls.push(draft);
      if (calls.length > 1) throw Error();
      return { accepted: draft.to, rejected: [] };
    });
  }
  let q = start();
  const form = {
    id: "a",
    subject: "Hidden subject",
    text: "secret letter",
    to: "b@example.test",
    quote: "Hello",
    refs: ["<0@example.test>"],
    inReplyTo: "<1@example.test>",
    attachments: [{ name: "hello.txt", data: "SGk=" }],
  };
  const cmd = (op, composeId = "a".repeat(32), v = form) =>
    q.run({ id: "a", op, composeId, form: v, at: 0, delay: 10 });
  cmd("save");
  store.close();
  assert.equal(readFileSync(path).includes("secret letter"), false);
  store = checkpoints(path, secret);
  q = start();
  assert.deepEqual(cmd("get"), form);
  assert.throws(() =>
    cmd("send", undefined, { ...form, text: "Hola {{nombre}}" }),
  );
  const at = cmd("send").at;
  await q.tick(at - 10);
  cmd("undo");
  await q.tick(at + 100);
  assert.equal(calls.length, 0);
  const next = cmd("send");
  await Promise.all([q.tick(next.at), q.tick(next.at)]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].references, "<0@example.test> <1@example.test>");
  assert.match(calls[0].text, /> Hello/);
  assert.equal(calls[0].attachments[0].content, "SGk=");
  assert.ok(calls[0].messageId);
  const uncertain = cmd("send", "b".repeat(32));
  await q.tick(uncertain.at);
  q = start();
  await q.tick(uncertain.at + 1);
  assert.equal(calls.length, 2);
  assert.equal(cmd("list").items[0].state, "verify");
});

import {
  choose,
  renderReply,
  baseStyle,
  empty,
  expand,
  canReply,
} from "../src/replies.ts";
import { replySettings } from "../server/mail/replies.mjs";
test("Profiles, variable safety, instruction revision and vacation stop rules", async (t) => {
  const customer = {
    ...baseStyle,
    match: "domain",
    target: "example.test",
    name: "Client",
    hello: "Hello",
  };
  const personal = {
    ...baseStyle,
    match: "contact",
    target: "a@example.test",
    name: "Personal",
    hello: "Hi",
  };
  const profiles = [baseStyle, customer, personal];
  const selected = choose(profiles, "a@example.test", "client", "x");
  assert.equal(selected.name, "Personal");
  assert.equal(
    choose(profiles, "a@example.test", "client", "x", "Client").name,
    "Client",
  );
  assert.notEqual(
    renderReply(customer, "OK", false),
    renderReply(personal, "OK", false),
  );
  assert.equal(
    expand("{{nombre}} {{empresa}}", { nombre: "Ann" }),
    "Ann {{empresa}}",
  );
  const store = checkpoints();
  t.after(() => store.close());
  const a = { kind: "imap", address: "self@example.test" };
  const calls = [];
  const service = replySettings(
    store,
    new Map([
      ["a", a],
      ["b", { ...a, kind: "smtp" }],
    ]),
    async (a, p, op) => calls.push(op),
  );
  const away = {
    text: "Away",
    active: true,
    start: "2020-01-01",
    end: "2099-01-01",
  };
  const v = {
    ...empty,
    profiles,
    away,
    levels: { general: "auto" },
    rules: { reply: "be brief" },
  };
  const rev = service.run({
    id: "a",
    op: "save",
    value: v,
    revision: "new",
    approved: true,
  });
  const edit = service.run({
    id: "a",
    op: "save",
    value: { ...v, rules: { reply: "long" } },
    revision: rev.revision,
  });
  const restored = service.run({
    id: "a",
    op: "save",
    value: edit.versions[0].value,
    revision: edit.revision,
  });
  assert.equal(restored.current.rules.reply, "be brief");
  const row = {
    id: "2",
    sender: "ann@example.test",
    subject: "Hi",
    date: Date.now() + 1000,
    messageId: "<2@example.test>",
  };
  const batch = [
    row,
    { ...row, id: "3" },
    { ...row, id: "4", sender: "list@example.test", robot: true },
    { ...row, id: "5", sender: a.address },
    { ...row, id: "6", sender: "no-reply@example.test" },
  ];
  await service.receive(
    "a",
    a,
    { epoch: 1, rows: [] },
    { epoch: 1, rows: batch },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].draft.headers["Auto-Submitted"], "auto-replied");
  assert.equal(canReply(away, row, [], Date.now() - 2 * 86400000), false);
});

import { runTask, structured } from "../server/tasks.ts";
import { evidence } from "../src/evidence.ts";
import { permission } from "../server/mail/permissions.mjs";
test("Structured tasks hide reasoning, repair once, reject extra authority and respect revocation", async () => {
  let n = 0,
    b = 0;
  const job = {
    input: "hi",
    task: "plan",
    schema: structured("plan"),
    budget: async () => {
      b++;
    },
    generate: async () =>
      ++n === 2 ? '<think>secret</think>{"command":"unread"}' : '{"send":"to"}',
  };
  assert.equal(await runTask(job), '{"command":"unread"}');
  assert.equal(b, 1);
  await assert.rejects(runTask(job));
  assert.equal(n, 4);
  const data = new Map(),
    store = {
      feature: (_, id) => data.get(id),
      writeFeature: (_, id, v) => data.set(id, v),
    };
  const grant = { id: "account", key: "provider and function" };
  permission(store, { ...grant, op: "allow" });
  assert.ok(permission(store, grant).allowed);
  assert.ok(!permission(store, { ...grant, id: "another" }).allowed);
  permission(store, { ...grant, op: "reset" });
  assert.ok(!permission(store, grant).allowed);
  assert.equal(evidence("Due date 2025-02-29").due, "");
  assert.equal(evidence("Total: COP 1.350,20").total, "1350.20");
});
