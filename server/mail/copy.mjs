// SPDX-License-Identifier: Apache-2.0
// Keeps the mail of each IMAP account on this device. The server stays in charge:
// this only repeats what it says and never marks, moves or deletes a message there.
import { statfs } from "node:fs/promises";
import { dirname } from "node:path";
import { identity } from "./cache.mjs";
import { ANSWERED, STARRED, UNREAD } from "./store.mjs";
export const limits = [500, 1000, 2000, 5000, 10000, 20000];
export const spans = [1, 3, 6, 12, 0];
const every = 120000,
  settle = 600000,
  spare = 500e6;
const account = "\0account";
const plain = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
const number = (id) => /^[1-9]\d{0,9}$/.test(id) && Number(id);
const flagsOf = (m) =>
  (m.unread ? UNREAD : 0) |
  (m.flagged ? STARRED : 0) |
  (m.answered ? ANSWERED : 0);
const headOf = ({ id, unread, flagged, answered, ...head }) => head;
// The one with every message repeats the others, so it goes last.
const order = [
  "inbox",
  "sent",
  "drafts",
  "custom",
  "archive",
  "trash",
  "junk",
  "all",
];
const rank = (f) => {
  const i = order.indexOf(f.role);
  return i < 0 ? order.length : i;
};
// A view of messages that live in other folders. Only its list is kept.
const listOnly = ["flagged"];
// Raised when more folders keep their text, so a finished copy looks again.
const wants = 2;

export function mailCopy({ settings, accounts, socket, enabled, automatic }) {
  const jobs = new Map(),
    stamps = new Map();
  let shut = false,
    space;
  const read = () => {
    const own = settings.feature("copy", "device");
    return {
      on: true,
      limit: 1000,
      months: 0,
      ...own,
      // Before this version three months was what everyone had without choosing.
      ...(own && !own.whole && own.months === 3 ? { months: 0 } : {}),
    };
  };
  const store = () => settings.mail();
  /** Accounts used only for this session never reach the disk. */
  const usable = (id) => {
    const a = accounts.get(id);
    return (
      enabled &&
      !shut &&
      a?.kind === "imap" &&
      (a.remember || !settings.persistent) &&
      read().on
    );
  };
  const job = (id) => {
    if (!jobs.has(id)) jobs.set(id, { change: 0, phase: "waiting" });
    return jobs.get(id);
  };
  const stamp = (id, folder) => {
    const k = id + "\n" + folder;
    stamps.set(k, (stamps.get(k) ?? 0) + 1);
  };
  const about = (id) => store().box(id, account) ?? {};
  const remember = (id, change) =>
    store().saveBox(id, account, { ...about(id), ...change });
  function soon(id, wait = every) {
    if (!automatic || !usable(id)) return;
    const j = job(id);
    const at = Date.now() + wait;
    if (j.running) {
      j.again = Math.min(j.again ?? Infinity, wait);
      return;
    }
    if (j.timer && j.at <= at) return;
    clearTimeout(j.timer);
    j.at = at;
    j.timer = setTimeout(() => {
      j.timer = undefined;
      void run(id);
    }, wait);
    j.timer.unref();
  }
  function start(months) {
    if (!months) return 0;
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() - months);
    d.setUTCHours(0, 0, 0, 0);
    return +d;
  }
  async function room() {
    const { limit } = read();
    if (store().usage().bytes >= limit * 1e6) return "limit";
    if (!settings.persistent) return;
    try {
      const s = await statfs(dirname(store().path));
      if (s.bavail * s.bsize < spare) return "disk";
    } catch {
      /* Not every system reports it. */
    }
  }
  async function run(id) {
    if (!usable(id)) return;
    const j = job(id);
    if (j.running) return;
    j.running = true;
    j.failed = undefined;
    j.again = undefined;
    const a = accounts.get(id);
    const alive = () => accounts.get(id) === a && usable(id);
    const call = (op) => socket(a, null, { ...op, folderOp: true });
    try {
      const first = start(read().months);
      const known = about(id).start;
      const since = known === undefined ? first : Math.min(known, first);
      j.phase = "lists";
      const list = (await call({ kind: "folders" })).filter((f) => !f.closed);
      if (!alive()) return;
      if (since !== known) remember(id, { start: since });
      const paths = list.map((f) => f.path);
      for (const b of store().boxes(id))
        if (b.folder !== account && !paths.includes(b.folder))
          store().dropBox(id, b.folder);
      list.sort((x, y) => rank(x) - rank(y));
      const marks = await call({ kind: "marks", paths });
      for (const f of list) {
        if (!alive()) return;
        const mark = marks[f.path],
          b = store().box(id, f.path);
        if (!mark) continue;
        if (
          b?.mark &&
          b.summaryVersion === 2 &&
          b.start === since &&
          b.wants === wants &&
          JSON.stringify(b.mark) === JSON.stringify(mark) &&
          (mark.modseq || Date.now() - b.at < settle)
        )
          continue;
        try {
          await folder(id, f, mark, since, call, alive, j);
        } catch (e) {
          // One unreadable folder must not stop the rest.
          if (!["changed", "moving"].includes(e.message)) throw e;
          j.again = 3000;
        }
      }
      j.phase = "texts";
      // Take turns, so recent mail of every folder arrives before the oldest.
      let left = list.filter((f) => !listOnly.includes(f.role));
      while (left.length && j.again === undefined) {
        const more = [];
        for (const f of left)
          if (await texts(id, f, call, alive, j)) more.push(f);
        left = more;
      }
      if (alive() && !left.length) j.phase = "ready";
      j.at = Date.now();
    } catch (e) {
      j.failed = e.authenticationFailed ? "auth" : "connection";
      j.phase = "waiting";
    } finally {
      j.running = false;
      if (alive()) soon(id, j.again ?? every);
    }
  }
  async function folder(id, f, mark, since, call, alive, j) {
    const change = j.change;
    let b = store().box(id, f.path);
    const seen = await call({
      kind: "scan",
      folder: f.path,
      since,
      low: b?.epoch === mark.epoch ? b.low : undefined,
    });
    if (!alive()) return;
    if (j.change !== change) throw Error("moving");
    if (b && b.epoch !== seen.epoch) {
      store().dropBox(id, f.path);
      b = undefined;
    }
    const recent = new Set(listOnly.includes(f.role) ? [] : seen.recent);
    // The mark is saved last, so an interrupted pass is finished next time.
    const state = {
      epoch: seen.epoch,
      low: seen.low,
      hasOlder: seen.hasOlder,
      total: seen.total,
      newest: seen.newest,
      start: since,
    };
    const missing = [];
    let touched = !b || b.total !== seen.total;
    const box = store().batch(() => {
      const box = store().saveBox(id, f.path, state);
      const have = store().flags(box);
      // Repair the visible window once when upgrading a pre-fallback copy.
      const repair = new Set(
        b && b.summaryVersion !== 2
          ? store()
              .rows(box, { limit: 100 })
              .filter((r) => !r.date || /[ÃÂ]/.test(r.snippet ?? ""))
              .map((r) => Number(r.id))
          : [],
      );
      for (const m of seen.marks) {
        const old = have.get(m.uid),
          want = recent.has(m.uid) ? 1 : 0;
        have.delete(m.uid);
        if (!old || repair.has(m.uid)) missing.push(m.uid);
        else if (old.flags !== m.flags || (want && !old.want)) {
          store().mark(box, m.uid, m.flags, want || old.want);
          touched = true;
        }
      }
      if (have.size) touched = true;
      store().remove(box, have.keys());
      return box;
    });
    if (touched) stamp(id, f.path);
    missing.sort((x, y) => y - x);
    for (let i = 0; i < missing.length; i += 100) {
      const rows = await call({
        kind: "heads",
        folder: f.path,
        epoch: seen.epoch,
        ids: missing.slice(i, i + 100),
      });
      if (!alive()) return;
      if (j.change !== change) throw Error("moving");
      store().batch(() => {
        for (const r of rows) {
          const uid = Number(r.id);
          store().insert(box, {
            uid,
            flags: flagsOf(r),
            want: recent.has(uid) ? 1 : 0,
            head: headOf(r),
          });
        }
      });
      stamp(id, f.path);
    }
    store().saveBox(id, f.path, {
      ...state,
      mark,
      summaryVersion: 2,
      wants,
      at: Date.now(),
    });
  }
  async function texts(id, f, call, alive, j) {
    const b = store().box(id, f.path);
    if (!b) return;
    for (let i = 0; i < 20; i++) {
      // Something new arrived. It goes before what is left of the old mail.
      if (i && j.again !== undefined) return true;
      if (!alive() || (space = await room())) return;
      let ids = store().pending(b.box, 10);
      if (!ids.length) ids = store().outdated(b.box, 10);
      if (!ids.length || !alive()) return;
      let items;
      try {
        items = await call({
          kind: "texts",
          folder: f.path,
          epoch: b.epoch,
          ids,
        });
      } catch (e) {
        if (e.message !== "changed") throw e;
        j.again = 3000;
        return;
      }
      if (!alive()) return;
      store().batch(() => {
        for (const uid of ids) {
          const item = items.find((x) => x.uid === uid);
          if (!store().has(b.box, uid)) continue;
          if (item?.body)
            store().setBody(b.box, uid, item.body, text(item.body));
          // Too large, or gone: it can still be opened by hand.
          else {
            store().skip(b.box, uid);
            store().settled(b.box, uid);
          }
        }
      });
    }
    return true;
  }
  const text = (body) =>
    plain(
      body.runs
        .map((r) => r.text)
        .join("")
        .replace(/\s+/g, " "),
    ).slice(0, 20000);
  const at = (id, folder, epoch) => {
    if (!usable(id)) return;
    const b = store().box(id, folder);
    return b?.epoch && (!epoch || b.epoch === epoch) ? b : undefined;
  };
  function tester(b, q) {
    const has = (row, keys, value) => {
      const v = plain(value);
      return keys.some((k) => plain(row[k]).includes(v));
    };
    const inText = (row, value) =>
      store().words(b.box, Number(row.id)).includes(plain(value)) ||
      plain(row.snippet).includes(plain(value));
    const day = (s) => Date.parse(s + "T00:00:00Z");
    return (r) =>
      (!q.unread || r.unread) &&
      (!q.star || r.flagged) &&
      (!q.file || r.hasFile) &&
      (!q.since || r.date >= day(q.since)) &&
      (!q.before || r.date < day(q.before)) &&
      (!q.person || has(r, ["from", "to", "sender"], q.person)) &&
      (!q.subject || has(r, ["subject"], q.subject)) &&
      (!q.body || inText(r, q.body)) &&
      (!q.text ||
        has(r, ["from", "to", "sender", "subject"], q.text) ||
        inText(r, q.text));
  }
  /** A list as the server would give it, from what is already here. */
  function page(id, folder = "INBOX", { before, epoch } = {}) {
    const b = at(id, folder, epoch);
    if (!b) return;
    const found = store().rows(b.box, {
      before: before ? Number(before) : undefined,
      limit: 101,
    });
    return listOf(b, found, false);
  }
  /** Reads a little at a time, so a long search never holds back a click. */
  async function find(
    id,
    folder = "INBOX",
    { filters = {}, before, epoch } = {},
  ) {
    if (!Object.keys(filters).length)
      return page(id, folder, { before, epoch });
    const b = at(id, folder, epoch);
    if (!b) return;
    const test = tester(b, filters),
      found = [];
    let next = before ? Number(before) : undefined;
    for (;;) {
      const part = store().rows(b.box, { before: next, limit: 100 });
      for (const row of part) if (test(row)) found.push(row);
      if (part.length < 100 || found.length >= 1000) break;
      next = Number(part.at(-1).id);
      await new Promise((r) => setImmediate(r));
      // The account may have left, or the copy been deleted, meanwhile.
      if (at(id, folder, b.epoch)?.box !== b.box) return;
    }
    return listOf(b, found.slice(0, 1000), true);
  }
  function listOf(b, found, searching) {
    const rows = found.slice(0, 100);
    return {
      epoch: b.epoch,
      total: searching ? found.length : b.total,
      newest: b.newest,
      cursor: rows.at(-1)?.id,
      hasMore: found.length > 100 || (!searching && !!b.hasOlder),
      rows,
      // Whether the server could add something between these rows.
      complete: !!b.mark && !searching && (rows.length === 100 || !b.hasOlder),
    };
  }
  /** Previews are not kept with the recent list. The copy has them. */
  function complete(id, snap) {
    const near = new Map(
      (page(id, "INBOX", { epoch: snap.epoch })?.rows ?? []).map((m) => [
        m.id,
        m,
      ]),
    );
    for (const row of snap.rows) {
      const m = near.get(row.id);
      if (!row.date && m?.date) row.date = m.date;
      if (!row.snippet && m?.snippet) row.snippet = m.snippet;
    }
  }
  function body(id, folder, epoch, message) {
    const b = at(id, folder, epoch);
    return b && number(message) && store().body(b.box, number(message));
  }
  function patch(id, folder, uids, on, off) {
    const b = at(id, folder);
    if (!b) return;
    store().batch(() => store().patch(b.box, uids, on, off));
    stamp(id, folder);
  }
  function remove(id, folder, uids) {
    const b = at(id, folder);
    if (!b) return;
    store().batch(() => {
      store().remove(b.box, uids);
      store().saveBox(id, folder, {
        ...b,
        total: Math.max(0, b.total - uids.length),
      });
    });
    stamp(id, folder);
  }
  /** Every answer of the server passes here, whoever asked. */
  function note(a, op, r) {
    const id = identity(a);
    if (!usable(id)) return;
    try {
      learn(id, op, r);
    } catch {
      // The copy is optional. A failure here must not affect the real mail.
    }
  }
  function learn(id, op, r) {
    const folder = op?.folder ?? "INBOX";
    if (!op) return window(id, r);
    if (op.sent) return soon(id, 1500);
    if (!op.folderOp) {
      if (op.change) {
        job(id).change++;
        const uids = [number(op.message)];
        if (op.change === "move") remove(id, "INBOX", uids);
        else
          patch(
            id,
            "INBOX",
            uids,
            op.change === "star" ? STARRED : 0,
            op.change === "star" ? 0 : UNREAD,
          );
        soon(id, 1500);
      } else if (op.message && !op.part && op.kind !== "forward")
        keep(id, "INBOX", op, r);
      return;
    }
    switch (op.kind) {
      case "folders":
        return void remember(id, { tree: r });
      case "counts":
        return void remember(id, { counts: { ...about(id).counts, ...r } });
      case "body":
        return op.part ? undefined : keep(id, folder, op, r);
      case "view":
        return Object.keys(op.filters ?? {}).length
          ? undefined
          : listed(id, folder, op, r);
      case "seen":
        job(id).change++;
        return patch(id, folder, undefined, 0, UNREAD);
      case "empty": {
        job(id).change++;
        const b = at(id, folder);
        if (b)
          remove(
            id,
            folder,
            [...store().flags(b.box).keys()].filter(
              (u) => u <= Number(op.upto),
            ),
          );
        return;
      }
      case "remove":
        job(id).change++;
        return store().dropBox(id, folder);
      case "rename":
        job(id).change++;
        for (const b of store().boxes(id))
          if (
            b.folder === folder ||
            ["/", "."].some((d) => b.folder.startsWith(folder + d))
          )
            store().renameBox(
              id,
              b.folder,
              op.path + b.folder.slice(folder.length),
            );
        return;
      case "edit":
        job(id).change++;
        edited(id, folder, op, r);
        return soon(id, 2000);
    }
  }
  function edited(id, folder, op, r) {
    const uids = op.ids.map(Number);
    if (op.action === "delete") return remove(id, folder, uids);
    if (!op.target) {
      const bit = ["star", "unstar"].includes(op.action) ? STARRED : UNREAD;
      const on = ["star", "unread"].includes(op.action);
      return patch(id, folder, uids, on ? bit : 0, on ? 0 : bit);
    }
    const from = at(id, folder),
      to = r && at(id, op.target, r.epoch);
    if (from && to && r.from?.length === r.ids.length) {
      store().batch(() => {
        store().move(from.box, r.from.map(Number), to.box, r.ids.map(Number));
        store().saveBox(id, op.target, {
          ...to,
          total: to.total + r.ids.length,
          newest: r.ids.at(-1),
        });
      });
      stamp(id, op.target);
    }
    remove(id, folder, uids);
  }
  function keep(id, folder, op, r) {
    const b = at(id, folder, op.epoch),
      uid = number(op.message);
    if (!b || !uid || !store().has(b.box, uid)) return;
    store().setBody(b.box, uid, r, text(r));
  }
  /** Any page someone opens stays, and older pages extend the list. */
  function listed(id, folder, op, r) {
    let b = store().box(id, folder);
    if (b && b.epoch !== r.epoch) {
      store().dropBox(id, folder);
      b = undefined;
    }
    const low = Number(r.cursor) || 1,
      high = op.before ? Number(op.before) : Infinity;
    if (op.before && (!b || high < b.low)) return;
    const top = b && Math.max(0, ...store().flags(b.box).keys());
    const gap = !op.before && b && r.hasMore && low > top;
    store().batch(() => {
      const box = store().saveBox(id, folder, {
        ...b,
        ...(gap ? { mark: undefined } : {}),
        epoch: r.epoch,
        low: r.hasMore ? Math.min(low, b?.low ?? Infinity) : 1,
        hasOlder: r.hasMore ? (b && b.low < low ? b.hasOlder : true) : false,
        total: r.total,
        newest: r.newest,
      });
      const have = store().flags(box),
        now = new Set(r.rows.map((m) => Number(m.id)));
      store().remove(
        box,
        [...have.keys()].filter((u) => u >= low && u < high && !now.has(u)),
      );
      for (const m of r.rows) {
        const uid = Number(m.id),
          old = have.get(uid);
        if (old) store().mark(box, uid, flagsOf(m), old.want);
        else
          store().insert(box, {
            uid,
            flags: flagsOf(m),
            want: 0,
            head: headOf(m),
          });
      }
    });
  }
  /** The usual inbox check already says what changed at the top. */
  function window(id, r) {
    const b = r?.epoch && at(id, "INBOX", r.epoch);
    if (!b || !r.rows.length) return soon(id, 1500);
    const have = store().flags(b.box),
      now = new Map(r.rows.map((m) => [Number(m.id), m]));
    const low = Math.min(...now.keys());
    let changed = false;
    store().batch(() => {
      for (const [uid, old] of have) {
        if (uid < low) continue;
        const m = now.get(uid);
        if (!m) store().remove(b.box, [uid]);
        else if (old.flags !== flagsOf(m))
          store().mark(b.box, uid, flagsOf(m), old.want);
        else continue;
        changed = true;
      }
    });
    if (changed) stamp(id, "INBOX");
    if ([...now.keys()].some((uid) => !have.has(uid))) soon(id, 1500);
  }
  function state() {
    const value = read(),
      list = {};
    if (!enabled) return { available: false };
    for (const [id, a] of accounts) {
      if (a.kind !== "imap") continue;
      const j = job(id);
      const u = store().usage(id);
      list[id] = {
        phase: !value.on ? "off" : !usable(id) ? "session" : j.phase,
        failed: j.failed,
        messages: u.messages,
        texts: u.texts,
        bytes: u.bytes,
        waiting: value.on ? store().waiting(id) : 0,
      };
    }
    const used = store().usage().bytes;
    return {
      available: automatic,
      ...value,
      used,
      full:
        value.on && used >= value.limit * 1e6
          ? "limit"
          : value.on && space === "disk"
            ? "disk"
            : undefined,
      accounts: list,
    };
  }
  return {
    page,
    find,
    complete,
    body,
    note,
    soon,
    run,
    state,
    stamp: (id, folder) => stamps.get(id + "\n" + folder) ?? 0,
    folders(id) {
      if (!usable(id)) return;
      const { tree, counts } = about(id);
      return tree && { folders: tree, counts: counts ?? {} };
    },
    configure(v) {
      const next = read();
      if (v.on !== undefined) next.on = v.on === true;
      if (v.limit !== undefined) {
        if (!limits.includes(v.limit)) throw Error("invalid");
        next.limit = v.limit;
      }
      if (v.months !== undefined) {
        if (!spans.includes(v.months)) throw Error("invalid");
        next.months = v.months;
      }
      settings.writeFeature("copy", "device", { ...next, whole: true });
      space = undefined;
      for (const id of accounts.keys()) soon(id, 200);
      return state();
    },
    /** Frees the space. The mail itself stays on its server. */
    clear() {
      for (const j of jobs.values()) j.change++;
      store().wipe();
      for (const id of accounts.keys()) soon(id, 1000);
      space = undefined;
      return state();
    },
    drop(id) {
      const j = jobs.get(id);
      clearTimeout(j?.timer);
      if (j) j.change++;
      jobs.delete(id);
      if (enabled) store().drop(id);
    },
    close() {
      shut = true;
      for (const j of jobs.values()) clearTimeout(j.timer);
    },
  };
}
