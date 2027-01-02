// Plain projection for assistive actions, separate HTML for the isolated frame.
import { attachedPictures, cid, concealed, mailHtml } from "./html.mjs";
import { invites } from "./folders.mjs";
import { Parser } from "htmlparser2";
import PostalMime, { addressParser } from "postal-mime";
const max = 8 * 1024 * 1024;
async function bytes(stream, cap = max) {
  const chunks = [];
  let size = 0;
  for await (const b of stream) {
    size += b.length;
    if (size > cap) throw Error("size");
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}
export function safeBody(value, html = false) {
  if (typeof value !== "string" || Buffer.byteLength(value) > max)
    throw Error("size");
  if (!html) return [{ text: value }];
  const runs = [];
  let hidden = 0,
    bold = 0;
  const block =
    /^(p|li|div|tr|blockquote|h[1-6]|br|hr|table|section|article|pre)$/;
  const hiddenStack = [];
  function add(text) {
    if (hidden || !text) return;
    const prev = runs.at(-1);
    if (text === "\n" && (!prev || prev.text.endsWith("\n"))) return;
    if (prev && prev.bold === bold > 0) prev.text += text;
    else runs.push({ text, bold: bold > 0 });
    if (runs.length > 10000) throw Error("size");
  }
  const parser = new Parser({
    onopentag(name, attrs) {
      const suppress = concealed(name, attrs);
      hiddenStack.push(suppress);
      if (suppress) hidden++;
      if (block.test(name)) add("\n");
      if (/^(b|strong|h[1-6])$/.test(name)) bold++;
      if (name === "li") add("• ");
    },
    ontext(s) {
      add(s.replace(/\s+/g, " "));
    },
    onclosetag(name) {
      if (hiddenStack.pop()) hidden--;
      if (/^(b|strong|h[1-6])$/.test(name)) bold--;
      if (block.test(name)) add("\n");
      if (name === "td") add("  ");
    },
  });
  parser.end(value);
  return runs;
}
function file(id, name, size, type = "", inside = "") {
  const attachedMessage = /^message\/(rfc822|global)(?:;|$)/i.test(type);
  if (attachedMessage && !name) name = "message.eml";
  return {
    id: String(id),
    ...(attachedMessage ? { eml: true } : {}),
    name: String(name || "attachment")
      .replace(/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, "_")
      .replace(/^\.+/, "_")
      .slice(0, 150),
    size: Number(size) || 0,
    ...(invites(type, name) ? { calendar: true } : {}),
    // Only pictures can be part of the text.
    ...(/^image\//i.test(type) && cid(inside) ? { cid: cid(inside) } : {}),
  };
}
function content(f, buf) {
  if (buf.length > max) throw Error("size");
  return {
    name: f.name,
    ...(f.eml ? { eml: true } : {}),
    data: buf.toString("base64"),
  };
}
// Return a complete, editable set or fail. Nothing is added at send time.
async function composeFiles(files, read) {
  if (files.length > 15) throw Error("size");
  const attachments = [];
  let remaining = 12 * 1024 * 1024;
  for (const file of files) {
    const buf = await read(file.id);
    remaining -= buf.length;
    if (buf.length > max || remaining < 0) throw Error("size");
    attachments.push({ name: file.name, data: buf.toString("base64") });
  }
  return { attachments };
}
// Only suggest a single unambiguous address. Never pick an address out of a display name.
function email(value) {
  const raw = String(value ?? "").trim();
  const one = raw.match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? raw;
  return /^[a-z0-9_.+%-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(one) ? one : "";
}
function envelope(from, to, cc, messageId) {
  const list = (items) =>
    (items ?? [])
      .map((a) => email(a?.emailAddress?.address ?? a?.address))
      .filter(Boolean)
      .slice(0, 100);
  return {
    fromAddress: email(from),
    to: list(to),
    cc: list(cc),
    messageId:
      typeof messageId === "string" &&
      /^<[\x21-\x3b\x3d\x3f-\x7e]{1,250}@[\x21-\x3b\x3d\x3f-\x7e]{1,250}>$/.test(
        messageId,
      )
        ? messageId
        : undefined,
  };
}
function body(reply, value, html, files, headers, inside) {
  const runs = safeBody(value, html);
  return {
    ...headers,
    reply: email(reply),
    runs,
    files,
    ...(html && mailHtml(value, inside)),
  };
}
export async function imapContent(
  client,
  { message, epoch, part, folder = "INBOX", kind },
) {
  const box = await client.mailboxOpen(folder, { readOnly: true });
  if (
    !box.readOnly ||
    String(box.uidValidity) !== epoch ||
    !/^\d+$/.test(message)
  )
    throw Error("changed");
  const m = await client.fetchOne(message, contentFields, { uid: true });
  if (String(m?.uid) !== message) throw Error("changed");
  return messageContent(client, m, part, Infinity, kind);
}
export const contentFields = { uid: true, envelope: true, bodyStructure: true };
/** Reads with PEEK, so the message stays unread on the server. */
export async function messageContent(client, m, part, cap = Infinity, kind) {
  const message = String(m.uid);
  const files = [],
    texts = [];
  function visit(p) {
    if (!p) return;
    const name = p.dispositionParameters?.filename || p.parameters?.name;
    if (
      p.childNodes?.length &&
      !/^message\/(rfc822|global)$/i.test(p.type) &&
      !name &&
      p.disposition?.toLowerCase() !== "attachment"
    )
      return p.childNodes.forEach(visit);
    if (
      !name &&
      p.disposition?.toLowerCase() !== "attachment" &&
      /^text\/(html|plain)$/i.test(p.type)
    )
      texts.push(p);
    else files.push(file(p.part || "1", name, p.size, p.type, p.id));
  }
  visit(m.bodyStructure);
  if (texts.some((p) => p.size > cap)) throw Error("size");
  const f = files.find((x) => x.id === part);
  if (part && !f) throw Error("invalid");
  const e = m.envelope ?? {};
  const reply = e.replyTo?.[0]?.address || e.from?.[0]?.address;
  const headers = envelope(e.from?.[0]?.address, e.to, e.cc, e.messageId);
  async function read(selected) {
    if (!/^\d+(\.\d+)*$/.test(selected)) throw Error("invalid");
    const { content: stream } = await client.download(message, selected, {
      uid: true,
      maxBytes: max + 1,
    });
    return bytes(stream);
  }
  if (kind === "forward") return composeFiles(files, read);
  // Only Continue can read blind recipients. Never include them in a forward.
  if (kind === "resume") {
    const bcc = (e.bcc ?? []).map((a) => email(a.address));
    if (bcc.some((address) => !address)) throw Error("invalid");
    return { bcc: bcc.join(", "), ...(await composeFiles(files, read)) };
  }
  if (f) return content(f, await read(f.id));
  const html = texts.find((p) => p.type.toLowerCase() === "text/html");
  const plain = texts.find((p) => p.type.toLowerCase() === "text/plain");
  if (html) {
    try {
      const rich = body(
        reply,
        (await read(html.part || "1")).toString(),
        true,
        files,
        headers,
      );
      if (!plain || rich.runs.some((r) => r.text.trim())) return rich;
    } catch (err) {
      if (!plain) throw err;
    }
  }
  return body(
    reply,
    plain ? (await read(plain.part || "1")).toString() : "",
    false,
    files,
    headers,
  );
}
export async function popContent(client, { message, part, kind }) {
  const total = Number(String(await client.STAT()).split(" ")[0]);
  if (!Number.isSafeInteger(total)) throw Error("invalid");
  for (let i = total; i > Math.max(0, total - 100); i--) {
    const [n, id] = await client.UIDL(i);
    if (id !== message || Number(n) !== i) continue;
    const [index, length] = await client.LIST(i);
    if (Number(index) !== i || !(Number(length) > 0 && Number(length) <= max))
      throw Error("size");
    const m = await PostalMime.parse(await bytes(await client.RETR(i)), {
      forceRfc822Attachments: true,
    });
    const files = m.attachments.map((a, j) =>
      file(j, a.filename, a.content.byteLength, a.mimeType, a.contentId),
    );
    if (kind === "forward")
      return composeFiles(files, (id) =>
        Buffer.from(m.attachments[Number(id)].content),
      );
    if (part) {
      const f = files.find((x) => x.id === part);
      if (!f) throw Error("invalid");
      return content(f, Buffer.from(m.attachments[Number(part)].content));
    }
    return body(
      m.replyTo?.[0]?.address || m.from?.address,
      m.html || m.text || "",
      !!m.html,
      files,
      envelope(m.from?.address, m.to, m.cc, m.messageId),
      attachedPictures(m.attachments),
    );
  }
  throw Error("changed");
}
export async function webContent(a, { message, part, kind }, send) {
  if (!a.full) throw Error("scope");
  const google = a.kind === "gmail";
  if (!message || message === "." || message === "..") throw Error("invalid");
  const url =
    (google
      ? "https://gmail.googleapis.com/gmail/v1/users/me"
      : "https://graph.microsoft.com/v1.0/me") +
    "/messages/" +
    encodeURIComponent(message);
  async function read(path, raw = false) {
    const res = await send(url + path, {
      headers: { Authorization: "Bearer " + a.token },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error(res.status === 401 ? "expired" : "provider");
    const buf = await bytes(res.body, raw ? max : 12 * 1024 * 1024);
    return raw ? buf : JSON.parse(buf.toString());
  }
  if (!google) {
    const m = await read(
      "?$select=id,body,from,replyTo,hasAttachments,toRecipients,ccRecipients,internetMessageId",
    );
    if (m.id !== message) throw Error("changed");
    const page = m.hasAttachments
      ? await read("/attachments?$select=id,name,size,contentType&$top=100")
      : { value: [] };
    const items = page.value;
    const files = items
      .filter((x) => x["@odata.type"] === "#microsoft.graph.fileAttachment")
      .map((x) => file(x.id, x.name, x.size, x.contentType));
    const download = (id) => {
      if (!id || id === "." || id === "..") throw Error("invalid");
      return read("/attachments/" + encodeURIComponent(id) + "/$value", true);
    };
    if (kind === "forward") {
      if (page["@odata.nextLink"] || items.length !== files.length)
        throw Error("scope");
      return composeFiles(files, download);
    }
    if (part) {
      const f = files.find((x) => x.id === part);
      if (!f || f.size > max) throw Error("invalid");
      return content(f, await download(part));
    }
    return body(
      (m.replyTo?.[0] || m.from)?.emailAddress?.address,
      m.body.content,
      m.body.contentType.toLowerCase() === "html",
      files,
      envelope(
        m.from?.emailAddress?.address,
        m.toRecipients,
        m.ccRecipients,
        m.internetMessageId,
      ),
    );
  }
  const m = await read("?format=full");
  if (m.id !== message) throw Error("changed");
  const texts = [],
    items = [];
  function visit(p) {
    if (
      p.parts?.length &&
      !p.filename &&
      !/^message\/(rfc822|global)$/i.test(p.mimeType)
    )
      return p.parts.forEach(visit);
    if (!p.filename && /^text\/(html|plain)$/.test(p.mimeType)) texts.push(p);
    else items.push(p);
  }
  visit(m.payload);
  const files = items.map((p, i) =>
    file(
      i,
      p.filename,
      p.body?.size,
      p.mimeType,
      p.headers?.find((h) => h.name.toLowerCase() === "content-id")?.value,
    ),
  );
  async function load(p) {
    const key = p.body.attachmentId;
    if (key && !/^[A-Za-z0-9_-]+$/.test(key)) throw Error("invalid");
    const source = key ? await read("/attachments/" + key) : p.body;
    if (kind === "forward" && !source.data && p.body.size !== 0)
      throw Error("changed");
    return Buffer.from(source.data || "", "base64url");
  }
  if (kind === "forward")
    return composeFiles(files, (id) => load(items[Number(id)]));
  if (part) {
    const f = files.find((x) => x.id === part);
    if (!f || f.size > max) throw Error("invalid");
    return content(f, await load(items[Number(part)]));
  }
  const h = (name) =>
    m.payload.headers?.find((x) => x.name.toLowerCase() === name)?.value;
  const text = texts.find((x) => x.mimeType === "text/html") || texts[0];
  return body(
    h("reply-to") || h("from"),
    text ? (await load(text)).toString() : "",
    text?.mimeType === "text/html",
    files,
    envelope(
      h("from"),
      addressParser(h("to") || ""),
      addressParser(h("cc") || ""),
      h("message-id"),
    ),
  );
}
