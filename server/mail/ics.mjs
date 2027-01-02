// SPDX-License-Identifier: Apache-2.0
// Calendars and invitations in the iCalendar format. What arrives was written
// by someone else: it is read with limits and never followed.
import {
  DAY,
  dayNumber,
  dayText,
  knownZone,
  momentOf,
  readDay,
  repeated,
  wallOf,
} from "../../src/moments.ts";
import { windowsZones } from "./zones.mjs";
const two = (n) => String(n).padStart(2, "0");
const clean = (s, max, lines = false) =>
  String(s ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(
      lines
        ? /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g
        : /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g,
      " ",
    )
    .trim()
    .slice(0, max);
const unescape = (s) =>
  s.replace(/\\([nN\\;,])/g, (_, c) => (/n/i.test(c) ? "\n" : c));
/** One line: NAME;PARAM=value;PARAM="a:b":value */
function property(line) {
  let quoted = false,
    at = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ":" && !quoted) {
      at = i;
      break;
    }
  }
  if (at < 1) return;
  const [name, ...rest] = line.slice(0, at).match(/(?:[^;"]|"[^"]*")+/g) ?? [
    "",
  ];
  const params = {};
  for (const p of rest) {
    const i = p.indexOf("=");
    if (i > 0)
      params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/"/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(at + 1) };
}
/** The calendar as nested parts. Anything beyond the limits is refused. */
export function parts(text) {
  if (typeof text !== "string" || text.length > 12_000_000) throw Error("size");
  const lines = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
  const root = { name: "", props: [], kids: [] },
    stack = [root];
  let total = 0;
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const p = property(raw.slice(0, 200000));
    if (!p) continue;
    if (p.name === "BEGIN") {
      if (stack.length > 6 || ++total > 40000) throw Error("size");
      const kid = { name: p.value.trim().toUpperCase(), props: [], kids: [] };
      stack.at(-1).kids.push(kid);
      stack.push(kid);
    } else if (p.name === "END") {
      if (stack.length > 1) stack.pop();
    } else if (stack.at(-1).props.length < 3000) stack.at(-1).props.push(p);
  }
  const cal = root.kids.find((k) => k.name === "VCALENDAR");
  if (!cal) throw Error("invalid");
  return cal;
}
const one = (c, name) => c.props.find((p) => p.name === name);
const many = (c, name) => c.props.filter((p) => p.name === name);
const word = (c, name, max, lines) =>
  clean(unescape(one(c, name)?.value ?? ""), max, lines);
/** Minutes of +0530. */
function offset(s) {
  const m = /^([+-])(\d\d)(\d\d)/.exec(s ?? "");
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) : undefined;
}
/** The zone by its name, by the one Windows uses, or by its usual offset. */
function zones(cal, fallback) {
  const own = new Map();
  for (const z of cal.kids.filter((k) => k.name === "VTIMEZONE")) {
    const id = one(z, "TZID")?.value?.trim();
    const winter = z.kids.find((k) => k.name === "STANDARD") ?? z.kids[0];
    const min = winter && offset(one(winter, "TZOFFSETTO")?.value);
    const named = word(z, "X-LIC-LOCATION", 80);
    if (id)
      own.set(
        id,
        knownZone(named)
          ? named
          : min !== undefined && min % 60 === 0 && Math.abs(min) <= 720
            ? "Etc/GMT" + (min > 0 ? "-" : "+") + Math.abs(min / 60)
            : undefined,
      );
  }
  const usual = word(cal, "X-WR-TIMEZONE", 80);
  const base = knownZone(usual) ? usual : fallback;
  return (id) => {
    if (!id) return base;
    const bare = id.trim().replace(/^"|"$/g, "");
    if (knownZone(bare)) return bare;
    if (windowsZones[bare]) return windowsZones[bare];
    // Some programs put a path before the name.
    const tail = /([A-Za-z_]+\/[A-Za-z_+\-0-9]+(?:\/[A-Za-z_]+)?)$/.exec(bare);
    if (tail && knownZone(tail[1])) return tail[1];
    return own.get(bare) ?? base;
  };
}
/** { day, sec?, zone? }: a day, or a day with its hour and zone. */
function when(p, zoneOf, value = p.value) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(
    value.trim(),
  );
  if (!m) throw Error("invalid");
  const day = dayNumber(+m[1], +m[2], +m[3]);
  if (dayText(day) !== m[1] + "-" + m[2] + "-" + m[3]) throw Error("invalid");
  if (!m[4]) return { day };
  const sec = +m[4] * 3600 + +m[5] * 60 + Math.min(59, +(m[6] ?? 0));
  if (+m[4] > 23 || +m[5] > 59) throw Error("invalid");
  return { day, sec, zone: m[7] ? "UTC" : zoneOf(p.params.TZID) };
}
const at = (w) => momentOf(w, w.zone);
/** Milliseconds of P1DT2H. */
export function duration(s) {
  const m =
    /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
      (s ?? "").trim(),
    );
  if (!m) return;
  const n = (i) => Number(m[i] ?? 0);
  return (
    (m[1] === "-" ? -1 : 1) *
    (((n(2) * 7 + n(3)) * 24 + n(4)) * 3600 + n(5) * 60 + n(6)) *
    1000
  );
}
const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** The rule, or nothing if it asks for something not understood here. */
export function rule(text, zoneOf = () => "UTC") {
  const v = Object.fromEntries(
    text
      .trim()
      .toUpperCase()
      .split(";")
      .map((x) => x.split("=")),
  );
  const freq = {
    DAILY: "day",
    WEEKLY: "week",
    MONTHLY: "month",
    YEARLY: "year",
  }[v.FREQ];
  if (
    !freq ||
    ["BYHOUR", "BYMINUTE", "BYSECOND", "BYWEEKNO", "BYYEARDAY"].some(
      (k) => v[k],
    )
  )
    return;
  const numbers = (s, max) => {
    if (!s) return;
    const all = s.split(",").map(Number);
    return all.length <= 62 &&
      all.every((n) => Number.isInteger(n) && n && Math.abs(n) <= max)
      ? all
      : undefined;
  };
  const lists = {
    monthDays: numbers(v.BYMONTHDAY, 31),
    months: numbers(v.BYMONTH, 12),
    positions: numbers(v.BYSETPOS, 366),
  };
  // Half a rule would put things on the wrong day.
  if (
    (v.BYMONTHDAY && !lists.monthDays) ||
    (v.BYMONTH && !lists.months) ||
    (v.BYSETPOS && !lists.positions)
  )
    return;
  const step = Number(v.INTERVAL ?? 1);
  if (!Number.isInteger(step) || step < 1 || step > 1000) return;
  const days = v.BYDAY?.split(",").map((x) => {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x);
    return m && { nth: Number(m[1] ?? 0), w: weekdays.indexOf(m[2]) };
  });
  if (days?.some((d) => !d)) return;
  let limit = {};
  if (v.UNTIL) {
    try {
      const u = when({ params: {} }, zoneOf, v.UNTIL);
      limit = u.sec === undefined ? { untilDay: u.day } : { until: at(u) };
    } catch {
      return;
    }
  }
  const count = v.COUNT === undefined ? undefined : Number(v.COUNT);
  if (count !== undefined && !(Number.isInteger(count) && count > 0)) return;
  return {
    freq,
    step,
    ...limit,
    ...(count ? { count } : {}),
    ...(days ? { days } : {}),
    ...Object.fromEntries(Object.entries(lists).filter(([, x]) => x)),
    week: Math.max(0, weekdays.indexOf(v.WKST ?? "MO")),
  };
}
const answers = {
  ACCEPTED: "yes",
  DECLINED: "no",
  TENTATIVE: "maybe",
  "NEEDS-ACTION": "waiting",
};
export const partstat = { yes: "ACCEPTED", no: "DECLINED", maybe: "TENTATIVE" };
function person(p) {
  const address = p.value.trim().replace(/^mailto:/i, "");
  if (!/^[^\s@<>"]{1,120}@[^\s@<>"]{1,130}$/.test(address)) return;
  return {
    address: address.toLowerCase(),
    ...(p.params.CN ? { name: clean(p.params.CN, 120) } : {}),
    answer: answers[(p.params.PARTSTAT ?? "").toUpperCase()] ?? "waiting",
  };
}
const calls =
  /https:\/\/(?:[a-z0-9-]+\.)*(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|zoom\.us|webex\.com|gotomeeting\.com|meet\.jit\.si|whereby\.com|meet\.proton\.me)\/[^\s<>"'\\)\]]{3,900}/i;
export const callIn = (...texts) => {
  for (const t of texts) {
    const m = calls.exec(t ?? "");
    if (m) return m[0].replace(/[.,;]+$/, "");
  }
};
/** A page that can be opened from here. */
function page(s) {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && s.length <= 1000
      ? u.href
      : undefined;
  } catch {}
}
function event(c, zoneOf) {
  const first = one(c, "DTSTART");
  const uid = clean(one(c, "UID")?.value, 300);
  if (!first) return;
  const start = when(first, zoneOf);
  const last = one(c, "DTEND"),
    long = duration(one(c, "DURATION")?.value);
  let length;
  if (start.sec === undefined) {
    const end = last ? when(last, zoneOf).day : undefined;
    length =
      Math.max(
        1,
        end !== undefined ? end - start.day : long ? Math.round(long / DAY) : 1,
      ) * DAY;
  } else
    length = Math.max(
      0,
      last ? at(when(last, zoneOf)) - at(start) : (long ?? 0),
    );
  const day = start.sec === undefined;
  const text = one(c, "RRULE")?.value;
  const same = (p) =>
    p.value
      .split(",")
      .slice(0, 2000)
      .flatMap((v) => {
        try {
          const w = when(p, zoneOf, v.split("/")[0]);
          return [day || w.sec === undefined ? w.day : at(w)];
        } catch {
          return [];
        }
      });
  const again = one(c, "RECURRENCE-ID");
  const place = word(c, "LOCATION", 400),
    note = word(c, "DESCRIPTION", 8000, true);
  const boss = one(c, "ORGANIZER");
  const alerts = c.kids
    .filter((k) => k.name === "VALARM")
    .map((k) => one(k, "TRIGGER"))
    .filter((p) => p && p.params.RELATED !== "END")
    .map((p) => duration(p.value))
    .filter((n) => n !== undefined && n <= 0)
    .map((n) => Math.round(-n / 60000))
    .filter((n) => n <= 40320);
  return {
    uid,
    title: word(c, "SUMMARY", 300),
    start,
    length,
    ...(text ? { rule: rule(text, zoneOf) ?? null } : {}),
    more: many(c, "RDATE").flatMap(same),
    except: many(c, "EXDATE").flatMap(same),
    ...(again ? { again: same(again)[0], againRaw: raw(again) } : {}),
    place,
    note,
    link:
      callIn(
        one(c, "X-GOOGLE-CONFERENCE")?.value,
        one(c, "X-MICROSOFT-SKYPETEAMSMEETINGURL")?.value,
        place,
        one(c, "URL")?.value,
        note,
      ) ?? page(one(c, "X-PM-CONFERENCE-URL")?.value),
    cancelled: word(c, "STATUS", 20).toUpperCase() === "CANCELLED",
    seq: Math.max(0, Number(one(c, "SEQUENCE")?.value) || 0),
    stamp: one(c, "DTSTAMP")?.value?.slice(0, 20),
    alerts: [...new Set(alerts)].slice(0, 5),
    organizer: boss && person(boss),
    people: many(c, "ATTENDEE").slice(0, 300).map(person).filter(Boolean),
    raw: { start: raw(first), end: last && raw(last) },
  };
}
/** The same words, to answer with the exact date that was sent. */
const raw = (p) =>
  clean(
    Object.entries(p.params)
      .filter(([k]) => ["TZID", "VALUE"].includes(k))
      .map(([k, v]) => ";" + k + "=" + (/[;:,]/.test(v) ? '"' + v + '"' : v))
      .join("") +
      ":" +
      p.value,
    300,
  );
/** Everything in a calendar that can be understood. */
export function readCalendar(text, zone) {
  const cal = parts(text);
  const zoneOf = zones(cal, zone);
  const events = [];
  let skipped = 0;
  for (const c of cal.kids.filter((k) => k.name === "VEVENT")) {
    try {
      const e = event(c, zoneOf);
      if (e) events.push(e);
      else skipped++;
    } catch {
      skipped++;
    }
    if (events.length > 20000) throw Error("size");
  }
  return {
    method: word(cal, "METHOD", 20).toUpperCase(),
    name: word(cal, "X-WR-CALNAME", 80),
    events,
    skipped,
  };
}
const timeOf = (e, start) =>
  e.start.sec === undefined
    ? {
        allDay: true,
        from: dayText(start),
        to: dayText(start + Math.round(e.length / DAY) - 1),
      }
    : {
        allDay: false,
        start,
        end: start + e.length,
        zone: e.start.zone,
      };
/** When an event of a calendar happens between two moments, times included. */
export function happens(e, from, to, others = []) {
  const day = e.start.sec === undefined;
  const origin = day ? e.start.day : at(e.start);
  const low = Math.floor(from / DAY) - 1 - Math.ceil(e.length / DAY),
    high = Math.ceil(to / DAY) + 1;
  let starts = [origin];
  if (e.rule) {
    const late = (d) =>
      e.rule.until !== undefined &&
      (day
        ? d * DAY > e.rule.until
        : momentOf({ day: d, sec: e.start.sec }, e.start.zone) > e.rule.until);
    starts = repeated(
      e.rule,
      e.start.day,
      low,
      high,
      e.rule.until !== undefined ? late : undefined,
    ).map((d) =>
      day ? d : momentOf({ day: d, sec: e.start.sec }, e.start.zone),
    );
    // The first time always counts, even if the rule does not give it.
    if (e.start.day >= low && !starts.includes(origin)) starts.unshift(origin);
  }
  // Some calendars exclude a day although the event has an hour.
  const out = new Set([...e.except, ...others.map((o) => o.again)]);
  const gone = (s) =>
    out.has(s) || (!day && out.has(wallOf(s, e.start.zone).day));
  return [...new Set([...starts, ...e.more])]
    .filter((s) => !gone(s))
    .map((s) => ({ key: s, time: timeOf(e, s) }))
    .filter(({ time }) => overlaps(time, from, to))
    .sort((a, b) => a.key - b.key)
    .slice(0, 1500);
}
/** Days have no zone: they count wherever they fall. */
export const overlaps = (t, from, to) =>
  t.allDay
    ? readDay(t.from) * DAY < to + DAY && (readDay(t.to) + 1) * DAY > from - DAY
    : t.start < to && (t.end > from || (t.end === t.start && t.start >= from));

// ---- Writing
const escape = (s) =>
  clean(s, 8000, true)
    .replace(/\\/g, "\\\\")
    .replace(/([;,])/g, "\\$1")
    .replace(/\n/g, "\\n");
/** Lines of 75 bytes at most, without breaking a letter. */
function fold(line) {
  const out = [];
  let now = "",
    size = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (size + n > 74) {
      out.push(now);
      now = " ";
      size = 1;
    }
    now += c;
    size += n;
  }
  return [...out, now].join("\r\n");
}
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
const plainDay = (s) => s.replaceAll("-", "");
const named = (p, extra = "") =>
  (p.name ? ';CN="' + clean(p.name, 120).replace(/["\\]/g, "") + '"' : "") +
  extra +
  ":mailto:" +
  p.address;
/** The rule in the words of the standard. */
function ruleText(r, time) {
  const day = (n) => weekdays[n];
  return (
    "FREQ=" +
    { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" }[
      r.every
    ] +
    (r.step > 1 ? ";INTERVAL=" + r.step : "") +
    (r.every === "week" && r.days?.length
      ? ";BYDAY=" + r.days.map(day).join(",")
      : "") +
    (r.until
      ? ";UNTIL=" +
        (time.allDay
          ? plainDay(r.until)
          : stamp(momentOf({ day: readDay(r.until), sec: 86399 }, time.zone)))
      : "")
  );
}
/** Offsets of a zone this year, so that any program understands it. */
function zoneText(zone, near) {
  const year = new Date(near).getUTCFullYear();
  const gap = (ms) => {
    const w = wallOf(ms, zone);
    return Math.round((w.day * DAY + w.sec * 1000 - ms) / 60000);
  };
  const sign = (n) =>
    (n < 0 ? "-" : "+") +
    two(Math.floor(Math.abs(n) / 60)) +
    two(Math.abs(n) % 60);
  const jumps = [];
  for (
    let t = Date.UTC(year - 1, 11, 31), prev = gap(t);
    t < Date.UTC(year + 2, 0, 1);
    t += DAY
  ) {
    const now = gap(t);
    if (now === prev) continue;
    let low = t - DAY,
      high = t;
    while (high - low > 60000) {
      const mid = Math.floor((low + high) / 120000) * 60000;
      if (gap(mid) === prev) low = mid;
      else high = mid;
    }
    jumps.push([high, prev, now]);
    prev = now;
  }
  const line = ([ms, before, after]) => {
    const local = stamp(ms + before * 60000).slice(0, -1);
    const kind = after > before ? "DAYLIGHT" : "STANDARD";
    return [
      "BEGIN:" + kind,
      "DTSTART:" + local,
      "TZOFFSETFROM:" + sign(before),
      "TZOFFSETTO:" + sign(after),
      "END:" + kind,
    ];
  };
  const base = gap(Date.UTC(year - 1, 11, 30));
  return [
    "BEGIN:VTIMEZONE",
    "TZID:" + zone,
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:" + sign(base),
    "TZOFFSETTO:" + sign(base),
    "END:STANDARD",
    ...jumps.flatMap(line),
    "END:VTIMEZONE",
  ];
}
const inZone = (ms, zone) => {
  const w = wallOf(ms, zone);
  return (
    plainDay(dayText(w.day)) +
    "T" +
    two(Math.floor(w.sec / 3600)) +
    two(Math.floor(w.sec / 60) % 60) +
    two(w.sec % 60)
  );
};
/** An event of ours, to invite, change, cancel or take elsewhere. */
export function writeEvent(e, { method, now = Date.now() } = {}) {
  const t = e.time;
  const zone = !t.allDay && t.zone !== "UTC" ? t.zone : "";
  const clock = (ms) =>
    zone ? ";TZID=" + zone + ":" + inZone(ms, zone) : ":" + stamp(ms);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//INNOVALY BUSINESS//iClare Mail//ES",
    "CALSCALE:GREGORIAN",
    ...(method ? ["METHOD:" + method] : []),
    ...(zone ? zoneText(zone, t.start) : []),
    "BEGIN:VEVENT",
    "UID:" + e.uid,
    "DTSTAMP:" + stamp(now),
    "SEQUENCE:" + (e.seq ?? 0),
    ...(t.allDay
      ? [
          "DTSTART;VALUE=DATE:" + plainDay(t.from),
          "DTEND;VALUE=DATE:" + plainDay(dayText(readDay(t.to) + 1)),
        ]
      : ["DTSTART" + clock(t.start), "DTEND" + clock(t.end)]),
    ...(e.repeat ? ["RRULE:" + ruleText(e.repeat, t)] : []),
    ...(e.skip ?? []).map((k) =>
      t.allDay
        ? "EXDATE;VALUE=DATE:" + plainDay(dayText(k))
        : "EXDATE" + clock(k),
    ),
    "SUMMARY:" + escape(e.title),
    ...(e.place ? ["LOCATION:" + escape(e.place)] : []),
    ...(e.note || e.link
      ? ["DESCRIPTION:" + escape([e.note, e.link].filter(Boolean).join("\n\n"))]
      : []),
    ...(e.link ? ["URL:" + e.link] : []),
    "STATUS:" + (method === "CANCEL" ? "CANCELLED" : "CONFIRMED"),
    ...(e.organizer ? ["ORGANIZER" + named(e.organizer)] : []),
    ...(e.people ?? []).map(
      (p) =>
        "ATTENDEE" +
        named(
          p,
          ";ROLE=REQ-PARTICIPANT;PARTSTAT=" +
            (partstat[p.answer] ?? "NEEDS-ACTION") +
            ";RSVP=TRUE",
        ),
    ),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
/** My answer to an invitation, as every calendar expects it. */
export function writeAnswer(e, me, answer, now = Date.now()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//INNOVALY BUSINESS//iClare Mail//ES",
    "METHOD:REPLY",
    "BEGIN:VEVENT",
    "UID:" + e.uid,
    "DTSTAMP:" + stamp(now),
    "SEQUENCE:" + e.seq,
    "DTSTART" + e.raw.start,
    ...(e.raw.end ? ["DTEND" + e.raw.end] : []),
    ...(e.againRaw ? ["RECURRENCE-ID" + e.againRaw] : []),
    "SUMMARY:" + escape(e.title),
    "ORGANIZER" + named(e.organizer),
    "ATTENDEE" + named(me, ";PARTSTAT=" + partstat[answer]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
