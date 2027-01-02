// SPDX-License-Identifier: Apache-2.0
import { findDate, cleanSubject } from "../../src/date-hints.ts";
import { readDraft, isAddress } from "../../src/event-draft.ts";
import {
  startOf,
  endOf,
  here,
  momentOf,
  readDay,
  wallOf,
} from "../../src/moments.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  category,
  choose,
  renderReply,
  stylePrompt,
} from "../../src/replies.ts";
import { evidence } from "../../src/evidence.ts";
import { pdfText } from "./pdf.mjs";
import {
  acts,
  blocks,
  checked,
  checkedBlock,
  calendarStart,
  dated,
  isAct,
  isChoice,
  isFork,
  leaves,
  outgoing,
  reaches,
  passes,
  replyAhead,
  says,
  upgrade,
} from "../../src/flow.ts";
import { decodeId, encodeId, ToolError } from "./tools.mjs";
import { recent, unanswerable } from "./outbound.mjs";
const day = 86400000;

function formatSlot(start, end, es, zone = here()) {
  const locale = es ? "es" : "en";
  const clock = { hour: "2-digit", minute: "2-digit", timeZone: zone };
  const at = new Date(start).toLocaleString(locale, {
    ...clock,
    year: "numeric",
    month: "short",
    day: "numeric",
    weekday: "short",
  });
  return (
    at +
    " – " +
    new Date(end).toLocaleTimeString(locale, clock) +
    " (" +
    zone +
    ")"
  );
}
/** A whole day, without moving it to another zone. */
const formatDay = (ymd, es) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString(es ? "es" : "en", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
/** «3 días antes» reads better than «4320 min». */
function ahead(minutes, es) {
  if (!minutes) return es ? "aviso en el momento" : "alert at the time";
  const [n, one, many] =
    minutes % 1440 === 0
      ? [minutes / 1440, es ? "día" : "day", es ? "días" : "days"]
      : minutes % 60 === 0
        ? [minutes / 60, es ? "hora" : "hour", es ? "horas" : "hours"]
        : [minutes, es ? "minuto" : "minute", es ? "minutos" : "minutes"];
  const span = n + " " + (n === 1 ? one : many);
  return es ? "aviso " + span + " antes" : "alert " + span + " before";
}
const fingerprint = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

function check(x) {
  if (!x) throw Error("invalid");
}
/** Forms from earlier versions are read as the blocks they stand for. */
const validate = (p) => {
  check(p && typeof p === "object");
  return checked(upgrade(p));
};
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
const matches = (p, row) => reaches(p.flow, row);
const onArrival = (p) => p.when.on === "arrival";
/** A name for the same change on screen and here. */
const shape = (x) =>
  JSON.stringify(
    [
      "do",
      "to",
      "text",
      "note",
      "subject",
      "url",
      "brief",
      "slots",
      "duration",
    ].map((k) => x?.[k] ?? ""),
  );
/**
 * What leaves without asking was approved word by word: the same list, in the
 * same order, as the one the person had on screen.
 */
function approved(p, sends) {
  if (!p.auto) return;
  const list = outgoing(p.flow).map(shape);
  check(
    !list.length ||
      (Array.isArray(sends) &&
        JSON.stringify(sends.map(shape)) === JSON.stringify(list)),
  );
}
const reports = (p) => acts(p.flow).some((x) => x.do === "report");
/** Days covered by a schedule: since the previous chosen weekday. */
function span(when, today) {
  for (let n = 1; n < 7; n++)
    if (when.weekdays.includes((today + 7 - n) % 7)) return n;
  return 7;
}
/** Tasks recorded by earlier versions, shown with today's blocks. */
function renew(e) {
  if (e.plan) e.plan = upgrade(e.plan);
  if (!Array.isArray(e.steps)) return e;
  const { steps, target, ...rest } = e;
  return {
    ...rest,
    trail: steps.map((x, i) => ({
      id: "e" + i,
      do: x === "classify" ? "summary" : x,
      ...(["move", "label"].includes(x) && target ? { to: target } : {}),
    })),
    ...(steps.includes("label") ? { labels: [target] } : {}),
    ...(e.changes
      ? {
          changes: e.changes.map((x) =>
            typeof x === "string"
              ? { do: x, ...(x === "move" ? { to: target } : {}) }
              : x,
          ),
        }
      : {}),
  };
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
  const get = (id) => {
    const s = store.feature("workflows", id) ?? {
      jobs: [],
      events: [],
      paused: false,
    };
    s.jobs = s.jobs.map(upgrade);
    s.events = s.events.map(renew);
    return s;
  };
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
        !p.ai.single,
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
  /** Automatic messages today, over every automation of the mailbox. */
  function today(s) {
    const now = new Date().toDateString();
    if (s.out?.day !== now) s.out = { day: now, count: 0, people: [] };
    return s.out;
  }
  const own = () => [...accounts.values()].map((x) => x.address.toLowerCase());
  /** Follow the drawing for one message. This only reads and prepares. */
  async function inspect(id, a, snap, row, p, live = true) {
    const op = { epoch: snap.epoch, message: row.id };
    const all = blocks(p.flow);
    // One reading answers everything: each result of a block is a question too.
    const questions = all.flatMap((x) =>
      isFork(x) && x.ask.look === "ai"
        ? [{ id: x.id, q: x.ask.question }]
        : isChoice(x)
          ? x.ways.map((w) => ({
              id: w.id,
              q:
                "[" +
                x.pick.name +
                "] " +
                (p.es ? "¿Es «" : "Is it “") +
                w.name +
                (p.es ? "»?" : "”?") +
                (w.hint ? " (" + w.hint + ")" : ""),
            }))
          : [],
    );
    const guides = all.filter((x) => isChoice(x) && x.pick.prompt);
    const answered = (key) =>
      digest.yes.includes(String(questions.findIndex((x) => x.id === key) + 1));
    let text = row.subject,
      body,
      pdf = false,
      unread = false,
      file,
      digest,
      shelves = [];
    async function open() {
      if (body) return;
      if (row.guests) {
        body = { runs: [] };
        return;
      }
      body = await socket(a, null, op);
      file = body.files?.find((f) => /\.pdf$/i.test(f.name));
      text += "\n" + body.runs.map((r) => r.text).join("");
      if (file && all.some((x) => x.do === "extract")) {
        check(accounts.get(id) === a);
        const part = await socket(a, null, { ...op, part: file.id });
        try {
          text = (await pdfText(part)) + "\n" + text;
          pdf = true;
        } catch (e) {
          if (e.message === "busy") throw e;
          // Damaged, locked or too large: the message itself still counts.
          unread = true;
        }
      }
    }
    const style = (type) =>
      choose(
        replies.get(id).current.profiles,
        row.sender || row.from,
        type,
        a.address,
      );
    /** One reading answers the questions, the summary and the folder. */
    async function consult(reply) {
      if (!p.ai || !ai) return;
      await open();
      const first = !digest;
      if (first && all.some((x) => x.do === "sort"))
        // Clara may only choose among folders the person already has.
        shelves = (await socket(a, null, { kind: "folders", folderOp: true }))
          .filter((f) => f.role === "custom" && !f.closed)
          .slice(0, 60)
          .map((f) => f.path);
      const es = p.es;
      const answer = await think(
        id,
        p,
        {
          task: "agent",
          text:
            (reply
              ? (es
                  ? "Prepara también una respuesta completa."
                  : "Also write a complete reply.") +
                (reply.note
                  ? (es ? " La respuesta debe decir: " : " It should say: ") +
                    reply.note
                  : "")
              : es
                ? "No hace falta respuesta."
                : "No reply needed.") +
            (shelves.length && first
              ? (es ? " Carpetas: " : " Folders: ") + JSON.stringify(shelves)
              : "") +
            (questions.length && first
              ? (es ? " Preguntas: " : " Questions: ") +
                questions.map((x, i) => i + 1 + ". " + x.q).join(" ") +
                (all.some(isChoice)
                  ? es
                    ? " De las que empiezan por el mismo nombre entre corchetes, elige como mucho una."
                    : " Among those starting with the same name in brackets, choose at most one."
                  : "")
              : "") +
            (guides.length && first
              ? (es ? " Criterio del usuario: " : " The user's criteria: ") +
                guides
                  .map((x) => "[" + x.pick.name + "] " + x.pick.prompt)
                  .join(" ")
              : ""),
          context: [
            (es ? "De: " : "From: ") + row.from,
            (es ? "Asunto: " : "Subject: ") + row.subject,
            "",
            text,
          ]
            .join("\n")
            .slice(0, 24000),
          guide: reply
            ? stylePrompt(
                style(digest?.type ?? category(text)),
                replies.get(id).current.rules?.reply,
                es,
              )
            : undefined,
        },
        () => {
          check(accounts.get(id) === a);
          if (live) spend(id, p);
        },
      );
      if (answer === undefined) return;
      const said = JSON.parse(answer);
      if (first) digest = said;
      if (reply) digest.reply = { id: reply.id, text: said.draft };
      return digest;
    }
    // Without the AI nobody can answer or choose. Say so instead of "done".
    const must = async (reply) => {
      if (!digest && !(await consult(reply))) throw new AiError("model");
    };

    const calendar = box?.calendar;
    let waiting,
      review = false;
    const offered = new Map();
    async function withSlots(value, step) {
      if (!step.slots) return value;
      const minutes = step.duration ?? 30;
      if (!offered.has(minutes)) {
        const from = Date.now();
        const { free } = await calendar.run({
          op: "free",
          from,
          to: from + 14 * day,
          minutes,
          max: 12,
        });
        offered.set(minutes, free);
      }
      const options = offered.get(minutes).slice(0, step.slots);
      if (options.length !== step.slots) {
        waiting = "slots";
        return;
      }
      const times = options
        .map(({ start, end }) => "• " + formatSlot(start, end, p.es))
        .join("\n");
      const placeholder = /\{\{(?:huecos|slots)\}\}/gi;
      return placeholder.test(value)
        ? value.replace(placeholder, () => times)
        : [value, times].filter(Boolean).join("\n\n");
    }
    async function dateAction(step, mark) {
      await open();
      const now = Date.now();
      const hint = findDate(row.subject, text, { now: row.date ?? now });
      let time;
      if (hint && !hint.unsure) time = hint.time;
      else if (step.do === "alarm" && p.when.on === "delay" && row.date) {
        // The explicit wait is itself a date, even for a message with none.
        const zone = here(),
          wall = wallOf(row.date, zone);
        const start = momentOf({ ...wall, day: wall.day + p.when.days }, zone);
        time = { allDay: false, start, end: start, zone };
      } else {
        if (!digest && p.ai) await consult();
        const due = digest?.due;
        if (
          typeof due === "string" &&
          readDay(due) !== undefined &&
          readDay(due) >= wallOf(now, here()).day
        ) {
          time = { allDay: true, from: due, to: due };
          // A date suggested by a model always needs a person to verify it.
          review = true;
        }
      }
      if (!time) {
        waiting = "date";
        mark.none = true;
        return;
      }
      const minutes =
        step.minutes ??
        (step.days === undefined ? undefined : step.days * 1440);
      const draft = readDraft({
        title: hint?.title || cleanSubject(row.subject) || row.subject,
        kind: { event: "event", alarm: "reminder", deadline: "due" }[step.do],
        calendar: "mine",
        time,
        alerts: minutes === undefined ? [] : [minutes],
        source: {
          account: id,
          folder: "INBOX",
          epoch: snap.epoch,
          message: row.id,
          subject: row.subject,
          sender: row.sender || row.from,
        },
      });
      if (!draft?.source) {
        waiting = "date";
        mark.none = true;
        return;
      }
      mark.at = startOf(time);
      const when = time.allDay
        ? formatDay(time.from, p.es)
        : formatSlot(time.start, time.end, p.es, time.zone);
      changes.push({
        id: step.id,
        do: step.do,
        subject: draft.title,
        text:
          when + (minutes === undefined ? "" : " · " + ahead(minutes, p.es)),
        draft,
      });
    }

    const trail = [],
      changes = [],
      labels = [],
      reminders = [];
    let draft,
      result = "",
      list = p.flow;
    while (list) {
      let next;
      for (const [i, step] of list.entries()) {
        if (isFork(step)) {
          const { ask } = step;
          let yes = passes(ask, row);
          if (yes === undefined) {
            await open();
            if (ask.look === "pdf") yes = !!file;
            else if (ask.look === "text") yes = says(ask, text);
            else {
              await must();
              yes = answered(step.id);
            }
          }
          trail.push({ id: step.id, ask, went: yes ? "yes" : "no" });
          next = yes ? step.yes : step.no;
          break;
        }
        if (isChoice(step)) {
          await must();
          const way = step.ways.find((w) => answered(w.id));
          trail.push({
            id: step.id,
            pick: step.pick.name,
            ...(way ? { went: way.id, way: way.name } : {}),
          });
          result = way?.name ?? "";
          next = way?.steps;
          break;
        }
        const mark = { id: step.id, do: step.do };
        if (step.to) mark.to = step.to;
        if (dated(step.do)) {
          await dateAction(step, mark);
          trail.push(mark);
          continue;
        }
        if (row.guests && (leaves(step.do) || step.do === "reply")) {
          // Recipients come only from this occurrence. A generated reply
          // has no approved wording, so always show it before sending.
          if (!row.guests.length || row.guests.length > 25) {
            mark.none = true;
            waiting = "guests";
          } else {
            let words = step.text;
            if (step.do === "reply") {
              await consult(step);
              words =
                digest?.reply?.text ||
                (p.es
                  ? "Gracias por la reunión."
                  : "Thank you for the meeting.");
              review = true;
            }
            const to = row.guests.join(", ");
            mark.to = to;
            changes.push({
              id: step.id,
              do: "mail",
              to,
              subject: step.subject || row.subject,
              text: await withSlots(words, step),
            });
          }
          trail.push(mark);
          continue;
        }
        if (leaves(step.do)) {
          const why = step.do === "send" && unanswerable(row, own());
          if (why) Object.assign(mark, { none: true, why });
          else {
            await open();
            if (step.brief && !digest) await consult();
            const { slots, duration, ...change } = step;
            if (slots) change.text = await withSlots(step.text, step);
            changes.push({ ...change, ...(result ? { result } : {}) });
          }
          trail.push(mark);
          continue;
        }
        if (["summary", "extract", "sort"].includes(step.do)) {
          await open();
          const ahead = replyAhead(list.slice(i), row);
          if (step.do === "sort") {
            await must(ahead);
            const shelf = shelves.find((f) => f === digest.folder);
            // What fits nowhere stays in the inbox.
            if (shelf) {
              mark.to = shelf;
              changes.push({ id: step.id, do: "move", to: shelf });
            } else mark.none = true;
          } else if (!digest) await consult(ahead);
        } else if (step.do === "reply") {
          if (digest?.reply?.id !== step.id) await consult(step);
          draft = digest
            ? digest.reply?.text || undefined
            : renderReply(
                style(category(text)),
                p.es
                  ? "Gracias por tu mensaje. Voy a revisarlo y te responderé pronto."
                  : "Thank you for your email. I’ll review it and get back to you.",
                p.es,
              );
          if (step.slots)
            draft = await withSlots(
              !digest && step.note?.match(/\{\{(?:huecos|slots)\}\}/i)
                ? step.note
                : draft,
              step,
            );
          if (!draft) mark.none = true;
        } else if (step.do === "remind") reminders.push([step, mark]);
        else if (step.do === "label") labels.push(step.to);
        else if (step.do !== "report")
          changes.push({
            id: step.id,
            do: step.do,
            ...(step.do === "move" ? { to: step.to } : {}),
          });
        trail.push(mark);
      }
      list = next;
    }
    const { summary, ...proof } = evidence(text);
    const until = proof.due || digest?.due || "";
    let at;
    for (const [step, mark] of reminders) {
      const due = until && new Date(until + "T09:00:00").getTime();
      const time =
        step.when === "due" && due
          ? due - step.days * day
          : // Without a date it asks tomorrow instead of keeping quiet.
            Date.now() + (step.when === "due" ? 1 : step.days) * day;
      mark.at = Math.max(Date.now() + 30000, time);
      if (step.when === "due" && !due) mark.none = true;
      at = Math.min(at ?? Infinity, mark.at);
    }
    // Moving goes last: it gives the message a new number.
    const places = (x) => ["move", "archive"].includes(x.do);
    return {
      type: digest?.type ?? category(text),
      ...proof,
      ...(body ? { summary } : {}),
      due: until,
      ...(digest ? { summary: digest.summary, request: digest.request } : {}),
      engine: digest ? "ai" : "local",
      pdf,
      ...(unread ? { unread } : {}),
      draft,
      at,
      issuer: proof.issuer || row.from,
      subject: row.subject,
      trail,
      ...(changes.some((x) => leaves(x.do))
        ? {
            mail: {
              name: row.from,
              sender: row.sender ?? "",
              date: row.date ?? null,
              messageId: body?.messageId ?? row.messageId,
              refs: row.refs ?? [],
            },
          }
        : {}),
      ...(labels.length ? { labels } : {}),
      ...(trail.some((x) => x.do) ? {} : { idle: true }),
      ...(waiting ? { reason: waiting } : {}),
      ...(review ? { review: true } : {}),
      changes: waiting
        ? []
        : [...changes.filter((x) => !places(x)), ...changes.filter(places)],
    };
  }
  // Local clock jobs do not depend on a successful IMAP sync. The cursor is
  // committed with the queue. A restarted process may only propose missed work.
  const opened = Date.now(),
    ticking = new Set();
  function occurrence(id, p, entry) {
    if (
      entry.state === "cancelled" ||
      entry.answer === "no" ||
      entry.done ||
      (entry.source?.account && entry.source.account !== id) ||
      (entry.account && entry.account !== id)
    )
      return;
    const w = p.when,
      t = entry.time;
    if (entry.kind !== (w.on === "due" ? "due" : "event")) return;
    if (w.words?.length && !says({ words: w.words }, entry.title)) return;
    const guests = [
      ...new Set(
        (entry.people ?? [])
          .filter((x) => x.answer !== "no" && typeof x.address === "string")
          .map((x) => x.address.toLowerCase())
          .filter((x) => isAddress(x) && !unanswerable({ sender: x }, own())),
      ),
    ].sort();
    if (w.guests && !guests.length) return;
    const start = startOf(t),
      end = endOf(t);
    let at;
    if (w.on === "after") at = end;
    else if (w.on === "before") at = start - w.minutes * 60000;
    else {
      const zone = t.allDay ? here() : t.zone;
      const { day, sec } = wallOf(start, zone);
      at = momentOf(
        { day: day - (w.days ?? 0), sec: t.allDay ? 9 * 3600 : sec },
        zone,
      );
    }
    const title = entry.title;
    const row = {
      id: entry.key,
      subject: title,
      from: title,
      date: at,
      guests,
    };
    if (!matches(p, row)) return;
    const stamp = fingerprint([
      entry.calendar,
      entry.key,
      start,
      end,
      title,
      guests,
      entry.state,
      entry.answer,
      entry.organizer?.address,
    ]);
    return {
      row,
      slot: { key: entry.key, calendar: entry.calendar, at, start, stamp },
    };
  }
  function currentOccurrence(id, p, slot) {
    if (!p || !calendarStart(p.when)) return;
    const hit = box.calendar
      .entries(slot.start - 1, slot.start + 1)
      .find((x) => x.key === slot.key && x.calendar === slot.calendar);
    const found = hit && occurrence(id, p, hit);
    if (found?.slot.stamp === slot.stamp && found.slot.at === slot.at)
      return found.row;
  }
  async function tick(only) {
    if (!box?.calendar) return;
    for (const [id, a] of accounts) {
      if ((only && id !== only) || a.kind !== "imap" || ticking.has(id))
        continue;
      const s = list(id);
      if (s.paused || !s.jobs.some((j) => calendarStart(j.when) && !j.paused))
        continue;
      ticking.add(id);
      try {
        const now = Date.now();
        let changed = false;
        for (const p of s.jobs) {
          if (p.paused || !calendarStart(p.when)) continue;
          const from = p.through ?? now - 1;
          if (from >= now) continue;
          const through = Math.min(now, from + 30 * day);
          const look =
            p.when.on === "before"
              ? p.when.minutes * 60000
              : p.when.on === "due"
                ? (p.when.days ?? 0) * day + day
                : 0;
          const all = box.calendar.entries(from - day, through + look + day);
          let full = false;
          for (const entry of all) {
            const found = occurrence(id, p, entry);
            if (!found || found.slot.at <= from || found.slot.at > through)
              continue;
            const { row, slot } = found;
            const key =
              p.id + ":calendar:" + fingerprint([slot.calendar, slot.key]);
            if (s.events.some((x) => x.key === key) || s.history?.includes(key))
              continue;
            if (!enqueue(s, { epoch: "calendar" }, row, p, key)) {
              full = true;
              break;
            }
            const local = box.calendar.find(entry.id);
            Object.assign(s.events[0], {
              occurrence: slot,
              review:
                slot.at <= opened ||
                now - slot.at > 120000 ||
                entry.state !== "sure" ||
                !!entry.readOnly ||
                !local ||
                !!local.raw ||
                (!!local.sent &&
                  !own().includes(local.organizer?.address?.toLowerCase())),
            });
          }
          if (!full) p.through = through;
          changed = true;
        }
        if (changed) save(id, s);
        for (const e of s.events
          .filter((x) => x.occurrence && live(x))
          .reverse()) {
          if (accounts.get(id) !== a) break;
          await execute(id, a, undefined, e.key);
        }
      } finally {
        ticking.delete(id);
      }
    }
  }

  async function execute(id, a, snap, key) {
    let s = get(id);
    let e = s.events.find((v) => v.key === key);
    if (
      e &&
      !e.occurrence &&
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

    const job = e.job ?? key.split(":")[0];
    const p =
      job === "auto"
        ? {
            flow: [{ id: "auto", do: "reply" }],
            when: { on: "arrival" },
            es: true,
          }
        : job === "once"
          ? e.plan
          : s.jobs.find((j) => j.id === job);
    if (p?.paused) return;
    if (e.occurrence) {
      const occurrence = currentOccurrence(id, p, e.occurrence);
      if (!occurrence) {
        e.status = "dismissed";
        save(id, s);
        return;
      }
      snap = { epoch: "calendar", rows: [occurrence] };
      if (e.occurrence.at <= opened || Date.now() - e.occurrence.at > 120000)
        e.review = true;
    }
    const row = snap?.rows.find((r) => r.id === e.message);
    if (
      !p ||
      !row ||
      snap.epoch !== e.epoch ||
      !matches(p, row) ||
      (job === "auto" &&
        (row.robot ||
          replies.get(id).current.levels[category(row.subject)] !== "draft")) ||
      (p.when.on === "delay" && row.answered)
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
        : await inspect(id, a, snap, row, p);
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
              status:
                info.reason || info.changes?.length || info.draft
                  ? "pending"
                  : "done",
            },
      );
      save(id, next);
      if (p.auto && !event.review && event.status === "pending")
        await settle(id, a, key);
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
  const stopped = (s, e) =>
    s.paused || s.jobs.some((j) => j.id === e.job && j.paused);
  /** Send one prepared message, or notify one app. Never twice. */
  async function dispatch(id, a, key, approved) {
    let s = get(id),
      e = s.events.find((x) => x.key === key);
    const step = e.changes[0],
      p = s.jobs.find((j) => j.id === e.job) ?? e.plan,
      used = today(s),
      to = e.mail.sender.toLowerCase();
    const note = (x, more) =>
      Object.assign(x.trail.find((m) => m.id === step.id) ?? {}, more);
    const next = (x) => {
      x.changes.shift();
      delete x.reason;
      x.status = x.changes.length || x.draft ? "pending" : "done";
    };
    if (!box?.out) return false;
    if (!approved) {
      // One automatic answer for each person and day, whatever they send.
      if (step.do === "send" && used.people.includes(to)) {
        note(e, { none: true, why: "once" });
        next(e);
        save(id, s);
        return true;
      }
      const wait = !recent(e.mail)
        ? "old"
        : used.count >= (p?.sends ?? 20)
          ? "sends"
          : "";
      if (wait) {
        e.reason = wait;
        save(id, s);
        return false;
      }
    }
    // Counted and marked before anything leaves.
    used.count++;
    if (step.do === "send") used.people = [...used.people, to].slice(-500);
    e.status = "uncertain";
    save(id, s);
    const r = await box.out
      .run(id, e, step, p?.es ?? true)
      .catch((error) => ({ error }));
    if (accounts.get(id) !== a) throw Error("expired");
    s = get(id);
    e = s.events.find((x) => x.key === key);
    if (!e) return false;
    if (r.error) {
      // It is certain that nothing left: the person can try it again.
      if (r.error instanceof ToolError) {
        e.status = "pending";
        e.reason = "out:" + r.error.message;
      }
      save(id, s);
      if (approved) throw r.error;
      return false;
    }
    note(e, { sent: Date.now(), ...(r.ticket ? { ticket: r.ticket } : {}) });
    next(e);
    save(id, s);
    return true;
  }
  /**
   * Make the prepared changes, one by one. Either the person allowed this
   * automation to act alone, or has just approved this exact list.
   */
  async function settle(id, a, key, approved) {
    while (box || approved) {
      const s = get(id),
        e = s.events.find((x) => x.key === key),
        change = e?.changes?.[0];
      if (!change || stopped(s, e) || e.status !== "pending") return;
      if (e.occurrence) {
        const current = currentOccurrence(
          id,
          s.jobs.find((j) => j.id === e.job),
          e.occurrence,
        );
        if (
          !current ||
          change.do !== "mail" ||
          !current.guests.length ||
          current.guests.join(", ") !== change.to
        ) {
          e.status = "dismissed";
          save(id, s);
          if (approved) throw Error("changed");
          return;
        }
      }
      const place = ["move", "archive"].includes(change.do);

      if (dated(change.do)) {
        e.status = "uncertain";
        save(id, s);
        const result = await box.calendar.run(
          { op: "save", draft: change.draft, notify: false },
          "workflow",
        );
        if (accounts.get(id) !== a) return;
        const state = get(id),
          item = state.events.find((v) => v.key === key);
        if (item?.status !== "uncertain") return;
        const created = box.calendar.find(result.id);
        check(created?.source?.account === id);
        (item.calendarUndo ??= []).push({
          id: result.id,
          stamp: fingerprint(created),
        });
        item.changes.shift();
        item.status = item.changes.length || item.draft ? "pending" : "done";
        save(id, state);
        continue;
      }

      if (leaves(change.do)) {
        if (!(await dispatch(id, a, key, approved))) return;
        continue;
      }
      // A message with a reply to review stays in the inbox.
      if (place && e.draft && !approved) return;
      e.status = "uncertain";
      save(id, s);
      const ids = [encodeId(id, e.epoch, e.message, "INBOX")];
      const result = await (
        box?.call
          ? box.call(
              place ? "move_mail" : "mark_mail",
              place
                ? {
                    ids,
                    folder: change.do === "archive" ? "archive" : change.to,
                  }
                : { ids, as: change.do },
              id,
            )
          : write(a, {
              change: change.do,
              target: change.to ?? "",
              epoch: e.epoch,
              message: e.message,
            })
      ).catch((error) => ({ error }));
      if (accounts.get(id) !== a) throw Error("expired");
      const now = get(id),
        item = now.events.find((x) => x.key === key);
      if (!item) return;
      if (result?.error) {
        // Nothing happened: leave it for the person. Otherwise do not repeat it.
        // A transport error can hide an applied change. Never offer a replay.
        if (
          result.error instanceof ToolError &&
          result.error.code !== "uncertain"
        )
          item.status = "pending";
        save(id, now);
        if (approved) throw result.error;
        return;
      }
      const made = result?.actions ?? [];
      if (
        box?.call &&
        !(made.length === 1 && made[0].status === "done" && made[0].count === 1)
      ) {
        if (approved) throw Error("uncertain");
        return;
      }
      item.changes.shift();
      item.actions = [
        ...(item.actions ?? []),
        ...made.filter((x) => x.can_undo).map((x) => x.action),
      ];
      // Where to find it from now on, so that its reply can still be opened.
      if (place && made[0]?.new_id) {
        const { epoch, uid, folder } = decodeId(made[0].new_id);
        item.place = { epoch, message: uid, folder };
      }
      item.status = item.changes.length || item.draft ? "pending" : "done";
      save(id, now);
    }
  }
  /** Scheduled digest: senders and subjects only. Bodies are never sent. */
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
            ? "Correos recibidos en los últimos " +
              (e.days ?? 7) +
              " días. Agrupa por tema y señala lo pendiente:\n"
            : "Mail received in the last " +
              (e.days ?? 7) +
              " days. Group by topic and point out what is pending:\n") +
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
      if (phase === "drain" || !onArrival(job) || job.paused) continue;
      const cursor = job.cursor;
      // Without consent, a cold start is a baseline only.
      const start =
        cursor && cursor.epoch !== snap.epoch
          ? high
          : !continuous && !job.when.catchUp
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
      s.jobs.some((p) => p.when.on === "delay")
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
        when: { on: "arrival" },
        flow: [{ id: "auto", do: "reply" }],
        es: true,
      },
    ];
    for (const p of jobs) {
      if (p.paused || calendarStart(p.when)) continue;
      if (onArrival(p) && p.id !== "auto") {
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
      const timed = p.when.on === "schedule";
      if (
        timed &&
        (!p.when.weekdays.includes(date.getDay()) ||
          date.toTimeString().slice(0, 5) < p.when.time)
      )
        continue;
      const days = timed ? span(p.when, date.getDay()) : 0;
      if (timed && reports(p)) {
        const state = s,
          key = p.id + ":" + date.toDateString();
        const selected = snap.rows
          .filter(
            (r) => matches(p, r) && r.date && Date.now() - r.date < days * day,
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
            subject: p.name || (p.es ? "Resumen" : "Digest"),
            days,
            trail: [{ id: acts(p.flow)[0].id, do: "report" }],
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
          (timed
            ? r.date && Date.now() - r.date < days * day
            : p.when.on === "delay"
              ? !r.robot &&
                !r.answered &&
                !replied.has(r.messageId) &&
                r.date &&
                Date.now() - r.date >= day * p.when.days &&
                Date.now() - r.date <= day * (p.when.days + 9)
              : Number(r.id) > latest),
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
          timed ? date.toDateString() : "",
        ].join(":");
        enqueue(s, snap, row, p, key);
      }
    }
    // Commit the bounded batch before any await. Only read operations may resume.
    if (accounts.get(id) !== a || s.paused) return;
    save(id, s);
    if (phase === "stage") return;
    if (s.jobs.some((j) => calendarStart(j.when))) await tick(id);
    for (const e of s.events
      .filter((x) => !x.occurrence && live(x))
      .reverse()) {
      if (accounts.get(id) !== a) break;
      await execute(id, a, snap, e.key);
    }
  }
  /** The person's own blocks serve in all their accounts. */
  const library = () => {
    const all = new Map();
    for (const key of accounts.keys())
      for (const x of store.feature("blocks", key) ?? [])
        if (!all.has(x.id)) all.set(x.id, x);
    return [...all.values()];
  };
  /** What the window needs, with how each sent message ended. */
  function shown(id, s) {
    for (const e of s.events.slice(0, 250))
      for (const m of e.trail ?? [])
        if (m.ticket) m.state = box?.out?.state(id, m.ticket);
    return { ...s, blocks: library(), sender: !!box?.out?.can(id) };
  }
  async function run(b) {
    const { id, op } = b,
      a = accounts.get(id),
      snap = cache.load(id);
    check(a && a.kind === "imap");
    const s = list(id);
    // From now on an automation follows the one permission of its provider.
    const reviewed = (plan) => {
      const p = validate(plan);
      if (p.ai) p.ai = { ...p.ai, single: true };
      return p;
    };
    const newJob = (p) => ({
      ...p,
      id: randomUUID(),
      ...(calendarStart(p.when) ? { through: Date.now() - 1 } : {}),
      ...(onArrival(p) && box?.page && snap
        ? { cursor: { epoch: snap.epoch, high: highest(snap) } }
        : {}),
    });
    if (op === "list") return shown(id, s);
    if (op === "block" || op === "unblock") {
      const list = library().filter((x) => x.id !== b.block?.id);
      if (op === "block") {
        const block = checkedBlock(b.block);
        check(list.length < 40);
        list.push(block);
      }
      // Kept with each account, so that disconnecting one loses nothing.
      for (const key of accounts.keys())
        store.writeFeature("blocks", key, list);
      return shown(id, s);
    }
    if (op === "pause") {
      s.paused = true;
      rules.pauseAll(id, a);
      save(id, s);
    } else if (op === "resume") {
      // An explicit pause is not downtime. Never make up missed sends.
      if (s.paused)
        for (const job of s.jobs)
          if (calendarStart(job.when)) job.through = Date.now();
      s.paused = false;
      for (const job of s.jobs)
        if (!job.when.catchUp && snap && job.cursor)
          job.cursor = { epoch: snap.epoch, high: highest(snap) };
      save(id, s);
    } else if (["remove", "update", "disable", "enable"].includes(op)) {
      const index = s.jobs.findIndex((j) => j.id === b.job);
      check(index >= 0);
      if (op === "disable" || op === "enable") {
        const job = s.jobs[index];
        if (op === "enable") approved(job, b.sends);
        if (job.paused && op === "enable" && calendarStart(job.when))
          job.through = Date.now();
        job.paused = op === "disable";
        if (!job.paused && !job.when.catchUp && snap && job.cursor)
          job.cursor = { epoch: snap.epoch, high: highest(snap) };
      } else {
        // A new revision never inherits queued operations or their approvals.
        if (op === "update") {
          check(b.confirm === true);
          const plan = reviewed(b.plan);
          if (!s.jobs[index].paused) approved(plan, b.sends);
          s.jobs[index] = {
            ...newJob(plan),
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
      const p = reviewed(b.plan);
      check(s.jobs.length < 30 && b.confirm === true);
      if (b.paused !== true) approved(p, b.sends);
      // The same drawing twice is one automation, whatever its block numbers.
      const plain = (v) =>
        JSON.stringify(v, (k, x) =>
          ["id", "single"].includes(k) ? undefined : x,
        );
      const twin = s.jobs.find(
        ({ paused, cursor, through, ...j }) => plain(j) === plain(p),
      );
      if (twin) {
        // Turning on what was already there, but switched off.
        if (twin.paused && b.paused !== true) {
          if (calendarStart(twin.when)) twin.through = Date.now();
          twin.paused = false;
          if (!twin.when.catchUp && snap && twin.cursor)
            twin.cursor = { epoch: snap.epoch, high: highest(snap) };
        }
      } else
        s.jobs.push({
          ...newJob(p),
          ...(b.paused === true ? { paused: true } : {}),
        });
      save(id, s);
    } else if (op === "preview" || op === "once") {
      const p = reviewed(b.plan);
      check(!calendarStart(p.when));
      const row = snap?.rows.find((r) => r.id === b.message);
      check(row && snap.epoch === b.epoch);
      if (op === "preview")
        return {
          matches: matches(p, row),
          ...(await inspect(id, a, snap, row, p, false).catch((e) => {
            throw e instanceof AiError ? Error("ai:" + e.message) : e;
          })),
        };
      check(!s.paused && b.confirm === true && matches(p, row));
      approved(p, b.sends);
      const key = "once:" + snap.epoch + ":" + row.id + ":" + JSON.stringify(p);
      check(enqueue(s, snap, row, p, key));
      save(id, s);
      await execute(id, a, snap, key);
    } else {
      const e = s.events.find((x) => x.key === b.key);
      check(e);
      if (op === "approve" || op === "retry")
        check(!s.jobs.some((j) => j.id === e.job && j.paused));
      if (op === "undo") {
        check(
          b.confirm === true &&
            e.calendarUndo?.length &&
            !running.has(id + "|" + e.key),
        );
        // A calendar-wide undo snapshot could discard later, unrelated edits.
        // Remove only unchanged records created by this exact run.
        for (const saved of e.calendarUndo) {
          const current = box.calendar.find(saved.id);
          check(
            current?.source?.account === id &&
              current.by === "workflow" &&
              fingerprint(current) === saved.stamp,
          );
        }
        const removed = e.calendarUndo.map(({ id }) =>
          box.calendar.run({ op: "remove", id, notify: false }, "workflow"),
        );
        await Promise.all(removed);
        const now = get(id),
          item = now.events.find((v) => v.key === e.key);
        if (item && accounts.get(id) === a) {
          delete item.calendarUndo;
          save(id, now);
        }
      } else if (op === "retry") {
        check(
          !s.paused &&
            (["failed", "interrupted", "paused"].includes(e.status) ||
              (e.status === "pending" &&
                ["date", "slots"].includes(e.reason))) &&
            (e.occurrence ||
              (e.epoch === snap?.epoch &&
                (box?.page || snap.rows.some((row) => row.id === e.message)))),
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
        // The approval names exactly what was on screen, in that order.
        check(
          !s.paused &&
            e.status === "pending" &&
            (e.occurrence ||
              (e.epoch === snap?.epoch &&
                (box?.page || snap.rows.some((r) => r.id === e.message)))) &&
            e.changes?.length &&
            Array.isArray(b.changes) &&
            JSON.stringify(b.changes.map(shape)) ===
              JSON.stringify(e.changes.map(shape)) &&
            b.confirm === true,
        );
        const lock = id + "|" + e.key;
        check(!running.has(lock));
        running.add(lock);
        try {
          await settle(id, a, e.key, true);
        } finally {
          running.delete(lock);
        }
      } else throw Error("invalid");
    }
    return shown(id, list(id));
  }
  async function reserve(id, a, before, snap) {
    await receive(id, a, before, snap, "stage");
    check(accounts.get(id) === a);
    const s = list(id);
    const arrivals = s.jobs.filter((p) => !p.paused && onArrival(p));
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
  return { receive, reserve, run, active, list, paused, revokeAi, tick };
}
