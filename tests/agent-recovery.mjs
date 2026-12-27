// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { workflows } from "../server/mail/workflows.mjs";
const day = 86400000,
  id = "a",
  a = { kind: "imap", address: "alex@example.test" };
const plan = {
  es: true,
  match: "Factura",
  steps: ["summary"],
  trigger: "arrival",
  target: "",
};
const snap = {
  epoch: "1",
  rows: Array.from({ length: 32 }, (_, i) => ({
    subject: "Factura",
    from: "Test",
    id: String(i + 1),
  })),
};
const before = { epoch: "1", rows: [] };
function fixture(socket, initial) {
  let state = initial;
  const store = {
    feature: () => structuredClone(state),
    writeFeature: (_, id, v) => {
      state = structuredClone(v);
    },
  };
  const engine = workflows(
    store,
    new Map([[id, a]]),
    { load: () => snap },
    socket,
    { get: () => ({ current: { levels: {}, profiles: [] } }) },
    { pauseAll() {} },
    () => assert.fail("unexpected write"),
  );
  return { engine, read: () => structuredClone(state) };
}
test("All matching arrivals are persisted before I/O and a restart resumes reads only", async () => {
  let resume;
  const { engine, read } = fixture(
    () =>
      new Promise((r) => {
        resume = r;
      }),
  );
  await engine.run({ id, op: "create", plan, confirm: true });
  const pending = engine.receive(id, a, before, snap);
  const data = read();
  assert.equal(data.events.length, 32);
  assert.equal(data.events.filter((e) => e.status === "reading").length, 1);
  await engine.run({ id, op: "pause" });
  resume({ runs: [] });
  await pending;
  assert.equal(read().events.filter((e) => e.status === "done").length, 0);
  let reads = 0;
  const next = fixture(async () => {
    reads++;
    return { runs: [] };
  }, data);
  assert.equal(
    next.engine.list(id).events.filter((e) => e.status === "interrupted")
      .length,
    1,
  );
  await next.engine.receive(id, a, snap, snap);
  await next.engine.receive(id, a, before, snap);
  assert.equal(reads, 32);
  assert.ok(next.read().events.every((e) => e.status === "done"));
});
test("Unmatched one-offs are rejected, expired history rotates and reminders survive", async () => {
  const now = Date.now();
  const events = Array.from({ length: 250 }, (_, i) => ({
    status: i === 249 ? "uncertain" : "done",
    created: now,
    key: "old-" + i,
  }));
  events[0].created = now - 21 * day;
  events[0].at = now + day;
  let calls = 0;
  const { engine, read } = fixture(
    async () => {
      if (!calls++) throw Error("offline");
      return { runs: [] };
    },
    { events, jobs: [], paused: false },
  );
  const input = {
    id,
    op: "once",
    plan,
    message: "1",
    epoch: "1",
    confirm: true,
  };
  await assert.rejects(
    engine.run({ ...input, plan: { ...plan, match: "No match" } }),
  );
  await engine.run(input);
  assert.equal(read().events[0].status, "failed");
  await engine.run({ id, op: "retry", key: read().events[0].key });
  assert.equal(read().events[0].status, "done");
  await assert.rejects(engine.run({ id, op: "retry", key: "old-249" }));
  assert.ok(read().events.some((e) => e.at === now + day));
  assert.equal(read().events.length, 250);
  assert.equal(calls, 2);
});
