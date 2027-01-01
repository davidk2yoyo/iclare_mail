// SPDX-License-Identifier: Apache-2.0
// One message for each person of a list. The person read all of them and
// approved them together. They leave one by one through the usual queue.
import { createHash } from "node:crypto";
import { envelope } from "./outgoing.mjs";
import { mailbox } from "./delivery.mjs";
const day = 86400000,
  /** Time between two messages, so that no server takes it for an attack. */
  pause = 20000,
  most = 50;
const need = (ok, why = "invalid") => {
  if (!ok) throw Error(why);
};
const hex = /^[a-f0-9]{32}$/;
const word = (v, max) =>
  typeof v === "string" && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
export const letterKey = (batch, to) =>
  createHash("sha256")
    .update(batch + "\n" + to.toLowerCase())
    .digest("hex")
    .slice(0, 32);
export function letters(store, accounts, queue) {
  // An account used only for today leaves no list on this computer.
  const passing = new Map();
  const load = (id) =>
    (accounts.get(id).remember
      ? store.feature("letters", id)
      : structuredClone(passing.get(id))) ?? { models: [], batches: [] };
  const save = (id, s) =>
    accounts.get(id).remember
      ? store.writeFeature("letters", id, s, 365 * day)
      : passing.set(id, structuredClone(s));
  /** Each message with how it is going. What the queue forgot keeps its end. */
  function refresh(id, s) {
    const now = new Map(
      queue()
        .peek(id)
        .items.map((i) => [i.key, i]),
    );
    for (const b of s.batches)
      for (const p of b.people) {
        const i = now.get(p.key);
        if (i) {
          if (p.state !== "stopped" || i.state !== "draft") p.state = i.state;
          p.at = i.at;
        } else if (["scheduled", "draft"].includes(p.state)) p.state = "gone";
      }
    return s;
  }
  const waiting = (s) =>
    s.batches.flatMap((b) => b.people).filter((p) => p.state === "scheduled")
      .length;
  function model(v) {
    need(
      v &&
        hex.test(v.id) &&
        word(v.name, 80) &&
        v.name.trim() &&
        typeof v.subject === "string" &&
        v.subject.length <= 300 &&
        typeof v.text === "string" &&
        v.text.length <= 32000 &&
        (v.lines === undefined || Array.isArray(v.lines)) &&
        Array.isArray(v.people) &&
        v.people.length <= most &&
        v.instead &&
        typeof v.instead === "object",
    );
    const people = v.people.map((p) => {
      need(p && [p.to, p.name, p.company].every((x) => word(x, 254)));
      const more = Object.entries(p.more ?? {}).slice(0, 30);
      need(more.every(([k, x]) => word(k, 60) && word(x, 200)));
      return {
        to: p.to,
        name: p.name,
        company: p.company,
        more: Object.fromEntries(more),
      };
    });
    const instead = Object.entries(v.instead).slice(0, 30);
    need(instead.every(([k, x]) => word(k, 60) && word(x, 200)));
    const { id, name, subject, text, lines } = v;
    return {
      id,
      name: name.trim(),
      subject,
      text,
      ...(lines ? { lines } : {}),
      people,
      instead: Object.fromEntries(instead),
      at: Date.now(),
    };
  }
  /** Puts the messages in the queue, each one at its own moment. */
  function schedule(id, list, at) {
    const start = Math.max(at || 0, Date.now() + 12000);
    list.forEach(({ key, form }, i) =>
      queue().run({
        id,
        op: "send",
        composeId: key,
        delay: 10,
        at: start + i * pause,
        form,
        batch: true,
      }),
    );
  }
  function run(b) {
    const { id, op } = b,
      a = accounts.get(id);
    need(a?.kind === "smtp", "scope");
    const s = refresh(id, load(id));
    if (op === "save") {
      const next = model(b.model);
      s.models = [next, ...s.models.filter((m) => m.id !== next.id)];
      need(s.models.length <= 30, "quota");
      need(JSON.stringify(s.models).length <= 20_000_000, "size");
    } else if (op === "forget")
      s.models = s.models.filter((m) => m.id !== b.model);
    else if (op === "send") {
      const { batch, messages, name = "" } = b;
      need(hex.test(batch) && word(name, 80));
      // The same approval twice is one.
      if (s.batches.some((x) => x.id === batch)) return s;
      need(
        b.confirm === true &&
          Array.isArray(messages) &&
          messages.length > 0 &&
          messages.length <= most &&
          b.count === messages.length &&
          (b.at === 0 ||
            (Number.isSafeInteger(b.at) &&
              b.at > Date.now() &&
              b.at < Date.now() + 27 * day)),
      );
      need(waiting(s) + messages.length <= most, "waiting");
      need(JSON.stringify(messages).length <= 6_000_000, "size");
      const seen = new Set();
      const list = messages.map((m) => {
        const to = mailbox(m?.to);
        need(!seen.has(to.toLowerCase()), "repeated");
        seen.add(to.toLowerCase());
        need(word(m.name ?? "", 160));
        const key = letterKey(batch, to);
        const form = {
          id,
          composeId: key,
          to,
          cc: "",
          bcc: "",
          subject: m.subject,
          text: m.text,
          ...(m.lines ? { lines: m.lines } : {}),
          ...(b.includeSignature === true
            ? {
                includeSignature: true,
                expectedSignature: b.expectedSignature ?? "",
                expectedSignatureRevision: b.expectedSignatureRevision,
              }
            : {}),
        };
        // All of them can leave, or none does.
        envelope(id, a, form);
        return { key, form, to, name: m.name ?? "" };
      });
      // Recorded first: a repeated request must not send again.
      s.batches = [
        {
          id: batch,
          name: name.trim(),
          created: Date.now(),
          people: list.map(({ key, to, name }) => ({
            key,
            to,
            name,
            state: "scheduled",
          })),
        },
        ...s.batches,
      ].slice(0, 30);
      save(id, s);
      schedule(id, list, b.at);
    } else if (op === "stop" || op === "again") {
      const batch = s.batches.find((x) => x.id === b.batch);
      need(batch);
      if (op === "stop") {
        for (const p of batch.people)
          if (p.state === "scheduled" && p.at > Date.now()) {
            queue().run({ id, op: "undo", composeId: p.key });
            p.state = "stopped";
          }
      } else {
        // Late ones, or those the person stopped, after another approval.
        const left = batch.people.filter((p) =>
          ["draft", "stopped"].includes(p.state),
        );
        need(b.confirm === true && left.length && b.count === left.length);
        need(waiting(s) + left.length <= most, "waiting");
        const list = left.map((p) => ({
          key: p.key,
          form: queue().run({ id, op: "get", composeId: p.key }),
        }));
        for (const { form } of list) envelope(id, a, form);
        for (const p of left) p.state = "scheduled";
        schedule(id, list, 0);
      }
    } else need(op === "list");
    if (op !== "list") {
      refresh(id, s);
      save(id, s);
    }
    return s;
  }
  return { run, drop: (id) => passing.delete(id) };
}
