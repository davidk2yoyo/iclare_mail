// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { checked, outgoing, troubles } from "../src/flow.ts";
import { workflows } from "../server/mail/workflows.mjs";
import { calendarService } from "../server/mail/calendar.mjs";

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
  assert.deepEqual(checked(p), { ...p, sends: 20 });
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
test("an approval says the day and the alert in plain words", async (t) => {
  for (const [days, minutes, es, said] of [
    [3, undefined, true, "viernes, 19 de marzo de 2027 · aviso 3 días antes"],
    [undefined, 60, false, "Friday, March 19, 2027 · alert 1 hour before"],
  ]) {
    const e = engine(t, { text: "La factura vence el 19 de marzo de 2027." });
    await e.create({
      ...plan(arrival, { do: "deadline", days, minutes }),
      es,
    });
    await e.go();
    assert.equal(e.events()[0].changes[0].text, said);
  }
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

const guest = "guest@example.test";
async function appointment(e, patch = {}) {
  const start = e.now() + 60 * minute;
  const draft = {
    kind: "event",
    title: "Demo",
    calendar: "mine",
    time: {
      allDay: false,
      start,
      end: start + minute * 30,
      zone: "America/New_York",
    },
    alerts: [],
    people: [{ address: guest }],
    ...patch,
  };
  const { id } = await e.calendar.run({ op: "save", draft });
  return { id, draft };
}
const auto = { auto: true, sends: 1 };
test("before: only actual guests, one execution across simultaneous polls and a shared sending cap", async (t) => {
  const e = engine(t);
  await e.create(plan(meeting, mail, auto));
  await appointment(e, { people: [] });
  await appointment(e, { title: "other" });
  await appointment(e, {
    source: {
      account: "other",
      message: "1",
      folder: "INBOX",
      epoch: "2",
      subject: "",
      sender: "",
    },
  });
  await appointment(e);
  await appointment(e);
  await e.tick();
  assert.equal(e.sent.length, 0);
  e.advance(30 * minute);
  await Promise.all([e.tick(), e.tick()]);
  assert.equal(e.events().length, 2);
  assert.deepEqual(
    e.sent.map((s) => s.to),
    [guest],
  );
  const item = e.events().find((x) => x.reason === "sends");
  assert.equal(item.status, "pending");
  await assert.rejects(
    e.run("approve", {
      key: item.key,
      changes: [{ ...item.changes[0], to: "other@example.test" }],
      confirm: true,
    }),
  );
  await e.run("approve", {
    key: item.key,
    changes: item.changes,
    confirm: true,
  });
  assert.equal(e.sent.length, 2);
});
test("closed app: missed repeating meetings across DST require approval, even after a second restart", async (t) => {
  const e = engine(t);
  const start = Date.parse("2027-03-13T15:00:00Z");
  await appointment(e, {
    time: {
      allDay: false,
      start,
      end: start + 30 * minute,
      zone: "America/New_York",
    },
    repeat: { every: "day", step: 1, until: "2027-03-14" },
  });
  await e.create(plan(meeting, mail, auto));
  e.advance(5 * day);
  e.restart();
  await e.tick();
  e.restart();
  await e.tick();
  const events = e.events();
  assert.equal(events.length, 2);
  assert.ok(events.every((x) => x.status === "pending"));
  assert.equal(
    Math.abs(events[0].occurrence.at - events[1].occurrence.at),
    23 * 60 * minute,
  );
  assert.equal(e.sent.length, 0);
  await e.run("approve", {
    key: events[0].key,
    changes: events[0].changes,
    confirm: true,
  });
  assert.deepEqual(
    e.sent.map((x) => x.to),
    [guest],
  );
});
test("after: moving, deleting, and changing guests invalidate the old timing or approval", async (t) => {
  const e = engine(t);
  const x = await appointment(e),
    y = await appointment(e);
  await e.create(plan({ on: "after" }, mail));
  await e.tick();
  const next = {
    ...x.draft,
    time: {
      ...x.draft.time,
      start: e.now() + 2 * day,
      end: e.now() + 2 * day + minute,
    },
  };
  await e.calendar.run({ op: "save", id: x.id, draft: next });
  await e.calendar.run({ op: "remove", id: y.id });
  e.advance(91 * minute);
  await e.tick();
  assert.equal(e.events().length, 0);
  e.advance(2 * day);
  await e.tick();
  const [pending] = e.events();
  assert.equal(pending.status, "pending");
  await e.calendar.run({
    op: "save",
    id: x.id,
    draft: { ...next, people: [{ address: "different@example.test" }] },
  });
  await assert.rejects(
    e.run("approve", {
      key: pending.key,
      changes: pending.changes,
      confirm: true,
    }),
  );
  assert.equal(e.sent.length, 0);
});
test("due follows the calendar day in the event timezone even when clocks change", async (t) => {
  const e = engine(t);
  const start = Date.parse("2027-03-14T14:00:00Z");
  await appointment(e, {
    kind: "due",
    time: { allDay: false, start, end: start, zone: "America/New_York" },
  });
  await e.create(
    plan({ on: "due", days: 1 }, { do: "send", text: "Due soon" }, auto),
  );
  e.advance(3 * day - minute);
  await e.tick();
  assert.equal(e.events().length, 0);
  e.advance(minute);
  await e.tick();
  assert.deepEqual(
    e.sent.map((x) => x.to),
    [guest],
  );
});
test("a calendar reply is reviewed and never addressed to the organizer instead of a guest", async (t) => {
  const e = engine(t);
  await appointment(e);
  await e.create(
    plan(meeting, { do: "reply", slots: 3, duration: 30 }, { auto: true }),
  );
  e.advance(30 * minute);
  await e.tick();
  const [item] = e.events();
  assert.equal(item.status, "pending");
  assert.equal(e.sent.length, 0);
  assert.equal(item.changes[0].to, guest);
  await e.run("approve", {
    key: item.key,
    changes: item.changes,
    confirm: true,
  });
  assert.deepEqual(
    e.sent.map((x) => x.to),
    [guest],
  );
});

test("undo cannot remove a calendar event after the owner edited it", async (t) => {
  const e = engine(t, {
    subject: "Reunión el 18 de marzo de 2027 a las 15:00",
  });
  await e.create(plan(arrival, { do: "event", minutes: 15 }, { auto: true }));
  await e.go();
  const [made] = e.calendar.entries(e.now(), e.now() + 15 * day);
  assert.equal(made.kind, "event");
  assert.deepEqual(made.alerts, [15]);
  await e.calendar.run({
    op: "save",
    id: made.id,
    draft: { ...made, title: "Changed" },
  });
  await assert.rejects(
    e.run("undo", { key: e.events()[0].key, confirm: true }),
  );
  assert.equal(e.calendar.find(made.id).title, "Changed");
});
test("mismatched approval, no eligible guests and a removed meeting never send", async (t) => {
  const e = engine(t);
  const p = plan(meeting, mail, auto);
  await assert.rejects(
    e.run("create", {
      plan: p,
      confirm: true,
      sends: [{ ...mail, text: "different" }],
    }),
  );
  await e.create(plan(meeting, mail));
  const item = await appointment(e);
  await appointment(e, {
    people: [{ address: account.address }, { address: "noreply@example.test" }],
  });
  e.advance(30 * minute);
  await e.tick();
  assert.equal(e.events().length, 1);
  const [pending] = e.events();
  await e.calendar.run({ op: "remove", id: item.id });
  await assert.rejects(
    e.run("approve", {
      key: pending.key,
      confirm: true,
      changes: pending.changes,
    }),
  );
  assert.deepEqual(e.sent, []);
});
test("unavailable slots block the whole send and cannot leak an unfinished template", async (t) => {
  const e = engine(t);
  e.calendar.run = async () => ({ free: [] });
  const p = plan(
    arrival,
    { ...mail, to: guest, text: "{{slots}}", slots: 3 },
    { auto: true },
  );
  await e.create(p);
  await e.go();
  assert.equal(e.events()[0].reason, "slots");
  assert.equal(e.events()[0].status, "pending");
  assert.deepEqual(e.sent, []);
});

test("paused calendar jobs do not send retroactively when enabled", async (t) => {
  const e = engine(t);
  const p = plan(meeting, mail, auto);
  const { jobs } = await e.create(p);
  await appointment(e);
  const job = jobs[0].id;
  await e.run("disable", { job });
  e.advance(30 * minute + 1);
  await e.tick();
  await e.run("enable", { job, sends: outgoing(p.flow) });
  await e.tick();
  assert.deepEqual(e.sent, []);
});
