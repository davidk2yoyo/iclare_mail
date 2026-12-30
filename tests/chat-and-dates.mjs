// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatArchive } from "../server/mail/chats.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { receivedAt, decodePreview } from "../server/mail/folders.mjs";
test("A missing envelope date uses the original header then the IMAP arrival time", () => {
  const internalDate = new Date("2026-06-10T01:00:00Z");
  const headers = Buffer.from("Date: Thu, 4 Jun 2026 11:05:00 -0500\r\n");
  assert.equal(
    receivedAt({ headers, internalDate }),
    Date.parse("2026-06-04T16:05:00Z"),
  );
  assert.equal(
    receivedAt({ internalDate, envelope: { date: "invalid" } }),
    +internalDate,
  );
  assert.equal(
    receivedAt({ envelope: { date: "2026-01-12T09:00:00Z" }, internalDate }),
    Date.parse("2026-01-12T09:00:00Z"),
  );
  assert.equal(receivedAt({}), null);
});
test("Snippet decoding preserves accents with UTF-8 and legacy headers", () => {
  for (const encoding of ["latin1", "utf8"])
    assert.equal(
      decodePreview(Buffer.from("Miércoles, reunión", encoding), "iso-8859-1"),
      "Miércoles, reunión",
    );
});
test("Local chat history is scoped, bounded and cannot replay a proposal or consent", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const list = (id) => chatArchive(vault, { id, op: "list" }).items;
  const turns = [
    { who: "user", text: "facturas", allowed: "yes", plan: { action: "move" } },
    { who: "ai", text: "Listo", draft: { key: "x" } },
  ];
  for (let i = 0; i < 23; i++)
    chatArchive(vault, {
      id: "a",
      op: "save",
      key: crypto.randomUUID(),
      turns,
    });
  assert.equal(list("a").length, 20);
  assert.equal(list("b").length, 0);
  const { key, turns: restored } = list("a")[0];
  assert.deepEqual(restored, [
    { who: "user", text: "facturas" },
    { who: "ai", text: "Listo" },
  ]);
  assert.throws(() =>
    chatArchive(vault, {
      id: "a",
      op: "save",
      key,
      turns: [{ who: "system", text: "test" }],
    }),
  );
  chatArchive(vault, { id: "a", op: "remove", key });
  assert.equal(list("a").length, 19);
  vault.clearFeatures("a");
  assert.equal(list("a").length, 0);
});

test("A remembered account can resume its encrypted transcript after restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iclare-transcript-"));
  const path = join(dir, "vault.sqlite");
  const secret = randomBytes(32).toString("base64");
  let vault = checkpoints(path, secret);
  t.after(() => {
    vault.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = "saved-account";
  const key = crypto.randomUUID();
  const turns = [{ who: "user", text: "Buscar propuesta privada" }];
  chatArchive(vault, { id, op: "save", key, turns });
  vault.close();
  vault = checkpoints(path, secret);
  assert.ok(!readFileSync(path).includes(turns[0].text));
  const restored = chatArchive(vault, { id, op: "list" }).items;
  assert.equal(restored[0].key, key);
  assert.deepEqual(restored[0].turns, turns);
  chatArchive(vault, { id, op: "remove", key });
  vault.close();
  vault = checkpoints(path, secret);
  assert.deepEqual(chatArchive(vault, { id, op: "list" }).items, []);
});

test("Newsletter keeps bounded sizes and one alternative per remote logo", async () => {
  const { mailLayout } = await import("../server/mail/layout.mjs");
  const layout = mailLayout('<table width="600"><tr><td width="30%" valign="top"><img src="https://example.test/logo" width="80" alt="Brand" style="position:fixed; background:url(bad)"></td></tr></table>');
  const table = layout.tree[0];
  assert.equal(table.style.maxWidth,"min(100%, 600px)");
  const cell = table.children[0].children[0];
  assert.equal(cell.style.width,"30%");
  assert.equal(cell.style.verticalAlign,"top");
  assert.equal(cell.children.length,1);
  assert.equal(cell.children[0].alt,"Brand");
  assert.equal(cell.children[0].style.width,"80px");
  assert.doesNotMatch(JSON.stringify(layout), /fixed|example.test|bad/);
});
