// SPDX-License-Identifier: Apache-2.0
import { delivery } from "./delivery.mjs";
import { randomUUID } from "node:crypto";
const day = 86400000;
const requireValid = (value) => {
  if (!value) throw Error("invalid");
};
const uid = /^[a-f0-9]{32}$/;
// Nodemailer also labels timeouts *after* DATA as CONN. Only a failure
// known to precede submission can safely unlock the original compose id.
function beforeSubmission(error) {
  return (
    error?.syscall === "connect" ||
    [
      "ENOTFOUND",
      "EAI_AGAIN",
      "EDNS",
      "ECONNREFUSED",
      "ENETUNREACH",
      "EHOSTUNREACH",
    ].includes(error?.originalCode ?? error?.code) ||
    ["CONNECT_TIMEOUT", "GREETING_TIMEOUT", "UPGRADE_TIMEOUT"].includes(
      error?.timeoutType,
    )
  );
}
export function envelope(id, a, data) {
  requireValid(
    uid.test(data.composeId) &&
      !/(\{\{[^}]*\}\}|\[PENDIENTE[^\]]*\]|\[PENDING[^\]]*\]|\[MISSING[^\]]*\])/i.test(
        data.text + "\n" + data.subject,
      ),
  );
  const { draft } = delivery().prepare(
    id,
    data.personalSignature &&
      typeof data.personalSignature === "string" &&
      data.personalSignature.length <= 1000
      ? { ...a, signature: data.personalSignature, signatureStyle: undefined }
      : a,
    data,
  );
  const refs = data.refs ?? [];
  requireValid(
    Array.isArray(refs) &&
      refs.length <= 30 &&
      refs.every(
        (x) =>
          typeof x === "string" && /^<[^<>\s]{1,250}@[^<>\s]{1,250}>$/.test(x),
      ),
  );
  if (draft.inReplyTo)
    draft.references = [...new Set([...refs, draft.inReplyTo])].join(" ");
  // Other programs know by this that nobody should answer automatically.
  if (["auto-replied", "auto-generated"].includes(data.auto))
    draft.headers = { "Auto-Submitted": data.auto };
  if (data.calendar) {
    const { method, text } = data.calendar;
    requireValid(
      ["REQUEST", "REPLY", "CANCEL"].includes(method) &&
        typeof text === "string" &&
        text.length <= 200000 &&
        text.startsWith("BEGIN:VCALENDAR\r\n"),
    );
    draft.icalEvent = { method, content: text, filename: "invite.ics" };
  }
  draft.messageId = "<" + randomUUID() + "@" + a.address.split("@")[1] + ">";
  if (data.quote) {
    requireValid(typeof data.quote === "string" && data.quote.length <= 16000);
    draft.text +=
      "\n\n" +
      data.quote
        .split("\n")
        .map((t) => "> " + t)
        .join("\n");
    if (draft.html)
      draft.html +=
        "<blockquote>" +
        data.quote
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll("\n", "<br>") +
        "</blockquote>";
  }
  const files = data.attachments ?? [];
  requireValid(Array.isArray(files) && files.length <= 15);
  let bytes = 0;
  draft.attachments = [
    ...(draft.attachments ?? []),
    ...files.map((f) => {
      requireValid(
        typeof f.name === "string" &&
          /^[^\\/\x00-\x1f]{1,180}$/.test(f.name) &&
          typeof f.data === "string" &&
          /^[A-Za-z0-9+/]*={0,2}$/.test(f.data),
      );
      bytes += Buffer.byteLength(f.data, "base64");
      requireValid(bytes <= 12 * 1024 * 1024);
      return { filename: f.name, content: f.data, encoding: "base64" };
    }),
  ];
  return draft;
}
export function outgoing(store, accounts, socket, retireDraft) {
  const active = new Map(),
    sources = new Map(),
    wake = new Map(),
    ready = new Map();
  const nextTime = (s) =>
    Math.min(
      ...s.items.filter((i) => i.state === "scheduled").map((i) => i.at),
    );
  const load = (id) =>
    store.feature("outgoing", id) ?? { items: [], contacts: [] };
  // Issued only after reading the exact UID from a validated Drafts view.
  // Once saved, the binding travels with the encrypted queue across restarts.
  function bindDraft({ id, folder, epoch, message, composeId }) {
    requireValid(typeof composeId === "string" && uid.test(composeId));
    const ticket = randomUUID();
    sources.set(ticket, { id, folder, epoch, message, composeId, ticket });
    if (sources.size > 100) sources.delete(sources.keys().next().value);
    return ticket;
  }
  // What an assistant left ready. The text stays in the store until asked for.
  const asked = (s) =>
    s.items
      .filter((i) => i.ask && i.state === "draft" && i.expires > Date.now())
      .map(({ key, by, at, subject }) => ({ key, by, at, subject }));
  const save = (id, state) => {
    store.writeFeature("outgoing", id, state, 30 * day);
    wake.set(id, nextTime(state));
    ready.set(id, asked(state));
  };
  /** Mail waiting for the person to press Send. */
  function waiting() {
    const items = [];
    for (const [id, a] of accounts) {
      if (a.kind !== "smtp") continue;
      if (!ready.has(id)) ready.set(id, asked(load(id)));
      for (const i of ready.get(id)) items.push({ ...i, id });
    }
    return { items: items.sort((x, y) => x.at - y.at) };
  }
  /** `by` is set only when an assistant writes. The person's own edits clear it. */
  function run(b, by) {
    if (b.op === "waiting") return waiting();
    const { id, op, composeId: key } = b,
      a = accounts.get(id);
    requireValid(a?.kind === "smtp");
    const s = load(id);
    s.items = s.items.filter((i) => i.expires > Date.now());
    const item = s.items.find((i) => i.key === key);
    if (op === "list")
      return {
        contacts: s.contacts,
        items: s.items.map(
          ({ key, state, at, subject, by, ask, draftCleanupFailed }) => ({
            key,
            state:
              active.get(id) === key && (state === "verify" || state === "sent")
                ? "scheduled"
                : state,
            at,
            subject,
            ...(by ? { by } : {}),
            ...(ask ? { ask } : {}),
            ...(draftCleanupFailed && active.get(id) !== key
              ? { draftCleanupFailed }
              : {}),
          }),
        ),
      };
    requireValid(typeof key === "string" && uid.test(key));
    if (op === "get") {
      requireValid(item?.form && ["draft", "verify"].includes(item.state));
      return item.form;
    }
    // "Not now": it stays in Drafts and stops asking.
    if (op === "later") {
      if (item?.ask) {
        delete item.ask;
        save(id, s);
      }
      return {};
    }
    if (op === "undo") {
      requireValid(item?.state === "scheduled" && item.at > Date.now());
      item.state = "draft";
      item.expires = Date.now() + 14 * day;
      delete item.draft;
      save(id, s);
      return item.form;
    }
    if (op === "discard") {
      requireValid(active.get(id) !== key);
      requireValid(!item || ["draft", "sent", "verify"].includes(item.state));
      s.items = s.items.filter((i) => i !== item);
      save(id, s);
      return {};
    }
    requireValid(
      ["save", "send"].includes(op) &&
        (!item || item.state === "draft") &&
        (item ||
          s.items.filter((i) => i.state !== "sent" && !i.batch === !b.batch)
            .length < (b.batch ? 100 : 50)),
    );
    const form = b.form;
    requireValid(
      form?.id === id &&
        typeof form.text === "string" &&
        typeof form.subject === "string" &&
        typeof form.to === "string",
    );
    const next = {
      key,
      subject: form.subject.slice(0, 300),
      state: "draft",
      at: Date.now(),
      form,
      expires: Date.now() + 14 * day,
      ...(by && op === "save" ? { by, ask: b.ask === true } : {}),
      ...(b.batch === true || item?.batch ? { batch: true } : {}),
    };
    if (item?.source || form.draftSource !== undefined) {
      const source = item?.source ?? sources.get(form.draftSource);
      const inbox = accounts.get(source?.id);
      requireValid(
        !by &&
          source &&
          source.ticket === form.draftSource &&
          source.composeId === key &&
          form.composeId === key &&
          source.id === form.inbox &&
          inbox?.kind === "imap" &&
          inbox.address === a.address,
      );
      next.source = source;
    }
    if (op === "send") {
      // Undoing brings the same card back.
      if (item?.by && b.card === true)
        Object.assign(next, { by: item.by, ask: true });
      requireValid(
        Number.isInteger(b.delay) &&
          b.delay >= 1 &&
          b.delay <= 120 &&
          Number.isSafeInteger(b.at) &&
          b.at < Date.now() + 28 * day,
      );
      next.draft = envelope(id, a, { ...form, composeId: key });
      next.at = Math.max(b.at, Date.now() + b.delay * 1000);
      next.expires = next.at + 14 * day;
      next.state = "scheduled";
    }
    s.items = [next, ...s.items.filter((i) => i !== item)];
    requireValid(JSON.stringify(s.items).length <= 55 * 1024 * 1024);
    save(id, s);
    if (next.source) sources.delete(next.source.ticket);
    return { at: next.at, state: next.state };
  }
  async function tick(now = Date.now()) {
    for (const [id, a] of accounts) {
      if (a.kind !== "smtp" || active.has(id) || (wake.get(id) ?? 0) > now)
        continue;
      const s = load(id);
      const item = s.items.find((i) => i.state === "scheduled" && i.at <= now);
      if (!item) {
        wake.set(id, nextTime(s));
        continue;
      }
      if (now > item.at + 60000) {
        item.state = "draft";
        item.expires = Date.now() + 14 * day;
        delete item.draft;
        save(id, s);
        continue;
      }
      active.set(id, item.key);
      const draft = item.draft;
      // Persist the uncertain state BEFORE the first network write. Never replay it.
      item.state = "verify";
      delete item.ask;
      delete item.draft;
      item.expires = now + 14 * day;
      try {
        save(id, s);
        let receipt;
        try {
          receipt = await socket(a, null, { draft });
        } catch (error) {
          if (accounts.get(id) === a && beforeSubmission(error)) {
            const latest = load(id);
            const failed = latest.items.find((i) => i.key === item.key);
            if (failed?.state === "verify") {
              failed.state = "draft";
              save(id, latest);
            }
          }
          continue;
        }
        if (
          accounts.get(id) !== a ||
          receipt.rejected?.length ||
          !Array.isArray(receipt.accepted) ||
          ![...draft.to, ...draft.cc, ...draft.bcc].every((address) =>
            receipt.accepted.some(
              (accepted) => accepted.toLowerCase() === address.toLowerCase(),
            ),
          )
        )
          continue;
        const latest = load(id);
        const done = latest.items.find((i) => i.key === item.key);
        if (done?.state !== "verify") continue;
        done.state = "sent";
        // If the app closes before IMAP confirms the move, report it on
        // restart. The accepted SMTP message must never be submitted again.
        if (item.source) done.draftCleanupFailed = true;
        delete done.form;
        delete done.source;
        done.expires = now + 7 * day;
        if (draft.inReplyTo) {
          done.repliedTo = draft.inReplyTo;
          const recent = (store.feature("answered", id) ?? []).filter(
            (v) => v.until > now,
          );
          store.writeFeature(
            "answered",
            id,
            [
              { message: draft.inReplyTo, until: now + 14 * day },
              ...recent,
            ].slice(0, 500),
            14 * day,
          );
        }
        latest.contacts = [
          ...new Set([...draft.to, ...draft.cc, ...latest.contacts]),
        ].slice(0, 160);
        save(id, latest);
        if (item.source) {
          try {
            await retireDraft(item.source, a);
            const updated = load(id);
            const sent = updated.items.find((i) => i.key === item.key);
            if (sent?.state === "sent" && accounts.get(id) === a) {
              delete sent.draftCleanupFailed;
              save(id, updated);
            }
          } catch {
            // Keep the warning and still try to file the copy in Sent.
          }
        }
        const incoming = [...accounts.values()].filter(
          (x) => x.address === a.address && x.kind === "imap",
        );
        if (
          incoming.length === 1 &&
          receipt.raw &&
          !/gmail\.com$|outlook\.com$|office365\.com$/i.test(a.host)
        )
          await socket(incoming[0], null, {
            sent: true,
            raw: receipt.raw,
            messageId: draft.messageId,
          }).catch(() => {
            const updated = load(id);
            const i = updated.items.find((i) => i.key === item.key);
            if (i && accounts.get(id) === a) {
              i.state = "copyFailed";
              save(id, updated);
            }
          });
      } catch {
      } finally {
        active.delete(id);
      }
    }
  }
  /** Contacts and states, for the assistant. */
  const peek = (id) => run({ id, op: "list" });
  function drop(id) {
    ready.delete(id);
    wake.delete(id);
    for (const [ticket, source] of sources)
      if (source.id === id) sources.delete(ticket);
  }
  return { run, tick, peek, drop, bindDraft };
}
