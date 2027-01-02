// SPDX-License-Identifier: Apache-2.0
// Dates as people write them, in Spanish and English. Nothing leaves the
// computer for this. What is not clear is marked, and the person decides.
import type { Kind, Time } from "./calendar.ts";
import {
  dayNumber,
  dayParts,
  dayText,
  here,
  momentOf,
  readDay,
  wallOf,
} from "./moments.ts";

const monthNames: [string, number][] = [
  ["enero", 1],
  ["febrero", 2],
  ["marzo", 3],
  ["abril", 4],
  ["mayo", 5],
  ["junio", 6],
  ["julio", 7],
  ["agosto", 8],
  ["septiembre", 9],
  ["setiembre", 9],
  ["octubre", 10],
  ["noviembre", 11],
  ["diciembre", 12],
  ["january", 1],
  ["february", 2],
  ["march", 3],
  ["april", 4],
  ["may", 5],
  ["june", 6],
  ["july", 7],
  ["august", 8],
  ["september", 9],
  ["october", 10],
  ["november", 11],
  ["december", 12],
  ["ene", 1],
  ["feb", 2],
  ["mar", 3],
  ["abr", 4],
  ["jun", 6],
  ["jul", 7],
  ["ago", 8],
  ["sept", 9],
  ["sep", 9],
  ["oct", 10],
  ["nov", 11],
  ["dic", 12],
  ["jan", 1],
  ["apr", 4],
  ["aug", 8],
  ["dec", 12],
];
const month = new Map(monthNames);
const M = monthNames.map(([n]) => n).join("|");
const weekNames: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};
const W = Object.keys(weekNames).join("|");
const counts: Record<string, number> = {
  un: 1,
  una: 1,
  a: 1,
  an: 1,
  one: 1,
  dos: 2,
  two: 2,
  tres: 3,
  three: 3,
  cuatro: 4,
  four: 4,
  cinco: 5,
  five: 5,
  seis: 6,
  six: 6,
  diez: 10,
  ten: 10,
  quince: 15,
  media: 0.5,
};
const N = "\\d{1,3}|" + Object.keys(counts).join("|");
/** Without accents and in lower case, letter by letter: places stay equal. */
export const fold = (s: string) =>
  [...s.normalize("NFC")]
    .map((c) => {
      const f = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      return f.length === c.length ? f : c;
    })
    .join("");
type Found = {
  at: number;
  end: number;
  day: number;
  /** Already an exact moment: "in two hours". */
  moment?: number;
  unsure?: boolean;
};
const exists = (y: number, m: number, d: number) => {
  const n = dayNumber(y, m, d);
  return readDay(dayText(n)) !== undefined && dayParts(n).d === d
    ? n
    : undefined;
};
/** Every date in the text, in order. */
function dates(s: string, today: number, now: number): Found[] {
  const out: Found[] = [];
  const take = (
    re: RegExp,
    job: (m: RegExpExecArray) => Omit<Found, "at" | "end"> | undefined,
  ) => {
    for (const m of s.matchAll(re)) {
      const at = m.index,
        end = at + m[0].length;
      if (out.some((f) => at < f.end && end > f.at)) continue;
      const f = job(m as RegExpExecArray);
      if (f) out.push({ at, end, ...f });
    }
  };
  /** Without a year, the next one that is not long gone. */
  const near = (m: number, d: number, year?: string) => {
    if (year) return exists(+year < 100 ? 2000 + +year : +year, m, d);
    const y = dayParts(today).y;
    const same = exists(y, m, d);
    if (same !== undefined && same >= today - 45) return same;
    return exists(y + 1, m, d);
  };
  const w = `(?:(?:${W}),?\\s+(?:the\\s+|dia\\s+)?)?`;
  take(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (m) => {
    const day = exists(+m[1], +m[2], +m[3]);
    return day === undefined ? undefined : { day };
  });
  take(
    new RegExp(
      `\\b${w}(\\d{1,2})(?:st|nd|rd|th|º|°)?\\s+(?:de\\s+|of\\s+)?(${M})\\b\\.?(?:,?\\s+(?:de\\s+|del\\s+)?(20\\d\\d)\\b)?`,
      "g",
    ),
    (m) => {
      const day = near(month.get(m[2])!, +m[1], m[3]);
      return day === undefined ? undefined : { day };
    },
  );
  take(
    new RegExp(
      `\\b${w}(${M})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d)(?:,?\\s+(20\\d\\d)\\b)?`,
      "g",
    ),
    (m) => {
      const day = near(month.get(m[1])!, +m[2], m[3]);
      return day === undefined ? undefined : { day };
    },
  );
  take(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)\b/g, (m) => {
    const [a, b] = [+m[1], +m[2]];
    const day = b > 12 ? near(a, b, m[3]) : near(b, a, m[3]);
    // 03/04 is not the same day everywhere.
    return day === undefined
      ? undefined
      : { day, unsure: a <= 12 && b <= 12 && a !== b };
  });
  // "martes 5": the day of this month or the next one.
  take(
    new RegExp(
      `\\b(${W}),?\\s+(?:the\\s+|dia\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s*(?:h|am|pm|a\\.?m|p\\.?m)\\b)`,
      "g",
    ),
    (m) => {
      const p = dayParts(today);
      for (let k = 0; k < 13; k++) {
        const y = p.y + Math.floor((p.m - 1 + k) / 12),
          mo = ((p.m - 1 + k) % 12) + 1;
        const day = exists(y, mo, +m[2]);
        if (
          day !== undefined &&
          day >= today &&
          dayParts(day).w === weekNames[m[1]]
        )
          return { day, unsure: k > 2 };
      }
    },
  );
  take(
    new RegExp(
      `\\b(?:(proximo|next|este|this)\\s+)?(${W})\\b(\\s+(?:que viene|proximo|de la (?:proxima semana|semana que viene)))?`,
      "g",
    ),
    (m) => {
      // Last Thursday, or "every Monday".
      if (
        /\b(?:pasado|ultimo|last|cada|every|todos los|los)\s+$/.test(
          s.slice(Math.max(0, m.index - 12), m.index),
        ) ||
        /^\s+(?:pasado|anterior)\b/.test(s.slice(m.index + m[0].length))
      )
        return;
      const day = today + ((weekNames[m[2]] - dayParts(today).w + 7) % 7 || 7);
      return { day };
    },
  );
  take(
    /\b(pasado manana|day after tomorrow|tomorrow|manana|hoy|today|tonight|esta noche|esta tarde)\b/g,
    (m) => {
      // "por la mañana" is a part of the day.
      if (
        m[1] === "manana" &&
        /\b(?:la|esta|de|cada)\s+$/.test(
          s.slice(Math.max(0, m.index - 6), m.index),
        )
      )
        return;
      return {
        day:
          today +
          (/pasado|after/.test(m[1])
            ? 2
            : /manana|tomorrow/.test(m[1])
              ? 1
              : 0),
      };
    },
  );
  take(
    new RegExp(
      `\\b(?:en|dentro de|in)\\s+(${N})\\s+(minutos?|minutes?|min|horas?|hours?|dias?|days?|semanas?|weeks?|mes(?:es)?|months?)\\b`,
      "g",
    ),
    (m) => {
      const n = counts[m[1]] ?? Number(m[1]);
      if (/^min/.test(m[2])) return { day: today, moment: now + n * 60000 };
      if (/^(hora|hour)/.test(m[2]))
        return { day: today, moment: now + n * 3600000 };
      if (n < 1) return;
      if (/^(dia|day)/.test(m[2])) return { day: today + n };
      if (/^(semana|week)/.test(m[2])) return { day: today + n * 7 };
      const p = dayParts(today),
        k = p.m - 1 + n;
      for (let d = p.d; d > 27; d--) {
        const day = exists(p.y + Math.floor(k / 12), (k % 12) + 1, d);
        if (day !== undefined) return { day };
      }
      return { day: dayNumber(p.y + Math.floor(k / 12), (k % 12) + 1, p.d) };
    },
  );
  return out.sort((a, b) => a.at - b.at);
}
type Clock = {
  at: number;
  end: number;
  from: number;
  to?: number;
  guess?: boolean;
};
const half = (s?: string) =>
  !s
    ? undefined
    : /^p|tarde|noche|evening|afternoon|night/.test(s)
      ? "pm"
      : "am";
function hour(h: number, min: number, part?: "am" | "pm") {
  if (h > 23 || min > 59) return;
  if (part === "pm" && h < 12) h += 12;
  if (part === "am" && h === 12) h = 0;
  return h * 60 + min;
}
const spokenHours =
  "una dos tres cuatro cinco seis siete ocho nueve diez once doce".split(" ");
/** "las tres y media" as "las 3:30", with the same length. */
const figures = (s: string) =>
  s
    .replace(
      new RegExp("\\b(las?\\s+)(" + spokenHours.join("|") + ")\\b", "g"),
      (all, a, h) => (a + (spokenHours.indexOf(h) + 1)).padEnd(all.length, " "),
    )
    .replace(/(\d{1,2})(\s*y (media|cuarto))\b/g, (all, h, _, part) =>
      (h + (part === "media" ? ":30" : ":15")).padEnd(all.length, " "),
    );
/** Every hour in the text. */
function clocks(said: string): Clock[] {
  const s = figures(said);
  const out: Clock[] = [];
  const P =
    "(?:\\s*(a\\.?\\s?m\\b\\.?|p\\.?\\s?m\\b\\.?)|\\s+(?:de|por|en|in)\\s+(?:la|the)\\s+(manana|tarde|noche|morning|afternoon|evening))";
  const T = `(\\d{1,2})(?:[:.h](\\d\\d))?\\s?(?:h(?:oras|rs|s)?\\b\\.?)?${P}?`;
  const add = (
    m: RegExpExecArray,
    from?: number,
    to?: number,
    guess?: boolean,
  ) => {
    const at = m.index,
      end = at + m[0].trimEnd().length;
    if (from === undefined || out.some((c) => at < c.end && end > c.at)) return;
    out.push({
      at,
      end,
      from,
      ...(to !== undefined ? { to } : {}),
      ...(guess ? { guess } : {}),
    });
  };
  /** At three is in the afternoon, unless they say otherwise. */
  const usual = (h: number, part?: "am" | "pm") =>
    part ?? (h >= 1 && h <= 7 ? "pm" : undefined);
  for (const m of s.matchAll(
    new RegExp(
      `\\b(?:de|entre|desde|from|between)\\s+(?:las?\\s+)?${T}\\s*(?:a|y|hasta|to|and|-|–|until)\\s*(?:las?\\s+)?${T}`,
      "g",
    ),
  )) {
    const p2 = half(m[7] ?? m[8]),
      p1 = half(m[3] ?? m[4]) ?? p2;
    const a = hour(+m[1], +(m[2] ?? 0), usual(+m[1], p1)),
      b = hour(+m[5], +(m[6] ?? 0), usual(+m[5], p2));
    if (a !== undefined && b !== undefined && b > a)
      add(m, a, b, !p1 && +m[1] < 8);
  }
  for (const m of s.matchAll(
    /\b(\d{1,2})[:.](\d\d)\s*(am|pm)?\s*(?:-|–|a)\s*(\d{1,2})[:.](\d\d)\s*(am|pm)?\b/g,
  )) {
    const p = half(m[6]);
    const a = hour(+m[1], +m[2], half(m[3]) ?? p),
      b = hour(+m[4], +m[5], p);
    if (a !== undefined && b !== undefined && b > a) add(m, a, b);
  }
  for (const m of s.matchAll(
    new RegExp(
      `\\b(?:a|sobre|hacia|para)\\s+las?\\s+${T}|\\b(?:at|around)\\s+${T}`,
      "g",
    ),
  )) {
    const i = m[1] ? 1 : 5;
    const part = half(m[i + 2] ?? m[i + 3]);
    const h = +m[i];
    add(
      m,
      hour(h, +(m[i + 1] ?? 0), usual(h, part)),
      undefined,
      !part && h < 8,
    );
  }
  for (const m of s.matchAll(
    new RegExp(`\\b(\\d{1,2})(?:[:.](\\d\\d))?${P}`, "g"),
  ))
    add(m, hour(+m[1], +(m[2] ?? 0), half(m[3] ?? m[4])));
  for (const m of s.matchAll(
    /\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[:/])|\b([01]?\d|2[0-3])\s?h(?:oras|rs|s)?\b/g,
  ))
    add(m, hour(+(m[1] ?? m[3]), +(m[2] ?? 0)));
  for (const m of s.matchAll(
    /\b(?:al |a )?(mediodia|medio dia|noon|medianoche|midnight)\b/g,
  ))
    add(m, /noche|night/.test(m[1]) ? 0 : 720);
  return out.sort((a, b) => a.at - b.at);
}
export type Heard = {
  time: Time;
  /** Where the words of the date and the hour are. */
  spans: [number, number][];
  unsure?: boolean;
};
/** The first date of a text with its hour, or an hour alone for today. */
export function readWhen(
  text: string,
  now = Date.now(),
  zone = here(),
): Heard[] {
  const s = fold(text),
    wall = wallOf(now, zone);
  const found = dates(s, wall.day, now),
    hours = clocks(s);
  const used = new Set<Clock>();
  const moment = (day: number, min: number) =>
    momentOf({ day, sec: min * 60 }, zone);
  const out = found.map((f): Heard => {
    if (f.moment) {
      const start = Math.round(f.moment / 60000) * 60000;
      return {
        time: { allDay: false, start, end: start + 1800000, zone },
        spans: [[f.at, f.end]],
      };
    }
    const c = hours
      .filter((h) => {
        if (used.has(h)) return false;
        const between =
          h.at >= f.end ? s.slice(f.end, h.at) : s.slice(h.end, f.at);
        return (
          between.length <= (h.at >= f.end ? 40 : 25) &&
          !/[.!?\n]\s/.test(between + " ")
        );
      })
      .sort((a, b) => Math.abs(a.at - f.at) - Math.abs(b.at - f.at))[0];
    if (!c) {
      const d = dayText(f.day);
      return {
        time: { allDay: true, from: d, to: d },
        spans: [[f.at, f.end]],
        ...(f.unsure ? { unsure: true } : {}),
      };
    }
    used.add(c);
    const start = moment(f.day, c.from);
    return {
      time: {
        allDay: false,
        start,
        end: c.to === undefined ? start + 3600000 : moment(f.day, c.to),
        zone,
      },
      spans: [
        [f.at, f.end],
        [c.at, c.end],
      ],
      ...(f.unsure ? { unsure: true } : {}),
    };
  });
  if (!out.length && hours[0]) {
    const c = hours[0];
    let day = wall.day;
    if (c.from * 60 <= wall.sec) day++;
    const start = moment(day, c.from);
    out.push({
      time: {
        allDay: false,
        start,
        end: c.to === undefined ? start + 3600000 : moment(day, c.to),
        zone,
      },
      spans: [[c.at, c.end]],
      unsure: true,
    });
  }
  return out;
}
const meet =
  /\b(?:reunion|reunir(?:nos|me|te|se)|nos reunimos|vernos|nos vemos|ver(?:lo|la|te) |quedamos|quedar|cita|llamada|videollamada|llamarte|hablar|visita|visitar(?:te|los|nos)|entrevista|cena|comida|almuerzo|almorzar|comer|desayuno|cafe|evento|taller|curso|presentacion|demo|vuelo|reserva|conferencia|sesion|meet(?:ing)?|call|appointment|see you|interview|lunch|dinner|breakfast|coffee|event|workshop|webinar|flight|booking|session|catch up|get together)\b/;
const owed =
  /\b(?:vence|vencimiento|fecha limite|limite|plazo|antes del?|a mas tardar|hasta el|entreg\w+|pagar|pago|renovar|renovacion|caduca|expira|due|deadline|before|no later than|submit|expires?|renew\w*|pay(?:ment)?)\b/;
const not =
  /\b(?:cancel\w+|aplaz\w+|no (?:podre|puedo|podemos|habra)|can't|cannot|won't|postponed?|se celebro|tuvo lugar|took place)\b/;
export type Hint = {
  title: string;
  kind: Kind;
  time: Time;
  quote: string;
  /** Another reading is possible: the person should look twice. */
  unsure?: boolean;
};
/** What the person wrote, without the thread below. */
const own = (text: string) => {
  const cut = text.search(
    /^(?:\s*>|El .{4,120} escribió:|On .{4,120} wrote:|-{2,} ?(?:Mensaje original|Original Message|Forwarded|Mensaje reenviado))/im,
  );
  return (cut > 0 ? text.slice(0, cut) : text).slice(0, 12000);
};
export const cleanSubject = (s: string) =>
  s
    .replace(/^(?:\s*(?:re|rv|fw|fwd|aw|res|enc)\s*(?:\[\d+\])?:\s*)+/i, "")
    .trim();
/** A date in a message that is worth keeping, or nothing. */
export function findDate(
  subject: string,
  text: string,
  { now = Date.now(), zone = here() }: { now?: number; zone?: string } = {},
): Hint | undefined {
  const title = cleanSubject(subject) || subject.trim();
  const body = own(text).normalize("NFC");
  const sentences = [
    title,
    ...body
      .split(/\n{2,}|(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])|\n(?=\s*[-•*])/u)
      .map((x) => x.replace(/\s+/g, " ").trim())
      .filter((x) => x.length > 3 && x.length < 900),
  ].slice(0, 200);
  const about = fold(title);
  const today = wallOf(now, zone).day;
  let best: (Hint & { score: number }) | undefined;
  const days = new Set<string>();
  for (const [i, sentence] of sentences.entries()) {
    const s = fold(sentence);
    if (not.test(s)) continue;
    const meets = meet.test(s + " "),
      owes = owed.test(s);
    if (!meets && !owes && !(meet.test(about + " ") || owed.test(about)))
      continue;
    for (const h of readWhen(sentence, now, zone)) {
      // An hour without a day says too little in someone else's words.
      if (h.unsure && h.spans.length === 1 && !h.time.allDay) continue;
      const day = h.time.allDay
        ? readDay(h.time.from)!
        : wallOf(h.time.start, zone).day;
      if (day < today || day > today + 400) continue;
      if (!h.time.allDay && h.time.start <= now) continue;
      const due = owes && (!meets || h.time.allDay);
      if (!meets && !owes && h.time.allDay) continue;
      const score =
        (meets || owes ? 4 : 0) +
        (h.time.allDay ? 0 : 3) +
        (i === 0 ? 1 : 0) -
        (h.unsure ? 2 : 0);
      if (meets || owes) days.add(dayText(day));
      if (!best || score > best.score)
        best = {
          score,
          title: title.slice(0, 200),
          kind: due ? "due" : "event",
          time: h.time,
          quote: sentence.slice(0, 220),
          ...(h.unsure ||
          /\b(?:gmt|utc|hora de|cet|cest|est|edt|pst|pdt|cot|time zone|huso)\b/.test(
            s,
          )
            ? { unsure: true }
            : {}),
        };
    }
  }
  if (!best) return;
  const { score: _, ...hint } = best;
  // Several days are a choice, not a date.
  return days.size > 1 && hint.kind === "event"
    ? { ...hint, unsure: true }
    : hint;
}
export type Order = {
  title: string;
  kind: Kind;
  time?: Time;
  alerts: number[];
};
/** "Recuérdame llamar a Ana el jueves a las 3", without asking a model. */
export function spokenReminder(
  text: string,
  now = Date.now(),
  zone = here(),
): Order | undefined {
  const t = text.normalize("NFC").trim();
  const s = fold(t);
  const ask =
    /^(?:clara[,:]?\s+)?(?:por favor[,]?\s+|please[,]?\s+)?(recuerdame|acuerdame|recordarme|ponme un recordatorio(?: para| de)?|remind me(?: to| about)?|set a reminder(?: to| for)?)\b[:,]?\s*(?:que |de )?/.exec(
      s,
    );
  if (!ask || t.length > 300 || /\n/.test(t)) return;
  // About a message or a rule, a model understands it better.
  if (
    /\b(?:este correo|this (?:email|message)|cada vez|every time|cuando (?:llegue|me escriba)|when)\b/.test(
      s,
    )
  )
    return;
  const heard = readWhen(t, now, zone);
  if (heard.length > 1) return;
  const [h] = heard;
  let rest = t;
  for (const [a, b] of [
    ...(h?.spans ?? []),
    [0, ask[0].length] as [number, number],
  ].sort((x, y) => y[0] - x[0]))
    rest = rest.slice(0, a) + " " + rest.slice(b);
  const title = rest
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(
      /(?:^|\s)(?:el|la|los|para el|para|on|at|a|de|en|the|by)\s*[.,]?$/i,
      "",
    )
    .replace(/^(?:el|on|to|que|para|a las)\s+(?=\S)/i, "")
    .replace(/[\s,.;:]+$/, "")
    .trim();
  if (title.length < 2) return;
  return {
    title: title[0].toUpperCase() + title.slice(1),
    kind: "reminder",
    ...(h
      ? { time: h.time.allDay ? h.time : { ...h.time, end: h.time.start } }
      : {}),
    alerts: [0],
  };
}
