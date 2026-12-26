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
