// SPDX-License-Identifier: Apache-2.0
// The person's calendar, kept on this computer. Invitations and dates found in
// mail are written by others: they never change anything by themselves beyond
// what the person allowed, and nobody is told without an approval.
import { createHash, randomBytes } from "node:crypto";
import { colors } from "../../src/calendar.ts";
import { readDraft } from "../../src/event-draft.ts";
import { findDate } from "../../src/date-hints.ts";
import {
  DAY,
  addDays,
  dayText,
  daysOf,
  endOf,
  here,
  readDay,
  ruleOf,
  startOf,
  timeOn,
  wallOf,
} from "../../src/moments.ts";
import {
  happens,
  overlaps,
  partstat,
  readCalendar,
  writeAnswer,
  writeEvent,
} from "./ics.mjs";
import { safeUrl } from "./links.mjs";
const hex = /^[a-f0-9]{32}$/;
const fresh = () => randomBytes(16).toString("hex");
const need = (ok, why = "invalid") => {
  if (!ok) throw Error(why);
};
const mostBytes = 10 * 1024 * 1024;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const usual = { intake: "known", dates: true, alert: 10 };
/** Two entries of the same invitation, whoever sent it. */
const inviteId = (uid) =>
  createHash("sha256")
    .update("invite\n" + uid)
    .digest("hex")
    .slice(0, 32);
export function calendarService({
  store,
  accounts,
  queue,
  send,
  read,
  known,
  cloud,
}) {
  let saved = store.feature("calendar", "app");
  const s = {
    calendars: [],
    events: [],
    told: {},
    later: [],
    found: [],
    refused: [],
    ...saved,
    settings: { ...usual, ...saved?.settings },
  };
  if (!s.since) s.since = Date.now();
  if (!s.calendars.length)
    s.calendars.push({
      id: "mine",
      name: "",
      color: "blue",
      from: "here",
      shown: true,
      readOnly: false,
    });
  const save = () => {
    const now = Date.now();
    for (const [k, at] of Object.entries(s.told))
      if (at < now - 45 * DAY) delete s.told[k];
    s.found = s.found.filter((f) => f.until > now).slice(0, 60);
    store.writeFeature("calendar", "app", s);
    version++;
  };
  let version = 1;
  const revision = () => version + (cloud?.version?.() ?? 0);
  const undo = new Map();
  const keepUndo = (job) => {
    const ticket = fresh();
    undo.set(ticket, job);
    if (undo.size > 30) undo.delete(undo.keys().next().value);
    return ticket;
  };
  /** Takes back one change, and nothing that arrived after it. */
  const reverting = (before) => {
    const text = (list) => new Map(list.map((e) => [e.id, JSON.stringify(e)]));
    const then = text(before),
      now = text(s.events);
    const touched = new Set(
      [...then.keys(), ...now.keys()].filter((k) => then.get(k) !== now.get(k)),
    );
    return keepUndo(() => {
      s.events = [
        ...s.events.filter((e) => !touched.has(e.id)),
        ...before.filter((e) => touched.has(e.id)),
      ];
    });
  };
  const feeds = new Map();
  const feedOf = (id) => {
    if (!feeds.has(id))
      feeds.set(id, store.feature("calendar-feed", id) ?? { events: [] });
    return feeds.get(id);
  };
  const own = () => [
    ...new Set([...accounts.values()].map((a) => a.address.toLowerCase())),
  ];
  const find = (id) => s.events.find((e) => e.id === id);
  // ---- What is seen
  /** An event of ours in the terms the repetitions are computed with. */
  function engine(e) {
    const t = e.time,
      day = t.allDay;
    const start = day
      ? { day: readDay(t.from) }
      : { ...wallOf(t.start, t.zone), zone: t.zone };
    return {
      start,
      length: day
        ? (readDay(t.to) - readDay(t.from) + 1) * DAY
        : t.end - t.start,
      rule: e.rule ?? (e.repeat ? ruleOf(e.repeat) : undefined),
      more: e.more ?? [],
      except: e.skip ?? [],
    };
  }
  const shape = (e, h) => {
    const { uid, seq, raw, rule, skip, more, others, made, by, told, ...rest } =
      e;
    const repeats = !!(e.repeat || e.rule);
    return {
      ...rest,
      key: repeats ? e.id + "@" + h.key : e.id,
      time: h.time,
      done: repeats ? !!e.finished?.includes(h.key) : !!e.done,
      ...(rule ? { fixed: true } : {}),
    };
  };
  function occurrences(e, from, to) {
    const main = happens(engine(e), from, to, e.others ?? []).map((h) =>
      shape(e, h),
    );
    const moved = (e.others ?? [])
      .filter((o) => !o.cancelled && overlaps(o.time, from, to))
      .map((o) => ({
        ...shape(e, { key: o.again, time: o.time }),
        title: o.title,
        ...(o.place ? { place: o.place } : {}),
      }));
    return [...main, ...moved];
  }
  function fromFeed(c, from, to) {
    const all = feedOf(c.id).events,
      groups = Map.groupBy(all, (e) => e.uid || e.title);
    const out = [];
    for (const group of groups.values()) {
      const others = group.filter((e) => e.again !== undefined);
      for (const e of group) {
        if (e.cancelled) continue;
        const list = happens(e, from, to, e.again === undefined ? others : []);
        for (const h of list)
          out.push({
            id: c.id + ":" + e.key,
            key: c.id + ":" + e.key + "@" + h.key,
            calendar: c.id,
            kind: "event",
            state: "sure",
            title: e.title,
            time: h.time,
            alerts: e.alerts.length
              ? e.alerts
              : s.settings.alert < 0 || e.start.sec === undefined
                ? []
                : [s.settings.alert],
            ...(e.place ? { place: e.place } : {}),
            ...(e.note ? { note: e.note } : {}),
            ...(e.link ? { link: e.link } : {}),
            readOnly: true,
          });
        if (out.length > 4000) return out;
      }
    }
    return out;
  }
  const listed = (c) => {
    const { url, tag, ...rest } = c;
    return rest;
  };
  function entries(from, to, all = false) {
    need(
      Number.isSafeInteger(from) &&
        Number.isSafeInteger(to) &&
        to > from &&
        to - from <= 800 * DAY,
    );
    const shown = new Set(
      calendars()
        .filter((c) => all || c.shown)
        .map((c) => c.id),
    );
    // Prefer the provider copy, retaining the link to the original mail.
    // Match the occurrence too so a recurring invitation keeps all its dates.
    const remote = cloud?.entries?.(from, to, shown) ?? [];
    const byUid = Map.groupBy(
      remote.filter((e) => e.uid),
      (e) => e.uid,
    );
    const local = [];
    for (const e of s.events) {
      if (!shown.has(e.calendar)) continue;
      for (const item of occurrences(e, from, to)) {
        const peer = byUid
          .get(e.uid)
          ?.find(
            (r) =>
              (!e.source?.account || r.account === e.source.account) &&
              (!(e.repeat || e.rule || e.more?.length) ||
                startOf(item.time) === startOf(r.time)),
          );
        if (!peer) local.push(item);
        else if (e.source) peer.source = e.source;
      }
    }
    const list = [
      ...local,
      ...s.calendars
        .filter((c) => c.from === "link" && shown.has(c.id))
        .flatMap((c) => fromFeed(c, from, to)),
      ...remote.map(({ uid, ...entry }) => entry),
    ];
    list.sort(
      (a, b) =>
        startOf(a.time) - startOf(b.time) ||
        Number(b.time.allDay) - Number(a.time.allDay) ||
        a.title.localeCompare(b.title),
    );
    // Two things at the same time. Reminders and refusals take no time.
    let busy = [];
    for (const e of list) {
      if (!takesTime(e)) continue;
      busy = busy.filter((b) => b.time.end > e.time.start);
      for (const b of busy) b.clash = e.clash = true;
      busy.push(e);
    }
    return list;
  }
  const takesTime = (e) =>
    !e.time.allDay &&
    e.kind === "event" &&
    e.state !== "cancelled" &&
    e.answer !== "no" &&
    e.time.end > e.time.start;
  const calendars = () => [
    ...s.calendars.map(listed),
    ...(cloud?.calendars?.() ?? []),
  ];
  /** Hours without anything, inside the working day. */
  function free({
    from,
    to,
    minutes,
    start = 540,
    end = 1080,
    days,
    max = 12,
  }) {
    need(
      Number.isInteger(minutes) &&
        minutes >= 5 &&
        minutes <= 720 &&
        end > start,
    );
    const zone = here(),
      now = Date.now() + 15 * 60000;
    const busy = entries(from, to + DAY, true)
      .filter(takesTime)
      .map((e) => [e.time.start, e.time.end])
      .sort((a, b) => a[0] - b[0]);
    const out = [];
    const last = wallOf(to, zone).day;
    for (let d = wallOf(from, zone).day; d <= last && out.length < max; d++) {
      const weekday = new Date(d * DAY).getUTCDay();
      if (!(days ?? [1, 2, 3, 4, 5]).includes(weekday)) continue;
      const at = (m) =>
        timeOn(
          { allDay: false, start: startOfDay(d, m, zone), end: 0, zone },
          d,
        ).start;
      const close = at(end);
      let t = Math.max(at(start), from);
      if (t < now) t = Math.ceil(now / 1800000) * 1800000;
      let today = 0;
      while (t + minutes * 60000 <= close && today < 4 && out.length < max) {
        const hit = busy.find(([a, b]) => a < t + minutes * 60000 && b > t);
        if (hit) {
          t = Math.ceil(hit[1] / 1800000) * 1800000;
          continue;
        }
        out.push({ start: t, end: t + minutes * 60000 });
        today++;
        t += Math.max(minutes, 90) * 60000;
      }
    }
    return out;
  }
  const startOfDay = (day, minutes, zone) => {
    const t = startOf(
      { allDay: true, from: dayText(day), to: dayText(day) },
      zone,
    );
    const shift = minutes * 60000 + t;
    const w = wallOf(shift, zone);
    // A change of clocks that morning.
    return (
      shift + (day * 86400 + minutes * 60 - (w.day * 86400 + w.sec)) * 1000
    );
  };
  // ---- Changes by the person
  const writable = (id) => {
    const c = s.calendars.find((x) => x.id === id);
    need(c && !c.readOnly, "scope");
    return c;
  };
  const smtpFor = (address) =>
    [...accounts].find(
      ([, a]) => a.kind === "smtp" && same(a.address, address),
    );
  function timeText(t, es) {
    const o = { weekday: "short", day: "numeric", month: "short" };
    if (t.allDay)
      return new Date(readDay(t.from) * DAY).toLocaleDateString(
        es ? "es" : "en",
        { ...o, timeZone: "UTC" },
      );
    return new Date(t.start).toLocaleString(es ? "es" : "en", {
      ...o,
      hour: "2-digit",
      minute: "2-digit",
      timeZone: t.zone,
      timeZoneName: "short",
    });
  }
  /** Tells other people. Only after the person approved exactly who. */
  function mailTo(e, method, people, es) {
    const from = smtpFor(e.organizer.address);
    need(from, "sender");
    const t = (en, other) => (es ? other : en);
    const what = {
      REQUEST: e.seq
        ? t("Updated invitation", "Invitación actualizada")
        : t("Invitation", "Invitación"),
      CANCEL: t("Cancelled", "Cancelada"),
    }[method];
    const key = fresh();
    queue().run({
      id: from[0],
      op: "send",
      composeId: key,
      delay: 10,
      at: 0,
      form: {
        id: from[0],
        composeId: key,
        to: people.map((p) => p.address).join(", "),
        cc: "",
        bcc: "",
        subject: (what + ": " + e.title + " · " + timeText(e.time, es)).slice(
          0,
          290,
        ),
        text: [
          e.title,
          timeText(e.time, es),
          e.place && t("Place: ", "Lugar: ") + e.place,
          e.link && t("Call: ", "Videollamada: ") + e.link,
          e.note,
        ]
          .filter(Boolean)
          .join("\n")
          .replace(/\{\{/g, "{ {")
          .slice(0, 9000),
        calendar: { method, text: writeEvent(e, { method }) },
      },
    });
    return key;
  }
  const listOf = (people = []) =>
    people.map((p) => p.address.toLowerCase()).sort();
  const agreed = (b, people) =>
    need(
      b.confirm === true &&
        JSON.stringify((b.people ?? []).map((x) => x.toLowerCase()).sort()) ===
          JSON.stringify(listOf(people)),
      "approval",
    );
  const split = (key) => {
    const [id, at] = String(key).split("@");
    return { id, at: at === undefined ? undefined : Number(at) };
  };
  function put(b, by = "you") {
    const d = readDraft(b.draft);
    need(d);
    writable(d.calendar);
    const old = b.id ? find(b.id) : undefined;
    need(!b.id || old, "gone");
    need(!old?.rule || b.scope !== "all", "scope");
    need(s.events.length < 8000, "quota");
    const before = structuredClone(s.events);
    const people = d.people?.filter((p) => !own().includes(p.address)) ?? [];
    let e;
    if (old && (old.repeat || old.rule) && b.scope === "one") {
      // Only this time: it leaves the series and becomes an event of its own.
      const { at } = split(b.key);
      need(Number.isSafeInteger(at));
      old.skip = [...(old.skip ?? []), at];
      e = { ...d, id: fresh(), made: Date.now(), by, state: "sure" };
      delete e.repeat;
    } else if (old) {
      const moved = JSON.stringify(old.time) !== JSON.stringify(d.time);
      const time =
        moved && old.repeat && b.key && split(b.key).at !== undefined
          ? shifted(old, d.time, split(b.key).at)
          : d.time;
      e = {
        ...old,
        ...d,
        time,
        ...(JSON.stringify(old.repeat) !== JSON.stringify(d.repeat) ||
        JSON.stringify(old.time) !== JSON.stringify(time)
          ? { skip: [], finished: [] }
          : {}),
        seq: (old.seq ?? 0) + 1,
      };
      for (const k of ["repeat", "place", "note", "link", "people"])
        if (!d[k]) delete e[k];
    } else e = { ...d, id: fresh(), made: Date.now(), by, state: "sure" };
    e.uid ??= e.id + "@iclare-mail";
    e.seq ??= 0;
    // An invitation of someone else is theirs: only my copy changes.
    const mine = !e.organizer || own().includes(e.organizer.address);
    const gone =
      old && mine && old.sent
        ? (old.people ?? []).filter(
            (p) => !people.some((x) => x.address === p.address),
          )
        : [];
    let mail;
    if (b.notify) {
      need(mine && people.length, "people");
      agreed(b, people);
      const from = b.from ?? old?.organizer?.address;
      need(typeof from === "string" && smtpFor(from), "sender");
      e.organizer = { address: from.toLowerCase() };
      e.people = people.map((p) => ({
        ...p,
        answer:
          old?.people?.find((x) => x.address === p.address)?.answer ??
          "waiting",
      }));
      mail = mailTo(e, "REQUEST", people, b.es !== false);
      e.sent = true;
      if (gone.length)
        mailTo({ ...e, people: gone }, "CANCEL", gone, b.es !== false);
    }
    s.events = [...s.events.filter((x) => x.id !== e.id), e];
    need(JSON.stringify(s.events).length < 20_000_000, "quota");
    save();
    return {
      id: e.id,
      entry: occurrences(e, startOf(e.time) - DAY, endOf(e.time) + DAY)[0],
      // What others already received cannot be taken back from here.
      ...(mail ? { mail } : { undo: reverting(before) }),
    };
  }
  /** Moving one time of a series moves all of them by the same. */
  function shifted(old, next, at) {
    const first = old.time;
    if (first.allDay !== next.allDay) return next;
    if (next.allDay) {
      const move = readDay(next.from) - at,
        from = addDays(first.from, move);
      return {
        allDay: true,
        from,
        to: addDays(from, readDay(next.to) - readDay(next.from)),
      };
    }
    const a = wallOf(at, first.zone),
      n = wallOf(next.start, next.zone),
      o = wallOf(first.start, first.zone);
    const day = o.day + (n.day - a.day);
    return timeOn(next, day);
  }
  function remove(b) {
    const e = find(b.id);
    need(e, "gone");
    const before = structuredClone(s.events);
    const mine = e.organizer && own().includes(e.organizer.address) && e.sent;
    if (b.scope === "one" && (e.repeat || e.rule)) {
      const { at } = split(b.key);
      need(Number.isSafeInteger(at));
      if (e.others?.some((o) => o.again === at))
        e.others = e.others.map((o) =>
          o.again === at ? { ...o, cancelled: true } : o,
        );
      else e.skip = [...(e.skip ?? []), at];
      if (b.notify) {
        need(mine, "people");
        agreed(b, e.people);
        e.seq = (e.seq ?? 0) + 1;
        mailTo(e, "REQUEST", e.people, b.es !== false);
      }
    } else {
      if (b.notify) {
        need(mine, "people");
        agreed(b, e.people);
        mailTo(
          { ...e, seq: (e.seq ?? 0) + 1 },
          "CANCEL",
          e.people,
          b.es !== false,
        );
      }
      s.events = s.events.filter((x) => x !== e);
      // The same invitation does not come back by itself.
      if (e.raw) s.refused = [e.uid, ...s.refused].slice(0, 300);
    }
    save();
    return b.notify ? {} : { undo: reverting(before) };
  }
  function finish(b) {
    const { id, at } = split(b.key);
    const e = find(id);
    need(e && typeof b.done === "boolean", "gone");
    if (at === undefined) e.done = b.done;
    else
      e.finished = [
        ...(e.finished ?? []).filter((x) => x !== at),
        ...(b.done ? [at] : []),
      ].slice(-1000);
    s.later = s.later.filter((l) => l.key !== b.key);
    save();
    return {};
  }
  // ---- Invitations
  /** One message with its invitation, read from the mail server. */
  async function invitation(b) {
    const a = accounts.get(b.account);
    need(a && a.kind !== "smtp", "scope");
    const { file, from, name } = await read(b.account, a, b);
    const c = readCalendar(file, here());
    need(c.events.length, "empty");
    const main = c.events.find((e) => e.again === undefined) ?? c.events[0];
    return {
      c,
      main,
      others: c.events.filter(
        (e) => e !== main && e.uid === main.uid && e.again !== undefined,
      ),
      from,
      name,
      a,
    };
  }
  const meIn = (e, a) =>
    e.people.find((p) => same(p.address, a.address)) ??
    e.people.find((p) => own().includes(p.address));
  const timed = (e) => {
    const [h] = happens(
      { ...e, rule: undefined, more: [], except: [] },
      -1e15,
      1e15,
    );
    return h.time;
  };
  function card({ c, main, from, a }) {
    const id = inviteId(main.uid),
      old = find(id);
    const me = meIn(main, a);
    const past = main.rule
      ? happens(engineOf(main), Date.now(), Date.now() + 400 * DAY).length === 0
      : endOf(timed(main)) < Date.now();
    return {
      method: c.method || "PUBLISH",
      count: c.events.length,
      title: main.title,
      time: timed(main),
      repeats: !!main.rule || main.rule === null,
      ...(main.place ? { place: main.place } : {}),
      ...(main.link ? { link: main.link } : {}),
      ...(main.note ? { note: main.note.slice(0, 1200) } : {}),
      organizer: main.organizer,
      people: main.people.slice(0, 60),
      me: me?.address,
      past,
      cancelled: c.method === "CANCEL" || main.cancelled,
      /** The one who writes is not the one who organizes. */
      strange: !!(
        main.organizer &&
        from &&
        !same(main.organizer.address, from)
      ),
      canAnswer: !!(
        c.method === "REQUEST" &&
        main.organizer &&
        me &&
        smtpFor(me.address)
      ),
      saved: old
        ? { id: old.id, answer: old.answer, state: old.state }
        : undefined,
      clash: past
        ? []
        : entries(
            startOf(timed(main)),
            Math.max(startOf(timed(main)) + 1, endOf(timed(main))),
            true,
          )
            .filter((e) => takesTime(e) && e.id !== id)
            .slice(0, 3)
            .map((e) => ({ title: e.title, time: e.time })),
    };
  }
  const engineOf = (e) => ({
    start: e.start,
    length: e.length,
    rule: e.rule ?? undefined,
    more: e.more,
    except: e.except,
  });
  /** Keeps an invitation as an event of mine. */
  function adopt({ c, main, others, a }, source, extra = {}) {
    const id = inviteId(main.uid),
      old = find(id),
      me = meIn(main, a);
    const time = timed(main);
    const changed = old && JSON.stringify(old.time) !== JSON.stringify(time);
    const e = {
      id,
      uid: main.uid,
      seq: main.seq,
      calendar: old?.calendar ?? "mine",
      kind: "event",
      title: main.title || source?.subject || "",
      time,
      alerts:
        old?.alerts ??
        (main.start.sec === undefined || s.settings.alert < 0
          ? []
          : [s.settings.alert]),
      ...(main.place ? { place: main.place } : {}),
      ...(main.note ? { note: main.note } : {}),
      ...(main.link ? { link: main.link } : {}),
      ...(main.rule ? { rule: main.rule } : {}),
      ...(main.more.length ? { more: main.more } : {}),
      skip: main.except,
      others: [
        ...(old?.others ?? []).filter(
          (o) => !others.some((x) => x.again === o.again),
        ),
        ...others.map((o) => ({
          again: o.again,
          time: timed(o),
          title: o.title,
          ...(o.place ? { place: o.place } : {}),
          ...(o.cancelled ? { cancelled: true } : {}),
        })),
      ],
      organizer: main.organizer,
      people: main.people.slice(0, 100),
      me: me?.address,
      raw: main.raw,
      made: old?.made ?? Date.now(),
      by: old?.by ?? "mail",
      ...(source ? { source } : old?.source ? { source: old.source } : {}),
      // Another time needs another answer.
      answer: changed ? "waiting" : (old?.answer ?? "waiting"),
      state: "sure",
      ...extra,
    };
    if (e.answer === "waiting" && main.organizer) e.state = "waiting";
    s.events = [...s.events.filter((x) => x.id !== id), e];
    return e;
  }
  const sourceOf = (b) => ({
    account: b.account,
    folder: b.folder,
    epoch: b.epoch,
    message: b.message,
    subject: String(b.subject ?? "").slice(0, 300),
    sender: String(b.sender ?? "").slice(0, 254),
  });
  async function answer(b) {
    need(["yes", "no", "maybe"].includes(b.answer));
    let e, main;
    if (b.id) {
      e = find(b.id);
      need(e?.raw && e.organizer, "gone");
      main = e;
    } else {
      const found = await invitation(b);
      need(!["CANCEL", "REPLY"].includes(found.c.method), "cancelled");
      main = found.main;
      const old = find(inviteId(main.uid));
      need(!old || (old.seq ?? 0) <= main.seq, "stale");
      e = adopt(found, sourceOf(b));
    }
    const before = e.answer;
    e.answer = b.answer;
    e.state = "sure";
    let mail;
    if (b.notify) {
      need(b.confirm === true, "approval");
      need(same(b.to ?? "", e.organizer.address), "approval");
      const from = e.me && smtpFor(e.me);
      need(from, "sender");
      const es = b.es !== false;
      const said = {
        yes: es ? "Aceptada" : "Accepted",
        no: es ? "Rechazada" : "Declined",
        maybe: es ? "Provisional" : "Tentative",
      }[b.answer];
      mail = fresh();
      try {
        queue().run({
          id: from[0],
          op: "send",
          composeId: mail,
          delay: 10,
          at: 0,
          form: {
            id: from[0],
            composeId: mail,
            to: e.organizer.address,
            cc: "",
            bcc: "",
            subject: (said + ": " + e.title).slice(0, 290),
            text:
              said +
              ": " +
              e.title.replace(/\{\{/g, "{ {") +
              "\n" +
              timeText(e.time, es),
            calendar: {
              method: "REPLY",
              text: writeAnswer(
                { ...e, uid: e.uid, raw: e.raw },
                { address: e.me },
                b.answer,
              ),
            },
          },
        });
      } catch (error) {
        e.answer = before;
        if (before === "waiting") e.state = "waiting";
        throw error;
      }
    }
    // A refusal stays out of the way, unless the person wants to see it.
    save();
    return { id: e.id, answer: e.answer, ...(mail ? { mail } : {}) };
  }
  /** Keeps it here without telling anyone. */
  async function keep(b) {
    const found = await invitation(b);
    const before = structuredClone(s.events);
    if (
      !found.main.organizer ||
      found.c.events.length > 1 + found.others.length
    ) {
      // A file with several events.
      const seen = Map.groupBy(found.c.events, (e) => e.uid || fresh());
      need(seen.size <= 300, "size");
      for (const [uid, group] of seen) {
        const main = group.find((e) => e.again === undefined) ?? group[0];
        adopt(
          {
            ...found,
            main: { ...main, uid, organizer: undefined, people: [] },
            others: group.filter((e) => e !== main && e.again !== undefined),
          },
          sourceOf(b),
          { answer: undefined, state: "sure" },
        );
      }
    } else adopt(found, sourceOf(b));
    save();
    return { undo: reverting(before) };
  }
  /** An invitation that has just arrived, or a change to one already here. */
  async function arrive(id, a, row, epoch) {
    const b = {
      account: id,
      folder: "INBOX",
      epoch,
      message: row.id,
      part: row.invite,
      subject: row.subject,
      sender: row.sender,
    };
    const found = await invitation(b);
    const { c, main, from } = found;
    const old = find(inviteId(main.uid));
    if (c.method === "REPLY") {
      // Someone answers an invitation of mine.
      const mine = s.events.find((e) => e.uid === main.uid && e.sent);
      const who = main.people.find((p) => from && same(p.address, from));
      const guest = mine?.people?.find((p) => p.address === who?.address);
      if (!guest || who.answer === "waiting") return;
      guest.answer = who.answer;
      save();
      return;
    }
    // Only the organizer can change or cancel it.
    const theirs = main.organizer && from && same(main.organizer.address, from);
    if (c.method === "CANCEL") {
      if (!old || !theirs || !same(old.organizer?.address ?? "", from)) return;
      if ((old.seq ?? 0) > main.seq) return;
      if (main.again !== undefined)
        old.others = [
          ...(old.others ?? []).filter((o) => o.again !== main.again),
          {
            again: main.again,
            time: timed(main),
            title: old.title,
            cancelled: true,
          },
        ];
      else old.state = "cancelled";
      save();
      return;
    }
    if (c.method !== "REQUEST" || !theirs) return;
    if (old) {
      if (!same(old.organizer?.address ?? "", from)) return;
      if (main.seq < (old.seq ?? 0)) return;
      if (main.again !== undefined) {
        old.others = [
          ...(old.others ?? []).filter((o) => o.again !== main.again),
          { again: main.again, time: timed(main), title: main.title },
        ];
      } else adopt(found, sourceOf(b));
      save();
      return;
    }
    if (
      s.settings.intake === "off" ||
      s.refused.includes(main.uid) ||
      main.again !== undefined ||
      !a.remember ||
      !meIn(main, a) ||
      (!main.rule && endOf(timed(main)) < Date.now())
    )
      return;
    if (s.settings.intake === "known" && !(await known(id, from))) return;
    adopt(found, sourceOf(b));
    save();
  }
  /** New mail: invitations, and dates people wrote about. */
  async function receive(id, a, previous, snap) {
    if (!previous || previous.epoch !== snap.epoch) return;
    const top = Math.max(0, ...previous.rows.map((r) => Number(r.id) || 0));
    const news = snap.rows
      .filter((r) => Number(r.id) > top)
      .sort((x, y) => Number(x.id) - Number(y.id))
      .slice(-25);
    for (const row of news) {
      if (accounts.get(id) !== a) return;
      try {
        if (row.invite) await arrive(id, a, row, snap.epoch);
        else if (s.settings.dates && a.remember && !row.robot)
          await spot(id, a, row, snap.epoch);
      } catch {
        // An unreadable invitation is still an email: the person can open it.
      }
    }
  }
  let reading = 0;
  async function spot(id, a, row, epoch) {
    if (reading >= 2 || !(await known(id, row.sender))) return;
    reading++;
    try {
      const { text } = await read(id, a, {
        folder: "INBOX",
        epoch,
        message: row.id,
        text: true,
      });
      const hint = findDate(row.subject, text, {
        now: row.date ?? Date.now(),
      });
      if (
        !hint ||
        startOf(hint.time) < Date.now() ||
        dismissed(id, epoch, row.id)
      )
        return;
      s.found = [
        {
          id: fresh(),
          ...hint,
          source: sourceOf({
            account: id,
            folder: "INBOX",
            epoch,
            message: row.id,
            subject: row.subject,
            sender: row.sender,
          }),
          until: Math.min(Date.now() + 14 * DAY, endOf(hint.time)),
        },
        ...s.found,
      ];
      save();
    } finally {
      reading--;
    }
  }
  const mark = (id, epoch, message) => [id, epoch, message].join("|");
  const dismissed = (id, epoch, message) =>
    !!s.told["no:" + mark(id, epoch, message)];
  // ---- Calendars by link
  /** A public page, never this computer nor its network. */
  function outside(value) {
    let u;
    try {
      u = safeUrl(value, false);
    } catch {
      throw Error("address");
    }
    const h = u.hostname;
    need(
      h.includes(".") &&
        !h.startsWith("[") &&
        !/^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(
          h,
        ) &&
        !/\.(?:localhost|local|internal|lan|home\.arpa)$/.test(h),
      "address",
    );
    return u;
  }
  async function download(url, tag) {
    let u = outside(url.replace(/^webcals?:\/\//i, "https://"));
    const signal = AbortSignal.timeout(25000);
    for (let n = 0; n < 4; n++) {
      const r = await send(u.href, {
        redirect: "manual",
        credentials: "omit",
        signal,
        headers: {
          accept: "text/calendar, text/plain;q=0.5",
          ...(tag ? { "if-none-match": tag } : {}),
        },
      });
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        await r.body?.cancel().catch(() => {});
        u = outside(new URL(r.headers.get("location") ?? "", u).href);
        continue;
      }
      if (r.status === 304) return { same: true };
      need(
        r.ok,
        [401, 403, 404, 410].includes(r.status) ? "denied" : "unreachable",
      );
      const chunks = [];
      let size = 0;
      for await (const part of r.body ?? []) {
        size += part.length;
        need(size <= mostBytes, "size");
        chunks.push(part);
      }
      return {
        text: Buffer.concat(chunks).toString("utf8"),
        tag: r.headers.get("etag")?.slice(0, 200) || undefined,
      };
    }
    throw Error("unreachable");
  }
  function digestFeed(text) {
    const c = readCalendar(text, here());
    const old = Date.now() - 400 * DAY;
    const events = c.events
      .filter(
        (e) =>
          e.rule ||
          e.more.length ||
          e.again !== undefined ||
          endOf(timed(e)) > old,
      )
      .slice(-8000)
      .map(({ raw, people, organizer, againRaw, stamp, seq, ...e }, i) => ({
        ...e,
        key: createHash("sha256")
          .update([e.uid, e.again ?? "", i].join("\n"))
          .digest("hex")
          .slice(0, 16),
        note: e.note.slice(0, 1500),
      }));
    return { name: c.name, events };
  }
  const refreshing = new Map();
  function refresh(c) {
    if (!refreshing.has(c.id))
      refreshing.set(
        c.id,
        (async () => {
          try {
            const r = await download(c.url, c.tag);
            if (!r.same) {
              const { events } = digestFeed(r.text);
              if (!s.calendars.includes(c)) return;
              feeds.set(c.id, { events });
              store.writeFeature("calendar-feed", c.id, { events });
              c.tag = r.tag;
            }
            delete c.error;
            c.at = Date.now();
          } catch (e) {
            c.error = ["denied", "size", "invalid"].includes(e.message)
              ? e.message
              : "unreachable";
            c.tried = Date.now();
          } finally {
            refreshing.delete(c.id);
            if (s.calendars.includes(c)) save();
          }
        })(),
      );
    return refreshing.get(c.id);
  }
  async function subscribe(b) {
    need(
      typeof b.url === "string" &&
        b.url.length <= 2000 &&
        s.calendars.length < 20,
    );
    const url = b.url.trim();
    need(!s.calendars.some((c) => c.url === url), "repeated");
    const r = await download(url).catch((e) => {
      throw Error(
        ["denied", "size", "address"].includes(e.message)
          ? e.message
          : "unreachable",
      );
    });
    let got;
    try {
      got = digestFeed(r.text);
    } catch {
      throw Error("format");
    }
    const id = fresh();
    const c = {
      id,
      name: String(
        b.name?.trim() ||
          got.name ||
          new URL(url.replace(/^webcals?:/i, "https:")).hostname,
      )
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
        .slice(0, 60),
      color: colors.includes(b.color)
        ? b.color
        : (colors.find((x) => !s.calendars.some((k) => k.color === x)) ??
          "gray"),
      from: "link",
      shown: true,
      readOnly: true,
      at: Date.now(),
      url,
      tag: r.tag,
    };
    s.calendars.push(c);
    feeds.set(id, { events: got.events });
    store.writeFeature("calendar-feed", id, { events: got.events });
    save();
    return { id, count: got.events.length };
  }
  function calendar(b) {
    if (b.op === "add") {
      need(
        typeof b.name === "string" && b.name.trim() && s.calendars.length < 20,
      );
      s.calendars.push({
        id: fresh(),
        name: b.name.trim().slice(0, 60),
        color: colors.includes(b.color) ? b.color : "green",
        from: "here",
        shown: true,
        readOnly: false,
      });
      save();
      return {};
    }
    if (cloud?.show && b.calendar?.startsWith?.("cloud:")) {
      cloud.show(b);
      version++;
      return {};
    }
    const c = s.calendars.find((x) => x.id === b.calendar);
    need(c, "gone");
    if (b.op === "forget") {
      need(c.id !== "mine" && b.confirm === true);
      s.calendars = s.calendars.filter((x) => x !== c);
      s.events = s.events.filter((e) => e.calendar !== c.id);
      feeds.delete(c.id);
      store.dropFeature("calendar-feed", c.id);
    } else {
      if (typeof b.shown === "boolean") c.shown = b.shown;
      if (colors.includes(b.color)) c.color = b.color;
      if (typeof b.name === "string" && b.name.trim())
        c.name = b.name.trim().slice(0, 60);
    }
    save();
    return {};
  }
  // ---- Alerts
  /** All-day events are told at nine. */
  const moment = (t) => (t.allDay ? startOf(t) + 9 * 3600000 : t.start);
  function alerts(now = Date.now()) {
    const list = [];
    const soon = entries(now - 7 * DAY, now + 29 * DAY, true);
    const by = new Map(soon.map((e) => [e.key, e]));
    for (const e of soon) {
      if (e.done || e.state === "cancelled" || e.answer === "no") continue;
      const start = moment(e.time);
      const due = e.alerts
        .map((m) => ({ id: e.key + "#" + m, at: start - m * 60000 }))
        .filter(
          (x) =>
            x.at <= now &&
            !s.told[x.id] &&
            // Nothing from before the calendar existed, nor older than itself.
            (x.at >= s.since || start > now),
        )
        .sort((x, y) => y.at - x.at);
      if (!due.length) continue;
      // What already finished is only worth telling if it was to be done.
      if (
        endOf(e.time) < now &&
        e.kind === "event" &&
        now - endOf(e.time) > 3600000
      )
        continue;
      list.push({
        id: due[0].id,
        also: due.slice(1).map((x) => x.id),
        at: due[0].at,
        late: start < now,
        entry: e,
      });
    }
    for (const l of s.later)
      if (l.at <= now && by.has(l.key) && !by.get(l.key).done)
        list.push({
          id: "later:" + l.key,
          also: [],
          at: l.at,
          late: moment(by.get(l.key).time) < now,
          entry: by.get(l.key),
        });
    return list.sort((a, b) => a.at - b.at).slice(0, 30);
  }
  function told(b) {
    need(
      Array.isArray(b.ids) &&
        b.ids.length <= 60 &&
        b.ids.every((x) => typeof x === "string" && x.length < 200),
    );
    for (const id of b.ids) {
      if (id.startsWith("later:"))
        s.later = s.later.filter((l) => l.key !== id.slice(6));
      else s.told[id] = Date.now();
    }
    if (b.key !== undefined) {
      need(
        typeof b.key === "string" &&
          b.key.length < 120 &&
          Number.isSafeInteger(b.again) &&
          b.again > Date.now() &&
          b.again < Date.now() + 60 * DAY,
      );
      s.later = [
        { key: b.key, at: b.again },
        ...s.later.filter((l) => l.key !== b.key),
      ].slice(0, 100);
    }
    save();
    return {};
  }
  let lastRound = 0;
  /** Linked calendars are read again every quarter of an hour. */
  function tick(now = Date.now()) {
    cloud?.tick?.(now);
    if (now - lastRound < 60000) return;
    lastRound = now;
    for (const c of s.calendars)
      if (c.url && now - Math.max(c.at ?? 0, c.tried ?? 0) > 15 * 60000)
        void refresh(c);
  }
  async function run(b, by) {
    if (
      ["save", "remove", "answer", "done"].includes(b.op) &&
      [b.id, b.key, b.draft?.calendar].some(
        (x) => typeof x === "string" && x.startsWith("cloud:"),
      )
    ) {
      need(cloud?.run && (!by || by === "you"), "scope");
      const result = await cloud.run(b, { agreed, keepUndo });
      if (b.op === "done" && s.later.some((l) => l.key === b.key)) {
        s.later = s.later.filter((l) => l.key !== b.key);
        save();
      }
      return result;
    }
    switch (b.op) {
      case "list":
        cloud?.tick?.();
        return {
          version: revision(),
          calendars: calendars(),
          entries: entries(b.from, b.to),
          found: s.found.filter((f) => f.until > Date.now()),
          settings: s.settings,
          senders: [
            ...new Set(
              [...accounts.values()]
                .filter((a) => a.kind === "smtp")
                .map((a) => a.address),
            ),
          ],
        };
      case "free":
        return { free: free(b) };
      case "save":
        return put(b, by);
      case "remove":
        return remove(b);
      case "done":
        return finish(b);
      case "undo": {
        const job = undo.get(b.ticket);
        need(job, "gone");
        undo.delete(b.ticket);
        await job();
        save();
        return {};
      }
      case "invitation":
        return card(await invitation(b));
      case "keep":
        return keep(b);
      case "answer":
        return answer(b);
      case "subscribe":
        return subscribe(b);
      case "refresh":
        await Promise.all([
          ...s.calendars.filter((c) => c.url).map(refresh),
          cloud?.refresh?.(),
        ]);
        return { calendars: calendars() };
      case "add":
      case "forget":
      case "calendar":
        return calendar(b);
      case "alerts":
        return { version: revision(), alerts: alerts() };
      case "told":
        return told(b);
      case "dismiss": {
        const f = s.found.find((x) => x.id === b.found);
        const src = f?.source ?? b.source;
        need(
          src && typeof src.message === "string" && src.message.length < 700,
        );
        s.told["no:" + mark(src.account, src.epoch, src.message)] = Date.now();
        s.found = s.found.filter(
          (x) =>
            x !== f &&
            !(
              x.source.account === src.account &&
              x.source.epoch === src.epoch &&
              x.source.message === src.message
            ),
        );
        save();
        return {};
      }
      case "settings": {
        if (["known", "ask", "off"].includes(b.intake))
          s.settings.intake = b.intake;
        if (typeof b.dates === "boolean") s.settings.dates = b.dates;
        if (Number.isInteger(b.alert) && b.alert >= -1 && b.alert <= 1440)
          s.settings.alert = b.alert;
        if (!s.settings.dates) s.found = [];
        save();
        return { settings: s.settings };
      }
      default:
        throw Error("invalid");
    }
  }
  return {
    run,
    receive,
    tick,
    entries,
    free,
    find,
    alerts,
    version: revision,
    /** An account leaves: its mail cannot be opened from here any more. */
    drop(id) {
      cloud?.drop?.(id);
      let any = false;
      for (const e of s.events)
        if (e.source?.account === id) {
          delete e.source;
          any = true;
        }
      const left = s.found.filter((f) => f.source.account !== id);
      if (any || left.length !== s.found.length) {
        s.found = left;
        save();
      }
    },
  };
}
