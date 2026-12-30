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
export type Look = (typeof looks)[number];
export type Ask = {
  look: Look;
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
  "reply",
  "report",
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
  /** What a reply should say. */
  note?: string;
};
export type Fork = { id: string; ask: Ask; yes: Step[]; no: Step[] };
export type Step = Act | Fork;
export type When = {
  on: "arrival" | "delay" | "schedule";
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
  ai?: Grant;
};
export type Row = { from: string; sender?: string; subject: string };

export const fresh = () => crypto.randomUUID().slice(0, 8);
export const isFork = (s: Step): s is Fork => "ask" in s;
export const limits = { blocks: 24, depth: 4, words: 12 };
/** Every block, in reading order. */
export function blocks(list: Step[]): Step[] {
  return list.flatMap((s) =>
    isFork(s) ? [s, ...blocks(s.yes), ...blocks(s.no)] : [s],
  );
}
export const acts = (list: Step[]) =>
  blocks(list).filter((s): s is Act => !isFork(s));
const deep = (list: Step[]): number =>
  Math.max(
    0,
    ...list.map((s) => (isFork(s) ? 1 + Math.max(deep(s.yes), deep(s.no)) : 0)),
  );
/** Steps that change the mailbox and therefore wait for a yes. */
export const writes = (d: Do) =>
  ["star", "read", "move", "archive", "sort"].includes(d);
const shelves = ["move", "archive", "sort"];
/** Blocks that cannot work without a model. */
export const needsAi = (s: Step) =>
  isFork(s) ? s.ask.look === "ai" : s.do === "sort";
/** Blocks that are better with one. */
export const usesAi = (s: Step) =>
  needsAi(s) ||
  (!isFork(s) && ["summary", "extract", "reply", "report"].includes(s.do));

/** The answer to a question, or nothing when the message must be read first. */
export function passes(ask: Ask, row: Row): boolean | undefined {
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
    if (!isFork(s)) {
      if (fits(s)) return true;
      continue;
    }
    const yes = passes(s.ask, row);
    return yes === undefined || reaches(yes ? s.yes : s.no, row, fits);
  }
  return false;
}
/** The reply that is certainly ahead, so that one reading is enough. */
export function replyAhead(list: Step[], row: Row): Act | undefined {
  for (const s of list) {
    if (!isFork(s)) {
      if (s.do === "reply") return s;
      continue;
    }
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
  need(["arrival", "delay", "schedule"].includes(w.on));
  let when: When;
  if (w.on === "delay") {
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
      if (isFork(s)) {
        // Nothing can follow a question: each way goes on by itself.
        need(i === list.length - 1 && s.ask && looks.includes(s.ask.look));
        const { look } = s.ask,
          said = words(s.ask.words),
          not = words(s.ask.not),
          question = text(s.ask.question, 240);
        need(
          look === "ai"
            ? question
            : look === "pdf" || said.length || not.length,
        );
        return {
          id: s.id,
          ask: {
            look,
            words: ["ai", "pdf"].includes(look) ? [] : said,
            ...(not.length && !["ai", "pdf"].includes(look) ? { not } : {}),
            ...(look === "ai" ? { question } : {}),
          },
          yes: clean(s.yes, depth + 1, shelf),
          no: clean(s.no, depth + 1, shelf),
        };
      }
      need(deedsOf.includes(s.do));
      const to = text(s.to, 512),
        note = text(s.note, 400);
      if (["move", "label"].includes(s.do)) need(to);
      if (s.do === "label") need(to.length <= 120);
      if (shelves.includes(s.do)) {
        // A message ends in one place.
        need(!shelf);
        shelf = true;
      }
      if (s.do === "remind")
        need(["due", "later"].includes(s.when!) && whole(s.days, 0, 60));
      return {
        id: s.id,
        do: s.do,
        ...(["move", "label"].includes(s.do) ? { to } : {}),
        ...(s.do === "remind" ? { when: s.when, days: s.days } : {}),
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
            !isFork(s) || ["either", "sender", "subject"].includes(s.ask.look),
        ),
    );
  need(p.auto === undefined || typeof p.auto === "boolean");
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
    ...(p.ai ? { ai: granted(p.ai) } : {}),
  };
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
  code: "words" | "question" | "folder" | "label" | "shelf" | "ai" | "report";
};
/** What is still missing before it can be switched on, block by block. */
export function troubles(p: Flow, ai: boolean): Trouble[] {
  const found: Trouble[] = [];
  const report = acts(p.flow).some((s) => s.do === "report");
  const look = (list: Step[], shelf: boolean) => {
    for (const s of list) {
      const add = (code: Trouble["code"]) => found.push({ id: s.id, code });
      if (needsAi(s) && !ai) add("ai");
      if (isFork(s)) {
        if (s.ask.look === "ai" ? !s.ask.question?.trim() : false)
          add("question");
        if (
          !["ai", "pdf"].includes(s.ask.look) &&
          !s.ask.words.length &&
          !s.ask.not?.length
        )
          add("words");
        if (report && !["either", "sender", "subject"].includes(s.ask.look))
          add("report");
        look(s.yes, shelf);
        look(s.no, shelf);
        continue;
      }
      if (s.do === "move" && !s.to?.trim()) add("folder");
      if (s.do === "label" && !s.to?.trim()) add("label");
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
  p.when.on === "arrival" && p.flow.some((s) => !isFork(s));

// ---- Editing the drawing ------------------------------------------------
/** A gap between blocks: which list, and the position in it. */
export type Spot = { of?: string; side?: "yes" | "no"; at: number };
function within(
  list: Step[],
  spot: Omit<Spot, "at">,
  change: (l: Step[]) => Step[],
): Step[] {
  if (!spot.of) return change(list);
  return list.map((s) =>
    !isFork(s)
      ? s
      : s.id === spot.of
        ? { ...s, [spot.side!]: change(s[spot.side!]) }
        : {
            ...s,
            yes: within(s.yes, spot, change),
            no: within(s.no, spot, change),
          },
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
      : [...l.slice(0, spot.at), step, ...l.slice(spot.at)],
  );
}
export function replace(list: Step[], id: string, next: Step): Step[] {
  return list.map((s) =>
    s.id === id
      ? next
      : isFork(s)
        ? {
            ...s,
            yes: replace(s.yes, id, next),
            no: replace(s.no, id, next),
          }
        : s,
  );
}
/** Taking a question away keeps what was on its yes side. */
export function remove(list: Step[], id: string): Step[] {
  return list.flatMap((s) =>
    s.id === id
      ? isFork(s)
        ? s.yes
        : []
      : [
          isFork(s)
            ? { ...s, yes: remove(s.yes, id), no: remove(s.no, id) }
            : s,
        ],
  );
}
/** Move a block up or down. A question always stays last. */
export function shift(list: Step[], id: string, by: 1 | -1): Step[] {
  const i = list.findIndex((s) => s.id === id);
  if (i < 0)
    return list.map((s) =>
      isFork(s)
        ? { ...s, yes: shift(s.yes, id, by), no: shift(s.no, id, by) }
        : s,
    );
  const other = list[i + by];
  if (!other || isFork(other) || isFork(list[i])) return list;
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
/** Only the known vocabulary. One unknown step refuses the whole proposal. */
export function readProposal(v: unknown): Proposal | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  const line = (x: unknown, max: number) =>
    typeof x === "string"
      ? x
          .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ")
          .trim()
          .slice(0, max)
      : "";
  const list = (x: unknown) =>
    [
      ...new Set(
        (Array.isArray(x) ? x : typeof x === "string" ? x.split("|") : [])
          .map((w) => line(w, 80))
          .filter(Boolean),
      ),
    ].slice(0, limits.words);
  const number = (x: unknown, max: number) =>
    Math.min(max, Math.max(0, Math.round(Number(x)) || 0));
  const said = (x: unknown): Said[] | undefined => {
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
  };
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
    look: looks.includes(o.look as Look) ? (o.look as Look) : "either",
    words: list(o.words),
    except: list(o.except),
    question: line(o.question, 240),
    steps,
    otherwise,
    missing: line(o.missing, 240),
  };
}
/** Draw a proposal. It is still only a drawing: nothing is switched on. */
export function drawn(p: Proposal, es: boolean): Flow {
  const act = (s: Said): Act => ({
    id: fresh(),
    do: s.do,
    ...(["move", "label"].includes(s.do) ? { to: s.to } : {}),
    ...(s.do === "remind"
      ? p.when === "delay"
        ? { when: "later" as const, days: s.days }
        : p.steps.some((x) => x.do === "extract") || !s.days
          ? { when: "due" as const, days: s.days }
          : { when: "later" as const, days: s.days }
      : {}),
    ...(s.do === "reply" && s.note ? { note: s.note } : {}),
  });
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
