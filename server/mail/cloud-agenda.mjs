// SPDX-License-Identifier: Apache-2.0
// One encrypted feature per IMAP identity. Only provider adapters see wire IDs.
import { createHash } from "node:crypto";
import { colors } from "../../src/calendar.ts";
import { DAY } from "../../src/moments.ts";
import { overlaps } from "./ics.mjs";
const feature = "cloud-agenda";
const interval = 5 * 60000;
const ref = (...parts) =>
  "cloud:" +
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const windowAt = (now) => [now - 45 * DAY, now + 120 * DAY];
const reason = (e) =>
  ["reauth", "limited", "scope", "provider", "quota"].includes(e.message)
    ? e.message
    : "connection";
const allowed = (a) =>
  a?.kind === "imap" &&
  a.calendar === true &&
  ["google", "microsoft"].includes(a.provider);
function need(ok, why = "invalid") {
  if (!ok) throw Error(why);
}
function view(cal, e) {
  const { etag, ...fields } = e;
  return {
    ...fields,
    id: ref(cal.id, e.id),
    key: ref(cal.id, e.key),
    calendar: ref(cal.id),
    account: cal.account,
    readOnly: cal.readOnly || !!e.readOnly,
  };
}
function trim(rows, now) {
  const [from, to] = windowAt(now);
  let count = 0,
    bytes = 0;
  for (const row of rows) {
    const valid = [];
    for (const e of row.events) {
      if (e.calendar !== row.cal.id || !overlaps(e.time, from, to)) continue;
      if (
        count >= 4000 ||
        (bytes += Buffer.byteLength(JSON.stringify(e))) > 8000000
      ) {
        row.error = "quota";
        break;
      }
      count++;
      valid.push(e);
    }
    row.events = valid;
  }
}
export function cloudAgenda({ store, accounts, cloud }) {
  const boxes = new Map();
  let version = 0;
  function drop(id) {
    if (boxes.delete(id)) version++;
    store.dropFeature(feature, id);
  }
  function current(box) {
    const { id } = box.account;
    return (
      boxes.get(id) === box &&
      accounts.get(id) === box.owner &&
      allowed(box.owner)
    );
  }
  function active() {
    for (const [id, box] of boxes) {
      if (!allowed(accounts.get(id))) drop(id);
      else if (!current(box)) boxes.delete(id);
    }
    for (const [id, a] of accounts) {
      if (!allowed(a) || boxes.has(id)) continue;
      const account = {
        id,
        provider: a.provider,
        address: a.address,
        calendar: true,
      };
      const rows = store.feature(feature, id) ?? [];
      trim(rows, Date.now());
      const box = { account, owner: a, rows, next: 0, revision: 0 };
      boxes.set(id, box);
      version++;
    }
    return [...boxes.values()];
  }
  function commit(box, rows) {
    if (!current(box)) return;
    trim(rows, Date.now());
    store.writeFeature(feature, box.account.id, rows);
    box.rows = rows;
    version++;
  }
  function failed(box, error) {
    if (!current(box)) return;
    box.error = reason(error);
    version++;
  }
  async function fetchRows(box) {
    const { account: a, revision } = box;
    const valid = () => current(box) && box.revision === revision;
    const [from, to] = windowAt(Date.now());
    const all = await cloud.list(a);
    const rows = [];
    for (const cal of all.slice(0, 40)) {
      if (!valid()) return;
      need(cal.account === a.id && cal.from === a.provider, "scope");
      const old = box.rows.find((r) => r.cal.id === cal.id);
      const row = { ...old, cal, events: old?.events ?? [] };
      try {
        row.events = await cloud.events(a, cal, from, to);
        row.at = Date.now();
        delete row.error;
      } catch (error) {
        if (error.message === "reauth") throw error;
        row.error = reason(error);
      }
      rows.push(row);
    }
    if (!valid()) return;
    // Visibility may have changed while another calendar was downloading.
    for (const r of rows) {
      const saved = box.rows.find((x) => x.cal.id === r.cal.id);
      r.shown = saved?.shown;
      r.color = saved?.color;
    }
    commit(box, rows);
    box.error = all.length > 40 ? "quota" : undefined;
  }
  function load(box) {
    if (!current(box) || box.owner.reauth || box.writing) return;
    if (box.loading) return box.loading;
    box.next = Date.now() + interval;
    const revision = box.revision;
    box.loading = fetchRows(box)
      .catch((e) => {
        if (box.revision === revision) failed(box, e);
      })
      .finally(() => {
        box.loading = undefined;
        if (box.revision !== revision) void load(box);
      });
    return box.loading;
  }
  function tick(now = Date.now()) {
    for (const box of active()) if (now >= box.next) void load(box);
  }
  function calendars() {
    return active().flatMap((box) => {
      const error = box.owner.reauth ? "reauth" : box.error;
      if (error && !box.rows.length) {
        const { id, provider, address } = box.account;
        return [
          {
            id: ref(id, "unavailable"),
            name: address,
            account: id,
            from: provider,
            shown: true,
            readOnly: true,
            color: "gray",
            error,
          },
        ];
      }
      return box.rows.map(({ cal, shown, color, at, error: problem }) => ({
        ...cal,
        id: ref(cal.id),
        shown: shown ?? cal.shown,
        color: color ?? cal.color,
        at,
        error: error ?? problem,
      }));
    });
  }
  function entries(from, to, shown) {
    const list = [];
    const [first, last] = windowAt(Date.now());
    for (const box of active())
      for (const { cal, events } of box.rows) {
        if (!shown.has(ref(cal.id))) continue;
        for (const e of events)
          if (overlaps(e.time, from, to) && overlaps(e.time, first, last))
            list.push(view(cal, e));
      }
    return list;
  }
  function show(b) {
    need(b.op === "calendar", "scope");
    for (const box of active()) {
      const row = box.rows.find((r) => ref(r.cal.id) === b.calendar);
      if (!row) continue;
      if (typeof b.shown === "boolean") row.shown = b.shown;
      if (colors.includes(b.color)) row.color = b.color;
      commit(box, box.rows);
      return;
    }
    throw Error("gone");
  }
  return {
    calendars,
    entries,
    show,
    tick,
    drop,
    version: () => version,
    refresh: () => Promise.all(active().map(load)),
  };
}
