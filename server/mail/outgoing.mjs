// SPDX-License-Identifier: Apache-2.0
import { delivery } from "./delivery.mjs";
import { randomUUID } from "node:crypto";
const day = 86400000;
const requireValid = (value) => {
  if (!value) throw Error("invalid");
};
const uid = /^[a-f0-9]{32}$/;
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
export function outgoing(store, accounts, socket) {
  const active = new Set(),
    wake = new Map();
  const nextTime = (s) =>
    Math.min(
      ...s.items.filter((i) => i.state === "scheduled").map((i) => i.at),
    );
  const load = (id) =>
    store.feature("outgoing", id) ?? { items: [], contacts: [] };
  const save = (id, state) => {
    store.writeFeature("outgoing", id, state, 30 * day);
    wake.set(id, nextTime(state));
  };
  function run(b) {
    const { id, op, composeId: key } = b,
      a = accounts.get(id);
    requireValid(a?.kind === "smtp");
    const s = load(id);
    s.items = s.items.filter((i) => i.expires > Date.now());
    const item = s.items.find((i) => i.key === key);
    if (op === "list")
      return {
        contacts: s.contacts,
        items: s.items.map(({ key, state, at, subject }) => ({
          key,
          state,
          at,
          subject,
        })),
      };
    requireValid(typeof key === "string" && uid.test(key));
    if (op === "get") {
      requireValid(item?.state === "draft");
      return item.form;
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
      requireValid(!item || ["draft", "sent", "verify"].includes(item.state));
      s.items = s.items.filter((i) => i !== item);
      save(id, s);
      return {};
    }
    requireValid(
      ["save", "send"].includes(op) &&
        (!item || item.state === "draft") &&
        (item || s.items.filter((i) => i.state !== "sent").length < 50),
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
    };
    if (op === "send") {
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
      active.add(id);
      const draft = item.draft;
      // Persist the uncertain state BEFORE the first network write. Never replay it.
      item.state = "verify";
      delete item.draft;
      delete item.form;
      item.expires = now + 7 * day;
      try {
        save(id, s);
        const receipt = await socket(a, null, { draft });
        if (
          accounts.get(id) !== a ||
          receipt.rejected?.length ||
          !receipt.accepted?.length
        )
          continue;
        const latest = load(id);
        const done = latest.items.find((i) => i.key === item.key);
        if (!done) continue;
        done.state = "sent";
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
  return { run, tick };
}
