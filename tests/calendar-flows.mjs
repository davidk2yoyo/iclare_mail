// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { checked, outgoing, troubles } from "../src/flow.ts";
import { workflows } from "../server/mail/workflows.mjs";
import { calendarService } from "../server/mail/calendar.mjs";
import { startOf, dayText, wallOf, here } from "../src/moments.ts";

const minute = 60000,
  day = 1440 * minute;
const id = "box",
  account = { kind: "imap", address: "owner@example.test" };
const plan = (when, step, extra = {}) => ({
  when,
  es: true,
  flow: [{ id: "x", ...step }],
  ...extra,
});
const meeting = { on: "before", minutes: 30, words: ["demo"], guests: true };
const mail = { do: "mail", text: "Nos vemos" };
test("calendar starts, date alerts and only the two free-time placeholders are validated", () => {
  const p = plan(meeting, mail);
  assert.deepEqual(checked(p), pWithLimit(p));
  function pWithLimit(p) {
    return { ...p, sends: 20 };
  }
  assert.deepEqual(troubles(p, false), []);
  assert.throws(() =>
    checked(plan(meeting, { ...mail, to: "other@example.test" })),
  );
  for (const step of [
    { do: "hook", url: "https://example.test" },
    { do: "forward", to: "outsider@example.test" },
    { do: "move", to: "Other" },
  ])
    assert.throws(() => checked(plan(meeting, step)));
  for (const when of [
    { on: "before", minutes: -1 },
    { on: "due", days: 4.5 },
    { on: "after", guests: "yes" },
  ])
    assert.throws(() => checked(plan(when, mail)));
  const arrival = { on: "arrival" };
  const send = {
    do: "mail",
    to: "demo@example.test",
    slots: 3,
    duration: 25,
    text: "{{huecos}} / {{slots}}",
  };
  assert.deepEqual(checked(plan(arrival, send)).flow[0], { id: "x", ...send });
  for (const bad of [
    { slots: 100 },
    { duration: 2 },
    { text: "{{other}}" },
    { slots: undefined },
  ])
    assert.throws(() => checked(plan(arrival, { ...send, ...bad })));
  assert.throws(() => checked(plan(arrival, { do: "alarm", days: 29 })));
  assert.throws(() =>
    checked(plan(arrival, { do: "event", days: 1, minutes: 10 })),
  );
});

function engine(t, { text = "", subject = "Factura", date, answer } = {}) {
  let now = Date.parse("2027-03-10T15:00:00Z");
  t.mock.method(Date, "now", () => now);
  const values = new Map(),
    sent = [],
    questions = [];
  const store = {
    feature: (k, x) => structuredClone(values.get(k + x)),
    writeFeature: (k, x, v) => values.set(k + x, structuredClone(v)),
  };
  const accounts = new Map([[id, account]]);
  const calendar = calendarService({ store, accounts });
  const row = {
    id: "2",
    subject,
    from: "Demo",
    sender: "demo@example.test",
    date: date ?? now,
  };
  const snap = { epoch: "1", rows: [row] };
  const create = () =>
    workflows(
      store,
      accounts,
      { load: () => snap },
      async () => ({ runs: [{ text }], files: [] }),
      { get: () => ({ current: { levels: {}, profiles: [] } }) },
      { pauseAll() {} },
      () => assert.fail("unexpected IMAP write"),
      {
        current: async () => ({ provider: "p", model: "m" }),
        write: async (brief) => {
          questions.push(brief);
          return JSON.stringify({ due: answer ?? "", yes: [] });
        },
      },
      {
        calendar,
        restored: () => false,
        out: {
          can: () => true,
          run: async (_, e, x) => {
            sent.push(x);
            return {};
          },
        },
      },
    );
  let w = create();
  const run = (op, more = {}) => w.run({ id, op, ...more });
  return {
    calendar,
    questions,
    sent,
    row,
    run,
    now: () => now,
    advance: (ms) => (now += ms),
    restart: () => {
      w = create();
    },
    tick: () => w.tick(),
    go: () => w.receive(id, account, { epoch: "1", rows: [] }, snap),
    create: (p) =>
      run("create", { confirm: true, plan: p, sends: outgoing(p.flow) }),
    events: () => w.list(id).events,
  };
}
const arrival = { on: "arrival" },
  ai = { provider: "p", model: "m", daily: 5 };
test("a clear invoice date stays local, carries the source and undo affects only this addition", async (t) => {
  const e = engine(t, { text: "La factura vence el 19 de marzo de 2027." });
  await e.create(
    plan(arrival, { do: "deadline", days: 3 }, { auto: true, ai }),
  );
  await e.go();
  const [item] = e.events();
  assert.equal(item.status, "done");
  assert.equal(e.questions.length, 0);
  const [entry] = e.calendar.entries(e.now(), e.now() + 20 * day);
  assert.equal(entry.kind, "due");
  assert.equal(entry.time.from, "2027-03-19");
  assert.deepEqual(entry.alerts, [4320]);
  assert.equal(entry.source.message, "2");
  assert.equal(entry.source.account, id);
  await e.calendar.run({ op: "save", draft: { ...entry, title: "Later" } });
  await e.run("undo", { key: item.key, confirm: true });
  assert.deepEqual(
    e.calendar.entries(e.now(), e.now() + 20 * day).map((x) => x.title),
    ["Later"],
  );
  await assert.rejects(e.run("undo", { key: item.key, confirm: true }));
});
test("missing date never makes up a day or lets the next action leave", async (t) => {
  const e = engine(t);
  const p = plan(arrival, { do: "event", minutes: 10 }, { auto: true });
  p.flow.push({ id: "out", do: "send", text: "Demo" });
  await e.create(p);
  await e.go();
  assert.equal(e.events()[0].status, "pending");
  assert.equal(e.events()[0].reason, "date");
  assert.deepEqual(e.sent, []);
  assert.deepEqual(e.questions, []);
});
test("a date from an approved model awaits review and binds the date to approval", async (t) => {
  const e = engine(t, { answer: "2027-03-18" });
  await e.create(
    plan(arrival, { do: "alarm", minutes: 20 }, { auto: true, ai }),
  );
  await e.go();
  const [item] = e.events();
  assert.equal(e.questions.length, 1);
  assert.equal(item.status, "pending");
  const approve = (changes) =>
    e.run("approve", { key: item.key, confirm: true, changes });
  await assert.rejects(approve([{ ...item.changes[0], text: "tomorrow" }]));
  await approve(item.changes);
  assert.equal(
    e.calendar.entries(e.now(), e.now() + 20 * day)[0].kind,
    "reminder",
  );
});
test("no answer after five days can create an alarm, only once", async (t) => {
  const e = engine(t);
  await e.create(
    plan({ on: "delay", days: 5 }, { do: "alarm" }, { auto: true }),
  );
  e.advance(5 * day);
  await e.go();
  await e.go();
  assert.equal(e.calendar.entries(e.now() - day, e.now() + day).length, 1);
});
test("free times replace both placeholders or append to a reply, with the chosen duration", async (t) => {
  const e = engine(t);
  const run = e.calendar.run,
    calls = [];
  e.calendar.run = async (...args) => {
    calls.push(args[0]);
    return run(...args);
  };
  const p = plan(arrival, {
    ...mail,
    to: "one@example.test",
    slots: 3,
    duration: 45,
    text: "A {{slots}} B {{huecos}}",
  });
  p.flow.push({ id: "y", do: "reply", slots: 3, duration: 45 });
  await e.create(p);
  await e.go();
  const [event] = e.events();
  assert.equal(calls[0].op, "free");
  assert.equal(calls[0].minutes, 45);
  assert.doesNotMatch(event.changes[0].text, /\{\{/);
  assert.equal((event.draft.match(/•/g) ?? []).length, 3);
  assert.equal((event.changes[0].text.match(/•/g) ?? []).length, 6);
});
