// SPDX-License-Identifier: Apache-2.0
// One encrypted feature per IMAP identity. Only provider adapters see wire IDs.
import { createHash, randomUUID } from "node:crypto";
import { readDraft } from "../../src/event-draft.ts";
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
  const { etag, incomplete, ...fields } = e;
  return {
    ...fields,
    id: ref(cal.id, e.id),
    key: ref(cal.id, e.key),
    calendar: ref(cal.id),
    account: cal.account,
    readOnly: cal.readOnly || !!e.readOnly,
  };
}
function trim(rows, now, usage = { count: 0, bytes: 0 }) {
  const [from, to] = windowAt(now);
  let changed = false;
  for (const row of rows) {
    const valid = [];
    for (const e of row.events) {
      if (e.calendar !== row.cal.id || !overlaps(e.time, from, to)) continue;
      if (
        usage.count >= 4000 ||
        (usage.bytes += Buffer.byteLength(JSON.stringify(e))) > 8000000
      ) {
        row.error = "quota";
        break;
      }
      usage.count++;
      valid.push(e);
    }
    if (row.events.length !== valid.length) {
      changed = true;
      row.events = valid;
    }
  }
  return changed;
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
      else if (box.reauth !== !!box.owner.reauth) {
        box.reauth = !!box.owner.reauth;
        box.next = 0;
        version++;
      }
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
      const box = {
        account,
        owner: a,
        generation: randomUUID(),
        rows,
        next: 0,
        revision: 0,
        reauth: !!a.reauth,
      };
      // Do not let an in-flight retry use the credentials of a later sign-in.
      Object.defineProperty(account, "active", { value: () => current(box) });
      boxes.set(id, box);
      prune(box, Date.now());
      version++;
    }
    return [...boxes.values()];
  }
  function prune(box, now) {
    box.pruneAt = now + interval;
    if (trim(box.rows, now)) {
      try {
        commit(box, box.rows);
      } catch {
        failed(box, Error("quota"));
      }
    }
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
    const usage = { count: 0, bytes: 0 };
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
      trim([row], Date.now(), usage);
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
    for (const box of active()) {
      if (now >= box.pruneAt) prune(box, now);
      if (now >= box.next) void load(box);
    }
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
  // Resolve opaque references against this account's snapshot. A recurring
  // series is never a fallback target for an unknown occurrence.
  function locate(b, draft) {
    for (const box of active())
      for (const row of box.rows) {
        const { cal } = row;
        if (draft && draft.calendar !== ref(cal.id)) continue;
        let old;
        if (b.op !== "save" || b.id) {
          old = row.events.find(
            (e) =>
              ref(cal.id, e.key) === (b.key ?? b.id) &&
              (!b.id || ref(cal.id, e.id) === b.id),
          );
          if (!old) continue;
        }
        need(!cal.readOnly && !old?.readOnly, "scope");
        need(!box.owner.reauth, "reauth");
        need(!box.writing, "busy");
        if (old) {
          need(old.etag, "changed");
          need(!old.fixed || b.scope !== "all", "fixed");
        }
        return { box, row, old };
      }
    throw Error("gone");
  }
  async function run(b, { agreed, keepUndo }, undoing) {
    const draft = b.op === "save" ? readDraft(b.draft) : undefined;
    if (b.op === "save") {
      need(draft);
      need(
        draft.calendar.startsWith("cloud:") &&
          (!b.id || b.id.startsWith?.("cloud:")),
        "scope",
      );
      need(b.id || !b.key);
    } else if (b.op !== "done") need(b.id);
    const { box, row, old } = locate(b, draft);
    const { account: a } = box,
      { cal } = row;
    const self = a.address.toLowerCase();
    if (undoing) {
      need(
        undoing.generation === box.generation && undoing.etag === old?.etag,
        "changed",
      );
      if (undoing.removed)
        need(!row.events.some((e) => e.key === undoing.removed), "changed");
    }
    const notify = b.notify === true;
    const opts = { notify };
    const guests = new Set();
    for (const p of [...(old?.people ?? []), ...(draft?.people ?? [])]) {
      const address = p.address.toLowerCase();
      if (address !== self) guests.add(address);
    }
    const organizer = old?.organizer?.address?.toLowerCase();
    const mine = !organizer || organizer === self;
    if (b.op === "answer") {
      need(!mine && ["yes", "no", "maybe"].includes(b.answer), "scope");
      if (notify)
        need(
          b.confirm === true && b.to?.toLowerCase?.() === organizer,
          "approval",
        );
    } else if (b.op === "done") {
      need(
        typeof b.done === "boolean" &&
          !notify &&
          mine &&
          !guests.size &&
          ["reminder", "due"].includes(old.kind),
        "scope",
      );
    } else {
      if (notify) {
        need(mine && guests.size && !old?.incomplete, "approval");
        if (draft) need(b.from?.toLowerCase?.() === self, "approval");
        agreed(
          b,
          [...guests].map((address) => ({ address })),
        );
      }
      if (draft) {
        need(mine && !old?.incomplete, "scope");
        draft.calendar = cal.id;
        draft.people ??= [];
        if (!old) opts.requestId = randomUUID();
      }
    }
    box.writing = true;
    box.revision++;
    try {
      let next;
      if (b.op === "save") {
        next = old
          ? await cloud.change(a, cal, old, draft, opts)
          : await cloud.create(a, cal, draft, opts);
      } else if (b.op === "remove") {
        await cloud.remove(a, cal, old, opts);
      } else if (b.op === "done") {
        next = await cloud.done(a, cal, old, b.done, opts);
      } else {
        await cloud.answer(a, cal, old, b.answer, opts);
        next = { ...old, state: "sure", answer: b.answer, etag: undefined };
      }
      need(current(box), "expired");
      row.events = row.events.filter(
        (e) => e.key !== old?.key && e.key !== next?.key,
      );
      if (next) row.events.push(next);
      // The provider has committed. A local disk failure is not a reason
      // to send the same operation a second time.
      try {
        commit(box, box.rows);
      } catch {
        failed(box, Error("quota"));
      }
      const result = {};
      if (next) {
        const { uid, ...entry } = view(cal, next);
        result.id = entry.id;
        if (b.op === "answer") result.answer = b.answer;
        else result.entry = entry;
      }
      if (
        !undoing &&
        !notify &&
        mine &&
        !guests.size &&
        !old?.fixed &&
        !next?.fixed &&
        !draft?.repeat &&
        (!next || next.etag)
      ) {
        const prior = old && readDraft({ ...old, calendar: ref(cal.id) });
        const id = next && ref(cal.id, next.id);
        const inverse =
          b.op === "done"
            ? { op: "done", key: id, done: !!old.done }
            : !old
              ? { op: "remove", id }
              : prior && { op: "save", id, draft: prior };
        if (inverse) {
          const guard = {
            generation: box.generation,
            etag: next?.etag,
            removed: !next && old?.key,
          };
          result.undo = keepUndo(() =>
            run(inverse, { agreed, keepUndo }, guard),
          );
        }
      }
      return result;
    } catch (e) {
      if (e.message === "reauth" || e.message === "connection") failed(box, e);
      throw e;
    } finally {
      box.writing = false;
      void load(box);
    }
  }
  return {
    run,
    calendars,
    entries,
    show,
    tick,
    drop,
    version: () => version,
    // An explicit refresh must also observe changes made during a pending read.
    refresh: () =>
      Promise.all(
        active().map(async (box) => {
          if (box.loading) await box.loading;
          await load(box);
        }),
      ),
  };
}
