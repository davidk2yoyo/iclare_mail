// SPDX-License-Identifier: Apache-2.0
// Days and hours in any time zone, and the times a repeated event happens.
// A day is YYYY-MM-DD. Inside, days are numbers since 1970, without zone.
import type { Repeat, Time } from "./calendar.ts";

export const DAY = 86400000;
const two = (n: number) => String(n).padStart(2, "0");
export type Wall = {
  /** Number of the day since 1970. */
  day: number;
  /** Seconds since midnight. */
  sec: number;
};
export const dayNumber = (y: number, m: number, d: number) =>
  Math.round(Date.UTC(y, m - 1, d) / DAY);
export const dayParts = (n: number) => {
  const d = new Date(n * DAY);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    /** Sunday is 0. */
    w: d.getUTCDay(),
  };
};
export const dayText = (n: number) => {
  const { y, m, d } = dayParts(n);
  return String(y).padStart(4, "0") + "-" + two(m) + "-" + two(d);
};
/** The number of a written day, or nothing if it does not exist. */
export function readDay(s: string): number | undefined {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (!m) return;
  const n = dayNumber(+m[1], +m[2], +m[3]);
  return dayText(n) === s ? n : undefined;
}
export const addDays = (s: string, n: number) => dayText((readDay(s) ?? 0) + n);
const formats = new Map<string, Intl.DateTimeFormat>();
function format(zone: string) {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      era: "short",
    });
    formats.set(zone, f);
  }
  return f;
}
export function knownZone(zone: string) {
  try {
    return !!zone && !!format(zone);
  } catch {
    return false;
  }
}
export const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** What the clock on the wall says there. */
export function wallOf(at: number, zone: string): Wall {
  const v: Record<string, number> = {};
  for (const p of format(zone).formatToParts(at))
    if (p.type !== "literal" && p.type !== "era") v[p.type] = Number(p.value);
  return {
    day: dayNumber(v.year, v.month, v.day),
    sec: v.hour * 3600 + v.minute * 60 + v.second,
  };
}
/**
 * The moment a clock there shows this. When the clocks go back the first one
 * counts, and an hour that does not exist moves forward.
 */
export function momentOf({ day, sec }: Wall, zone: string): number {
  const plain = day * DAY + sec * 1000;
  const shift = (at: number) => {
    const w = wallOf(at, zone);
    return w.day * DAY + w.sec * 1000 - Math.floor(at / 1000) * 1000;
  };
  const before = plain - shift(plain - DAY),
    after = plain - shift(plain + DAY);
  if (before === after) return before;
  const fits = (at: number) => at + shift(at) === plain;
  return fits(before) ? before : fits(after) ? after : before;
}
export const localDay = (at: number, zone = here()) =>
  dayText(wallOf(at, zone).day);

/** A rule in the terms of the iCalendar standard. */
export type Rule = {
  freq: "day" | "week" | "month" | "year";
  step: number;
  count?: number;
  /** Last day, or last moment when it says the hour. */
  untilDay?: number;
  until?: number;
  /** nth is 0 for all of them, -1 for the last one. */
  days?: { nth: number; w: number }[];
  monthDays?: number[];
  months?: number[];
  positions?: number[];
  /** First day of the week. */
  week?: number;
};
export const ruleOf = (r: Repeat): Rule => ({
  freq: r.every,
  step: r.step,
  ...(r.every === "week" && r.days?.length
    ? { days: r.days.map((w) => ({ nth: 0, w })) }
    : {}),
  ...(r.until ? { untilDay: readDay(r.until) } : {}),
  week: 1,
});
const lastOf = (y: number, m: number) =>
  dayParts(dayNumber(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - 1).d;
function inMonth(rule: Rule, y: number, m: number, startDay: number) {
  const first = dayNumber(y, m, 1),
    total = lastOf(y, m);
  let found: number[] | undefined;
  if (rule.monthDays)
    found = rule.monthDays
      .map((d) => (d < 0 ? total + 1 + d : d))
      .filter((d) => d >= 1 && d <= total)
      .map((d) => first + d - 1);
  if (rule.days) {
    const firstWeekday = dayParts(first).w;
    const named = rule.days.flatMap(({ nth, w }) => {
      const all: number[] = [];
      for (let d = first + ((w - firstWeekday + 7) % 7); d < first + total;)
        (all.push(d), (d += 7));
      if (!nth) return all;
      const one = nth > 0 ? all[nth - 1] : all[all.length + nth];
      return one === undefined ? [] : [one];
    });
    found = found ? found.filter((d) => named.includes(d)) : named;
  }
  if (found) return found;
  const d = dayParts(startDay).d;
  return d <= total ? [first + d - 1] : [];
}
/** Days of one period, in order. */
function candidates(rule: Rule, start: number, n: number): number[] {
  const at = dayParts(start);
  const monthOk = (d: number) =>
    !rule.months || rule.months.includes(dayParts(d).m);
  let all: number[];
  if (rule.freq === "day") {
    const d = start + n * rule.step,
      p = dayParts(d);
    all =
      (!rule.days || rule.days.some((x) => x.w === p.w)) &&
      (!rule.monthDays ||
        rule.monthDays.some(
          (x) => x === p.d || (x < 0 && lastOf(p.y, p.m) + 1 + x === p.d),
        ))
        ? [d]
        : [];
  } else if (rule.freq === "week") {
    const wk = rule.week ?? 1;
    const first = start - ((at.w - wk + 7) % 7) + n * rule.step * 7;
    all = (rule.days?.map((x) => x.w) ?? [at.w]).map(
      (w) => first + ((w - wk + 7) % 7),
    );
  } else if (rule.freq === "month") {
    const k = at.y * 12 + at.m - 1 + n * rule.step;
    all = inMonth(rule, Math.floor(k / 12), (k % 12) + 1, start);
  } else {
    const y = at.y + n * rule.step;
    const months = rule.months ?? [at.m];
    if (rule.days && !rule.months && !rule.monthDays) {
      // "The 20th Monday of the year" counts over the whole year.
      const whole = Array.from({ length: 12 }, (_, i) =>
        inMonth(
          { ...rule, days: rule.days!.map((x) => ({ nth: 0, w: x.w })) },
          y,
          i + 1,
          start,
        ),
      ).flat();
      all = rule.days.flatMap(({ nth, w }) => {
        const mine = whole
          .filter((d) => dayParts(d).w === w)
          .sort((a, b) => a - b);
        const one = nth > 0 ? mine[nth - 1] : mine[mine.length + nth];
        return !nth ? mine : one === undefined ? [] : [one];
      });
    } else all = months.flatMap((m) => inMonth(rule, y, m, start));
  }
  all = [...new Set(all.filter(monthOk))].sort((a, b) => a - b);
  if (rule.positions)
    all = rule.positions
      .map((p) => (p > 0 ? all[p - 1] : all[all.length + p]))
      .filter((d) => d !== undefined)
      .sort((a, b) => a - b);
  return all;
}
/**
 * The days a rule gives between two days, both included. `late` says whether
 * a day is already past a limit with an hour.
 */
export function repeated(
  rule: Rule,
  start: number,
  from: number,
  to: number,
  late: (day: number) => boolean = () => false,
): number[] {
  const out: number[] = [];
  let count = 0,
    empty = 0;
  for (let n = 0; n < 60000; n++) {
    const all = candidates(rule, start, n);
    // A rule that never gives a day, such as the 31st of February.
    empty = all.length ? 0 : empty + 1;
    if (empty > 4000) break;
    for (const d of all) {
      if (d < start) continue;
      if (
        d > to ||
        (rule.untilDay !== undefined && d > rule.untilDay) ||
        late(d)
      )
        return out;
      count++;
      if (rule.count !== undefined && count > rule.count) return out;
      if (d >= from) out.push(d);
      if (out.length >= 1500) return out;
    }
  }
  return out;
}
/** First day and last day a time touches, in the zone of this computer. */
export function daysOf(t: Time, zone = here()): [string, string] {
  if (t.allDay) return [t.from, t.to];
  return [
    localDay(t.start, zone),
    localDay(Math.max(t.start, t.end - 1), zone),
  ];
}
/** The same time on another day, with the same hour on the wall. */
export function timeOn(t: Time, day: number): Time {
  if (t.allDay) {
    const length = readDay(t.to)! - readDay(t.from)!;
    return { allDay: true, from: dayText(day), to: dayText(day + length) };
  }
  const { sec } = wallOf(t.start, t.zone);
  const start = momentOf({ day, sec }, t.zone);
  return { ...t, start, end: start + (t.end - t.start) };
}
/** When it starts, as a moment. An all-day event starts at midnight here. */
export const startOf = (t: Time, zone = here()) =>
  t.allDay ? momentOf({ day: readDay(t.from)!, sec: 0 }, zone) : t.start;
export const endOf = (t: Time, zone = here()) =>
  t.allDay ? momentOf({ day: readDay(t.to)! + 1, sec: 0 }, zone) : t.end;
