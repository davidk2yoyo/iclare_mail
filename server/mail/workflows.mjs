// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import {
  category,
  choose,
  renderReply,
  stylePrompt,
} from "../../src/replies.ts";
import { evidence } from "../../src/evidence.ts";
import { pdfText } from "./pdf.mjs";
import { validProposal } from "../../src/agent-contract.ts";
import { encodeId, ToolError } from "./tools.mjs";
const changes = ["star", "read", "move"];
const day = 86400000;
function check(x) {
  if (!x) throw Error("invalid");
}
function validate(p) {
  check(p && typeof p.es === "boolean");
  const {
    es,
    ai,
    auto,
    name,
    icon,
    instructions,
    field,
    exclude,
    weekday,
    time,
    branch,
    catchUp,
    ...proposal
  } = p;
  const safe = (s, max) =>
    s === undefined ||
    (typeof s === "string" &&
      s.length <= max &&
      !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s));
  check(safe(name, 80) && safe(instructions, 600));
  check(
    !icon || ["mark", "orbit", "inbox", "finance", "follow"].includes(icon),
  );
  check(validProposal(proposal));
  check(field === undefined || ["either", "sender", "subject"].includes(field));
  check(safe(exclude, 120) && safe(branch, 120));
  check(
    weekday === undefined ||
      (Number.isInteger(weekday) && weekday >= 0 && weekday <= 6),
  );
  check(
    time === undefined ||
      (typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)),
  );
  check(catchUp === undefined || typeof catchUp === "boolean");
  check(auto === undefined || typeof auto === "boolean");
  check(!p.steps.includes("sort") || (ai && !p.steps.includes("move")));
  return {
    ...proposal,
    ...(field ? { field } : {}),
    ...(exclude?.trim() ? { exclude: exclude.trim() } : {}),
    ...(p.trigger === "arrival" && branch?.trim()
      ? { branch: branch.trim() }
      : {}),
    ...(p.trigger === "arrival" && catchUp ? { catchUp } : {}),
    ...(p.trigger === "friday"
      ? { weekday: weekday ?? 5, time: time ?? "00:00" }
      : {}),
    ...(name?.trim() ? { name: name.trim() } : {}),
    ...(icon ? { icon } : {}),
    ...(instructions?.trim() ? { instructions: instructions.trim() } : {}),
    match: p.match.trim(),
    target: p.target.trim(),
    es,
    ...(auto ? { auto: true } : {}),
    ...(ai ? { ai: grant(ai) } : {}),
  };
}
// The user allows one provider, one model and a daily maximum per agent.
function grant(v) {
  check(
    typeof v.provider === "string" &&
      v.provider.length <= 40 &&
      typeof v.model === "string" &&
      v.model.length <= 120 &&
      Number.isInteger(v.daily) &&
      v.daily >= 1 &&
      v.daily <= 100,
  );
  check(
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
const smart = ["classify", "summary", "extract", "reply", "sort"];
const reasons = [
  "credential",
  "missing",
  "model",
  "stale",
  "space",
  "unusable",
  "empty",
  "invalid",
  "timeout",
  "unreachable",
  "upstream",
];
const utcDay = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => Date.parse(utcDay()) + day + 60000;
class AiError extends Error {}
function matches(p, row) {
  const from = row.from + " " + (row.sender ?? "");
  const both = (from + " " + row.subject).toLowerCase();
  if (p.exclude && both.includes(p.exclude.toLowerCase())) return false;
  const s =
    p.field === "sender"
      ? from.toLowerCase()
      : p.field === "subject"
        ? row.subject.toLowerCase()
        : both;
  return (
    !p.match ||
    p.match
      .toLowerCase()
      .split("|")
      .some((x) => x.trim() && s.includes(x.trim()))
  );
}
// An optional second path can only add a local reminder, never a write.
function route(p, row) {
  return p.branch &&
    row.subject.toLowerCase().includes(p.branch.toLowerCase()) &&
    !p.steps.includes("remind")
    ? { ...p, steps: [...p.steps, "remind"] }
    : p;
}
const highest = (snap) =>
  Math.max(0, ...(snap?.rows ?? []).map((r) => Number(r.id)));
export function workflows(
  store,
  accounts,
  cache,
  socket,
  replies,
  rules,
  write,
  ai,
  box,
) {
  const get = (id) =>
    store.feature("workflows", id) ?? { jobs: [], events: [], paused: false };
  const save = (id, state) => store.writeFeature("workflows", id, state);
  const running = new Set();
  const paused = (id) => get(id).paused;
  const active = (id) => {
    const s = get(id);
    return (
      !s.paused &&
      (s.events.some(live) ||
        s.jobs.some((j) => !j.paused) ||
        Object.values(replies.get(id).current.levels).includes("draft"))
    );
  };
  const live = (e) =>
    ["queued", "reading", "paused", "interrupted"].includes(e.status);
  const protectedEvent = (e) =>
    live(e) ||
    ["pending", "uncertain"].includes(e.status) ||
    (e.at && !e.notified && e.at > Date.now() - 14 * day);
  function list(id) {
    const s = get(id);
    s.events = s.events.filter(
      (e) =>
        protectedEvent(e) ||
        e.created > Date.now() - 14 * day ||
        (e.at && !e.notified && e.at > Date.now() - 14 * day),
    );
    for (const e of s.events)
      if (e.status === "reading" && !running.has(id + "|" + e.key))
        e.status = "interrupted";
    return s;
  }
  function room(s) {
    if (s.events.length < 250) {
      delete s.full;
      return true;
    }
    const old = s.events.findLastIndex((e) => !protectedEvent(e));
    if (old < 0) {
      s.full = true;
      return false;
    }
    delete s.full;
    const [removed] = s.events.splice(old, 1);
    s.history = [removed.key, ...(s.history || [])].slice(0, 3000);
    return true;
  }
  function enqueue(s, snap, row, p, key) {
    if (
      s.paused ||
      s.events.some((e) => e.key === key) ||
      s.history?.includes(key) ||
      !room(s)
    )
      return false;
    s.events.unshift({
      key,
      created: Date.now(),
      epoch: snap.epoch,
      message: row.id,
      subject: row.subject,
      status: "queued",
      steps: p.steps,
      job: p.id,
      name: p.name,
      plan: p.id ? undefined : p,
    });
    return true;
  }
  /** Ask the allowed provider. Nothing it answers can act on the mailbox. */
  async function think(id, p, brief, before) {
    if (!p.ai || !ai) return;
    const client = ai.forAccount?.(id, accounts.get(id)?.remember) ?? ai;
    const now = await client.current();
    if (
      (client.independent && !p.ai.revision) ||
      (p.ai.revision && p.ai.revision !== now?.revision)
    )
      throw new AiError("stale");
    if (now?.provider !== p.ai.provider || now.model !== p.ai.model) return;
    before();
    try {
      return await client.write(
        {
          ...brief,
          ...(p.instructions
            ? { text: p.instructions + "\n" + brief.text }
            : {}),
          provider: p.ai.provider,
          language: p.es ? "es" : "en",
        },
        undefined,
        now.revision,
      );
    } catch (e) {
      throw new AiError(e.message);
    }
  }
  function spend(id, p) {
    const s = get(id),
      today = utcDay(),
      name = p.id ?? "once";
    if (s.spent?.day !== today) s.spent = { day: today, jobs: {} };
    const used = s.spent.jobs[name] ?? 0;
    if (s.paused || (p.id && !s.jobs.some((j) => j.id === p.id && !j.paused)))
      throw Error("paused");
    if (used >= p.ai.daily) throw new AiError("cap");
    s.spent.jobs[name] = used + 1;
    save(id, s);
  }
  async function inspect(id, a, snap, row, p, live = true) {
    const op = { epoch: snap.epoch, message: row.id };
    let text = row.subject,
      pdf = false;
    const wanted = p.ai && p.steps.some((x) => smart.includes(x));
    if (wanted || p.steps.some((x) => ["summary", "extract"].includes(x))) {
      const body = await socket(a, null, op);
      text += "\n" + body.runs.map((r) => r.text).join("");
      const file =
        p.steps.includes("extract") &&
        body.files?.find((f) => /\.pdf$/i.test(f.name));
      if (file) {
        check(accounts.get(id) === a);
        text =
          (await pdfText(await socket(a, null, { ...op, part: file.id }))) +
          "\n" +
          text;
        pdf = true;
      }
    }
    // Clara may only choose among folders the person already has.
    const shelves =
      wanted && p.steps.includes("sort")
        ? (await socket(a, null, { kind: "folders", folderOp: true }))
            .filter((f) => f.role === "custom" && !f.closed)
            .slice(0, 60)
            .map((f) => f.path)
        : [];
    const proof = evidence(text);
    let type = category(text);
    const style = choose(
      replies.get(id).current.profiles,
      row.sender || row.from,
      type,
      a.address,
    );
    const answer = wanted
      ? await think(
          id,
          p,
          {
            task: "agent",
            text:
              (p.steps.includes("reply")
                ? p.es
                  ? "Prepara también una respuesta completa."
                  : "Also write a complete reply."
                : p.es
                  ? "No hace falta respuesta."
                  : "No reply needed.") +
              (shelves.length
                ? (p.es ? " Carpetas: " : " Folders: ") +
                  JSON.stringify(shelves)
                : ""),
            context: [
              (p.es ? "De: " : "From: ") + row.from,
              (p.es ? "Asunto: " : "Subject: ") + row.subject,
              "",
              text,
            ]
              .join("\n")
              .slice(0, 24000),
            guide: p.steps.includes("reply")
              ? stylePrompt(style, replies.get(id).current.rules?.reply, p.es)
              : undefined,
          },
          () => {
            check(accounts.get(id) === a);
            if (live) spend(id, p);
          },
        )
      : undefined;
    const digest = answer === undefined ? undefined : JSON.parse(answer);
    // Without the AI nobody can choose a folder. Say so instead of "done".
    if (!digest && p.steps.includes("sort")) throw new AiError("model");
    if (digest) type = digest.type;
    const draft = !p.steps.includes("reply")
      ? undefined
      : digest
        ? digest.draft || undefined
        : renderReply(
            style,
            p.es
              ? "Gracias por tu mensaje. Voy a revisarlo y te responderé pronto."
              : "Thank you for your email. I’ll review it and get back to you.",
            p.es,
          );
    const shelf = shelves.find((f) => f === digest?.folder);
    const until = proof.due || digest?.due || "";
    const due = until ? new Date(until + "T09:00:00").getTime() : 0;
    const at = p.steps.includes("remind")
      ? due
        ? Math.max(Date.now() + 30000, due)
        : Date.now() + day
      : undefined;
    return {
      type,
      ...proof,
      due: until,
      ...(digest ? { summary: digest.summary, request: digest.request } : {}),
      engine: digest ? "ai" : "local",
      pdf,
      draft,
      at,
      issuer: proof.issuer || row.from,
      subject: row.subject,
      steps: p.steps,
      target: shelf ?? p.target,
      // Moving goes last: it gives the message a new number.
      changes: [
        ...changes.filter((x) => x !== "move" && p.steps.includes(x)),
        ...(shelf || p.steps.includes("move") ? ["move"] : []),
      ],
    };
  }
  async function execute(id, a, snap, key) {
    let s = get(id);
    let e = s.events.find((v) => v.key === key);
    if (
      e &&
      box?.page &&
      e.epoch === snap.epoch &&
      !snap.rows.some((r) => r.id === e.message) &&
      !e.digest
    ) {
      const uid = Number(e.message);
      const found = await box.page(a, e.epoch, uid - 1, uid);
      snap = { ...snap, rows: found.rows };
      s = get(id);
      e = s.events.find((v) => v.key === key);
    }
    const lock = id + "|" + key;
    if (
      !e ||
      !live(e) ||
      s.paused ||
      e.until > Date.now() ||
      accounts.get(id) !== a ||
      running.has(lock)
    )
      return;
    const row = snap?.rows.find((r) => r.id === e.message);
    const job = e.job ?? key.split(":")[0];
    const p =
      job === "auto"
        ? { steps: ["reply"], target: "", es: true, match: "" }
        : job === "once"
          ? e.plan
          : s.jobs.find((j) => j.id === job);
    if (p?.paused) return;
    if (
      !p ||
      !row ||
      snap.epoch !== e.epoch ||
      !matches(p, row) ||
      (job === "auto" &&
        (row.robot ||
          replies.get(id).current.levels[category(row.subject)] !== "draft")) ||
      (p.trigger === "delay" && row.answered)
    ) {
      e.status = "failed";
      save(id, s);
      return;
    }
    e.status = "reading";
    delete e.reason;
    delete e.until;
    save(id, s);
    running.add(lock);
    try {
      const info = e.digest
        ? await weekly(id, a, snap, e, p)
        : await inspect(id, a, snap, row, route(p, row));
      if (accounts.get(id) !== a) return;
      const next = get(id),
        event = next.events.find((x) => x.key === key);
      if (!event || event.status !== "reading") return;
      Object.assign(
        event,
        next.paused || next.jobs.some((j) => j.id === job && j.paused)
          ? { status: "paused" }
          : {
              ...info,
              status: info.changes?.length || info.draft ? "pending" : "done",
            },
      );
      save(id, next);
      if (p.auto && event.status === "pending") await settle(id, key);
    } catch (error) {
      if (accounts.get(id) === a) {
        const next = get(id),
          event = next.events.find((x) => x.key === key);
        if (event?.status === "reading") {
          const code = error instanceof AiError ? error.message : "";
          event.status = next.paused ? "paused" : "failed";
          if (["cap", "limit", "limited"].includes(code)) {
            // Wait for the next allowance instead of losing the message.
            event.status = "queued";
            event.reason = code;
            event.until =
              code === "limited" ? Date.now() + 30 * 60000 : tomorrow();
          } else if (code)
            event.reason = reasons.includes(code) ? code : "upstream";
          save(id, next);
        }
      }
    } finally {
      running.delete(lock);
    }
  }
  /** The person allowed this agent to act alone. Each change can be undone. */
  async function settle(id, key) {
    while (box) {
      const s = get(id),
        e = s.events.find((x) => x.key === key),
        change = e?.changes?.[0];
      // A message with a reply to review stays in the inbox.
      if (
        !change ||
        s.paused ||
        s.jobs.some((j) => j.id === e.job && j.paused) ||
        e.status !== "pending" ||
        (change === "move" && e.draft)
      )
        return;
      e.status = "uncertain";
      save(id, s);
      const ids = [encodeId(id, e.epoch, e.message, "INBOX")];
      const result = await box
        .call(
          change === "move" ? "move_mail" : "mark_mail",
          change === "move" ? { ids, folder: e.target } : { ids, as: change },
          id,
        )
        .catch((error) => ({ error }));
      const now = get(id),
        item = now.events.find((x) => x.key === key);
      if (!item) return;
      if (result.error) {
        // Nothing happened: leave it for the person. Otherwise do not repeat it.
        // A transport error can hide an applied change. Never offer a replay.
        if (
          result.error instanceof ToolError &&
          result.error.code !== "uncertain"
        )
          item.status = "pending";
        save(id, now);
        return;
      }
      item.changes.shift();
      item.actions = [
        ...(item.actions ?? []),
        ...result.actions.filter((x) => x.can_undo).map((x) => x.action),
      ];
      item.status = item.changes.length || item.draft ? "pending" : "done";
      save(id, now);
    }
  }
  /** Friday digest: senders and subjects only. Bodies are never sent. */
  async function weekly(id, a, snap, e, p) {
    const lines = e.sources
      .map((x) => snap.rows.find((r) => r.id === x.id))
      .filter(Boolean)
      .map((r) =>
        [r.from, r.subject, r.unread ? (p.es ? "sin leer" : "unread") : ""]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 220),
      );
    const text = await think(
      id,
      p,
      {
        task: "summary",
        text:
          (p.es
            ? "Correos recibidos esta semana. Agrupa por tema y señala lo pendiente:\n"
            : "Mail received this week. Group by topic and point out what is pending:\n") +
          lines.join("\n"),
      },
      () => {
        check(accounts.get(id) === a);
        spend(id, p);
      },
    );
    return text === undefined
      ? { engine: "local" }
      : { engine: "ai", summary: e.summary + "\n" + text };
  }
  // Reserve a bounded page before a moving filter can change the source UID.
  // Only stage existing, explicitly configured arrival jobs here. The other
  // triggers, AI calls and provider writes still run after filtering.
  async function receive(id, a, before, snap, phase = "all") {
    if (a.kind !== "imap" || !active(id)) return;
    const continuous = before?.epoch === snap.epoch;
    const high = highest(snap);
    const latest = continuous ? highest(before) : high;
    const date = new Date();
    let s = list(id);
    const starts = new Map();
    for (const job of s.jobs) {
      if (phase === "drain" || job.trigger !== "arrival" || job.paused)
        continue;
      const cursor = job.cursor;
      // Without consent, a cold start is a baseline only.
      const start =
        cursor && cursor.epoch !== snap.epoch
          ? high
          : !continuous && !job.catchUp
            ? high
            : (cursor?.high ?? latest);
      starts.set(job.id, start);
    }
    const low = Math.min(high, ...starts.values());
    let page;
    const floor = Math.min(...snap.rows.map((r) => Number(r.id)));
    if (
      box?.page &&
      low + 1 < floor &&
      high > low &&
      (snap.hasMore || snap.rows.length >= 100)
    ) {
      page = await box.page(a, snap.epoch, low, high);
      check(page.epoch === snap.epoch && (!page.hasMore || page.rows.length));
      s = list(id);
      if (accounts.get(id) !== a || s.paused) return;
    }
    const replied = new Set(
      s.jobs.some((p) => p.trigger === "delay")
        ? [...accounts.entries()]
            .filter(([, v]) => v.kind === "smtp" && v.address === a.address)
            .flatMap(([key]) =>
              (store.feature("answered", key) ?? [])
                .filter((v) => v.until > Date.now())
                .map((v) => v.message),
            )
        : [],
    );
    const jobs = [
      ...s.jobs,
      {
        id: "auto",
        trigger: "arrival",
        steps: ["reply"],
        match: "",
        target: "",
        es: true,
      },
    ];
    for (const p of jobs) {
      if (p.paused) continue;
      if (p.trigger === "arrival" && p.id !== "auto") {
        if (!starts.has(p.id)) continue;
        const start = starts.get(p.id);
        if (p.cursor?.epoch === snap.epoch && p.cursor.high > start) continue;
        const batch = [...(page ?? snap).rows].sort(
          (a, b) => Number(a.id) - Number(b.id),
        );
        let cursor = start,
          blocked = false;
        for (const row of batch) {
          const uid = Number(row.id);
          if (uid <= cursor || uid > high) continue;
          const key = [p.id, snap.epoch, row.id, ""].join(":");
          if (
            matches(p, row) &&
            !box?.restored(id, snap.epoch, row.id) &&
            !s.events.some((e) => e.key === key) &&
            !s.history?.includes(key)
          ) {
            if (!enqueue(s, snap, row, p, key)) {
              blocked = true;
              break;
            }
          }
          cursor = uid;
        }
        p.cursor = {
          epoch: snap.epoch,
          high: blocked || page?.hasMore ? cursor : Math.max(cursor, high),
          backlog: blocked || !!page?.hasMore,
        };
        continue;
      }
      if (phase === "stage" || !continuous) continue;
      if (
        p.trigger === "friday" &&
        (date.getDay() !== (p.weekday ?? 5) ||
          date.toTimeString().slice(0, 5) < (p.time ?? "00:00"))
      )
        continue;
      if (
        p.trigger === "friday" &&
        p.steps.includes("report") &&
        p.steps.every((x) => ["summary", "report", "classify"].includes(x))
      ) {
        const state = s,
          key = p.id + ":" + date.toDateString();
        const selected = snap.rows
          .filter(
            (r) => matches(p, r) && r.date && Date.now() - r.date < 7 * day,
          )
          .slice(0, 100);
        if (
          !state.paused &&
          selected.length &&
          !state.events.some((e) => e.key === key) &&
          !state.history?.includes(key) &&
          room(state)
        ) {
          const unread = selected.filter((r) => r.unread).length,
            invoices = selected.filter(
              (r) => category(r.subject) === "invoice",
            ).length;
          state.events.unshift({
            key,
            status: p.ai ? "queued" : "done",
            job: p.id,
            name: p.name,
            digest: p.ai ? true : undefined,
            engine: "local",
            created: Date.now(),
            epoch: snap.epoch,
            message: selected[0].id,
            subject: p.name || (p.es ? "Resumen semanal" : "Weekly digest"),
            steps: p.steps,
            summary: p.es
              ? selected.length +
                " mensajes · " +
                unread +
                " sin leer · " +
                invoices +
                " facturas"
              : selected.length +
                " messages · " +
                unread +
                " unread · " +
                invoices +
                " invoices",
            sources: selected.map((r) => ({
              id: r.id,
              subject: r.subject.slice(0, 150),
            })),
          });
          save(id, state);
        }
        continue;
      }
      const rows = snap.rows.filter(
        (r) =>
          matches(p, r) &&
          !box?.restored(id, snap.epoch, r.id) &&
          (p.trigger === "friday" ||
            (p.trigger === "delay"
              ? !r.robot &&
                !r.answered &&
                !replied.has(r.messageId) &&
                r.date &&
                Date.now() - r.date >= day * 5 &&
                Date.now() - r.date <= day * 14
              : Number(r.id) > latest)),
      );
      for (const row of rows) {
        if (accounts.get(id) !== a || s.paused) return;
        if (
          p.id === "auto" &&
          (row.robot ||
            replies.get(id).current.levels[category(row.subject)] !== "draft")
        )
          continue;
        const key = [
          p.id,
          snap.epoch,
          row.id,
          p.trigger === "friday" ? date.toDateString() : "",
        ].join(":");
        enqueue(s, snap, row, p, key);
      }
    }
    // Commit the bounded batch before any await. Only read operations may resume.
    if (accounts.get(id) !== a || s.paused) return;
    save(id, s);
    if (phase === "stage") return;
    for (const e of s.events.filter(live).reverse()) {
      if (accounts.get(id) !== a) break;
      await execute(id, a, snap, e.key);
    }
  }
  async function run(b) {
    const { id, op } = b,
      a = accounts.get(id),
      snap = cache.load(id);
    check(a && a.kind === "imap");
    const s = list(id);
    const newJob = (p) => ({
      ...p,
      id: randomUUID(),
      ...(p.trigger === "arrival" && box?.page && snap
        ? { cursor: { epoch: snap.epoch, high: highest(snap) } }
        : {}),
    });
    if (op === "list") return s;
    if (op === "pause") {
      s.paused = true;
      rules.pauseAll(id, a);
      save(id, s);
    } else if (op === "resume") {
      s.paused = false;
      for (const job of s.jobs)
        if (!job.catchUp && snap && job.cursor)
          job.cursor = { epoch: snap.epoch, high: highest(snap) };
      save(id, s);
    } else if (["remove", "update", "disable", "enable"].includes(op)) {
      const index = s.jobs.findIndex((j) => j.id === b.job);
      check(index >= 0);
      if (op === "disable" || op === "enable") {
        const job = s.jobs[index];
        job.paused = op === "disable";
        if (!job.paused && !job.catchUp && snap && job.cursor)
          job.cursor = { epoch: snap.epoch, high: highest(snap) };
      } else {
        // A new revision never inherits queued operations or their approvals.
        if (op === "update") {
          check(b.confirm === true);
          s.jobs[index] = {
            ...newJob(validate(b.plan)),
            paused: !!s.jobs[index].paused,
          };
        } else s.jobs.splice(index, 1);
        for (const e of s.events)
          if (
            (live(e) || ["pending", "failed"].includes(e.status)) &&
            (e.job === b.job || e.key.startsWith(b.job + ":"))
          ) {
            e.status = "dismissed";
            delete e.draft;
            delete e.at;
          }
      }
      save(id, s);
    } else if (op === "create") {
      const p = validate(b.plan);
      check(s.jobs.length < 30 && b.confirm === true);
      if (
        !s.jobs.some(
          ({ id, paused, cursor, ...j }) =>
            JSON.stringify(j) === JSON.stringify(p),
        )
      )
        s.jobs.push(newJob(p));
      save(id, s);
    } else if (op === "preview" || op === "once") {
      const p = validate(b.plan);
      const row = snap?.rows.find((r) => r.id === b.message);
      check(row && snap.epoch === b.epoch);
      if (op === "preview")
        return {
          matches: matches(p, row),
          ...(await inspect(id, a, snap, row, route(p, row), false).catch(
            (e) => {
              throw e instanceof AiError ? Error("ai:" + e.message) : e;
            },
          )),
        };
      check(!s.paused && b.confirm === true && matches(p, row));
      const key = "once:" + snap.epoch + ":" + row.id + ":" + JSON.stringify(p);
      check(enqueue(s, snap, row, p, key));
      save(id, s);
      await execute(id, a, snap, key);
    } else {
      const e = s.events.find((x) => x.key === b.key);
      check(e);
      if (op === "approve" || op === "retry")
        check(!s.jobs.some((j) => j.id === e.job && j.paused));
      if (op === "retry") {
        check(
          !s.paused &&
            ["failed", "interrupted", "paused"].includes(e.status) &&
            e.epoch === snap?.epoch &&
            (box?.page || snap.rows.some((row) => row.id === e.message)),
        );
        e.status = "queued";
        save(id, s);
        await execute(id, a, snap, e.key);
      } else if (op === "dismiss") {
        check(!live(e) && e.status !== "uncertain");
        delete s.full;
        e.status = "dismissed";
        delete e.draft;
        delete e.at;
        save(id, s);
      } else if (op === "acknowledge") {
        check(
          e.status === "uncertain" &&
            b.confirm === true &&
            !running.has(id + "|" + e.key),
        );
        e.status = "verified";
        delete e.at;
        delete e.draft;
        save(id, s);
      } else if (op === "notified") {
        e.notified = true;
        save(id, s);
      } else if (op === "approve") {
        check(
          !s.paused &&
            e.status === "pending" &&
            e.epoch === snap?.epoch &&
            (box?.page || snap.rows.some((r) => r.id === e.message)) &&
            e.changes[0] === b.action &&
            e.target === b.target &&
            b.confirm === true,
        );
        e.status = "uncertain";
        save(id, s);
        const lock = id + "|" + e.key;
        running.add(lock);
        try {
          let receipt;
          if (box?.call) {
            const ids = [encodeId(id, e.epoch, e.message, "INBOX")];
            receipt = await box.call(
              b.action === "move" ? "move_mail" : "mark_mail",
              b.action === "move"
                ? { ids, folder: e.target }
                : { ids, as: b.action },
              id,
            );
            check(
              receipt.actions.length === 1 &&
                receipt.actions[0].status === "done" &&
                receipt.actions[0].count === 1,
            );
          } else
            await write(a, {
              change: b.action,
              target: e.target,
              epoch: e.epoch,
              message: e.message,
            });
          if (accounts.get(id) !== a) throw Error("expired");
          const state = get(id),
            item = state.events.find((x) => x.key === b.key);
          if (item) {
            item.changes.shift();
            if (receipt?.actions[0].can_undo)
              item.actions = [
                ...(item.actions ?? []),
                receipt.actions[0].action,
              ];
            item.status =
              item.changes.length || item.draft ? "pending" : "done";
            save(id, state);
          }
        } finally {
          running.delete(lock);
        }
      } else throw Error("invalid");
    }
    return list(id);
  }
  async function reserve(id, a, before, snap) {
    await receive(id, a, before, snap, "stage");
    check(accounts.get(id) === a);
    const s = list(id);
    const arrivals = s.jobs.filter((p) => !p.paused && p.trigger === "arrival");
    const held = new Set(
      s.events
        .filter(
          (e) =>
            e.epoch === snap.epoch &&
            !e.digest &&
            (live(e) || ["pending", "uncertain", "failed"].includes(e.status)),
        )
        .map((e) => e.message),
    );
    // New mail can arrive between reading INBOX and running the filter search.
    // Do not advance a moving filter past the slowest agent's reviewed UID.
    const through = arrivals.length
      ? Math.min(
          highest(snap),
          ...arrivals.map((p) =>
            p.cursor?.epoch === snap.epoch ? p.cursor.high : 0,
          ),
        )
      : undefined;
    return { held, through, epoch: snap.epoch };
  }
  function revokeAi(id) {
    const state = get(id);
    // Switching back to a previous profile must not revive an old grant.
    for (const plan of [...state.jobs, ...state.events.map((e) => e.plan)])
      if (plan?.ai) plan.ai.revision = "revoked";
    save(id, state);
  }
  return { receive, reserve, run, active, list, paused, revokeAi };
}
