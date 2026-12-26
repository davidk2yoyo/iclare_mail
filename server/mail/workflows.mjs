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
      (s.jobs.length ||
        Object.values(replies.get(id).current.levels).includes("draft"))
    );
  };
  function list(id) {
    const s = get(id);
    return {
      ...s,
      events: s.events
        .filter((x) => x.created > Date.now() - 14 * day)
        .map((e) => ({
          ...e,
          status:
            e.status === "reading" && !running.has(e.key)
              ? "interrupted"
              : e.status,
        })),
    };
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
  async function execute(id, a, snap, row, p, key) {
    const s = list(id);
    if (
      s.paused ||
      s.events.some((e) => e.key === key) ||
      s.events.length >= 250 ||
      running.has(key)
    )
      return;
    const e = {
      key,
      created: Date.now(),
      epoch: snap.epoch,
      message: row.id,
      subject: row.subject,
      status: "reading",
      steps: p.steps,
    };
    s.events.unshift(e);
    save(id, s);
    running.add(key);
    try {
      const info = await inspect(id, a, snap, row, p);
      if (accounts.get(id) !== a) return;
      const next = get(id),
        event = next.events.find((x) => x.key === key);
      if (!event) return;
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
        if (event) {
          event.status = "failed";
          save(id, next);
        }
      }
    } finally {
      running.delete(key);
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
    const s = get(id);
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
        const state = list(id),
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
          state.events.length < 250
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
      for (const row of rows.slice(0, 20)) {
        if (accounts.get(id) !== a || get(id).paused) return;
        if (p.id !== "auto" && !get(id).jobs.some((j) => j.id === p.id)) break;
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
        await execute(id, a, snap, row, p, key);
      }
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
      check(!s.paused && b.confirm === true);
      await execute(
        id,
        a,
        snap,
        row,
        p,
        "once:" + snap.epoch + ":" + row.id + ":" + JSON.stringify(p),
      );
    } else {
      const e = s.events.find((x) => x.key === b.key);
      check(e);
      if (op === "dismiss") {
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
