// This module runs on the local server for connected mail. The web demo uses the
// same interpreter and state machine with fictional headers only.
export type AgentHeader = {
  id: string;
  from: string;
  subject: string;
  date: number | null;
  unread?: boolean;
};
type Snapshot = { epoch: string; rows: AgentHeader[] };
type Tool = "search" | "follow" | "watch";
export const registry = {
  search: { access: "read", risk: "low", reversible: false },
  follow: { access: "copilot", risk: "review", reversible: true },
  watch: { access: "copilot", risk: "automation", reversible: true },
} as const;
type Filter = "unread" | "sender" | "subject" | "all" | "today";
type Intent = { tool: Tool; filter: Filter; value: string };
type Level = "read" | "copilot";
type EventType =
  | "grant"
  | "revoke"
  | "expired"
  | "search"
  | "follow"
  | "undo"
  | "watch"
  | "automatic"
  | "pause"
  | "resume"
  | "stop"
  | "cancel"
  | "stale";
type Log = { event: EventType; at: number; id: string; targets: string[] };
type Task = { message: string; epoch: string; event: string; at: number };
export type Journal = { tasks: Task[]; history: Log[] };
type Rule = { value: string; remaining: number; paused: boolean };
type Grant = {
  level: Level;
  until: number;
  epoch: string;
  rule?: Rule & { seen: Set<string> };
};
type Plan = Intent & { ticket: string; until: number; items: AgentHeader[] };
export type AgentView = Journal & {
  level?: Level;
  until?: number;
  rule?: Rule;
  plan?: Plan;
};
export type AgentCall =
  | { op: "state" | "revoke" | "pause" | "resume" | "stop" }
  | { op: "grant"; level: Level }
  | { op: "plan"; command: string }
  | { op: "cancel"; ticket: string }
  | { op: "approve"; ticket: string; ids: string[] }
  | { op: "undo"; event: string };
type Storage = {
  read: () => Journal | undefined;
  write: (journal: Journal) => void;
};
const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const fail = (code = "invalid"): never => {
  throw Error(code);
};
export function interpretAgent(command: string): Intent {
  if (
    typeof command !== "string" ||
    command.length > 240 ||
    /[\x00-\x1f;\u202a-\u202e\u2066-\u2069]/.test(command)
  )
    return fail();
  const phrase = normalize(command)
    .replace(/[.!?]$/, "")
    .trim();
  const match = phrase.match(
    /^(show|find|search|review|busca|buscar|muestra|mostrar|revisa|revisar|follow up on|follow up|haz seguimiento a|dar seguimiento a|seguimiento de|vigila|watch) (.+)$/,
  );
  if (!match) return fail("command");
  const tool = /^(watch|vigila)$/.test(match[1])
    ? "watch"
    : /^(follow|haz|dar|seguimiento)/.test(match[1])
      ? "follow"
      : "search";
  const arg = match[2]
    .replace(
      /^(?:todos )?(?:los |mis |my |all my |all )?(?:correos |mensajes |emails |messages )?/,
      "",
    )
    .trim();
  if (tool !== "watch") {
    if (/^(unread|unread emails|unread messages|no leidos|sin leer)$/.test(arg))
      return { tool, filter: "unread", value: "" };
    if (
      /^(all|all emails|todos|todo)$/.test(arg) ||
      /^(all emails|todos los correos)$/.test(match[2])
    )
      return { tool, filter: "all", value: "" };
    if (/^(today|today's emails|from today|de hoy|hoy)$/.test(arg))
      return { tool, filter: "today", value: "" };
  }
  const field = arg.match(
    /^(from|de|subject|asunto|con asunto|with subject)[: ]+(.{1,90})$/,
  );
  if (
    !field ||
    !field[2].trim() ||
    /\b(then|and|luego|despues|y)\b/.test(field[2])
  )
    return fail("command");
  const filter = /^(from|de)$/.test(field[1]) ? "sender" : "subject";
  if (tool === "watch" && filter !== "subject") return fail("command");
  return { tool, filter, value: field[2].trim() };
}
function matches(m: AgentHeader, intent: Intent, now: number) {
  switch (intent.filter) {
    case "all":
      return true;
    case "unread":
      return !!m.unread;
    case "today":
      return (
        m.date !== null &&
        new Date(m.date).toDateString() === new Date(now).toDateString()
      );
    case "sender":
      return normalize(m.from).includes(intent.value);
    case "subject":
      return normalize(m.subject).includes(intent.value);
  }
}
function header(m: AgentHeader): AgentHeader {
  const { id, from, subject, date, unread } = m;
  return { id, from, subject, date, unread };
}
function signature(row: AgentHeader) {
  return JSON.stringify(header(row));
}
export function inboxAgent(storage?: Storage) {
  let journal = storage?.read() ?? { tasks: [], history: [] };
  let grant: Grant | undefined, plan: Plan | undefined;
  const record = (
    event: EventType,
    targets: string[] = [],
    modify?: (id: string) => Task[],
  ) => {
    const id = crypto.randomUUID(),
      at = Date.now();
    const tasks = modify ? modify(id) : journal.tasks;
    if (tasks.length > 100) fail("quota");
    const next = {
      tasks,
      history: [{ event, targets, id, at }, ...journal.history].slice(0, 100),
    };
    storage?.write(next);
    journal = next;
  };
  function inspect(snapshot?: Snapshot) {
    if (
      grant &&
      (Date.now() >= grant.until || snapshot?.epoch !== grant.epoch)
    ) {
      grant = undefined;
      plan = undefined;
      record("expired");
    }
    if (plan && Date.now() >= plan.until) plan = undefined;
  }
  function view(): AgentView {
    const rule = grant?.rule;
    return structuredClone({
      ...journal,
      level: grant?.level,
      until: grant?.until,
      rule: rule
        ? { value: rule.value, remaining: rule.remaining, paused: rule.paused }
        : undefined,
      plan,
    });
  }
  function add(epoch: string, ids: string[], source: "automatic" | "follow") {
    const fresh = ids.filter(
      (message) =>
        !journal.tasks.some((t) => t.message === message && t.epoch === epoch),
    );
    if (!fresh.length) return fail("duplicate");
    record(source, fresh, (event) => [
      ...fresh.map((message) => ({ message, event, epoch, at: Date.now() })),
      ...journal.tasks,
    ]);
    return fresh.length;
  }
  function run(
    input: AgentCall,
    snapshot?: Snapshot,
    sessionEnd = Infinity,
  ): AgentView {
    inspect(snapshot);
    if (!input || typeof input !== "object") return fail();
    if (input.op === "state") return view();
    if (input.op === "revoke") {
      grant = undefined;
      plan = undefined;
      record("revoke");
      return view();
    }
    if (!snapshot || sessionEnd <= Date.now()) return fail("expired");
    const { rows, epoch } = snapshot;
    if (input.op === "grant") {
      if (grant) return fail("scope");
      if (!["read", "copilot"].includes(input.level)) return fail();
      record("grant");
      grant = {
        level: input.level,
        epoch,
        until: Math.min(sessionEnd, Date.now() + 900000),
      };
      plan = undefined;
      return view();
    }
    if (!grant) return fail("scope");
    if (input.op === "plan") {
      plan = undefined;
      const intent = interpretAgent(input.command);
      if (
        registry[intent.tool].access === "copilot" &&
        grant.level !== "copilot"
      )
        return fail("scope");
      if (
        intent.filter === "unread" &&
        rows.length &&
        rows.every((r) => typeof r.unread !== "boolean")
      )
        return fail("flags");
      const items = rows
        .filter(
          (m) => intent.tool !== "watch" && matches(m, intent, Date.now()),
        )
        .map(header);
      record(
        "search",
        items.map((r) => r.id),
      );
      plan = {
        ...intent,
        items,
        ticket: crypto.randomUUID(),
        until: Math.min(grant.until, Date.now() + 120000),
      };
      return view();
    }
    if (input.op === "cancel") {
      if (!plan || input.ticket !== plan.ticket) return fail("stale");
      plan = undefined;
      record("cancel");
      return view();
    }
    if (grant.level !== "copilot") return fail("scope");
    if (input.op === "approve") {
      const p = plan;
      if (!p || input.ticket !== p.ticket || p.tool === "search")
        return fail("stale");
      if (
        Object.keys(input).length !== 3 ||
        !Array.isArray(input.ids) ||
        input.ids.length > 100 ||
        new Set(input.ids).size !== input.ids.length
      )
        return fail();
      plan = undefined;
      const ids = input.ids;
      if (p.tool === "watch") {
        if (ids.length || grant.rule) return fail();
        record("watch");
        grant.rule = {
          value: p.value,
          remaining: 5,
          paused: false,
          seen: new Set(rows.map((m) => m.id)),
        };
      } else {
        if (
          !ids.length ||
          ids.some(
            (id) => typeof id !== "string" || !p.items.some((m) => m.id === id),
          )
        )
          return fail();
        for (const id of ids) {
          const current = rows.find((m) => m.id === id),
            previous = p.items.find((m) => m.id === id)!;
          if (
            !current ||
            signature(current) !== signature(previous) ||
            !matches(current, p, Date.now())
          ) {
            record("stale");
            return fail("stale");
          }
        }
        add(epoch, ids, "follow");
      }
      return view();
    }
    if (input.op === "undo") {
      const tasks = journal.tasks.filter((t) => t.event === input.event);
      if (!tasks.length) return fail("stale");
      record(
        "undo",
        tasks.map((t) => t.message),
        () => journal.tasks.filter((t) => t.event !== input.event),
      );
      return view();
    }
    const rule = grant.rule;
    if (!rule) return fail("stale");
    if (input.op === "stop") {
      grant.rule = undefined;
      record("stop");
    } else if (input.op === "pause" || input.op === "resume") {
      record(input.op);
      rule.paused = input.op === "pause";
    } else return fail();
    return view();
  }
  function onSync(snap: Snapshot) {
    inspect(snap);
    const rule = grant?.rule;
    if (!rule || !grant) return;
    const found = snap.rows
      .filter(
        (m) =>
          !rule.seen.has(m.id) &&
          normalize(m.subject).includes(rule.value) &&
          !journal.tasks.some(
            (t) => t.message === m.id && t.epoch === snap.epoch,
          ),
      )
      .slice(0, rule.remaining);
    snap.rows.forEach((r) => rule.seen.add(r.id));
    if (!rule.paused && found.length) {
      try {
        rule.remaining -= add(
          snap.epoch,
          found.map((r) => r.id),
          "automatic",
        );
      } catch {
        rule.paused = true;
        return;
      }
    }
    if (!rule.remaining || rule.seen.size > 500) {
      grant.rule = undefined;
      record("stop");
    }
  }
  return { run, onSync };
}

// Suggestions can only fill the command editor, never invoke a tool.
export function suggestedCommand(raw: string) {
  const value = JSON.parse(raw);
  if (
    !value ||
    Object.keys(value).length !== 1 ||
    typeof value.command !== "string"
  )
    return fail("command");
  interpretAgent(value.command);
  return value.command as string;
}
