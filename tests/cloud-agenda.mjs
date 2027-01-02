// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { mailPair } from "../server/mail/oauth.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { identity, checkpoints } from "../server/mail/cache.mjs";
import { calendarService } from "../server/mail/calendar.mjs";
import { cloudAgenda } from "../server/mail/cloud-agenda.mjs";
import { DAY, here } from "../src/moments.ts";
const address = "alex@example.test";
const time = (start) => ({
  allDay: false,
  start,
  end: start + 3600000,
  zone: here(),
});
const start = Date.now() + 300000;
const cal = {
  id: "box:main",
  account: "box",
  from: "google",
  color: "green",
  name: "Blue",
  shown: true,
  readOnly: false,
};
const event = {
  id: "item",
  key: "item",
  uid: "demo@fiction",
  calendar: cal.id,
  etag: "1",
  title: "Example",
  kind: "event",
  time: time(start),
  state: "sure",
  alerts: [10],
};
function setup(t) {
  const store = checkpoints(":memory:", Buffer.alloc(32, 4).toString("base64"));
  t.after(() => store.close());
  const account = {
    kind: "imap",
    provider: "google",
    address,
    calendar: true,
    refresh: "fiction",
  };
  const accounts = new Map([["box", account]]);
  const mock = {
    rows: [event],
    calls: [],
    cal: { ...cal },
    async list(a) {
      assert.equal(a.refresh, undefined);
      if (mock.fail) throw Error(mock.fail);
      return [mock.cal];
    },
    async events(a, c, from, to) {
      mock.range = [from, to];
      return structuredClone(mock.rows);
    },
  };
  const reopen = () => {
    const cloud = cloudAgenda({ store, accounts, cloud: mock });
    const service = calendarService({ store, accounts, cloud });
    const run = (op, fields = {}) => service.run({ op, ...fields });
    return {
      cloud,
      service,
      run,
      refresh: () => run("refresh"),
      list: () => run("list", { from: start - DAY, to: start + 2 * DAY }),
    };
  };
  return { store, mock, accounts, account, reopen, ...reopen() };
}
test("the first list does not wait for the network, bounds the encrypted snapshot and keeps it on failure", async (t) => {
  const { mock, refresh, list, reopen, account, store } = setup(t);
  mock.rows.push(
    { ...event, id: "past", key: "past", time: time(start - 47 * DAY) },
    { ...event, id: "future", key: "future", time: time(start + 121 * DAY) },
  );
  const ready = Promise.withResolvers();
  const listCalendars = mock.list;
  mock.list = async (a) => {
    await ready.promise;
    return listCalendars(a);
  };
  const empty = await list();
  assert.equal(empty.entries.length, 0);
  ready.resolve();
  await refresh();
  assert.equal(mock.range[1] - mock.range[0], 165 * DAY);
  const full = await list();
  assert.ok(full.version > empty.version);
  assert.match(full.entries[0].id, /^cloud:/);
  assert.equal(full.entries[0].account, "box");
  assert.equal(full.entries[0].etag, undefined);
  const saved = JSON.stringify(store.feature("cloud-agenda", "box"));
  assert.doesNotMatch(saved, /past|future|refresh/);
  mock.fail = "connection";
  const restarted = reopen();
  await restarted.refresh();
  assert.equal((await restarted.list()).calendars.at(-1).error, "connection");
  assert.deepEqual((await restarted.list()).entries, full.entries);
  mock.fail = "reauth";
  await restarted.refresh();
  assert.equal((await restarted.list()).calendars.at(-1).error, "reauth");
  assert.deepEqual((await restarted.list()).entries, full.entries);
  account.calendar = false;
  assert.equal((await restarted.list()).calendars.length, 1);
  assert.equal(store.feature("cloud-agenda", "box"), undefined);
});
test("visibility and color survive refresh and restart, hidden events still reserve time and alert", async (t) => {
  const { refresh, list, run, reopen, service } = setup(t);
  await refresh();
  const { id } = (await list()).calendars.at(-1);
  await run("calendar", { calendar: id, shown: false, color: "orange" });
  await refresh();
  assert.equal((await list()).entries.length, 0);
  assert.equal(service.alerts().length, 1);
  const next = reopen();
  assert.equal((await next.list()).entries.length, 0);
  assert.equal((await next.list()).calendars.at(-1).color, "orange");
  assert.equal(next.service.entries(start, start + DAY, true).length, 1);
  await next.run("calendar", { calendar: id, shown: true });
  assert.equal((await next.list()).entries.length, 1);
});
test("a late read cannot bring a disconnected account back", async (t) => {
  const { mock, refresh, list, accounts, store, service } = setup(t);
  const wait = Promise.withResolvers();
  mock.events = () => wait.promise;
  const job = refresh();
  await new Promise((resolve) => setImmediate(resolve));
  service.drop("box");
  accounts.clear();
  wait.resolve([event]);
  await job;
  assert.equal((await list()).entries.length, 0);
  assert.equal(store.feature("cloud-agenda", "box"), undefined);
});
test("one mail invitation and its provider copy have one UID, one alert and no self clash", async (t) => {
  const { mock, refresh, reopen, store } = setup(t);
  const local = {
    ...event,
    id: "1".repeat(32),
    calendar: "mine",
    source: { account: "box", message: "123" },
    raw: "mail",
  };
  store.writeFeature("calendar", "app", { events: [local] });
  const next = reopen();
  await next.refresh();
  const { entries } = await next.list();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source.message, "123");
  assert.ok(!entries[0].clash);
  assert.equal(next.service.alerts().length, 1);
  mock.rows.push({ ...event, id: "different", key: "different", uid: "other" });
  await next.refresh();
  assert.ok((await next.list()).entries.every((e) => e.clash));
});

function editable(t) {
  const app = setup(t);
  const { mock } = app;
  let serial = 1;
  function set(op, e, opts) {
    assert.equal(e.calendar, cal.id);
    mock.calls.push({ op, opts });
    const updated = { ...e, etag: String(++serial) };
    mock.rows = mock.rows.filter((x) => x.key !== e.key);
    if (op !== "remove") mock.rows.push(updated);
    return updated;
  }
  Object.assign(mock, {
    async create(a, c, d, opts) {
      const key = "new" + serial;
      return set("create", { ...d, id: key, key, state: "sure" }, opts);
    },
    async change(a, c, e, d, opts) {
      return set("change", { ...e, ...d }, opts);
    },
    async remove(a, c, e, opts) {
      set("remove", e, opts);
    },
    async done(a, c, e, done, opts) {
      return set("done", { ...e, done }, opts);
    },
    async answer(a, c, e, answer, opts) {
      set("answer", { ...e, answer }, opts);
    },
  });
  return app;
}
test("a remote create, edit, completion and removal can each be undone once on the provider", async (t) => {
  const { mock, run, list, refresh } = editable(t);
  mock.rows = [];
  await refresh();
  const calendar = (await list()).calendars.at(-1).id;
  const draft = {
    title: "Original",
    calendar,
    time: event.time,
    kind: "due",
    alerts: [],
  };
  const create = () => run("save", { draft });
  const created = await create();
  assert.match(created.entry.key, /^cloud:/);
  assert.equal(mock.calls[0].opts.notify, false);
  assert.ok(mock.calls[0].opts.requestId);
  const undo = async (result) => {
    assert.ok(result.undo);
    await run("undo", { ticket: result.undo });
    await assert.rejects(run("undo", { ticket: result.undo }), /gone/);
  };
  await undo(created);
  assert.equal(mock.rows.length, 0);
  const { id } = await create();
  const edit = await run("save", { id, draft: { ...draft, title: "Edited" } });
  assert.equal(mock.rows[0].title, "Edited");
  await undo(edit);
  assert.equal(mock.rows[0].title, "Original");
  const done = await run("done", { key: id, done: true });
  assert.equal(mock.rows[0].done, true);
  await undo(done);
  assert.equal(mock.rows[0].done, false);
  const removed = await run("remove", { id });
  assert.equal(mock.rows.length, 0);
  await undo(removed);
  assert.equal(mock.rows[0].title, "Original");
  assert.equal((await list()).entries.length, 1);
});
test("a newer edit, read-only calendar or mismatched calendar blocks changes and undo", async (t) => {
  const { mock, run, refresh, list } = editable(t);
  await refresh();
  const [draft] = (await list()).entries;
  const { id } = draft;
  const edit = await run("save", { id, draft: { ...draft, title: "Edited" } });
  mock.rows[0].etag = "changed";
  await refresh();
  await assert.rejects(run("undo", { ticket: edit.undo }), /changed/);
  await assert.rejects(
    run("save", { id, draft: { ...draft, calendar: "mine" } }),
    /scope/,
  );
  mock.cal.readOnly = true;
  await refresh();
  assert.ok((await list()).entries[0].readOnly);
  for (const op of ["save", "remove", "answer", "done"])
    await assert.rejects(
      run(op, { id, key: id, draft, done: true, answer: "yes" }),
      /scope/,
    );
  await assert.rejects(run("save", { draft }), /scope/);
  assert.equal(mock.calls.length, 1);
});
test("the sender, departing guests and exact organizer are bound to approval", async (t) => {
  const { mock, run, list, refresh } = editable(t);
  const first = "first@example.test",
    second = "next@example.test";
  mock.rows = [
    { ...event, organizer: { address }, people: [{ address: first }] },
  ];
  await refresh();
  const [old] = (await list()).entries;
  const draft = { ...old, people: [{ address: second }] };
  const args = {
    id: old.id,
    draft,
    notify: true,
    from: address,
    confirm: true,
    people: [first, second],
  };
  await assert.rejects(run("save", { ...args, people: [second] }), /approval/);
  await assert.rejects(run("save", { ...args, from: first }), /approval/);
  await assert.rejects(
    run("remove", { ...args, people: [second] }),
    /approval/,
  );
  assert.equal(mock.calls.length, 0);
  assert.equal((await run("save", args)).undo, undefined);
  assert.equal(mock.calls[0].opts.notify, true);
  mock.rows = [
    { ...event, organizer: { address: first }, people: [{ address }] },
  ];
  await refresh();
  const answer = {
    id: old.id,
    answer: "yes",
    notify: true,
    confirm: true,
    to: first,
  };
  await assert.rejects(run("answer", { ...answer, to: second }), /approval/);
  assert.equal((await run("answer", answer)).answer, "yes");
  assert.equal(mock.calls.at(-1).op, "answer");
  assert.equal(mock.calls.at(-1).opts.notify, true);
});
test("a late refresh cannot overwrite a successful edit; only the selected occurrence changes", async (t) => {
  const { mock, run, list, refresh } = editable(t);
  mock.rows = [{ ...event, id: "series", fixed: true }];
  await refresh();
  const [draft] = (await list()).entries;
  const { id, key } = draft;
  await assert.rejects(run("remove", { id, key, scope: "all" }), /scope|fixed/);
  await assert.rejects(
    run("remove", { id, key: id, scope: "one" }),
    /gone|scope/,
  );
  const wait = Promise.withResolvers();
  const read = mock.events;
  mock.events = () => wait.promise;
  const loading = refresh();
  await new Promise((resolve) => setImmediate(resolve));
  mock.events = read;
  const before = structuredClone(mock.rows);
  await run("save", {
    id,
    key,
    scope: "one",
    draft: { ...draft, title: "Fresh" },
  });
  wait.resolve(before);
  await loading;
  assert.equal((await list()).entries[0].title, "Fresh");
});

for (const kind of ["gmail", "microsoft", undefined])
  test(
    "desktop routes with " +
      (kind ?? "no registration") +
      " use calendar consent and keep the last view after 401",
    async (t) => {
      const google = kind === "gmail";
      const config = {
        ICLARE_DESKTOP: "1",
        ...(kind &&
          (google
            ? { ICLARE_GOOGLE_ID: "fiction", ICLARE_GOOGLE_SECRET: "fiction" }
            : { ICLARE_MICROSOFT_ID: "fiction" })),
      };
      const store = checkpoints(
        ":memory:",
        Buffer.alloc(32, 8).toString("base64"),
      );
      let id;
      if (kind) {
        const [a] = mailPair({
          address,
          desktop: true,
          calendar: true,
          kind,
          remember: true,
          token: "hidden-access",
          renewAt: Date.now() + 3600000,
          refresh: "hidden-rotation",
        });
        id = identity(a);
        store.remember(id, a);
      }
      const calls = [];
      let rejected = false;
      const send = async (url, init) => {
        calls.push(url);
        if (init.body instanceof URLSearchParams)
          return Response.json({
            access_token: "hidden-access",
            expires_in: 3600,
          });
        if (rejected) return new Response(null, { status: 401 });
        if (url.includes("/calendarList") || url.includes("/me/calendars?"))
          return Response.json(
            google
              ? {
                  items: [
                    { id: "primary", accessRole: "owner", summary: "Demo" },
                  ],
                }
              : { value: [{ id: "primary", canEdit: true, name: "Demo" }] },
          );
        const row = {
          id: "remoteKey",
          summary: "Demo",
          subject: "Demo",
          etag: "first",
          start: { dateTime: new Date(start).toISOString() },
          end: { dateTime: new Date(start + 3600000).toISOString() },
        };
        return Response.json(google ? { items: [row] } : { value: [row] });
      };
      const gate = mailGateway(
        config,
        send,
        async () => {
          throw Error("No socket");
        },
        store,
      );
      t.after(() => gate.close());
      const request = async (op) => {
        const origin = "http://127.0.0.1:4198";
        const body = op
          ? JSON.stringify({ op, from: start - DAY, to: start + DAY })
          : undefined;
        const response = await gate.request(
          new Request(origin + "/api/mail/" + (op ? "calendar" : "status"), {
            method: op ? "POST" : "GET",
            body,
            headers: {
              origin,
              "x-iclare": "1",
              "x-iclare-approve": "once",
              "content-type": "application/json",
              "content-length": String(body?.length ?? 0),
            },
          }),
        );
        const data = await response.json();
        assert.doesNotMatch(
          JSON.stringify(data),
          /hidden-access|hidden-rotation|remoteKey/,
        );
        assert.equal(response.status, 200);
        return data;
      };
      const status = await request();
      assert.deepEqual(status.oauth, kind ? [kind] : []);
      await request("refresh");
      const first = await request("list");
      if (!kind) {
        assert.equal(first.calendars.length, 1);
        assert.equal(calls.length, 0);
        return;
      }
      assert.equal(status.accounts[0].calendar, true);
      const calendar = first.calendars.at(-1);
      assert.equal(calendar.account, id);
      assert.equal(calendar.from, status.accounts[0].provider);
      assert.equal(first.entries[0].calendar, calendar.id);
      rejected = true;
      await request("refresh");
      const second = await request("list");
      assert.equal(second.calendars.at(-1).error, "reauth");
      assert.deepEqual(second.entries, first.entries);
    },
  );

test("stale data is pruned on disk even if consent expired before the app reopened", async (t) => {
  const { account, store, refresh, reopen } = setup(t);
  await refresh();
  const rows = store.feature("cloud-agenda", "box");
  rows[0].events.push({
    ...event,
    key: "old",
    id: "old",
    time: time(start - 47 * DAY),
  });
  store.writeFeature("cloud-agenda", "box", rows);
  account.reauth = true;
  const next = reopen();
  assert.equal((await next.list()).calendars.at(-1).error, "reauth");
  assert.equal(store.feature("cloud-agenda", "box")[0].events.length, 1);
});
test("free time skips a busy cloud occurrence even with its calendar hidden", async (t) => {
  const { mock, run, list, refresh } = setup(t);
  const day = new Date();
  day.setDate(day.getDate() + 2);
  day.setHours(10, 0, 0, 0);
  const from = day.getTime();
  mock.rows = [{ ...event, time: time(from) }];
  await refresh();
  await run("calendar", {
    calendar: (await list()).calendars.at(-1).id,
    shown: false,
  });
  const { free } = await run("free", {
    from,
    to: from + 7200000,
    minutes: 30,
    start: 600,
    end: 720,
    days: [day.getDay()],
  });
  assert.equal(free[0].start, from + 3600000);
});
