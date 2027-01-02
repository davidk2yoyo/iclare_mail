// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpoints } from "../server/mail/cache.mjs";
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
