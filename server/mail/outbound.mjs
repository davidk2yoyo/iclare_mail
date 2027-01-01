// SPDX-License-Identifier: Apache-2.0
// What an automation sends. The person wrote every address and every word
// that leaves, and approved them. The message that arrived decides nothing
// here: it is only quoted. Mail goes through the same queue as any other.
import { createHash } from "node:crypto";
import { safeUrl } from "./links.mjs";
import { ToolError } from "./tools.mjs";
const day = 86400000;
const line = (s, max) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .trim()
    .slice(0, max);
const noReply =
  /^(?:no-?_?\.?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?)\b/i;
/** One step of one message always has the same name, so it goes out once. */
export const ticketOf = (id, key, step) =>
  createHash("sha256")
    .update([id, key, step].join("\n"))
    .digest("hex")
    .slice(0, 32);
/** Why this sender must not get an automatic answer, if there is a reason. */
export function unanswerable(row, own) {
  const from = String(row.sender ?? "").toLowerCase();
  if (!from) return "robot";
  if (own.includes(from)) return "self";
  if (row.robot || noReply.test(from)) return "robot";
}
export function outbound({ accounts, socket, queue, send }) {
  const own = () => [...accounts.values()].map((a) => a.address.toLowerCase());
  function sender(id) {
    const address = accounts.get(id)?.address;
    for (const [key, a] of accounts)
      if (a.kind === "smtp" && a.address === address) return { key, a };
  }
  /** The same states as in Drafts and outbox. */
  const state = (id, ticket) => {
    const from = sender(id);
    return (
      from &&
      queue()
        .peek(from.key)
        .items.find((i) => i.key === ticket)?.state
    );
  };
  /**
   * The queue sends one message at a time and returns to Drafts what is late.
   * When several arrive together, each one gets its own moment.
   */
  const turn = (key) => {
    const soon = Date.now() + 15 * 60000;
    const last = Math.max(
      0,
      ...queue()
        .peek(key)
        .items.filter((i) => i.state === "scheduled" && i.at < soon)
        .map((i) => i.at),
    );
    return last && last + 5000;
  };
  async function original(a, e) {
    const op = { epoch: e.epoch, message: e.message };
    const body = await socket(a, null, op);
    return body.runs.map((r) => r.text).join("");
  }
  async function files(a, e) {
    try {
      const r = await socket(a, null, {
        epoch: e.epoch,
        message: e.message,
        kind: "forward",
      });
      const list = r.attachments ?? [];
      const bytes = list.reduce((n, f) => n + f.data.length * 0.75, 0);
      if (list.length > 15 || bytes > 11 * 1024 * 1024)
        return { missing: true };
      return { attachments: list };
    } catch {
      return { missing: true };
    }
  }
  /** Ask the other app once. An unclear answer is never repeated. */
  async function hook(id, e, step, es) {
    const body = JSON.stringify({
      id: ticketOf(id, e.key, step.id),
      event: "mail",
      automation: line(e.name, 80),
      result: line(step.result, 60),
      from: line(e.mail.name, 200),
      address: line(e.mail.sender, 254),
      subject: line(e.subject, 300),
      date: e.mail.date ? new Date(e.mail.date).toISOString() : null,
      ...(step.brief ? { summary: line(e.summary, 900) } : {}),
      language: es ? "es" : "en",
    });
    let r;
    try {
      r = await send(safeUrl(step.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      // Nobody was listening, so nothing happened.
      if (
        ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(error?.cause?.code)
      )
        throw new ToolError("offline");
      throw error;
    }
    await r.body?.cancel().catch(() => {});
    if (!r.ok) throw new ToolError("refused");
    return {};
  }
  async function run(id, e, step, es) {
    if (step.do === "hook") return hook(id, e, step, es);
    const inbox = accounts.get(id),
      from = sender(id);
    if (!from) throw new ToolError("sender");
    const t = (en, other) => (es ? other : en);
    const who =
      line(e.mail.name, 200) +
      (e.mail.sender ? " <" + line(e.mail.sender, 254) + ">" : "");
    const about = [
      t("From: ", "De: ") + who,
      ...(e.mail.date
        ? [
            t("Date: ", "Fecha: ") +
              new Date(e.mail.date).toLocaleString(es ? "es" : "en", {
                dateStyle: "medium",
                timeStyle: "short",
              }),
          ]
        : []),
      t("Subject: ", "Asunto: ") + line(e.subject, 300),
    ].join("\n");
    const { a } = from,
      signed = !!(a.signature || a.signatureStyle);
    const form = {
      id: from.key,
      inbox: id,
      cc: "",
      bcc: "",
      auto: step.do === "send" ? "auto-replied" : "auto-generated",
    };
    if (step.do === "send") {
      const why = unanswerable(e.mail, own());
      if (why) throw new ToolError(why);
      Object.assign(form, {
        to: e.mail.sender,
        subject:
          (/^re:/i.test(e.subject) ? "" : "Re: ") +
          (line(e.subject, 280) || t("your message", "tu correo")),
        text: step.text,
        ...(e.mail.messageId
          ? { inReplyTo: e.mail.messageId, refs: e.mail.refs ?? [] }
          : {}),
      });
    } else if (step.do === "mail")
      Object.assign(form, {
        to: step.to,
        subject:
          step.subject ||
          line((step.result ? step.result + ": " : "") + e.subject, 290) ||
          t("New message", "Correo nuevo"),
        text: step.text + "\n\n" + about,
      });
    else {
      const [text, kept] = [await original(inbox, e), await files(inbox, e)];
      Object.assign(form, {
        to: step.to,
        subject: "Fwd: " + (line(e.subject, 280) || t("message", "correo")),
        attachments: kept.attachments,
        text: [
          step.note,
          kept.missing &&
            t(
              "(The attachments could not be included.)",
              "(No se pudieron incluir los adjuntos.)",
            ),
          t(
            "---------- Forwarded message ----------",
            "---------- Mensaje reenviado ----------",
          ) +
            "\n" +
            about +
            "\n\n" +
            // Something like {{name}} in the original is not a gap to fill in.
            text
              .replace(/\{\{/g, "{ {")
              .replace(/\[(?=PENDIENTE|PENDING|MISSING)/gi, "[ ")
              .slice(0, 24000),
        ]
          .filter(Boolean)
          .join("\n\n"),
      });
    }
    if (signed && step.do !== "forward")
      Object.assign(form, {
        includeSignature: true,
        expectedSignature: a.signature ?? "",
        expectedSignatureRevision: a.signatureStyle?.revision,
      });
    const key = ticketOf(id, e.key, step.id);
    try {
      queue().run({
        id: from.key,
        op: "send",
        composeId: key,
        delay: 10,
        at: turn(from.key),
        form: { ...form, composeId: key },
      });
    } catch {
      // The queue refused it before anything left.
      throw new ToolError("queue");
    }
    return { ticket: key };
  }
  return { run, state, own, can: (id) => !!sender(id) };
}
/** Old mail read late must not be answered as if it had just arrived. */
export const recent = (mail) => !mail.date || Date.now() - mail.date < day;
