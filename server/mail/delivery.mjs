import { randomBytes } from "node:crypto";
export function mailbox(value) {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
      value,
    )
  )
    throw Error("invalid");
  return value;
}
function normalize(data) {
  const { to, cc = "", bcc = "", subject, text } = data;
  if (
    typeof to !== "string" ||
    !to ||
    typeof subject !== "string" ||
    !subject.trim() ||
    subject.length > 300 ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 32000 ||
    /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(subject + to + cc + bcc)
  )
    throw Error("invalid");
  const addresses = (s) =>
    s === "" ? [] : s.split(",").map((x) => mailbox(x.trim()));
  const draft = {
    to: addresses(to),
    cc: addresses(cc),
    bcc: addresses(bcc),
    subject,
    text,
  };
  const recipients = [...draft.to, ...draft.cc, ...draft.bcc].map((x) =>
    x.toLowerCase(),
  );
  if (recipients.length > 25 || new Set(recipients).size !== recipients.length)
    throw Error("invalid");
  return draft;
}
export function delivery() {
  const pending = new Map();
  return {
    expire(now) {
      for (const [id, p] of pending) if (now >= p.until) pending.delete(id);
    },
    forget(id) {
      pending.delete(id);
    },
    prepare(id, account, data) {
      const draft = normalize(data),
        ticket = randomBytes(32).toString("base64url");
      const until = Math.min(Date.now() + 120000, account.until ?? Infinity);
      pending.set(id, { account, draft, ticket, until });
      return { from: mailbox(account.address), draft, ticket, until };
    },
    async deliver(id, account, body, socket) {
      const p = pending.get(id);
      if (
        !p ||
        p.account !== account ||
        body.ticket !== p.ticket ||
        Object.keys(body).length !== 2 ||
        Date.now() >= p.until
      )
        throw Error("expired");
      pending.delete(id);
      try {
        const receipt = await socket(account, null, { draft: p.draft });
        return { accepted: receipt.accepted, rejected: receipt.rejected };
      } catch {
        throw Error("uncertain");
      }
    },
  };
}
