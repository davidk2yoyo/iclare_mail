// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatArchive } from "../server/mail/chats.mjs";
import { spoken } from "../src/transcript.ts";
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
test("Local chat history is scoped, unlimited and cannot replay a proposal or consent", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const list = (id) => chatArchive(vault, { id, op: "list" }).items;
  const turns = [
    { who: "user", text: "facturas", allowed: "yes", plan: { action: "move" } },
    { who: "ai", text: "Listo", draft: { key: "x" } },
  ];
  const open = (id, key) => chatArchive(vault, { id, op: "get", key }).turns;
  for (let i = 0; i < 123; i++)
    chatArchive(vault, {
      id: "a",
      op: "save",
      key: crypto.randomUUID(),
      turns,
    });
  assert.equal(list("a").length, 123);
  assert.equal(list("b").length, 0);
  const { key, title, count } = list("a")[0];
  assert.deepEqual([title, count], ["facturas", 2]);
  assert.throws(() => open("b", key));
  assert.deepEqual(open("a", key), [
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
  chatArchive(vault, { id: "a", op: "remove", key, rev: 1 });
  assert.equal(list("a").length, 122);
  const left = list("a")[0].key;
  vault.clearFeatures("a");
  assert.equal(list("a").length, 0);
  // Its text goes with the account, not only its entry in the list.
  assert.ok(!vault.feature("chat:" + left, "a"));
});
test("A long conversation is kept whole and can be found, named and pinned", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const run = (op, extra) => chatArchive(vault, { id: "a", op, ...extra });
  const key = crypto.randomUUID(),
    other = crypto.randomUUID();
  const turn = (i) => ({ who: i % 2 ? "ai" : "user", text: "mensaje " + i });
  for (let from = 0; from < 300; from += 50)
    run("save", {
      key,
      rev: from / 50,
      from,
      turns: Array.from({ length: 50 }, (_, i) => turn(from + i)),
    });
  assert.deepEqual(
    run("get", { key }).turns,
    Array.from({ length: 300 }, (_, i) => turn(i)),
  );
  // The end can change, for example when an overview is completed.
  run("save", {
    key,
    rev: 6,
    from: 299,
    turns: [{ who: "ai", text: "La cigüeña" }],
  });
  assert.equal(run("get", { key }).turns.length, 300);
  assert.throws(
    () => run("save", { key, rev: 7, from: 400, turns: [turn(0)] }),
    /changed/,
  );
  run("save", { key: other, turns: [{ who: "user", text: "Otra cosa" }] });
  assert.deepEqual(run("search", { query: "ciguena" }).found, [
    { key, text: "La cigüeña" },
  ]);
  assert.deepEqual(run("search", { query: "OTRA" }).found, [{ key: other }]);
  run("rename", { key, title: "  Aves\n" });
  run("pin", { key, on: true });
  run("save", { key, rev: 7, from: 300, turns: [turn(0)] });
  const { title, pinned, count } = run("list").items[0];
  assert.deepEqual([title, pinned, count], ["Aves", true, 301]);
  for (const bad of [
    ["rename", { key, title: " " }],
    ["pin", { key, on: 1 }],
    ["get", { key: crypto.randomUUID() }],
    ["save", { key, rev: 1.5, turns: [turn(0)] }],
    ["get", { key: "../x" }],
    ["search", { query: "" }],
    ["save", { key, from: -1, turns: [turn(0)] }],
    ["save", { key, turns: [{ who: "user", text: "x".repeat(100001) }] }],
    ["nothing", { key }],
  ])
    assert.throws(() => run(...bad), JSON.stringify(bad).slice(0, 60));
});
test("A save that stops halfway leaves the previous conversation intact", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const run = (op, extra) => chatArchive(vault, { id: "a", op, ...extra });
  const key = crypto.randomUUID(),
    batch = crypto.randomUUID();
  const many = (n, word) =>
    Array.from({ length: n }, (_, i) => ({ who: "user", text: word + i }));
  run("save", { key, turns: many(64, "viejo ") });
  const part = { key, rev: 1, batch };
  run("save", { ...part, skip: 0, more: true, turns: many(64, "nuevo ") });
  assert.deepEqual(run("get", { key }), {
    turns: many(64, "viejo "),
    rev: 1,
  });
  // A part that does not follow the previous one is refused.
  assert.throws(() => run("save", { ...part, skip: 10, turns: many(1, "x") }));
  run("save", { ...part, skip: 64, more: true, turns: many(64, "nuevo ") });
  run("save", { ...part, skip: 128, turns: many(2, "nuevo ") });
  assert.equal(run("get", { key }).turns.length, 130);
  assert.equal(run("list").items[0].count, 130);
  assert.ok(!vault.feature("chat-part:" + batch, "a"));
  // If the index cannot be written, the text is not written either.
  const other = crypto.randomUUID();
  const broken = {
    ...vault,
    writeFeature(feature, ...rest) {
      if (feature === "chats") throw Error("disk");
      return vault.writeFeature(feature, ...rest);
    },
  };
  assert.throws(
    () =>
      chatArchive(broken, {
        id: "a",
        op: "save",
        key: other,
        turns: many(1, "y"),
      }),
    /disk/,
  );
  assert.ok(!vault.feature("chat:" + other, "a"));
  assert.equal(run("list").items.length, 1);
});
test("The history keeps what was seen, without anything that can act", () => {
  const words = {
    tr: (en, es) => es,
    verbs: { move: "Mover a " },
    mail: (key) =>
      key === "secreto-1" ? "Ana · Contrato · Pide firmar" : undefined,
    group: () => "Por responder",
  };
  const said = {
    who: "ai",
    text: "1 correo",
    digest: { range: "all", keys: ["secreto-1"], more: 0 },
    mail: {
      to: "ana@example.test",
      cc: "",
      subject: "Plan",
      text: "Hola Ana",
      draft: "secreto-2",
    },
    plan: {
      state: "done",
      undo: ["secreto-3"],
      steps: [
        {
          do: "move",
          folder: "Clientes",
          account: "secreto-4",
          ticket: "secreto-5",
          mails: [
            {
              key: "secreto-6",
              ref: "secreto-7",
              from: "Luis",
              subject: "Hola",
            },
          ],
        },
      ],
    },
  };
  const text = spoken(said, words);
  for (const part of [
    "Por responder\n- Ana · Contrato · Pide firmar",
    "Para ana@example.test\nPlan\nHola Ana",
    "Hecho:\n- Mover a Clientes · 1 correo\n- Luis · Hola",
  ])
    assert.ok(text.includes(part), text);
  assert.ok(!text.includes("secreto"));
  // Archiving the message later does not erase what the overview said.
  assert.equal(spoken(said, { ...words, mail: () => undefined }), text);
});
test("Two windows never overwrite each other or bring back a deleted one", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const run = (op, extra) => chatArchive(vault, { id: "a", op, ...extra });
  const key = crypto.randomUUID();
  const say = (...words) => words.map((text) => ({ who: "user", text }));
  run("save", { key, turns: say("uno", "dos") });
  const a = run("get", { key }),
    b = run("get", { key });
  assert.equal(a.rev, b.rev);
  const first = run("save", {
    key,
    rev: a.rev,
    from: 2,
    turns: say("desde A"),
  });
  const stale = { key, rev: b.rev, turns: say("desde B") };
  // Adding, replacing text of the same length and starting over are refused.
  for (const from of [2, 1, 0])
    assert.throws(() => run("save", { ...stale, from }), /changed/);
  assert.throws(() => run("save", { key, turns: say("nueva") }), /changed/);
  assert.deepEqual(
    run("get", { key }).turns.map((x) => x.text),
    ["uno", "dos", "desde A"],
  );
  // A name given elsewhere is not a conflict with what is being written.
  run("rename", { key, title: "Mi nombre" });
  const second = run("save", {
    key,
    rev: first.rev,
    from: 3,
    turns: say("sigue"),
  });
  assert.equal(run("list").items[0].title, "Mi nombre");
  // A window that has not seen the latest words cannot delete them.
  assert.throws(() => run("remove", { key, rev: b.rev }), /changed/);
  run("remove", { key, rev: second.rev });
  for (const rev of [b.rev, second.rev])
    assert.throws(
      () => run("save", { key, rev, from: 0, turns: say("vuelve") }),
      /changed/,
    );
  for (const [op, extra] of [
    ["get", {}],
    ["rename", { title: "x" }],
    ["pin", { on: true }],
  ])
    assert.throws(() => run(op, { key, ...extra }), /changed/);
  assert.deepEqual(run("list").items, []);
});
test("The twenty conversations of older versions move over once", (t) => {
  const vault = checkpoints();
  t.after(() => vault.close());
  const old = Array.from({ length: 20 }, (_, i) => ({
    key: crypto.randomUUID(),
    at: 1000 - i,
    turns: [{ who: "user", text: "Antigua " + i }],
  }));
  vault.writeFeature("chat", "a", old);
  const run = (op, extra) => chatArchive(vault, { id: "a", op, ...extra });
  assert.deepEqual(
    run("list").items.map((c) => c.title),
    old.map((c) => c.turns[0].text),
  );
  assert.deepEqual(run("get", { key: old[7].key }).turns, old[7].turns);
  assert.ok(!vault.feature("chat", "a"));
  // Deleting one is final: the old record does not bring it back.
  run("remove", { key: old[0].key, rev: 1 });
  assert.equal(run("list").items.length, 19);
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
  assert.deepEqual(chatArchive(vault, { id, op: "get", key }).turns, turns);
  chatArchive(vault, { id, op: "remove", key, rev: 1 });
  vault.close();
  vault = checkpoints(path, secret);
  assert.deepEqual(chatArchive(vault, { id, op: "list" }).items, []);
});
