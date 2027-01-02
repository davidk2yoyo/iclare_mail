// SPDX-License-Identifier: Apache-2.0
/** Read one JSON object even when a model adds a sentence or a code block. */
export function jsonIn(answer: string): unknown {
  const start = answer.indexOf("{"),
    end = answer.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("json");
  return JSON.parse(answer.slice(start, end + 1));
}
/** Keep only the known fields. Extra keys never reach the app. */
export function pick(v: unknown, keys: readonly string[]) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(
    keys.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]),
  );
}
const unsafe = /[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/;
const realDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
/** Text for the screen: no control or direction-changing characters. */
const plain = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, "")
        .trim()
        .slice(0, max)
    : "";
// Some models write "1, 2" or 3 where a list was asked for.
const ids = (v: unknown, max: number) =>
  [
    ...new Set(
      (Array.isArray(v)
        ? v
        : ["string", "number"].includes(typeof v)
          ? String(v).split(/[\s,;]+/)
          : []
      ).map((x) => String(x).trim()),
    ),
  ]
    .filter((x) => /^\d{1,6}$/.test(x))
    .slice(0, max);
export const groups = ["urgent", "reply", "pay", "info"] as const;
export type Group = (typeof groups)[number];
export type Item = { id: string; group: Group; summary: string; due: string };
/** One line per message of a batch. Broken entries are left out. */
export function readItems(v: unknown): Item[] | undefined {
  const o = pick(v, ["items"]);
  if (!o || !Array.isArray(o.items)) return;
  const seen = new Set<string>();
  const items = o.items.slice(0, 40).flatMap((raw): Item[] => {
    const x = pick(raw, ["id", "group", "summary", "due"]);
    const [id] = ids([x?.id], 1);
    const summary = plain(x?.summary, 400);
    if (!id || !summary || seen.has(id)) return [];
    seen.add(id);
    const due = plain(x?.due, 10);
    return [
      {
        id,
        group: groups.find((g) => g === x?.group) ?? "info",
        summary,
        due: realDate(due) ? due : "",
      },
    ];
  });
  return items.length ? items : undefined;
}
export const ranges = ["pending", "today", "unread", "week", "all"] as const;
export type Range = (typeof ranges)[number];
export const deeds = [
  "move",
  "archive",
  "trash",
  "read",
  "unread",
  "star",
  "unstar",
  "folder",
  "filter",
] as const;
// The same order in Spanish, or with the usual synonym.
const alias: Record<(typeof deeds)[number], string[]> = {
  move: ["mover", "label", "etiquetar"],
  archive: ["archivar"],
  trash: ["papelera", "delete", "borrar", "eliminar"],
  read: ["mark_read", "leer", "leído"],
  unread: ["mark_unread", "no leído"],
  star: ["destacar", "flag"],
  unstar: ["unflag"],
  folder: ["create_folder", "carpeta", "crear carpeta"],
  filter: ["create_filter", "filtro", "crear filtro"],
};
/** Something the person asked to change. It is shown before it happens. */
export type Deed = {
  do: (typeof deeds)[number];
  mails: string[];
  folder: string;
  from: string;
  subject: string;
  contains: string;
};
export type Find = {
  text: string;
  from: string;
  subject: string;
  since: string;
  before: string;
  folder: string;
  unread: boolean;
};
/** A new message. The person sees it before anything leaves. */
export type Letter = { to: string; cc: string; subject: string; text: string };
/** A change in the calendar. The person sees it before it is saved. */
export type Plot = {
  do: "add" | "change" | "remove" | "done";
  code: string;
  title: string;
  kind: "event" | "reminder" | "due" | "";
  date: string;
  time: string;
  end: string;
  place: string;
  repeat: "day" | "week" | "month" | "year" | "";
  alert?: number;
  mail: string;
};
export type Turn = {
  search?: Find;
  /** Days of the calendar to look at, and the length of a free time. */
  agenda?: { since: string; before: string; minutes: number };
  events?: Plot[];
  write?: Letter;
  /** A tool of another service, by its exact name in the list. */
  tool?: { name: string; input: Record<string, unknown> };
  actions: Deed[];
  answer: string;
  read: string[];
  show: string[];
  reply: string;
  note: string;
  digest: Range | "";
};
const one = <T extends string>(all: readonly T[], v: string) =>
  all.find((x) => x === v);
/** 9:30, 09:30 or 9:30 h. */
const clock = (s: string) => {
  const m = /^(\d{1,2}):(\d\d)/.exec(s);
  return m && +m[1] < 24 && +m[2] < 60
    ? m[1].padStart(2, "0") + ":" + m[2]
    : "";
};
export function readPlot(raw: unknown): Plot | undefined {
  const x = pick(raw, [
    "do",
    "code",
    "title",
    "kind",
    "date",
    "time",
    "end",
    "place",
    "repeat",
    "alert",
    "mail",
  ]);
  if (!x) return;
  const word = (k: string, n: number) =>
    plain(typeof x[k] === "number" ? String(x[k]) : x[k], n).replace(
      /\s+/g,
      " ",
    );
  const what = one(
    ["add", "change", "remove", "done"] as const,
    word("do", 12),
  );
  const date = word("date", 10),
    alert = word("alert", 6);
  const plot: Plot = {
    do: what ?? "add",
    code: /^E\d{1,4}$/i.test(word("code", 8))
      ? word("code", 8).toUpperCase()
      : "",
    title: word("title", 300),
    kind: one(["event", "reminder", "due"] as const, word("kind", 12)) ?? "",
    date: realDate(date) ? date : "",
    time: clock(word("time", 12)),
    end: clock(word("end", 12)),
    place: word("place", 400),
    repeat:
      one(["day", "week", "month", "year"] as const, word("repeat", 8)) ?? "",
    ...(/^\d+$/.test(alert) && +alert <= 40320 ? { alert: +alert } : {}),
    mail: ids([x.mail], 1)[0] ?? "",
  };
  return what && (what === "add" ? plot.title && plot.date : plot.code)
    ? plot
    : undefined;
}
/** What the assistant may ask for: text, and messages by their number. */
export function readTurn(v: unknown): Turn | undefined {
  const o = pick(v, [
    "answer",
    "read",
    "show",
    "reply",
    "note",
    "digest",
    "search",
    "actions",
    "write",
    "tool",
    "agenda",
    "events",
  ]);
  if (!o) return;
  const words = (x: Record<string, unknown> | undefined, k: string, n = 160) =>
    plain(x?.[k], n).replace(/\s+/g, " ");
  const q = pick(o.search, [
    "text",
    "from",
    "subject",
    "since",
    "before",
    "folder",
    "unread",
  ]);
  const date = (k: string) => (realDate(words(q, k)) ? words(q, k) : "");
  const search: Find = {
    text: words(q, "text"),
    from: words(q, "from"),
    subject: words(q, "subject"),
    since: date("since"),
    before: date("before"),
    folder: words(q, "folder", 200),
    unread: q?.unread === true || q?.unread === "true",
  };
  const actions = (Array.isArray(o.actions) ? o.actions : [])
    .slice(0, 25)
    .flatMap((raw): Deed[] => {
      const x = pick(raw, [
        "do",
        "mails",
        "folder",
        "from",
        "subject",
        "contains",
      ]);
      const said = words(x, "do", 30).toLowerCase();
      const what = deeds.find((d) => d === said || alias[d].includes(said));
      if (!x || !what) return [];
      const deed: Deed = {
        do: what,
        mails: ids(x.mails, 100),
        folder: words(x, "folder", 200),
        from: words(x, "from"),
        subject: words(x, "subject"),
        contains: words(x, "contains"),
      };
      const complete =
        what === "folder"
          ? deed.folder
          : what === "filter"
            ? deed.folder && (deed.from || deed.subject || deed.contains)
            : deed.mails.length && (what !== "move" || deed.folder);
      return complete ? [deed] : [];
    });
  const w = pick(o.write, ["to", "cc", "subject", "text"]);
  const write: Letter = {
    to: words(w, "to", 1000),
    cc: words(w, "cc", 1000),
    subject: words(w, "subject", 300),
    text: plain(w?.text, 12000),
  };
  const asked = pick(o.tool, ["name", "input"]);
  const tool = words(asked, "name", 200);
  let input: unknown = asked?.input;
  if (typeof input === "string")
    try {
      input = input.trim() ? JSON.parse(input) : {};
    } catch {
      input = undefined;
    }
  const usable = !!input && typeof input === "object" && !Array.isArray(input);
  const g = pick(o.agenda, ["since", "before", "minutes"]);
  const since = words(g, "since", 10),
    before = words(g, "before", 10);
  const length = Number(g?.minutes) || 0;
  const look = realDate(since) && {
    since,
    before:
      realDate(before) && before > since
        ? before
        : new Date(Date.parse(since) + 86400000).toISOString().slice(0, 10),
    minutes: length >= 5 && length <= 720 ? Math.round(length) : 0,
  };
  const plots = (Array.isArray(o.events) ? o.events : [])
    .slice(0, 12)
    .map(readPlot)
    .filter((p): p is Plot => !!p);
  const turn: Turn = {
    ...(look ? { agenda: look } : {}),
    ...(plots.length ? { events: plots } : {}),
    ...(Object.values(search).some(Boolean) ? { search } : {}),
    ...(write.to ? { write } : {}),
    ...(tool && usable
      ? { tool: { name: tool, input: input as Record<string, unknown> } }
      : {}),
    actions,
    answer: plain(o.answer, 4000),
    read: ids(o.read, 5),
    show: ids(o.show, 30),
    reply: ids([o.reply], 1)[0] ?? "",
    note: plain(o.note, 1000),
    digest: ranges.find((r) => r === o.digest) ?? "",
  };
  return turn.answer ||
    turn.read.length ||
    turn.show.length ||
    turn.reply ||
    turn.search ||
    turn.write ||
    turn.tool ||
    turn.agenda ||
    turn.events ||
    turn.actions.length ||
    turn.digest
    ? turn
    : undefined;
}
export type Digest = {
  type: string;
  summary: string;
  request: string;
  due: string;
  draft: string;
  folder: string;
  /** Numbers of the questions answered with yes. */
  yes: string[];
};
/** What a model may say about one message. It is text, never an action. */
export function readDigest(v: unknown): Digest | undefined {
  const o = pick(v, [
    "type",
    "summary",
    "request",
    "due",
    "draft",
    "folder",
    "yes",
  ]);
  if (!o || typeof o.summary !== "string" || !o.summary.trim()) return;
  const text = (k: string, max: number) =>
    typeof o[k] === "string" && !unsafe.test(o[k])
      ? (o[k] as string).trim().slice(0, max)
      : "";
  const due = text("due", 10);
  return {
    type: ["invoice", "meeting", "client", "news", "general"].includes(
      String(o.type),
    )
      ? String(o.type)
      : "general",
    summary: text("summary", 900),
    request: text("request", 400),
    due: realDate(due) ? due : "",
    draft: text("draft", 6000),
    folder: text("folder", 512),
    yes: ids(o.yes, 24),
  };
}
