import { formatMail } from "../../src/mail-format.ts";
import { addSignature, checkPicture } from "./signature.mjs";
import { pictureType } from "../../src/signature.ts";
import { randomBytes, randomUUID } from "node:crypto";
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
    // A picture alone is also a message.
    (!text.trim() &&
      !(
        Array.isArray(data.lines) &&
        data.lines.some((l) => Array.isArray(l) && l.some((r) => r?.image))
      )) ||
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
      for (const [key, item] of pending)
        if (item.id === id) pending.delete(key);
    },
    prepare(id, account, data) {
      const draft = normalize(data),
        ticket = randomBytes(32).toString("base64url");
      const until = Math.min(Date.now() + 120000, account.until ?? Infinity);
      if (
        "html" in data ||
        ("includeSignature" in data &&
          typeof data.includeSignature !== "boolean")
      )
        throw Error("invalid");
      if (data.inReplyTo !== undefined) {
        if (
          typeof data.inReplyTo !== "string" ||
          !/^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}@[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/.test(
            data.inReplyTo,
          )
        )
          throw Error("invalid");
        draft.inReplyTo = data.inReplyTo;
        draft.references = data.inReplyTo;
      }
      let lines, signaturePreview;
      if (data.lines !== undefined || data.includeSignature) {
        const signature = data.includeSignature
          ? (account.signature ?? "")
          : "";
        const style = data.includeSignature
          ? account.signatureStyle
          : undefined;
        if (
          data.includeSignature &&
          ((!signature && !style) ||
            signature !== (data.expectedSignature ?? "") ||
            style?.revision !== data.expectedSignatureRevision)
        )
          throw Error("invalid");
        const inside = new Map();
        const rich = formatMail(
          draft.text,
          data.lines,
          style ? "" : signature,
          (picture) => {
            if (!inside.has(picture)) {
              checkPicture(picture, picture.length, 4096);
              const contentType = pictureType(picture);
              inside.set(picture, {
                filename:
                  "imagen-" +
                  (inside.size + 1) +
                  (contentType === "image/png" ? ".png" : ".jpg"),
                contentType,
                content: picture,
                encoding: "base64",
                cid: randomUUID() + "@iclare-mail",
              });
            }
            return "cid:" + inside.get(picture).cid;
          },
        );
        if (inside.size) draft.attachments = [...inside.values()];
        draft.text = rich.text;
        draft.html = rich.html;
        lines = rich.lines;
        if (style) {
          draft.text += signature ? "\n\n" + signature : "";
          addSignature(draft, style);
          signaturePreview = { text: signature, style };
        }
      }
      const scope = data.composeId;
      if (
        scope !== undefined &&
        (typeof scope !== "string" || !/^[a-f0-9]{32}$/.test(scope))
      )
        throw Error("invalid");
      const slot = scope ? id + ":" + scope : id;
      if (!pending.has(slot) && pending.size >= 128) throw Error("invalid");
      pending.set(slot, { id, account, draft, ticket, until });
      return {
        from: mailbox(account.address),
        draft,
        lines,
        signaturePreview,
        ticket,
        until,
      };
    },
    async deliver(id, account, body, socket) {
      const entry = [...pending.entries()].find(
        ([, item]) => item.id === id && item.ticket === body.ticket,
      );
      if (!entry) throw Error("expired");
      const [slot, p] = entry;
      if (
        !p ||
        p.account !== account ||
        body.ticket !== p.ticket ||
        Object.keys(body).length !== 2 ||
        Date.now() >= p.until
      )
        throw Error("expired");
      pending.delete(slot);
      try {
        const receipt = await socket(account, null, { draft: p.draft });
        return { accepted: receipt.accepted, rejected: receipt.rejected };
      } catch (error) {
        if (error.message === "reauth") throw error;
        throw Error("uncertain");
      }
    },
  };
}
