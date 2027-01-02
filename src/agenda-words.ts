// SPDX-License-Identifier: Apache-2.0
// Dates of the calendar in the words of the person.
import type { Tr } from "./AiSession";
import type { Time } from "./calendar";
import { DAY, addDays, localDay, readDay } from "./moments.ts";

const clockOf = (ms: number, lang: string, zone?: string) =>
  new Date(ms).toLocaleTimeString(lang, {
    hour: lang === "en" ? "numeric" : "2-digit",
    minute: "2-digit",
    timeZone: zone,
  });
export function dayName(day: string, t: Tr) {
  const today = localDay(Date.now());
  if (day === today) return t("Today", "Hoy");
  if (day === addDays(today, 1)) return t("Tomorrow", "Mañana");
  const n = readDay(day) ?? 0;
  const far = Math.abs(n - (readDay(today) ?? 0)) > 300;
  const text = new Date(n * DAY).toLocaleDateString(t("en", "es"), {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(far ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
  return text[0].toUpperCase() + text.slice(1);
}
/** "Mañana, 15:00 – 16:00" */
export function whenText(time: Time, t: Tr) {
  const lang = t("en", "es");
  if (time.allDay)
    return time.from === time.to
      ? dayName(time.from, t)
      : dayName(time.from, t) + " – " + dayName(time.to, t);
  const first = localDay(time.start),
    last = localDay(time.end);
  return (
    dayName(first, t) +
    ", " +
    clockOf(time.start, lang) +
    (time.end > time.start
      ? " – " +
        (last === first ? "" : dayName(last, t) + ", ") +
        clockOf(time.end, lang)
      : "")
  );
}
