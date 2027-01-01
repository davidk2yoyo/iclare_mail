// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpoints } from "../server/mail/cache.mjs";
import { outgoing } from "../server/mail/outgoing.mjs";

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
