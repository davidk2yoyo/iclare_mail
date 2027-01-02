// SPDX-License-Identifier: Apache-2.0
// The same check of an event for the screen, the assistant and the store.
import type { Draft, Person, Repeat, Source, Time } from "./calendar.ts";
import { knownZone, readDay } from "./moments.ts";
const controls = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g;
const controlsInText =
  /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g;
const words = (v: unknown, max: number, lines = false) =>
  typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(lines ? controlsInText : controls, " ")
        .trim()
        .slice(0, max)
    : "";
export function readTime(v: unknown): Time | undefined {
  const t = v as Record<string, unknown> | undefined;
  if (!t || typeof t !== "object") return;
  if (t.allDay === true) {
    const from = readDay(String(t.from)),
      to = readDay(String(t.to));
    if (from === undefined || to === undefined || to < from || to - from > 366)
      return;
    return { allDay: true, from: String(t.from), to: String(t.to) };
  }
  const { start, end, zone } = t;
  if (
    t.allDay !== false ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    (start as number) < 0 ||
    (end as number) < (start as number) ||
    (end as number) - (start as number) > 366 * 86400000 ||
    (end as number) > 7258118400000 ||
    typeof zone !== "string" ||
    zone.length > 80 ||
    !knownZone(zone)
  )
    return;
  return { allDay: false, start: start as number, end: end as number, zone };
}
function readRepeat(v: unknown): Repeat | undefined {
  const r = v as Repeat | undefined;
  if (
    !r ||
    !["day", "week", "month", "year"].includes(r.every) ||
    !Number.isInteger(r.step) ||
    r.step < 1 ||
    r.step > 99 ||
    (r.until !== undefined && readDay(String(r.until)) === undefined)
  )
    return;
  const days =
    r.every === "week" && Array.isArray(r.days)
      ? [
          ...new Set(
            r.days.filter((d) => Number.isInteger(d) && d >= 0 && d < 7),
          ),
        ]
      : [];
  return {
    every: r.every,
    step: r.step,
    ...(days.length ? { days } : {}),
    ...(r.until ? { until: r.until } : {}),
  };
}
export const isAddress = (s: string) =>
  s.length <= 254 &&
  /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
    s,
  );
function readSource(v: unknown): Source | undefined {
  const s = v as Source | undefined;
  if (!s || typeof s !== "object") return;
  const all = ["account", "folder", "epoch", "message"] as const;
  if (all.some((k) => typeof s[k] !== "string" || !s[k] || s[k].length > 700))
    return;
  return {
    account: s.account,
    folder: s.folder,
    epoch: s.epoch,
    message: s.message,
    subject: words(s.subject, 300),
    sender: words(s.sender, 254),
  };
}
/** The event with only what is known, or nothing when it is not complete. */
export function readDraft(v: unknown): Draft | undefined {
  const d = v as Record<string, unknown> | undefined;
  if (!d || typeof d !== "object") return;
  const title = words(d.title, 300),
    time = readTime(d.time);
  if (!title || !time || typeof d.calendar !== "string") return;
  const repeat = readRepeat(d.repeat);
  if (d.repeat && !repeat) return;
  let link = words(d.link, 1000);
  try {
    if (link && new URL(link).protocol !== "https:") link = "";
  } catch {
    return;
  }
  const people: Person[] = [];
  for (const p of Array.isArray(d.people) ? d.people : []) {
    const address = words(p?.address, 300).toLowerCase();
    if (!isAddress(address)) return;
    if (!people.some((x) => x.address === address)) {
      const name = words(p.name, 120);
      people.push({ address, ...(name ? { name } : {}) });
    }
  }
  if (people.length > 25) return;
  const place = words(d.place, 400),
    note = words(d.note, 8000, true),
    source = readSource(d.source);
  const alerts = (Array.isArray(d.alerts) ? d.alerts : []).filter(
    (n) => Number.isInteger(n) && n >= 0 && n <= 40320,
  );
  return {
    title,
    kind: d.kind === "reminder" || d.kind === "due" ? d.kind : "event",
    time,
    calendar: d.calendar,
    alerts: [...new Set(alerts as number[])].sort((a, b) => a - b).slice(0, 5),
    ...(place ? { place } : {}),
    ...(note ? { note } : {}),
    ...(link ? { link } : {}),
    ...(repeat ? { repeat } : {}),
    ...(people.length ? { people } : {}),
    ...(source ? { source } : {}),
  };
}
