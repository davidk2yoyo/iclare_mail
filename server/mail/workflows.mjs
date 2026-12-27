// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { category, choose, renderReply } from "../../src/replies.ts";
import { evidence } from "../../src/evidence.ts";
import { pdfText } from "./pdf.mjs";
import { validProposal } from "../../src/agent-contract.ts";
const changes = ["star", "read", "move"];
const day = 86400000;
function check(x) {
  if (!x) throw Error("invalid");
}
function validate(p) {
  check(p && typeof p.es === "boolean");
  const { es, ...proposal } = p;
  check(validProposal(proposal));
  return { ...proposal, match: p.match.trim(), target: p.target.trim(), es };
}
function matches(p, row) {
  const s = (
    row.from +
    " " +
    (row.sender ?? "") +
    " " +
    row.subject
  ).toLowerCase();
  return (
    !p.match ||
    p.match
      .toLowerCase()
      .split("|")
      .some((x) => x.trim() && s.includes(x.trim()))
  );
}
export function workflows(
  store,
  accounts,
  cache,
  socket,
  replies,
  rules,
  write,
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
        s.jobs.length ||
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
        e.created > Date.now() - 14 * day ||
        (e.at && !e.notified && e.at > Date.now() - 14 * day),
    );
    for (const e of s.events)
      if (e.status === "reading" && !running.has(id + "|" + e.key))
        e.status = "interrupted";
    return s;
  }
  function room(s) {
    if (s.events.length < 250) return true;
    const old = s.events.findLastIndex((e) => !protectedEvent(e));
    if (old < 0) {
      s.full = true;
      return false;
    }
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
      plan: p.id ? undefined : p,
    });
    return true;
  }
  async function inspect(id, a, snap, row, p) {
    const op = { epoch: snap.epoch, message: row.id };
    let text = row.subject,
      pdf = false;
    if (p.steps.some((x) => ["summary", "extract"].includes(x))) {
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
    const type = category(text),
      proof = evidence(text);
    const style = choose(
      replies.get(id).current.profiles,
      row.sender || row.from,
      type,
      a.address,
    );
    const draft = p.steps.includes("reply")
      ? renderReply(
          style,
          p.es
            ? "Gracias por tu mensaje. Voy a revisarlo y te responderé pronto."
            : "Thank you for your email. I’ll review it and get back to you.",
          p.es,
        )
      : undefined;
    const due = proof.due ? new Date(proof.due + "T09:00:00").getTime() : 0;
    const at = p.steps.includes("remind")
      ? due
        ? Math.max(Date.now() + 30000, due)
        : Date.now() + day
      : undefined;
    return {
      type,
      ...proof,
      pdf,
      draft,
      at,
      issuer: proof.issuer || row.from,
      subject: row.subject,
      steps: p.steps,
      target: p.target,
      changes: p.steps.filter((x) => changes.includes(x)),
    };
  }
  async function execute(id, a, snap, key) {
    const s = get(id),
      e = s.events.find((v) => v.key === key),
      lock = id + "|" + key;
    if (
      !e ||
      !live(e) ||
      s.paused ||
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
    save(id, s);
    running.add(lock);
    try {
      const info = await inspect(id, a, snap, row, p);
      if (accounts.get(id) !== a) return;
      const next = get(id),
        event = next.events.find((x) => x.key === key);
      if (!event || event.status !== "reading") return;
      Object.assign(
        event,
        next.paused
          ? { status: "paused" }
          : {
              ...info,
              status: info.changes.length || info.draft ? "pending" : "done",
            },
      );
      save(id, next);
    } catch {
      if (accounts.get(id) === a) {
        const next = get(id),
          event = next.events.find((x) => x.key === key);
        if (event?.status === "reading") {
          event.status = "failed";
          save(id, next);
        }
      }
    } finally {
      running.delete(lock);
    }
  }
  async function receive(id, a, before, snap) {
    if (
      !before ||
      a.kind !== "imap" ||
      snap.epoch !== before.epoch ||
      !active(id)
    )
      return;
    const latest = Math.max(0, ...before.rows.map((x) => Number(x.id)));
    const date = new Date();
    const s = list(id);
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
      if (p.trigger === "friday" && date.getDay() !== 5) continue;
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
            status: "done",
            created: Date.now(),
            epoch: snap.epoch,
            message: selected[0].id,
            subject: p.es ? "Resumen del viernes" : "Friday digest",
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
    if (op === "list") return s;
    if (op === "pause") {
      s.paused = true;
      rules.pauseAll(id, a);
      save(id, s);
    } else if (op === "resume") {
      s.paused = false;
      save(id, s);
    } else if (op === "remove") {
      s.jobs = s.jobs.filter((j) => j.id !== b.job);
      for (const e of s.events)
        if (live(e) && (e.job === b.job || e.key.startsWith(b.job + ":")))
          e.status = "dismissed";
      save(id, s);
    } else if (op === "create") {
      const p = validate(b.plan);
      check(s.jobs.length < 30 && b.confirm === true);
      if (
        !s.jobs.some(({ id, ...j }) => JSON.stringify(j) === JSON.stringify(p))
      )
        s.jobs.push({ ...p, id: randomUUID() });
      save(id, s);
    } else if (op === "preview" || op === "once") {
      const p = validate(b.plan);
      const row = snap?.rows.find((r) => r.id === b.message);
      check(row && snap.epoch === b.epoch);
      if (op === "preview")
        return {
          matches: matches(p, row),
          ...(await inspect(id, a, snap, row, p)),
        };
      check(!s.paused && b.confirm === true && matches(p, row));
      const key = "once:" + snap.epoch + ":" + row.id + ":" + JSON.stringify(p);
      check(enqueue(s, snap, row, p, key));
      save(id, s);
      await execute(id, a, snap, key);
    } else {
      const e = s.events.find((x) => x.key === b.key);
      check(e);
      if (op === "retry") {
        check(
          !s.paused &&
            ["failed", "interrupted", "paused"].includes(e.status) &&
            e.epoch === snap?.epoch &&
            snap.rows.some((row) => row.id === e.message),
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
      } else if (op === "notified") {
        e.notified = true;
        save(id, s);
      } else if (op === "approve") {
        check(
          !s.paused &&
            e.status === "pending" &&
            e.epoch === snap?.epoch &&
            snap.rows.some((r) => r.id === e.message) &&
            e.changes[0] === b.action &&
            e.target === b.target &&
            b.confirm === true,
        );
        e.status = "uncertain";
        save(id, s);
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
          item.status = item.changes.length || item.draft ? "pending" : "done";
          save(id, state);
        }
      } else throw Error("invalid");
    }
    return list(id);
  }
  return { receive, run, active, list, paused };
}
