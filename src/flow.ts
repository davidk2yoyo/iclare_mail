// SPDX-License-Identifier: Apache-2.0
// An automation as it is drawn: one start, then blocks from top to bottom.
// A question splits the way in two. The server runs exactly this structure.

/** What a question looks at. The first three need only the message list. */
export const looks = [
  "either",
  "sender",
  "subject",
  "text",
  "pdf",
  "ai",
] as const;
/** Also by the clock, chosen only by the person. */
export type Look = (typeof looks)[number] | "hours";
/** The hours someone works. The question is whether it arrives outside them. */
export type Hours = { days: number[]; from: string; to: string };
export type Ask = {
  look: Look;
  hours?: Hours;
  words: string[];
  not?: string[];
  question?: string;
};
export const deedsOf = [
  "summary",
  "extract",
  "sort",
  "move",
  "archive",
  "label",
  "star",
  "read",
  "remind",
  "event",
  "alarm",
  "deadline",
  "reply",
  "report",
  "send",
  "forward",
  "mail",
  "hook",
] as const;
export type Do = (typeof deedsOf)[number];
export type Act = {
  id: string;
  do: Do;
  /** Folder or label. */
  to?: string;
  /** Reminder: days before the due date, or days from now. */
  when?: "due" | "later";
  days?: number;
  /** Calendar alert in minutes before the date, or use days for whole days. */
  minutes?: number;
  /** Insert free times in reply or mail. Duration is in minutes. */
  slots?: number;
  duration?: number;
  /** What a reply should say, or what goes above a forwarded message. */
  note?: string;
  /** Exactly what is sent. Nobody rewrites it. */
  text?: string;
  subject?: string;
  /** Another app: its address, and whether it also gets a summary. */
  url?: string;
  brief?: boolean;
};
export type Fork = { id: string; ask: Ask; yes: Step[]; no: Step[] };
/** One result of a block made by the person, and what is done with it. */
export type Way = { id: string; name: string; hint?: string; steps: Step[] };
/** A block made by the person. Clara only chooses one of its results. */
export type Choice = {
  id: string;
  pick: { name: string; icon?: string; prompt?: string };
  ways: Way[];
};
export type Step = Act | Fork | Choice;
export type When = {
  on: "arrival" | "delay" | "schedule" | "before" | "after" | "due";
  /** Minutes before the start, or days before a due date. */
  minutes?: number;
  /** Match any of these words in the title. Ignore events without guests. */
  words?: string[];
  guests?: boolean;
  days?: number;
  weekdays?: number[];
  time?: string;
  catchUp?: boolean;
};
export type Grant = {
  provider: string;
  model: string;
  daily: number;
  revision?: string;
};
export type Flow = {
  name?: string;
  icon?: string;
  es: boolean;
  when: When;
  flow: Step[];
  instructions?: string;
  auto?: boolean;
  /** Messages a day that may leave without asking. */
  sends?: number;
  ai?: Grant;
};
export type Row = {
  from: string;
  sender?: string;
  subject: string;
  date?: number | null;
};

export const fresh = () => crypto.randomUUID().slice(0, 8);
export const isFork = (s: Step): s is Fork => "ask" in s;
export const isChoice = (s: Step): s is Choice => "pick" in s;
export const isAct = (s: Step): s is Act => "do" in s;
export const limits = { blocks: 60, depth: 4, words: 12, ways: 6 };
/** The ways that leave a block, each with its name. */
export const lanes = (s: Step): { side: string; list: Step[] }[] =>
  isFork(s)
    ? [
        { side: "yes", list: s.yes },
        { side: "no", list: s.no },
      ]
    : isChoice(s)
      ? s.ways.map((w) => ({ side: w.id, list: w.steps }))
      : [];
function onLanes(s: Step, change: (l: Step[], side: string) => Step[]): Step {
  return isFork(s)
    ? { ...s, yes: change(s.yes, "yes"), no: change(s.no, "no") }
    : isChoice(s)
      ? {
          ...s,
          ways: s.ways.map((w) => ({ ...w, steps: change(w.steps, w.id) })),
        }
      : s;
}
/** Every block, in reading order. */
export function blocks(list: Step[]): Step[] {
  return list.flatMap((s) => [s, ...lanes(s).flatMap((x) => blocks(x.list))]);
}
export const acts = (list: Step[]) => blocks(list).filter(isAct);
const deep = (list: Step[]): number =>
  Math.max(
    0,
    ...list.map((s) =>
      isAct(s) ? 0 : 1 + Math.max(0, ...lanes(s).map((x) => deep(x.list))),
    ),
  );
/** New block numbers, so that a copy is a drawing of its own. */
export const renumber = (list: Step[]): Step[] =>
  list.map((s) => {
    const next = onLanes({ ...s, id: fresh() }, renumber);
    return isChoice(next)
      ? { ...next, ways: next.ways.map((w) => ({ ...w, id: fresh() })) }
      : next;
  });
/** Steps that send something out of the mailbox. */
export const leaves = (d: Do) =>
  ["send", "forward", "mail", "hook"].includes(d);
/** Exactly what would leave, for the person to approve word by word. */
export const outgoing = (list: Step[]) =>
  acts(list)
    .filter((s) => leaves(s.do))
    .map(({ id, ...s }) => s);
/** Steps that change the mailbox and therefore wait for a yes. */
export const dated = (d: Do) => ["event", "alarm", "deadline"].includes(d);
export const calendarStart = (w: When) =>
  ["before", "after", "due"].includes(w.on);
export const writes = (d: Do) =>
  ["star", "read", "move", "archive", "sort"].includes(d) ||
  leaves(d) ||
  dated(d);
const shelves = ["move", "archive", "sort"];
/** Blocks that cannot work without a model. */
export const needsAi = (s: Step) =>
  isFork(s) ? s.ask.look === "ai" : isChoice(s) || s.do === "sort";
/** Blocks that are better with one. */
export const usesAi = (s: Step) =>
  needsAi(s) ||
  (isAct(s) &&
    (dated(s.do) ||
      ["summary", "extract", "reply", "report"].includes(s.do) ||
      !!s.brief));

/** The answer to a question, or nothing when the message must be read first. */
export function passes(ask: Ask, row: Row): boolean | undefined {
  if (ask.look === "hours") {
    const at = new Date(row.date ?? Date.now()),
      { days, from, to } = ask.hours!,
      now = at.toTimeString().slice(0, 5);
    return !days.includes(at.getDay()) || now < from || now >= to;
  }
  if (!["either", "sender", "subject"].includes(ask.look)) return;
  const from = (row.from + " " + (row.sender ?? "")).toLowerCase(),
    subject = row.subject.toLowerCase(),
    both = from + " " + subject;
  return says(
    ask,
    ask.look === "sender" ? from : ask.look === "subject" ? subject : both,
    both,
  );
}
export function says(ask: Ask, text: string, all = text) {
  const has = (s: string) => (w: string) => s.includes(w.toLowerCase());
  return (
    !ask.not?.some(has(all.toLowerCase())) &&
    (!ask.words.length || ask.words.some(has(text.toLowerCase())))
  );
}
/** False only when it is certain that nothing would be done. */
export function reaches(
  list: Step[],
  row: Row,
  fits: (s: Act) => boolean = () => true,
): boolean {
  for (const s of list) {
    if (isAct(s)) {
      if (fits(s)) return true;
      continue;
    }
    // Only Clara can tell, once she reads it.
    if (isChoice(s)) return true;
    const yes = passes(s.ask, row);
    return yes === undefined || reaches(yes ? s.yes : s.no, row, fits);
  }
  return false;
}
/** The reply that is certainly ahead, so that one reading is enough. */
export function replyAhead(list: Step[], row: Row): Act | undefined {
  for (const s of list) {
    if (isAct(s)) {
      if (s.do === "reply") return s;
      continue;
    }
    if (isChoice(s)) return;
    const yes = passes(s.ask, row);
    return yes === undefined ? undefined : replyAhead(yes ? s.yes : s.no, row);
  }
}

// ---- Checking what arrives from a window, a file or a model -------------
const hidden = /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/;
function need(x: unknown): asserts x {
  if (!x) throw Error("invalid");
}
function text(v: unknown, max: number) {
  if (v === undefined) return "";
  need(typeof v === "string" && v.length <= max && !hidden.test(v));
  return v.trim();
}
/** Several lines, as they will be sent. */
function lines(v: unknown, max: number) {
  if (v === undefined) return "";
  need(
    typeof v === "string" &&
      v.length <= max &&
      !hidden.test(v.replace(/[\n\t]/g, " ")),
  );
  return v.trim();
}
const mailbox =
  /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i;
/** Up to five addresses written by the person, or nothing if one is wrong. */
export function addresses(v = "") {
  const list = v
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map((x) => x.toLowerCase());
  return list.length <= 5 && list.every((x) => mailbox.test(x))
    ? [...new Set(list)]
    : [];
}
/** Encrypted, or a program on this same computer. */
export function webAddress(v = "") {
  try {
    const u = new URL(v.trim());
    return v.length <= 1000 &&
      !u.username &&
      !u.password &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)))
      ? u.href
      : "";
  } catch {
    return "";
  }
}
/** Something left to fill in must never be sent. */
const unfinished = /\{\{[^}]*\}\}|\[(?:PENDIENTE|PENDING|MISSING)[^\]]*\]/i;
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
const readyHours = (h?: Hours) =>
  !!h &&
  Array.isArray(h.days) &&
  h.days.length > 0 &&
  h.days.every((d) => whole(d, 0, 6)) &&
  clock.test(h.from) &&
  clock.test(h.to) &&
  h.from < h.to;
/** What is missing in a step that sends something. */
function lacks(s: Act, guests = false): "to" | "text" | "url" | undefined {
  if (guests && s.to?.trim()) return "to";
  if (!guests && ["forward", "mail"].includes(s.do) && !addresses(s.to).length)
    return "to";
  if (["send", "mail"].includes(s.do) && !s.text?.trim()) return "text";
  const body =
    s.do === "mail" && s.slots
      ? s.text?.replace(/\{\{(?:slots|huecos)\}\}/gi, "")
      : s.text;
  if (unfinished.test([body, s.note, s.subject].join("\n"))) return "text";
  if (s.do === "hook" && !webAddress(s.url)) return "url";
}
function words(v: unknown) {
  if (v === undefined) return [];
  need(Array.isArray(v) && v.length <= limits.words);
  return [...new Set(v.map((x) => text(x, 80)).filter(Boolean))];
}
const whole = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && Number(v) >= min && Number(v) <= max;
/** A clean copy with only the known fields. Anything odd is refused. */
export function checked(v: unknown): Flow {
  need(v && typeof v === "object");
  const p = v as Flow;
  need(typeof p.es === "boolean" && p.when && Array.isArray(p.flow));
  const w = p.when;
  need(calendarStart(w) || ["arrival", "delay", "schedule"].includes(w.on));
  let when: When;
  if (calendarStart(w)) {
    need(w.guests === undefined || typeof w.guests === "boolean");
    if (w.on === "before") need(whole(w.minutes, 0, 40320));
    if (w.on === "due" && w.days !== undefined) need(whole(w.days, 0, 365));
    const filter = words(w.words);
    when = {
      on: w.on,
      ...(w.on === "before" ? { minutes: w.minutes } : {}),
      ...(w.on === "due" && w.days !== undefined ? { days: w.days } : {}),
      ...(filter.length ? { words: filter } : {}),
      ...(w.guests ? { guests: true } : {}),
    };
  } else if (w.on === "delay") {
    need(whole(w.days, 1, 30));
    when = { on: "delay", days: w.days };
  } else if (w.on === "schedule") {
    need(
      Array.isArray(w.weekdays) &&
        w.weekdays.length &&
        w.weekdays.every((d) => whole(d, 0, 6)) &&
        typeof w.time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(w.time),
    );
    when = {
      on: "schedule",
      weekdays: [...new Set(w.weekdays)].sort(),
      time: w.time,
    };
  } else {
    need(w.catchUp === undefined || typeof w.catchUp === "boolean");
    when = { on: "arrival", ...(w.catchUp ? { catchUp: true } : {}) };
  }
  const seen = new Set<string>();
  const clean = (list: unknown, depth: number, shelf: boolean): Step[] => {
    need(Array.isArray(list) && depth <= limits.depth);
    return list.map((s: Step, i): Step => {
      need(s && typeof s === "object" && typeof s.id === "string");
      need(/^[a-z0-9-]{1,40}$/.test(s.id) && !seen.has(s.id));
      seen.add(s.id);
      need(seen.size <= limits.blocks);
      if (isChoice(s)) {
        need(!calendarStart(when));
        need(
          i === list.length - 1 &&
            s.pick &&
            Array.isArray(s.ways) &&
            s.ways.length &&
            s.ways.length <= limits.ways,
        );
        const name = text(s.pick.name, 60),
          prompt = text(s.pick.prompt, 800),
          icon = text(s.pick.icon, 20);
        need(name && /^[a-z]*$/.test(icon));
        return {
          id: s.id,
          pick: {
            name,
            ...(icon ? { icon } : {}),
            ...(prompt ? { prompt } : {}),
          },
          ways: s.ways.map((w) => {
            need(w && /^[a-z0-9-]{1,40}$/.test(w.id) && !seen.has(w.id));
            seen.add(w.id);
            const called = text(w.name, 60),
              hint = text(w.hint, 240);
            need(called);
            return {
              id: w.id,
              name: called,
              ...(hint ? { hint } : {}),
              steps: clean(w.steps, depth + 1, shelf),
            };
          }),
        };
      }
      if (isFork(s)) {
        // Nothing can follow a question: each way goes on by itself.
        need(
          i === list.length - 1 &&
            s.ask &&
            (looks.includes(s.ask.look as never) || s.ask.look === "hours"),
        );
        if (calendarStart(when))
          need(["subject", "either", "hours", "sender"].includes(s.ask.look));
        const { look } = s.ask,
          said = words(s.ask.words),
          not = words(s.ask.not),
          question = text(s.ask.question, 240);
        need(
          look === "ai"
            ? question
            : look === "hours"
              ? readyHours(s.ask.hours)
              : look === "pdf" || said.length || not.length,
        );
        const plain = ["ai", "pdf", "hours"].includes(look);
        return {
          id: s.id,
          ask: {
            look,
            words: plain ? [] : said,
            ...(not.length && !plain ? { not } : {}),
            ...(look === "ai" ? { question } : {}),
            ...(look === "hours"
              ? {
                  hours: {
                    days: [...new Set(s.ask.hours!.days)].sort(),
                    from: s.ask.hours!.from,
                    to: s.ask.hours!.to,
                  },
                }
              : {}),
          },
          yes: clean(s.yes, depth + 1, shelf),
          no: clean(s.no, depth + 1, shelf),
        };
      }
      need(deedsOf.includes(s.do));
      const to = text(s.to, 512),
        note = text(s.note, 400);
      const meeting = calendarStart(when);
      if (meeting)
        need(["mail", "reply", "send", "remind"].includes(s.do) && !to);
      const slots: Pick<Act, "slots" | "duration"> = {};
      if (s.slots !== undefined || s.duration !== undefined) {
        need(
          ["mail", "reply"].includes(s.do) &&
            whole(s.slots, 1, 12) &&
            whole(s.duration ?? 30, 5, 720),
        );
        slots.slots = s.slots;
        if (s.duration !== undefined) slots.duration = s.duration;
      }
      if (dated(s.do)) {
        need(
          (s.days === undefined || whole(s.days, 0, 28)) &&
            (s.minutes === undefined || whole(s.minutes, 0, 40320)) &&
            (s.days === undefined || s.minutes === undefined),
        );
        return {
          id: s.id,
          do: s.do,
          ...(s.days !== undefined ? { days: s.days } : {}),
          ...(s.minutes !== undefined ? { minutes: s.minutes } : {}),
        };
      }
      if (["move", "label"].includes(s.do)) need(to);
      if (s.do === "label") need(to.length <= 120);
      if (shelves.includes(s.do)) {
        // A message ends in one place.
        need(!shelf);
        shelf = true;
      }
      if (s.do === "remind")
        need(["due", "later"].includes(s.when!) && whole(s.days, 0, 60));
      if (leaves(s.do)) {
        // The same message every week is not something to do by accident.
        need(when.on !== "schedule" && !lacks(s, meeting));
        const said = lines(s.text, 4000),
          above = lines(s.note, 1000),
          subject = text(s.subject, 200);
        return {
          id: s.id,
          do: s.do,
          ...slots,
          ...(!meeting && ["forward", "mail"].includes(s.do)
            ? { to: addresses(s.to).join(", ") }
            : {}),
          ...(["send", "mail"].includes(s.do) ? { text: said } : {}),
          ...(s.do === "mail" && subject ? { subject } : {}),
          ...(s.do === "forward" && above ? { note: above } : {}),
          ...(s.do === "hook" ? { url: webAddress(s.url) } : {}),
          ...(s.do === "hook" && s.brief ? { brief: true } : {}),
        };
      }
      return {
        id: s.id,
        do: s.do,
        ...(["move", "label"].includes(s.do) ? { to } : {}),
        ...(s.do === "remind" ? { when: s.when, days: s.days } : {}),
        ...slots,
        ...(s.do === "reply" && note ? { note } : {}),
      };
    });
  };
  const flow = clean(p.flow, 0, false),
    all = acts(flow);
  need(all.length);
  // A report is one text about many messages, never an action on each one.
  if (all.some((s) => s.do === "report"))
    need(
      when.on === "schedule" &&
        all.every((s) => s.do === "report") &&
        blocks(flow).every(
          (s) =>
            isAct(s) ||
            (isFork(s) && ["either", "sender", "subject"].includes(s.ask.look)),
        ),
    );
  need(p.auto === undefined || typeof p.auto === "boolean");
  need(p.sends === undefined || whole(p.sends, 1, 100));
  const name = text(p.name, 80),
    instructions = text(p.instructions, 600);
  need(
    !p.icon || ["mark", "orbit", "inbox", "finance", "follow"].includes(p.icon),
  );
  need(p.ai || !blocks(flow).some(needsAi));
  return {
    ...(name ? { name } : {}),
    ...(p.icon ? { icon: p.icon } : {}),
    es: p.es,
    when,
    flow,
    ...(instructions ? { instructions } : {}),
    ...(p.auto ? { auto: true } : {}),
    ...(all.some((s) => leaves(s.do)) ? { sends: p.sends ?? 20 } : {}),
    ...(p.ai ? { ai: granted(p.ai) } : {}),
  };
}
/** A block for the library, complete and with only the known fields. */
export function checkedBlock(v: unknown): Choice {
  const { flow } = checked({
    es: true,
    when: { on: "arrival" },
    flow: [v],
    ai: { provider: "x", model: "x", daily: 1 },
  });
  need(isChoice(flow[0]));
  return flow[0];
}
/** The user allows one provider, one model and a daily maximum. */
function granted(v: Grant): Grant {
  need(
    typeof v.provider === "string" &&
      v.provider.length <= 40 &&
      typeof v.model === "string" &&
      v.model.length <= 120 &&
      whole(v.daily, 1, 100),
  );
  need(
    v.revision === undefined ||
      (typeof v.revision === "string" && /^[a-f0-9-]{36}$/.test(v.revision)),
  );
  return {
    provider: v.provider,
    model: v.model,
    daily: v.daily,
    ...(v.revision ? { revision: v.revision } : {}),
  };
}

export type Trouble = {
  id: string;
  code:
    | "words"
    | "question"
    | "folder"
    | "label"
    | "shelf"
    | "ai"
    | "report"
    | "hours"
    | "name"
    | "to"
    | "text"
    | "url"
    | "sender"
    | "weekly";
};
/** What is still missing before it can be switched on, block by block. */
export function troubles(p: Flow, ai: boolean, sender = true): Trouble[] {
  const found: Trouble[] = [];
  const report = acts(p.flow).some((s) => s.do === "report");
  const look = (list: Step[], shelf: boolean) => {
    for (const s of list) {
      const add = (code: Trouble["code"]) => found.push({ id: s.id, code });
      if (needsAi(s) && !ai) add("ai");
      if (isChoice(s)) {
        if (!s.pick.name.trim() || s.ways.some((w) => !w.name.trim()))
          add("name");
        if (report) add("report");
        for (const w of s.ways) look(w.steps, shelf);
        continue;
      }
      if (isFork(s)) {
        if (s.ask.look === "ai" ? !s.ask.question?.trim() : false)
          add("question");
        if (
          !["ai", "pdf", "hours"].includes(s.ask.look) &&
          !s.ask.words.length &&
          !s.ask.not?.length
        )
          add("words");
        if (s.ask.look === "hours" && !readyHours(s.ask.hours)) add("hours");
        if (report && !["either", "sender", "subject"].includes(s.ask.look))
          add("report");
        look(s.yes, shelf);
        look(s.no, shelf);
        continue;
      }
      if (s.do === "move" && !s.to?.trim()) add("folder");
      if (s.do === "label" && !s.to?.trim()) add("label");
      if (leaves(s.do)) {
        const lack = lacks(s, calendarStart(p.when));
        if (lack) add(lack);
        else if (p.when.on === "schedule") add("weekly");
        else if (s.do !== "hook" && !sender) add("sender");
      }
      if (shelves.includes(s.do)) {
        if (shelf) add("shelf");
        shelf = true;
      }
      if (report && (s.do !== "report" || p.when.on !== "schedule"))
        add("report");
    }
  };
  look(p.flow, false);
  return found;
}
/** True when it acts on every message, whoever sends it. */
export const everyone = (p: Flow) =>
  p.when.on === "arrival" && p.flow.some(isAct);

// ---- Editing the drawing ------------------------------------------------
/** A gap between blocks: which list, and the position in it. */
export type Spot = { of?: string; side?: string; at: number };
function within(
  list: Step[],
  spot: Omit<Spot, "at">,
  change: (l: Step[]) => Step[],
): Step[] {
  if (!spot.of) return change(list);
  return list.map((s) =>
    onLanes(s, (l, side) =>
      s.id !== spot.of
        ? within(l, spot, change)
        : side === spot.side
          ? change(l)
          : l,
    ),
  );
}
export function insert(list: Step[], spot: Spot, step: Step): Step[] {
  return within(list, spot, (l) =>
    isFork(step)
      ? // What was below the new question continues on its yes side.
        [
          ...l.slice(0, spot.at),
          { ...step, yes: [...step.yes, ...l.slice(spot.at)] },
        ]
      : isChoice(step) && l.length > spot.at
        ? [
            ...l.slice(0, spot.at),
            {
              ...step,
              ways: step.ways.map((w, i) =>
                i ? w : { ...w, steps: [...w.steps, ...l.slice(spot.at)] },
              ),
            },
          ]
        : [...l.slice(0, spot.at), step, ...l.slice(spot.at)],
  );
}
export function replace(list: Step[], id: string, next: Step): Step[] {
  return list.map((s) =>
    s.id === id ? next : onLanes(s, (l) => replace(l, id, next)),
  );
}
/** Taking a question away keeps what was on its yes side. */
export function remove(list: Step[], id: string): Step[] {
  return list.flatMap((s) =>
    s.id === id ? (isFork(s) ? s.yes : []) : [onLanes(s, (l) => remove(l, id))],
  );
}
/** Move a block up or down. A question always stays last. */
export function shift(list: Step[], id: string, by: 1 | -1): Step[] {
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return list.map((s) => onLanes(s, (l) => shift(l, id, by)));
  const other = list[i + by];
  if (!other || !isAct(other) || !isAct(list[i])) return list;
  const next = [...list];
  next[i] = other;
  next[i + by] = list[i];
  return next;
}
export const canFork = (list: Step[]) => deep(list) < limits.depth;

// ---- Automations made with earlier versions -----------------------------
type Old = {
  trigger: string;
  match: string;
  target: string;
  steps: string[];
  field?: string;
  exclude?: string;
  weekday?: number;
  time?: string;
  catchUp?: boolean;
  branch?: string;
};
/** Turn the former form into blocks that do the same. */
export function upgrade<T extends object>(v: T): T {
  if (!v || "flow" in v || !("steps" in v)) return v;
  const {
    trigger,
    match = "",
    target = "",
    steps,
    field,
    exclude,
    weekday,
    time,
    catchUp,
    branch,
    ...rest
  } = v as unknown as Old;
  if (!Array.isArray(steps)) throw Error("invalid");
  let n = 0;
  const id = () => "v" + ++n;
  const weekly = trigger === "friday";
  const digest =
    weekly &&
    steps.includes("report") &&
    steps.every((x) => ["summary", "report", "classify"].includes(x));
  const reading = steps.some((x) =>
    ["classify", "summary", "extract", "reply", "sort"].includes(x),
  );
  const act = (d: string): Act =>
    ({
      id: id(),
      do: d,
      ...(["move", "label"].includes(d) ? { to: target } : {}),
      ...(d === "remind"
        ? reading
          ? { when: "due", days: 0 }
          : { when: "later", days: 1 }
        : {}),
    }) as Act;
  // The former order of work: read, mark, prepare and, last, move.
  const order = [
    "extract",
    "summary",
    "star",
    "read",
    "label",
    "remind",
    "reply",
  ];
  const known = steps.map((x) => (x === "classify" ? "summary" : x));
  for (const x of known) if (!deedsOf.includes(x as Do)) throw Error("invalid");
  if (new Set(steps).size !== steps.length) throw Error("invalid");
  const chosen = digest ? ["report"] : order.filter((x) => known.includes(x));
  const last = digest ? [] : ["move", "sort"].filter((x) => known.includes(x));
  let flow: Step[] = chosen.map(act);
  const tail = () => last.map(act);
  if (branch?.trim() && trigger === "arrival" && !known.includes("remind"))
    flow.push({
      id: id(),
      ask: { look: "subject", words: [branch.trim()] },
      yes: [act("remind"), ...tail()],
      no: tail(),
    });
  else flow.push(...tail());
  const said = match
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean);
  const not = exclude?.trim() ? [exclude.trim()] : [];
  if (said.length || not.length)
    flow = [
      {
        id: id(),
        ask: {
          look: (field as Look) ?? "either",
          words: said,
          ...(not.length ? { not } : {}),
        },
        yes: flow,
        no: [],
      },
    ];
  const when: When =
    trigger === "arrival"
      ? { on: "arrival", ...(catchUp ? { catchUp: true } : {}) }
      : trigger === "delay"
        ? { on: "delay", days: 5 }
        : weekly
          ? {
              on: "schedule",
              weekdays: [weekday ?? 5],
              time: time ?? "00:00",
            }
          : (undefined as never);
  if (!when) throw Error("invalid");
  return { ...rest, when, flow } as unknown as T;
}

// ---- What Clara proposes from a sentence --------------------------------
type Said = { do: Do; to: string; days: number; note: string };
/** A step proposed by a model. It may only use addresses the person wrote. */
function proposed(s: Said, request: string, due: boolean): Act {
  const said = request.toLowerCase();
  const own = (v: string) =>
    addresses(v)
      .filter((x) => said.includes(x))
      .join(", ");
  return {
    id: fresh(),
    do: s.do,
    ...(["move", "label"].includes(s.do) ? { to: s.to } : {}),
    ...(s.do === "remind"
      ? {
          when: due || !s.days ? ("due" as const) : ("later" as const),
          days: s.days,
        }
      : {}),
    ...(s.do === "reply" && s.note ? { note: s.note } : {}),
    ...(s.do === "send" ? { text: s.note } : {}),
    ...(s.do === "forward"
      ? { to: own(s.to), ...(s.note ? { note: s.note } : {}) }
      : {}),
    ...(s.do === "mail" ? { to: own(s.to), text: s.note } : {}),
    ...(s.do === "hook"
      ? {
          url:
            webAddress(s.to) && said.includes(s.to.toLowerCase()) ? s.to : "",
        }
      : {}),
  };
}
/** Flat on purpose: small models fill it in without mistakes. */
export type Proposal = {
  name: string;
  when: When["on"];
  days: number;
  weekdays: number[];
  time: string;
  look: Look;
  words: string[];
  except: string[];
  question: string;
  steps: Said[];
  otherwise: Said[];
  missing: string;
};
const line = (x: unknown, max: number) =>
  typeof x === "string"
    ? x
        .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const number = (x: unknown, max: number) =>
  Math.min(max, Math.max(0, Math.round(Number(x)) || 0));
function readSteps(x: unknown): Said[] | undefined {
  if (x === undefined || x === null || x === "") return [];
  if (!Array.isArray(x)) return;
  const out: Said[] = [];
  for (const raw of x) {
    const s =
      typeof raw === "string"
        ? { do: raw }
        : (raw as Record<string, unknown> | null);
    if (!s || !deedsOf.includes(s.do as Do)) return;
    if (
      out.some(
        (y) =>
          y.do === s.do ||
          (shelves.includes(y.do) && shelves.includes(s.do as Do)),
      )
    )
      continue;
    out.push({
      do: s.do as Do,
      to: line((s as Said).to, 120),
      days: number((s as Said).days, 60),
      note: line((s as Said).note, 400),
    });
  }
  return out;
}
/** Only the known vocabulary. One unknown step refuses the whole proposal. */
export function readProposal(v: unknown): Proposal | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  const said = readSteps;
  const list = (x: unknown) =>
    [
      ...new Set(
        (Array.isArray(x) ? x : typeof x === "string" ? x.split("|") : [])
          .map((w) => line(w, 80))
          .filter(Boolean),
      ),
    ].slice(0, limits.words);
  if (!["arrival", "delay", "schedule"].includes(String(o.when))) return;
  const steps = said(o.steps),
    otherwise = said(o.otherwise);
  if (!steps?.length || !otherwise) return;
  const time = line(o.time, 5).padStart(5, "0");
  return {
    name: line(o.name, 80),
    when: o.when as When["on"],
    days: number(o.days, 30),
    weekdays: [
      ...new Set(
        (Array.isArray(o.weekdays) ? o.weekdays : [])
          .map(Number)
          .filter((d) => whole(d, 0, 6)),
      ),
    ].sort(),
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : "",
    look: looks.find((x) => x === o.look) ?? "either",
    words: list(o.words),
    except: list(o.except),
    question: line(o.question, 240),
    steps,
    otherwise,
    missing: line(o.missing, 240),
  };
}
export type BlockProposal = {
  name: string;
  ways: { name: string; hint: string; steps: Said[] }[];
};
/** What Clara understood of a block described with words. */
export function readBlock(v: unknown): BlockProposal | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.ways)) return;
  const ways: BlockProposal["ways"] = [];
  for (const raw of o.ways.slice(0, limits.ways)) {
    const w = raw as Record<string, unknown> | null,
      name = line(w?.name, 60),
      steps = readSteps(w?.steps);
    if (!steps) return;
    if (name && !ways.some((x) => x.name === name))
      ways.push({
        name,
        hint: line(w!.hint, 240),
        steps: steps.filter((s) => s.do !== "report"),
      });
  }
  return ways.length ? { name: line(o.name, 60), ways } : undefined;
}
export const drawnBlock = (
  p: BlockProposal,
  prompt: string,
  icon?: string,
): Choice => ({
  id: fresh(),
  pick: { name: p.name, prompt, ...(icon ? { icon } : {}) },
  ways: p.ways.map((w) => ({
    id: fresh(),
    name: w.name,
    ...(w.hint ? { hint: w.hint } : {}),
    steps: w.steps.map((s) =>
      proposed(
        s,
        prompt,
        w.steps.some((x) => x.do === "extract"),
      ),
    ),
  })),
});
/** Draw a proposal. It is still only a drawing: nothing is switched on. */
export function drawn(p: Proposal, es: boolean, request = ""): Flow {
  const act = (s: Said): Act =>
    s.do === "remind" && p.when === "delay"
      ? { id: fresh(), do: s.do, when: "later", days: s.days }
      : proposed(
          s,
          request,
          p.steps.some((x) => x.do === "extract"),
        );
  const schedule = p.when === "schedule";
  // Asked for "a summary every Monday": one text about all of them.
  const report =
    schedule &&
    p.steps.every((s) => ["summary", "report"].includes(s.do)) &&
    !p.otherwise.length;
  const look: Look =
    report && !["either", "sender", "subject"].includes(p.look)
      ? "either"
      : p.look;
  const steps: Step[] = report
    ? [{ id: fresh(), do: "report" }]
    : p.steps.filter((s) => s.do !== "report").map(act);
  const otherwise = p.otherwise.filter((s) => s.do !== "report").map(act);
  const asks =
    look === "pdf" ||
    (look === "ai" ? p.question : p.words.length || p.except.length) ||
    otherwise.length;
  return {
    es,
    ...(p.name ? { name: p.name } : {}),
    when: schedule
      ? {
          on: "schedule",
          weekdays: p.weekdays.length ? p.weekdays : [1],
          time: p.time || "09:00",
        }
      : p.when === "delay"
        ? { on: "delay", days: p.days || 5 }
        : { on: "arrival" },
    flow: asks
      ? [
          {
            id: fresh(),
            ask: {
              look,
              words: ["ai", "pdf"].includes(look) ? [] : p.words,
              ...(p.except.length && !["ai", "pdf"].includes(look)
                ? { not: p.except }
                : {}),
              ...(look === "ai" ? { question: p.question } : {}),
            },
            yes: steps,
            no: otherwise,
          },
        ]
      : steps,
  };
}
