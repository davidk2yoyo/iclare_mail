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
    feature: (name) => (name === "blocks" ? undefined : structuredClone(state)),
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
test("Pausing and replacing an agent revokes its pending approvals, without affecting the next agent", async () => {
  const { engine, read } = fixture(async () => ({ runs: [] }));
  const make = (name) =>
    engine.run({
      id,
      op: "create",
      confirm: true,
      plan: { ...plan, steps: ["star"], name },
    });
  await make("A");
  await make("B");
  const job = read().jobs[0].id;
  await engine.run({ id, op: "disable", job });
  await engine.receive(id, a, before, snap);
  assert.equal(read().events.length, 32);
  assert.ok(read().events.every((e) => e.name === "B"));
  await engine.run({ id, op: "enable", job });
  await engine.receive(id, a, before, snap);
  const old = read().events.find((e) => e.name === "A");
  assert.equal(old.status, "pending");
  await engine.run({
    id,
    op: "update",
    job,
    plan: { ...plan, name: "C" },
    confirm: true,
  });
  assert.equal(
    read().events.find((e) => e.key === old.key).status,
    "dismissed",
  );
  assert.ok(
    read()
      .events.filter((e) => e.name === "B")
      .every((e) => e.status === "pending"),
  );
  await assert.rejects(
    engine.run({
      id,
      op: "approve",
      key: old.key,
      changes: [{ do: "star" }],
      confirm: true,
    }),
  );
  await assert.rejects(
    engine.run({ id, op: "update", job, plan, confirm: true }),
  );
});

test("A per-agent cursor catches up 105 arrivals across restart without replay or scope expansion", async () => {
  let snapshot = { epoch: "51", rows: [] },
    saved;
  const all = Array.from({ length: 105 }, (_, n) => ({
    id: String(n + 1),
    subject:
      n === 0 ? "Factura urgente" : n === 1 ? "Factura prueba" : "Factura",
    from: "A",
  }));
  const store = {
    feature: (name) => (name === "blocks" ? undefined : structuredClone(saved)),
    writeFeature: (_, id, s) => {
      saved = structuredClone(s);
    },
  };
  const restart = () =>
    workflows(
      store,
      new Map([[id, a]]),
      { load: () => snapshot },
      async () => assert.fail(),
      { get: () => ({ current: { levels: {}, profiles: [] } }) },
      {},
      () => assert.fail(),
      null,
      {
        restored: () => false,
        page: async (mailbox, epoch, low, high) => {
          assert.equal(mailbox, a);
          const items = all.filter((r) => +r.id > low && +r.id <= high);
          return {
            epoch,
            rows: items.slice(0, 100),
            hasMore: items.length > 100,
          };
        },
      },
    );
  const engine = restart();
  const input = {
    id,
    op: "create",
    confirm: true,
    plan: {
      ...plan,
      steps: ["star"],
      field: "subject",
      branch: "urgente",
      exclude: "prueba",
      catchUp: true,
    },
  };
  await engine.run(input);
  await engine.run({
    ...input,
    plan: { ...input.plan, name: "Online", catchUp: false },
  });
  snapshot = { epoch: "51", rows: all.slice(-100).reverse(), hasMore: true };
  await restart().receive(id, a, undefined, snapshot);
  assert.equal(saved.events.length, 99);
  assert.equal(saved.jobs[0].cursor.high, 100);
  assert.equal(saved.jobs[1].cursor.high, 105);
  assert.ok(saved.events.find((e) => e.message === "1").at);
  assert.ok(!saved.events.some((e) => e.message === "2"));
  await restart().receive(id, a, snapshot, snapshot);
  await restart().receive(id, a, snapshot, snapshot);
  assert.equal(saved.events.length, 104);
  assert.equal(new Set(saved.events.map((e) => e.message)).size, 104);
  assert.equal(saved.jobs[0].cursor.high, 105);
  await restart().receive(id, a, snapshot, { ...snapshot, epoch: "52" });
  assert.equal(saved.events.length, 104);
});
