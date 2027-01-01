// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpoints } from "../server/mail/cache.mjs";
import { outgoing } from "../server/mail/outgoing.mjs";
import { imapWork } from "../server/mail/readers.mjs";

const form = {
  id: "smtp",
  composeId: "a".repeat(32),
  to: "team@example.test",
  bcc: "copy@example.test",
  subject: "Minutes",
  text: "Keep this message",
  attachments: [{ name: "notes.txt", data: "SGk=" }],
};

function scenario(t, send) {
  const store = checkpoints();
  t.after(() => store.close());
  const accounts = new Map([
    [form.id, { kind: "smtp", address: "alex@example.test" }],
  ]);
  let calls = 0;
  const start = () =>
    outgoing(store, accounts, async () => {
      calls++;
      return send();
    });
  let queue = start();
  const run = (op) =>
    queue.run({
      op,
      id: form.id,
      composeId: form.composeId,
      form,
      delay: 1,
      at: 0,
    });
  const { at } = run("send");
  return {
    run,
    store,
    accounts,
    tick: () => queue.tick(at),
    async restart() {
      queue = start();
      await queue.tick(at + 10000);
      assert.equal(calls, 1);
    },
  };
}

for (const error of [
  { code: "ECONNREFUSED" },
  { code: "ESOCKET", originalCode: "ECONNREFUSED", syscall: "connect" },
  { code: "ENOTFOUND" },
  { code: "ETIMEDOUT", timeoutType: "CONNECT_TIMEOUT" },
]) {
  test(
    "No connection returns the complete draft without retry: " + error.code,
    async (t) => {
      const q = scenario(t, () => {
        throw Object.assign(Error("offline"), error);
      });
      await q.tick();
      await q.restart();
      assert.equal(q.run("list").items[0].state, "draft");
      assert.deepEqual(q.run("get"), form);
      assert.equal(q.run("send").state, "scheduled");
    },
  );
}

test("A lost receipt or partial acceptance leaves a readable, locked copy", async (t) => {
  for (const send of [
    () => {
      throw Object.assign(Error("timeout"), {
        command: "CONN",
        code: "ETIMEDOUT",
        timeoutType: "SOCKET_TIMEOUT",
      });
    },
    () => ({ accepted: [form.to], rejected: [form.bcc] }),
    () => ({ accepted: [form.to], rejected: [] }),
    () => {
      throw Error("unknown");
    },
  ]) {
    const q = scenario(t, send);
    await q.tick();
    await q.restart();
    assert.equal(q.run("list").items[0].state, "verify");
    assert.deepEqual(q.run("get"), form);
    assert.throws(() => q.run("send"));
    assert.throws(() => q.run("save"));
    assert.equal(q.run("list").items[0].text, undefined);
  }
});

test("The message survives a crash during submission, and is cleared only on acceptance", async (t) => {
  const pending = Promise.withResolvers();
  const q = scenario(t, () => pending.promise);
  const sending = q.tick();
  await q.restart();
  assert.equal(q.run("list").items[0].state, "verify");
  assert.deepEqual(q.run("get"), form);
  pending.resolve({ accepted: [form.to, form.bcc], rejected: [] });
  await sending;
  assert.equal(q.store.feature("outgoing", form.id).items[0].form, undefined);
  assert.equal(q.run("list").items[0].state, "sent");
});

test("Scheduled reply-all uses its own account once, files one copy and reports an unconfirmed APPEND", async (t) => {
  for (const result of ["existing", "created", "failed"]) {
    const store = checkpoints();
    t.after(() => store.close());
    const sender = {
      kind: "smtp",
      address: "alex@example.test",
      host: "smtp.example.test",
    };
    const inbox = { kind: "imap", address: sender.address };
    const accounts = new Map([
      [form.id, sender],
      ["other", { kind: "imap", address: "other@example.test" }],
      ["inbox", inbox],
    ]);
    const reply = {
      ...form,
      cc: "staff@example.test",
      mode: "all",
      inReplyTo: "<thread@example.test>",
      refs: ["<first@example.test>"],
    };
    const at = Date.now() + 3600000;
    let sends = 0,
      appends = 0,
      messageId;
    const raw = Buffer.from("Subject: Minutes\r\n\r\nKeep this message");
    const submitted = [];
    const start = () =>
      outgoing(store, accounts, async (a, p, op) => {
        if (op.draft) {
          sends++;
          messageId = op.draft.messageId;
          submitted.push({ a, draft: op.draft });
          return { accepted: [form.to, reply.cc, form.bcc], rejected: [], raw };
        }
        assert.equal(a, inbox);
        return imapWork(
          {
            list: async () => [{ path: "Enviados", specialUse: "\\Sent" }],
            mailboxOpen: async (path) => assert.equal(path, "Enviados"),
            search: async (query) => {
              assert.equal(query.header["Message-ID"], messageId);
              return result === "existing" ? [8] : [];
            },
            append: async (folder, content, flags) => {
              appends++;
              assert.equal(folder, "Enviados");
              assert.deepEqual(content, raw);
              assert.deepEqual(flags, ["\\Seen"]);
              return result === "created" ? { uid: 9 } : false;
            },
          },
          null,
          op,
        );
      });
    const command = {
      id: form.id,
      composeId: form.composeId,
      op: "send",
      form: reply,
      at,
      delay: 1,
    };
    start().run(command);
    const q = start();
    await q.tick(at - 1);
    assert.equal(sends, 0);
    await q.tick(at);
    await start().tick(at + 100);
    assert.equal(sends, 1);
    assert.equal(submitted[0].a, sender);
    assert.deepEqual(submitted[0].draft.cc, [reply.cc]);
    assert.deepEqual(submitted[0].draft.bcc, [form.bcc]);
    assert.equal(
      submitted[0].draft.references,
      "<first@example.test> <thread@example.test>",
    );
    assert.equal(appends, result === "existing" ? 0 : 1);
    const box = q.peek(form.id);
    assert.equal(
      box.items[0].state,
      result === "failed" ? "copyFailed" : "sent",
    );
    assert.deepEqual(box.contacts, [form.to, reply.cc]);
    assert.throws(() => q.run(command));
  }
});

test("A restart while retiring a draft reports the unconfirmed move without sending again", async (t) => {
  const store = checkpoints();
  t.after(() => store.close());
  const address = "alex@example.test";
  const accounts = new Map([
    [form.id, { kind: "smtp", address }],
    ["inbox", { kind: "imap", address }],
  ]);
  const move = Promise.withResolvers();
  let sends = 0;
  const start = () =>
    outgoing(
      store,
      accounts,
      async () => {
        sends++;
        return { accepted: [form.to, form.bcc], rejected: [] };
      },
      () => move.promise,
    );
  const q = start();
  const draftSource = q.bindDraft({
    id: "inbox",
    composeId: form.composeId,
    folder: "Drafts",
    epoch: "44",
    message: "7",
  });
  const { at } = q.run({
    id: form.id,
    composeId: form.composeId,
    op: "send",
    at: 0,
    delay: 1,
    form: { ...form, inbox: "inbox", draftSource },
  });
  const first = q.tick(at);
  const restarted = start();
  await restarted.tick(at + 1000);
  const item = restarted.peek(form.id).items[0];
  assert.equal(item.state, "sent");
  assert.equal(item.draftCleanupFailed, true);
  assert.equal(sends, 1);
  move.resolve();
  await first;
  assert.equal(q.peek(form.id).items[0].draftCleanupFailed, undefined);
});

test("An overdue scheduled message returns to the editor without sending on restart", async (t) => {
  const store = checkpoints();
  t.after(() => store.close());
  const accounts = new Map([
    [form.id, { kind: "smtp", address: "alex@example.test" }],
  ]);
  let sends = 0;
  const start = () =>
    outgoing(store, accounts, async () => {
      sends++;
    });
  const command = {
    id: form.id,
    composeId: form.composeId,
    form,
    op: "send",
    delay: 10,
    at: Date.now() + 3600000,
  };
  start().run(command);
  const q = start();
  await q.tick(command.at + 60001);
  assert.deepEqual(q.run({ ...command, op: "get" }), form);
  assert.equal(sends, 0);
});
