// SPDX-License-Identifier: Apache-2.0
// Conversation about the inbox. No network here: the screen decides what is sent.
import type { Span } from "./periods.ts";
import type { Deed, Item, Letter, Plot, Range } from "./agent-contract.ts";
import type { Draft, Entry } from "./calendar.ts";
import { here, momentOf, readDay, wallOf } from "./moments.ts";
export type Mail = {
  id: string;
  from: string;
  sender?: string;
  subject: string;
  date?: number | null;
  unread?: boolean;
  epoch: string;
  /** Only for messages found outside the synced inbox. */
  folder?: string;
  robot?: boolean;
  a: { id: string; address: string; kind: string };
};
export type Piece = {
  key: string;
  ref: string;
  from: string;
  address: string;
  subject: string;
  /** The person left it out. */
  out?: boolean;
};
export type Step = {
  do: Deed["do"];
  mails: Piece[];
  account: string;
  folder: string;
  fresh?: boolean;
  from: string;
  subject: string;
  contains: string;
  /** For a filter: how many inbox messages match, and whether to move them. */
  count?: number;
  ticket?: string;
  examples?: { from: string; subject: string }[];
  existing?: boolean;
  /** For a filter: the same mail in other folders, only if the person asks. */
  others?: Piece[];
  otherwhere?: boolean;
  savedFilter?: string;
  off?: boolean;
};
export type Plan = {
  steps: Step[];
  state: "ask" | "doing" | "done" | "part" | "no" | "undone";
  undo: string[];
  note?: string;
};
export type Said = {
  who: "user" | "ai";
  text?: string;
  /** Message keys, in the order shown. */
  mails?: string[];
  draft?: { key: string; text: string; cut?: boolean };
  digest?: {
    range: Range;
    /** A longer period, looked up in the mailbox instead of the loaded list. */
    span?: Span;
    keys: string[];
    more: number;
  };
  plan?: Plan;
  /** A new message, already waiting for the person's click. */
  mail?: Letter & { draft: string };
  /** Several people share the name: the person chooses. */
  pick?: { name: string; people: Person[]; mail: Letter; done?: boolean };
  /** Changes in the calendar, waiting for the person. */
  events?: Offer[];
  /** Outside tools used for this answer. */
  used?: string[];
};
/** One change in the calendar, as the person sees it. */
export type Offer = {
  do: Plot["do"];
  draft: Draft;
  /** The event it changes, and which time of a series. */
  id?: string;
  key?: string;
  repeats?: boolean;
  state: "ask" | "doing" | "done" | "no" | "undone" | "failed";
  undo?: string;
};
/** What Clara asked for, over the event that is already there. */
export function offerOf(
  plot: Plot,
  known: Map<string, Entry>,
  mail?: Mail,
  zone = here(),
): Offer | undefined {
  const old = plot.code ? known.get(plot.code) : undefined;
  if (plot.do !== "add" && (!old || old.readOnly)) return;
  const was = old?.time;
  const date =
    plot.date ||
    (was && (was.allDay ? was.from : dayOf(was.start, was.zone))) ||
    "";
  const day = readDay(date);
  if (day === undefined) return;
  const minutes = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3);
  const at = plot.time
    ? minutes(plot.time)
    : was && !was.allDay
      ? Math.floor(wallOf(was.start, was.zone).sec / 60)
      : undefined;
  let time: Draft["time"];
  const kind = plot.kind || old?.kind || "event";
  if (at === undefined) time = { allDay: true, from: date, to: date };
  else {
    const z = was && !was.allDay && !plot.time ? was.zone : zone;
    const start = momentOf({ day, sec: at * 60 }, z);
    const length =
      was && !was.allDay && !plot.end
        ? was.end - was.start
        : plot.end
          ? ((minutes(plot.end) - at + 1440) % 1440) * 60000
          : kind === "reminder"
            ? 0
            : 3600000;
    time = { allDay: false, start, end: start + length, zone: z };
  }
  const draft: Draft = {
    title: plot.title || old?.title || "",
    kind,
    time,
    calendar: old?.calendar ?? "mine",
    alerts:
      plot.alert !== undefined
        ? [plot.alert]
        : (old?.alerts ?? [kind === "event" && at !== undefined ? 10 : 0]),
    ...(plot.place || old?.place ? { place: plot.place || old?.place } : {}),
    ...(old?.note ? { note: old.note } : {}),
    ...(old?.link ? { link: old.link } : {}),
    ...(old?.people ? { people: old.people } : {}),
    ...(plot.repeat
      ? { repeat: { every: plot.repeat, step: 1 } }
      : old?.repeat
        ? { repeat: old.repeat }
        : {}),
    ...(old?.source
      ? { source: old.source }
      : mail
        ? {
            source: {
              account: mail.a.id,
              folder: mail.folder ?? "INBOX",
              epoch: mail.epoch,
              message: mail.id,
              subject: mail.subject,
              sender: mail.sender ?? "",
            },
          }
        : {}),
  };
  return {
    do: plot.do,
    draft,
    ...(old ? { id: old.id, key: old.key, repeats: old.key !== old.id } : {}),
    state: "ask",
  };
}
const dayOf = (ms: number, zone: string) => {
  const d = new Date(wallOf(ms, zone).day * 86400000);
  return d.toISOString().slice(0, 10);
};
/** The calendar in lines, with a code for each event. */
export function agendaText(
  known: Map<string, Entry>,
  entries: Entry[],
  free: { start: number; end: number }[],
  es: boolean,
  max: number,
) {
  const o = { weekday: "short", hour: "2-digit", minute: "2-digit" } as const;
  const clock = (ms: number, zone?: string) =>
    new Date(ms).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: zone,
    });
  const named = (s: string) =>
    new Date(s + "T12:00:00Z").toLocaleDateString(es ? "es" : "en", {
      weekday: o.weekday,
      timeZone: "UTC",
    });
  const codes = new Map([...known].map(([code, e]) => [e.key, code]));
  const zone = here();
  const lines: string[] = [];
  let size = 0;
  for (const e of entries) {
    let code = codes.get(e.key);
    if (!code) {
      code = "E" + (known.size + 1);
      codes.set(e.key, code);
    }
    known.set(code, e);
    const t = e.time;
    const day = t.allDay ? t.from : dayOf(t.start, zone);
    const text = [
      code,
      day +
        " " +
        named(day) +
        (t.allDay
          ? t.to > t.from
            ? " – " + t.to
            : ""
          : " " + clock(t.start) + "–" + clock(t.end)),
      line(e.title, 120),
      e.kind === "reminder"
        ? es
          ? "recordatorio"
          : "reminder"
        : e.kind === "due"
          ? es
            ? "vencimiento"
            : "due"
          : "",
      e.place ? line(e.place, 80) : "",
      e.state === "waiting"
        ? es
          ? "sin responder"
          : "not answered"
        : e.state === "cancelled"
          ? es
            ? "cancelado"
            : "cancelled"
          : "",
      e.done ? (es ? "hecho" : "done") : "",
      e.people?.length
        ? e.people
            .slice(0, 4)
            .map((p) => p.name || p.address)
            .join(", ")
        : "",
      e.readOnly ? (es ? "solo lectura" : "read only") : "",
    ]
      .filter(Boolean)
      .join(" | ");
    if (size + text.length > max) break;
    size += text.length + 1;
    lines.push(text);
  }
  return [
    lines.join("\n") || (es ? "(sin eventos)" : "(no events)"),
    free.length
      ? (es ? "Huecos libres:\n" : "Free times:\n") +
        free
          .map((f) => {
            const d = dayOf(f.start, zone);
            return (
              d + " " + named(d) + " " + clock(f.start) + "–" + clock(f.end)
            );
          })
          .join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export type Person = { name: string; address: string };
/** A service connected to Clara, as the screen receives it. */
export type Link = {
  id: string;
  name: string;
  kind: "web" | "program";
  where: string;
  on: boolean;
  needs?: "sign" | "client";
  tools: {
    name: string;
    title: string;
    description: string;
    input: string;
    reads: boolean;
    use: "off" | "ask" | "auto";
  }[];
  uses: { tool: string; title: string; at: number; ok: boolean }[];
};
export type Tool = Link["tools"][number] & {
  key: string;
  link: string;
  from: string;
  where: string;
};
/** Every tool in use, with a name the assistant can write. */
export function kitOf(links: Link[]): Tool[] {
  const taken = new Set<string>();
  return links
    .filter((l) => l.on && !l.needs)
    .flatMap((l) => {
      const base =
        l.name
          .normalize("NFD")
          .replace(/\p{M}/gu, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "") || "tool";
      let slug = base;
      for (let n = 2; taken.has(slug); n++) slug = base + n;
      taken.add(slug);
      return l.tools
        .filter((x) => x.use !== "off")
        .map((x) => ({
          ...x,
          key: slug + "." + x.name,
          link: l.id,
          from: l.name,
          where: l.where,
        }));
    });
}
/** One line per tool. When they do not fit, only their names. */
export function kitText(kit: Tool[], max: number, es: boolean) {
  if (!kit.length) return "";
  const head = es ? "Herramientas conectadas:" : "Connected tools:";
  const full = kit.map(
    (x) =>
      "- " +
      x.key +
      "(" +
      x.input +
      ")" +
      (x.description ? ": " + x.description.slice(0, 200) : ""),
  );
  const out: string[] = [];
  let left = max - head.length;
  // Names first, so that none disappears; details while there is room.
  const names = kit.map((x) => "- " + x.key);
  left -= names.reduce((n, s) => n + s.length + 1, 0);
  kit.forEach((_, i) => {
    const extra = full[i].length - names[i].length;
    if (left - extra >= 0) {
      left -= extra;
      out.push(full[i]);
    } else out.push(names[i]);
  });
  return (head + "\n" + out.join("\n")).slice(0, max);
}
/** The latest message Clara wrote here, to replace it instead of adding one. */
export const lastMail = (talk: Talk) =>
  [...talk.said].reverse().find((s) => s.mail)?.mail;
export type Talk = {
  said: Said[];
  /** Numbers stay the same during a conversation even if new mail arrives. */
  numbers: Map<string, number>;
  read: Map<string, Omit<Item, "id">>;
  /** Messages found by searching, outside the list on screen. */
  found: Map<string, Mail>;
  /** Events Clara has looked at, by the code she uses for them. */
  plots: Map<string, Entry>;
};
export const newTalk = (): Talk => ({
  said: [],
  numbers: new Map(),
  read: new Map(),
  found: new Map(),
  plots: new Map(),
});
export const mailKey = (m: Mail) =>
  JSON.stringify(
    m.folder && m.folder !== "INBOX"
      ? [m.a.id, m.epoch, m.id, m.folder]
      : [m.a.id, m.epoch, m.id],
  );
/** The id used by the mail tools. */
export const mailRef = (m: Mail) =>
  [
    m.a.id.slice(0, 12),
    m.epoch,
    encodeURIComponent(m.id),
    m.folder ?? "INBOX",
  ].join(":");
const alike = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
export type Shelf = { path: string; name: string; role: string };
/** Turns what the assistant asked for into steps the person can review. */
export function planOf(
  talk: Talk,
  rows: Mail[],
  deeds: Deed[],
  shelves: Record<string, Shelf[]>,
  main?: string,
): Step[] {
  if (main) rows = rows.filter((m) => m.a.id === main);
  const taken = new Set<string>();
  const steps: Step[] = [];
  const known = (account: string, name: string) =>
    (shelves[account] ?? []).find((f) => alike(f.path, name)) ??
    (shelves[account] ?? []).find((f) => alike(f.name, name));
  const add = (d: Deed, account: string, mails: Mail[]) => {
    const named = d.folder && known(account, d.folder);
    steps.push({
      do: d.do,
      account,
      mails: mails.map((m) => ({
        key: mailKey(m),
        ref: mailRef(m),
        from: m.from || m.sender || "",
        address: m.sender || (m.from.includes("@") ? m.from : ""),
        subject: m.subject,
      })),
      folder: named ? named.path : d.folder,
      ...(d.folder && !named ? { fresh: true } : {}),
      from: d.from,
      subject: d.subject,
      contains: d.contains,
      ...(d.do === "filter" ? { existing: true } : {}),
    });
  };
  const imap = Object.keys(shelves).filter((id) => !main || id === main);
  for (const d of deeds) {
    const mails = byNumbers(talk, rows, d.mails).filter(
      (m) => m.a.kind === "imap",
    );
    if (d.do === "filter" || d.do === "folder") {
      const hit = (m: Mail) =>
        m.a.kind === "imap" &&
        (!d.from ||
          [m.from, m.sender]
            .join(" ")
            .toLowerCase()
            .includes(d.from.toLowerCase())) &&
        (!d.subject ||
          m.subject.toLowerCase().includes(d.subject.toLowerCase()));
      const from = mails.length
        ? mails
        : d.do === "filter"
          ? rows.filter(hit)
          : [];
      const accounts = [...new Set(from.map((m) => m.a.id))];
      const fallback = main && imap.includes(main) ? main : imap[0];
      for (const id of accounts.length ? accounts : fallback ? [fallback] : [])
        if (d.do === "filter" || !known(id, d.folder)) add(d, id, []);
      continue;
    }
    // Moving is exclusive: the first folder proposed keeps the message.
    const leaves = ["move", "archive", "trash"].includes(d.do);
    const free = mails.filter((m) => {
      const key = mailKey(m);
      if (!leaves) return true;
      if (taken.has(key)) return false;
      taken.add(key);
      return true;
    });
    for (const id of new Set(free.map((m) => m.a.id)))
      add(
        d,
        id,
        free.filter((m) => m.a.id === id),
      );
  }
  return steps;
}
/** Senders worth a filter after moving their mail by hand. */
export function always(plan: Plan): Step[] {
  const out = new Map<string, Step>();
  for (const s of plan.steps)
    if (s.do === "move" && !s.off)
      for (const m of s.mails)
        if (!m.out && m.address) {
          const key = s.account + " " + m.address.toLowerCase();
          if (!out.has(key))
            out.set(key, {
              do: "filter",
              mails: [],
              account: s.account,
              folder: s.folder,
              from: m.address,
              subject: "",
              contains: "",
              existing: true,
            });
        }
  return [...out.values()].slice(0, 12);
}
export function numberOf(talk: Talk, key: string) {
  let n = talk.numbers.get(key);
  if (!n) talk.numbers.set(key, (n = talk.numbers.size + 1));
  return n;
}
/** Only numbers that were in the list lead to a message. */
export function byNumbers<M extends Mail>(
  talk: Talk,
  rows: M[],
  wanted: string[],
) {
  const found = new Map(
    rows.map((m) => [String(talk.numbers.get(mailKey(m))), m]),
  );
  return wanted.flatMap((n) => found.get(n) ?? []);
}
const day = (n?: number | null) => {
  if (!n) return "";
  const d = new Date(n);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
const line = (s: string, max: number) =>
  s.replace(/\s+/g, " ").trim().slice(0, max);
/** Newest first, as many as fit. */
export function mailList(talk: Talk, rows: Mail[], max: number, es: boolean) {
  const lines: string[] = [];
  let size = 0;
  for (const m of rows) {
    const known = talk.read.get(mailKey(m));
    const text = [
      numberOf(talk, mailKey(m)),
      day(m.date),
      line(m.a.address, 60),
      line(m.from || m.sender || "", 60),
      line(m.subject, 120),
      m.folder && m.folder !== "INBOX" ? "[" + line(m.folder, 60) + "]" : "",
      m.unread ? (es ? "sin leer" : "unread") : "",
      known ? known.group + ": " + line(known.summary, 200) : "",
      known?.due ? (es ? "límite " : "due ") + known.due : "",
    ]
      .filter(Boolean)
      .join(" | ");
    if (size + text.length + 1 > max) break;
    size += text.length + 1;
    lines.push(text);
  }
  return { text: lines.join("\n"), count: lines.length };
}
function told(p: Plan, es: boolean) {
  const what = p.steps
    .map(
      (s) =>
        s.do +
        (s.mails.length ? " " + s.mails.length : "") +
        (s.from || s.subject || s.contains
          ? " " + [s.from, s.subject, s.contains].filter(Boolean).join(" ")
          : "") +
        (s.folder ? " → " + s.folder : ""),
    )
    .join("; ")
    .slice(0, 700);
  const state = {
    ask: ["Proposed, waiting", "Propuesto, sin aprobar"],
    doing: ["In progress", "En curso"],
    done: ["Done", "Hecho"],
    part: ["Partly done", "Hecho en parte"],
    no: ["Rejected by the user", "Rechazado por el usuario"],
    undone: ["Undone", "Deshecho"],
  }[p.state][es ? 1 : 0];
  return state + ": " + what;
}
/** The latest turns that fit, oldest first. */
export function history(talk: Talk, es: boolean, max = 7000) {
  const parts: string[] = [];
  let size = 0;
  for (const s of [...talk.said].reverse()) {
    const text = [
      (s.who === "user"
        ? es
          ? "Usuario: "
          : "User: "
        : es
          ? "Asistente: "
          : "Assistant: ") + (s.text ?? "").slice(0, 1500),
      (s.mails ?? s.digest?.keys)?.length
        ? (es ? "Mostrados en orden: " : "Shown in order: ") +
          (s.mails ?? s.digest!.keys)
            .slice(0, 40)
            .map((k) => numberOf(talk, k))
            .join(", ")
        : "",
      s.plan ? told(s.plan, es) : "",
      s.draft
        ? (es ? "Respuesta preparada para " : "Reply prepared for ") +
          numberOf(talk, s.draft.key) +
          ": " +
          s.draft.text.slice(0, 1500)
        : "",
      s.mail
        ? (es ? "Correo preparado para " : "Message prepared for ") +
          s.mail.to +
          (es ? ", asunto: " : ", subject: ") +
          s.mail.subject +
          "\n" +
          s.mail.text.slice(0, 2500)
        : "",
      s.events
        ? s.events
            .map(
              (x) =>
                ({
                  ask: es
                    ? "Propuesto en el calendario"
                    : "Proposed in the calendar",
                  doing: es ? "En curso" : "In progress",
                  done: es ? "Hecho en el calendario" : "Done in the calendar",
                  no: es ? "Rechazado" : "Rejected",
                  undone: es ? "Deshecho" : "Undone",
                  failed: es ? "No se pudo" : "It failed",
                })[x.state] +
                ": " +
                x.do +
                " " +
                x.draft.title +
                " " +
                (x.draft.time.allDay
                  ? x.draft.time.from
                  : new Date(x.draft.time.start).toLocaleString(
                      es ? "es" : "en",
                    )),
            )
            .join("\n")
        : "",
      s.pick
        ? (es ? "Hay varias personas: " : "Several people fit: ") +
          s.pick.people.map((p) => p.name + " <" + p.address + ">").join(", ")
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (size + text.length > max) break;
    size += text.length + 1;
    parts.unshift(text);
  }
  return parts.join("\n");
}
export function inRange(rows: Mail[], range: Range, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === "week" || range === "pending")
    start.setDate(start.getDate() - 6);
  // Pending: this week, and what nobody has opened in the last month.
  if (range === "pending")
    return rows.filter(
      (m) =>
        (m.date ?? 0) >= start.getTime() ||
        (m.unread && !m.robot && (m.date ?? 0) >= now - 30 * 86400000),
    );
  return rows.filter(
    (m) =>
      range === "all" ||
      (range === "unread" ? m.unread : (m.date ?? 0) >= start.getTime()),
  );
}
/** What the person wrote, without the quoted thread or endless links. */
export function excerpt(text: string, max: number) {
  const cut = text.search(
    /^(?:El .{4,120} escribió:|On .{4,120} wrote:|-{2,} ?(?:Mensaje original|Original Message))/im,
  );
  return (cut > 40 ? text.slice(0, cut) : text)
    .split("\n")
    .filter((l) => !/^\s*>/.test(l))
    .join("\n")
    .replace(/https?:\/\/\S{40,}/g, "[…]")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, max);
}
export function batches<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
/** Run jobs two at a time. `stop` prevents new ones from starting. */
export async function pairs<T>(
  list: T[],
  work: (item: T) => Promise<void>,
  stop: () => boolean,
) {
  const queue = [...list];
  await Promise.all(
    [0, 1].map(async () => {
      while (queue.length && !stop()) await work(queue.shift()!);
    }),
  );
}
