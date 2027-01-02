// SPDX-License-Identifier: Apache-2.0
// The calendar against a real IMAP client. People and addresses are fictional.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ImapFlow } from "imapflow";
import { imapServer } from "./helpers/imap.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { calendarService } from "../server/mail/calendar.mjs";
import { here } from "../src/moments.ts";

const DAY = 86400000,
  HOUR = 3600000,
  origin = "http://127.0.0.1:4198",
  zone = here();
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
/** A whole day from now, at an exact hour. */
const soon = (days = 3) => Math.ceil((Date.now() + days * DAY) / HOUR) * HOUR;
const invite = ({
  uid = "u-1",
  method = "REQUEST",
  seq = 0,
  start = soon(),
  title = "Revisión del plan",
  by = "ana@example.test",
  guest = "alex@example.test",
  part = "NEEDS-ACTION",
  more = [],
} = {}) =>
  [
    "BEGIN:VCALENDAR",
    "METHOD:" + method,
    "BEGIN:VEVENT",
    "UID:" + uid,
    "SEQUENCE:" + seq,
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(start + HOUR),
    "SUMMARY:" + title,
    "LOCATION:https://meet.google.com/abc-defg-hij",
    "ORGANIZER;CN=Ana:mailto:" + by,
    "ATTENDEE;PARTSTAT=" + part + ":mailto:" + guest,
    ...more,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
const letter = (subject, extra = {}) => ({
  from: "ana@example.test",
  to: "alex@example.test",
  subject,
  body: "Hola.",
  date: Date.now(),
  ...extra,
});
/** A slow computer gets there later, not never. */
async function until(check) {
  for (let i = 0; i < 300 && !(await check()); i++)
    await new Promise((r) => setTimeout(r, 100));
}
async function setup(t, { messages = [], sent = [], store, send } = {}) {
  const server = await imapServer({
    folders: {
      INBOX: { messages: [letter("Anterior"), ...messages] },
      Enviados: {
        use: "\\Sent",
        messages: sent.map((to) =>
          letter("Hola", { from: "alex@example.test", to }),
        ),
      },
    },
  });
  const pool = connectionPool(2000),
    out = [];
  const socket = async (a, previous, op, size) => {
    if (op?.draft) {
      out.push(op.draft);
      return { accepted: op.draft.to, rejected: [] };
    }
    if (a.kind === "smtp") return { epoch: "verify", rows: [] };
    return pool.use(
      a.address,
      async () => {
        const client = new ImapFlow({
          host: "127.0.0.1",
          port: server.port,
          secure: false,
          doSTARTTLS: false,
          auth: { user: a.address, pass: "x" },
          logger: false,
          disableAutoIdle: true,
        });
        client.on("error", () => client.close());
        await client.connect();
        return client;
      },
      (client) => imapWork(client, previous, op, size),
    );
  };
  store ??= checkpoints();
  store.persistent = true;
  store.remember = () => {};
  const app = mailGateway(
    { ICLARE_DESKTOP: "1", ICLARE_MAIL_COPY: "1" },
    send,
    socket,
    store,
  );
  t.after(() => {
    app.close();
    pool.drain();
    server.close();
  });
  async function ask(route, value) {
    const body = JSON.stringify(value);
    const r = await app.request(
      new Request(origin + "/api/mail/" + route, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
          "x-iclare": "1",
          "x-iclare-approve": "once",
        },
        body,
      }),
    );
    const data = await r.json();
    if (!r.ok) throw Error(data.error);
    return data;
  }
  for (const kind of ["imap", "smtp"]) {
    const host = kind + ".example.test";
    await ask("sync", {
      kind,
      address: "alex@example.test",
      host,
      approvedHost: host + ":" + (kind === "imap" ? 993 : 465),
      password: "fictional",
      enable: true,
      remember: true,
    });
  }
  const { accounts } = await (
    await app.request(
      new Request(origin + "/api/mail/status", {
        headers: { "x-iclare": "1" },
      }),
    )
  ).json();
  const id = accounts.find((a) => a.kind === "imap").id;
  const cal = (op, v = {}) => ask("calendar", { op, ...v });
  const list = () =>
    cal("list", { from: Date.now() - 40 * DAY, to: Date.now() + 60 * DAY });
  const inbox = server.boxes.get("INBOX");
  /** New mail, and the next round of the app. */
  async function arrive(m) {
    inbox.messages.push({ ...m, flags: new Set(), uid: inbox.next++ });
    await ask("sync", { id });
    await new Promise((r) => setTimeout(r, 250));
    return String(inbox.next - 1);
  }
  const at = (message) => ({
    account: id,
    folder: "INBOX",
    epoch: String(inbox.validity),
    message,
  });
  return { app, ask, cal, list, arrive, at, out, id, accounts };
}
const event = (extra = {}) => {
  const start = soon();
  return {
    title: "Café",
    kind: "event",
    calendar: "mine",
    alerts: [10],
    time: { allDay: false, start, end: start + HOUR, zone },
    ...extra,
  };
};

// Each one has its own server, and some wait for a message to leave.
describe("with mail", { concurrency: true }, () => {
  test("an event is kept, changed, finished, removed and brought back", async (t) => {
    const { cal, list } = await setup(t);
    await assert.rejects(
      cal("save", { draft: { title: "x" } }),
      /calendar:invalid/,
    );
    const { id, undo } = await cal("save", { draft: event() });
    assert.equal((await list()).entries[0].title, "Café");
    await cal("save", { id, draft: event({ title: "Té" }) });
    assert.equal((await list()).entries[0].title, "Té");
    await cal("done", { key: id, done: true });
    assert.equal((await list()).entries[0].done, true);
    const gone = await cal("remove", { id });
    assert.equal((await list()).entries.length, 0);
    await cal("undo", { ticket: gone.undo });
    assert.equal((await list()).entries[0].title, "Té");
    await cal("undo", { ticket: undo });
    assert.equal((await list()).entries.length, 0);
    await assert.rejects(cal("undo", { ticket: undo }), /calendar:gone/);
  });
  test("one time of a series can change or go alone", async (t) => {
    const { cal, list } = await setup(t);
    const draft = event({ repeat: { every: "day", step: 1 } });
    const { id } = await cal("save", { draft });
    const before = (await list()).entries;
    assert.ok(before.length > 50);
    await cal("remove", { id, key: before[1].key, scope: "one" });
    const third = before[2];
    await cal("save", {
      id,
      key: third.key,
      scope: "one",
      draft: {
        ...draft,
        repeat: undefined,
        title: "Café largo",
        time: { ...third.time, end: third.time.end + HOUR },
      },
    });
    const after = (await list()).entries;
    assert.equal(after.length, before.length - 1);
    assert.ok(!after.some((e) => e.key === before[1].key));
    assert.equal(after[1].title, "Café largo");
    // Moving one of them with the rest moves the whole series.
    await cal("save", {
      id,
      key: after[3].key,
      scope: "all",
      draft: {
        ...draft,
        time: {
          ...after[3].time,
          start: after[3].time.start + HOUR,
          end: after[3].time.end + HOUR,
        },
      },
    });
    const moved = (await list()).entries.filter((e) => e.id === id);
    assert.equal(moved[0].time.start, draft.time.start + HOUR);
  });
  test("two events at once are shown as a clash, and reminders are not", async (t) => {
    const { cal, list } = await setup(t);
    await cal("save", { draft: event() });
    await cal("save", {
      draft: event({ title: "Recordatorio", kind: "reminder" }),
    });
    assert.ok((await list()).entries.every((e) => !e.clash));
    await cal("save", { draft: event({ title: "Otra" }) });
    assert.deepEqual(
      (await list()).entries.filter((e) => e.clash).map((e) => e.title),
      ["Café", "Otra"],
    );
  });
  test("an invitation is read, answered once with approval, and kept", async (t) => {
    const { cal, list, arrive, at, out } = await setup(t);
    const m = await arrive(letter("Invitación", { invite: invite() }));
    // Nobody has written to Ana: it does not enter by itself.
    assert.equal((await list()).entries.length, 0);
    const card = await cal("invitation", at(m));
    assert.equal(card.title, "Revisión del plan");
    assert.equal(card.canAnswer, true);
    assert.equal(card.strange, false);
    assert.equal(card.link, "https://meet.google.com/abc-defg-hij");
    const yes = {
      ...at(m),
      answer: "yes",
      notify: true,
      to: "ana@example.test",
    };
    await assert.rejects(cal("answer", yes), /calendar:approval/);
    await assert.rejects(
      cal("answer", { ...yes, confirm: true, to: "otra@example.test" }),
      /calendar:approval/,
    );
    await cal("answer", { ...yes, confirm: true });
    const [e] = (await list()).entries;
    assert.deepEqual([e.state, e.answer, e.source.message], ["sure", "yes", m]);
    await until(() => out.length);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].to, ["ana@example.test"]);
    assert.equal(out[0].icalEvent.method, "REPLY");
    assert.match(out[0].icalEvent.content, /PARTSTAT=ACCEPTED/);
  });
  test("mail of known people enters as waiting, changes and is cancelled", async (t) => {
    const { cal, list, arrive } = await setup(t, {
      sent: ["ana@example.test"],
    });
    await new Promise((r) => setTimeout(r, 1800));
    const start = soon();
    await arrive(letter("Invitación", { invite: invite({ start }) }));
    await until(async () => (await list()).entries.length);
    let [e] = (await list()).entries;
    assert.equal(e?.state, "waiting");
    // Someone else cannot move or cancel it.
    for (const method of ["REQUEST", "CANCEL"])
      await arrive(
        letter("Cambio", {
          from: "mala@example.test",
          invite: invite({ start: start + DAY, seq: 5, method }),
        }),
      );
    [e] = (await list()).entries;
    assert.deepEqual([e.state, e.time.start], ["waiting", start]);
    await cal("answer", { id: e.id, answer: "maybe" });
    // Another time needs another answer.
    await arrive(
      letter("Cambio", { invite: invite({ start: start + DAY, seq: 1 }) }),
    );
    await until(async () => (await list()).entries[0].time.start > start);
    [e] = (await list()).entries;
    assert.deepEqual(
      [e.state, e.answer, e.time.start],
      ["waiting", "waiting", start + DAY],
    );
    await arrive(
      letter("Cancelada", {
        invite: invite({ start, seq: 2, method: "CANCEL" }),
      }),
    );
    await until(async () => (await list()).entries[0].state === "cancelled");
    [e] = (await list()).entries;
    assert.equal(e.state, "cancelled");
    // Removed by the person: it stays removed.
    await cal("remove", { id: e.id });
    await arrive(letter("Otra vez", { invite: invite({ start, seq: 3 }) }));
    assert.equal((await list()).entries.length, 0);
  });
  test("inviting needs the exact people, and their answers arrive", async (t) => {
    const { cal, list, arrive, out } = await setup(t);
    const draft = event({ people: [{ address: "ana@example.test" }] });
    const v = { draft, notify: true, from: "alex@example.test", confirm: true };
    await assert.rejects(
      cal("save", { ...v, people: [] }),
      /calendar:approval/,
    );
    await assert.rejects(
      cal("save", { ...v, confirm: false, people: ["ana@example.test"] }),
      /calendar:approval/,
    );
    const { id } = await cal("save", { ...v, people: ["ana@example.test"] });
    await until(() => out.length);
    assert.equal(out[0].icalEvent.method, "REQUEST");
    const uid = /UID:(\S+)/.exec(out[0].icalEvent.content)[1];
    const reply = (from) =>
      letter("Aceptada", {
        from,
        invite: invite({
          uid,
          method: "REPLY",
          by: "alex@example.test",
          guest: "ana@example.test",
          part: "ACCEPTED",
        }),
      });
    await arrive(reply("mala@example.test"));
    assert.equal((await list()).entries[0].people[0].answer, "waiting");
    await arrive(reply("ana@example.test"));
    await until(
      async () => (await list()).entries[0].people[0].answer === "yes",
    );
    assert.equal((await list()).entries[0].people[0].answer, "yes");
    // Without telling them, it only changes here.
    await cal("remove", { id });
    assert.equal(out.length, 1);
  });
  test("a date in the mail of a known person is offered, never added", async (t) => {
    const { cal, list, arrive } = await setup(t, {
      sent: ["ana@example.test"],
    });
    await new Promise((r) => setTimeout(r, 1800));
    const m = await arrive(
      letter("Propuesta", { body: "¿Podemos vernos mañana a las 15:00?" }),
    );
    await until(async () => (await list()).found.length);
    let all = await list();
    assert.equal(all.entries.length, 0);
    assert.equal(all.found.length, 1);
    assert.equal(all.found[0].source.message, m);
    await cal("dismiss", { found: all.found[0].id });
    assert.equal((await list()).found.length, 0);
    await cal("settings", { dates: false });
    await arrive(letter("Otra", { body: "¿Nos vemos mañana a las 16:00?" }));
    assert.equal((await list()).found.length, 0);
  });
});

// ---- Without mail
function alone(send, store = checkpoints()) {
  const make = () =>
    calendarService({
      store,
      accounts: new Map(),
      queue: () => ({}),
      send,
      known: async () => false,
      read: async () => ({}),
    });
  return { make, store };
}
const feed = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:Familia",
  "BEGIN:VEVENT",
  "UID:a",
  "SUMMARY:Cumpleaños",
  "DTSTART;VALUE=DATE:20200110",
  "RRULE:FREQ=YEARLY",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
test("a calendar by link is read only and its address is never shown", async () => {
  const asked = [];
  const { make } = alone(async (url, o) => {
    asked.push([url, o.headers["if-none-match"]]);
    if (url.includes("/viejo"))
      return new Response(null, {
        status: 302,
        headers: { location: "https://cal.example.test/secreto.ics" },
      });
    if (o.headers["if-none-match"]) return new Response(null, { status: 304 });
    return new Response(feed, { headers: { etag: '"1"' } });
  });
  const c = make();
  await assert.rejects(
    c.run({ op: "subscribe", url: "http://cal.example.test/x" }),
    /address/,
  );
  await assert.rejects(
    c.run({ op: "subscribe", url: "https://127.0.0.1/x" }),
    /address/,
  );
  const r = await c.run({
    op: "subscribe",
    url: "webcal://cal.example.test/viejo",
  });
  const from = Date.UTC(2027, 0, 1);
  const seen = await c.run({ op: "list", from, to: from + 30 * DAY });
  assert.equal(seen.entries[0].title, "Cumpleaños");
  assert.equal(seen.entries[0].readOnly, true);
  assert.equal(seen.calendars[1].name, "Familia");
  assert.ok(!JSON.stringify(seen).includes("example.test"));
  await c.run({ op: "refresh" });
  assert.equal(asked.at(-1)[1], '"1"');
  // The same after closing the app, and nothing left after removing it.
  const again = make();
  assert.equal(
    (await again.run({ op: "list", from, to: from + 30 * DAY })).entries.length,
    1,
  );
  await assert.rejects(again.run({ op: "forget", calendar: r.id }), /invalid/);
  await again.run({ op: "forget", calendar: r.id, confirm: true });
  assert.equal(
    (await again.run({ op: "list", from, to: from + 30 * DAY })).entries.length,
    0,
  );
});
test("alerts are told once, can wait, and survive closing the app", async () => {
  const { make } = alone();
  const c = make();
  const start = Date.now() + 5 * 60000;
  const draft = event({
    time: { allDay: false, start, end: start + HOUR, zone },
    alerts: [10, 60],
  });
  await c.run({ op: "save", draft });
  const [a] = c.alerts();
  assert.equal(a.entry.title, "Café");
  assert.equal(a.also.length, 1);
  const key = a.entry.key;
  await c.run({
    op: "told",
    ids: [a.id, ...a.also],
    key,
    again: Date.now() + 60000,
  });
  const next = make();
  assert.equal(next.alerts().length, 0);
  assert.equal(next.alerts(Date.now() + 61000)[0].id, "later:" + key);
  await next.run({ op: "done", key, done: true });
  assert.equal(next.alerts(Date.now() + 61000).length, 0);
});
test("free time avoids what is taken and stays in working hours", async () => {
  const { make } = alone();
  const c = make();
  const from = Date.now() + DAY,
    to = Date.now() + 9 * DAY;
  const all = c.free({ from, to, minutes: 30 });
  assert.ok(all.length > 3);
  for (const x of all) {
    const d = new Date(x.start);
    assert.ok(d.getHours() >= 9 && d.getDay() % 6 !== 0);
    assert.ok(new Date(x.end).getHours() <= 18);
  }
  const taken = all[0];
  await c.run({
    op: "save",
    draft: event({ time: { allDay: false, ...taken, zone } }),
  });
  assert.ok(
    c
      .free({ from, to, minutes: 30 })
      .every((x) => x.end <= taken.start || x.start >= taken.end),
  );
});
