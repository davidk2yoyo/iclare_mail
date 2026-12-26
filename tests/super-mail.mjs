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
