// Account-local policy. Only authenticated user input defines rules; headers are data.
import { randomUUID } from "node:crypto";
const invalid = () => {
  throw Error("invalid");
};
const normal = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .toLowerCase();
const clean = (s) => {
  if (
    typeof s !== "string" ||
    s.length > 120 ||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
  )
    invalid();
  return s.trim();
};
function validate(input, kind) {
  if (
    !input ||
    !["follow", "label", "star", "read", "move"].includes(input.action)
  )
    invalid();
  const { action } = input;
  const from = clean(input.from),
    subject = clean(input.subject);
  const target = ["move", "label"].includes(action) ? clean(input.target) : "";
  if ((!subject && !from) || (["move", "label"].includes(action) && !target))
    invalid();
  if (["star", "read", "move"].includes(action) && kind !== "imap")
    throw Error("scope");
  if (action === "move" && /^inbox$/i.test(target)) invalid();
  return { from, subject, action, target };
}
const matches = (r, m) =>
  [m.from, m.sender].some((x) => normal(x).includes(normal(r.from))) &&
  normal(m.subject).includes(normal(r.subject));
const remote = (r) => ["read", "star", "move"].includes(r.action);
const empty = () => ({ rules: [], events: [], seen: [], high: 0 });
export function automations(store, write, checkMove) {
  const temporary = new Map(),
    plans = new Map();
  const durable = (a) => !!(a.remember && store.persistent);
  function load(id, a) {
    return (
      (durable(a)
        ? store.load("rules:" + id)
        : structuredClone(temporary.get(id))) ?? empty()
    );
  }
  function save(id, a, s) {
    if (durable(a)) store.saveRules(id, s, a.until);
    else temporary.set(id, structuredClone(s));
  }
  function drop(id) {
    plans.delete(id);
    temporary.delete(id);
    store.drop("rules:" + id);
  }
  function active(id, a) {
    return load(id, a).rules.some((r) => !r.paused);
  }
  function preflight(id, a, b) {
    if (b.op === "activate") {
      const p = plans.get(id);
      if (!p || p.ticket !== b.ticket || p.until <= Date.now())
        throw Error("stale");
    }
    if (b.op === "resume") {
      const s = load(id, a);
      if (!s.rules.some((r) => r.paused && r.id === b.rule))
        throw Error("stale");
      return s.epoch;
    }
  }
  function badges(id, a, snap) {
    const s = load(id, a);
    const targets = new Map(s.rules.map((r) => [r.id, r.target]));
    const rows = new Map(snap.rows.map((m) => [m.id, m]));
    for (const e of s.events) {
      const row = rows.get(e.message);
      if (!row || e.epoch !== snap.epoch) continue;
      if (e.status === "follow") row.follow = true;
      if (e.status === "label" && targets.has(e.rule))
        (row.automationLabels ??= []).push(targets.get(e.rule));
    }
    return snap;
  }
  function log(s, event) {
    s.events.unshift({ id: randomUUID(), at: Date.now(), ...event });
    // Keep actionable records separate from evictable activity.
    let count = 0;
    s.events = s.events.filter(
      (e) => ["pending", "follow"].includes(e.status) || ++count <= 250,
    );
  }
  async function run(id, a, b, snap) {
    const s = load(id, a);
    const rule = s.rules.find((r) => r.id === b.rule);
    const view = () => ({
      persistent: durable(a),
      rules: s.rules,
      events: s.events,
      error: s.error,
      at: s.at,
    });
    switch (b.op) {
      case "list":
        return view();
      case "preview": {
        if (!snap) throw Error("stale");
        const input = validate(b.input, a.kind);
        const ticket = randomUUID();
        plans.set(id, {
          input,
          ticket,
          until: Date.now() + 120000,
          epoch: snap.epoch,
        });
        return {
          ticket,
          input,
          matches: snap.rows.filter((m) => matches(input, m)).length,
          persistent: durable(a),
        };
      }
      case "activate": {
        const p = plans.get(id);
        plans.delete(id);
        if (
          !p ||
          p.ticket !== b.ticket ||
          p.until <= Date.now() ||
          p.epoch !== snap?.epoch
        )
          throw Error("stale");
        if (
          s.rules.some((r) =>
            Object.entries(p.input).every(([k, v]) => r[k] === v),
          )
        )
          throw Error("duplicate");
        if (p.input.action === "move" && checkMove)
          await checkMove(a, p.input.target);
        if (s.rules.length >= 100) throw Error("quota");
        s.rules.push({ ...p.input, id: randomUUID(), paused: false });
        break;
      }
      case "pause":
      case "resume":
      case "remove":
        if (!rule) throw Error("stale");
        if (b.op === "resume" && rule.action === "move" && checkMove)
          await checkMove(a, rule.target);
        if (b.op === "remove") {
          s.rules = s.rules.filter((r) => r !== rule);
          s.events = s.events.filter((e) => e.rule !== rule.id);
        } else rule.paused = b.op === "pause";
        break;
      case "dismiss":
      case "apply": {
        const e = s.events.find((e) => e.id === b.event);
        if (!e || !["pending", "follow", "label"].includes(e.status))
          throw Error("stale");
        if (b.op === "dismiss") e.status = "done";
        else {
          const r = s.rules.find((r) => r.id === e.rule);
          if (
            !r ||
            r.paused ||
            e.status !== "pending" ||
            a.kind !== "imap" ||
            e.epoch !== snap?.epoch ||
            !snap.rows.some((m) => m.id === e.message && matches(r, m))
          )
            throw Error("stale");
          await execute(id, a, s, r, e);
        }
        break;
      }
      default:
        invalid();
    }
    save(id, a, s);
    return view();
  }
  async function execute(id, a, s, r, e) {
    // Persist an uncertain outcome before I/O. Never replay an ambiguous provider write.
    e.status = "uncertain";
    r.paused = true;
    save(id, a, s);
    try {
      await write(a, {
        change: r.action,
        target: r.target,
        epoch: e.epoch,
        message: e.message,
      });
      e.status = "applied";
      r.paused = false;
    } catch {
      r.paused = true;
    }
  }
  async function sync(id, a, snap) {
    const s = load(id, a);
    if (!s.rules.length && !plans.has(id)) return;
    const reset = s.epoch !== snap.epoch;
    if (reset) {
      if (s.epoch !== undefined) {
        for (const r of s.rules) r.paused = true;
        for (const e of s.events)
          if (e.status === "pending") e.status = "stale";
        log(s, { status: "reset" });
      }
      s.seen = [];
      s.high = 0;
      s.epoch = snap.epoch;
    }
    const seen = new Set(s.seen);
    // Non-IMAP transports return newest first. Older rows exposed by deletions are not arrivals.
    const boundary = snap.rows.findIndex((m) => seen.has(m.id));
    const fresh = snap.rows.filter(
      (m, i) =>
        !reset &&
        !seen.has(m.id) &&
        (a.kind === "imap"
          ? Number(m.id) > s.high
          : boundary < 0 || i < boundary),
    );
    s.seen = [...new Set([...snap.rows.map((m) => m.id), ...s.seen])].slice(
      0,
      4000,
    );
    if (a.kind === "imap")
      for (const m of snap.rows) s.high = Math.max(s.high, Number(m.id));
    s.at = Date.now();
    delete s.error;
    const writes = [];
    for (const r of s.rules) {
      if (r.paused) continue;
      for (const m of fresh.filter((m) => matches(r, m))) {
        if (s.events.length >= 1250) {
          r.paused = true;
          log(s, { status: "quota", rule: r.id });
          break;
        }
        const e = {
          rule: r.id,
          epoch: snap.epoch,
          message: m.id,
          subject: m.subject,
          from: m.sender ? m.from + " <" + m.sender + ">" : m.from,
          status: remote(r) ? "pending" : r.action,
        };
        log(s, e);
        if (remote(r)) writes.push([r, s.events[0]]);
      }
    }
    save(id, a, s);
    // A single low-risk flag change may run unattended. Moves and batches require review.
    if (
      writes.length === 1 &&
      writes[0][0].action !== "move" &&
      !writes[0][0].paused
    ) {
      await execute(id, a, s, ...writes[0]);
      save(id, a, s);
    }
  }
  function failure(id, a) {
    const s = load(id, a);
    if (s.rules.length) {
      s.error = true;
      save(id, a, s);
    }
  }
  function pauseAll(id, a) {
    const s = load(id, a);
    for (const r of s.rules) r.paused = true;
    plans.delete(id);
    save(id, a, s);
  }
  return { run, sync, drop, active, failure, preflight, badges, pauseAll };
}
