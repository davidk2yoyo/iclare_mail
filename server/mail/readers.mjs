import {
  mailSummaries,
  receivedAt,
  summaryFields,
  folderOperation,
  threadFields,
  threadHeaders,
} from "./folders.mjs";
import { publicServer } from "./endpoint.mjs";
// Desktop-only transports. A sync reads a rolling INBOX window, never bodies.
import { createHash } from "node:crypto";
import { connectionPool } from "./pool.mjs";
export const limit = 100;
const pool = connectionPool();
export const closeConnections = () => pool.drain();
const tls = { rejectUnauthorized: true, minVersion: "TLSv1.2" };
const clean = (value) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .trim()
    .slice(0, 320);
function header(id, from, subject, date) {
  if (typeof id !== "string" || !id || id.length > 1000)
    throw Error("identifier");
  const time = typeof date === "number" ? date : Date.parse(date);
  return {
    id,
    from: clean(from),
    subject: clean(subject),
    date: Number.isFinite(time) ? time : null,
  };
}
function fields(rows, key) {
  return rows.find((h) => h.name.toLowerCase() === key)?.value;
}
function parseTop(id, raw, mime) {
  const lines = raw
    .split(/\r?\n\r?\n/, 1)[0]
    .replace(/\r?\n[ \t]+/g, " ")
    .split(/\r?\n/);
  const field = (name) =>
    mime.decodeWords(
      lines
        .find((l) => l.toLowerCase().startsWith(name + ":"))
        ?.slice(name.length + 1)
        .trim() ?? "",
    );
  return header(id, field("from"), field("subject"), field("date"));
}
export async function imapWindow(client, previous, limit = 20, cursor) {
  const box = await client.mailboxOpen("INBOX", { readOnly: true });
  if (!box.readOnly || !box.uidValidity || !Number.isSafeInteger(box.exists))
    throw Error("mailbox");
  const epoch = String(box.uidValidity);
  const old = new Map(
    (previous?.epoch === epoch ? previous.rows : []).map((r) => [r.id, r]),
  );
  let end = box.exists;
  if (cursor) {
    if (cursor.epoch !== epoch || !/^[1-9]\d*$/.test(cursor.before))
      throw Error("changed");
    const anchor = await client.fetchOne(
      cursor.before,
      { uid: true },
      { uid: true },
    );
    if (
      String(anchor?.uid) !== cursor.before ||
      !Number.isSafeInteger(anchor.seq) ||
      anchor.seq < 1 ||
      anchor.seq > end
    )
      throw Error("changed");
    end = anchor.seq - 1;
  }
  if (!end) return { epoch, rows: [], hasMore: false };
  const recent = await client.fetchAll(
    Math.max(1, end - limit + 1) + ":" + end,
    { uid: true, flags: true },
  );
  if (
    recent.length > limit ||
    (cursor && recent.some((x) => x.uid >= Number(cursor.before))) ||
    recent.some((x) => !Number.isSafeInteger(x.uid) || x.uid < 1)
  )
    throw Error("window");
  return hydrate(client, epoch, recent, old, limit, end > limit);
}
// Read headers from the oldest outstanding UIDs, independently of the visible window.
async function arrivals(client, { epoch, after, through }) {
  const box = await client.mailboxOpen("INBOX", { readOnly: true });
  if (
    !box.readOnly ||
    String(box.uidValidity) !== epoch ||
    !Number.isSafeInteger(after) ||
    after < 0 ||
    !Number.isSafeInteger(through) ||
    through <= after
  )
    throw Error("changed");
  const hits = await client.search(
    { deleted: false, uid: after + 1 + ":" + through },
    { uid: true },
  );
  if (
    !Array.isArray(hits) ||
    hits.some((n) => !Number.isSafeInteger(n) || n <= after || n > through)
  )
    throw Error("changed");
  const ids = hits.sort((a, b) => a - b).slice(0, 100);
  if (!ids.length) return { epoch, rows: [], hasMore: false };
  const recent = await client.fetchAll(
    ids.join(","),
    { uid: true, flags: true },
    { uid: true },
  );
  if (recent.length !== ids.length || recent.some((x) => !ids.includes(x.uid)))
    throw Error("changed");
  const page = await hydrate(
    client,
    epoch,
    recent,
    new Map(),
    100,
    hits.length > ids.length,
  );
  if (page.rows.length !== ids.length) throw Error("changed");
  return page;
}
async function hydrate(client, epoch, recent, old, limit, hasMore) {
  const missing = recent
    .filter(
      (x) =>
        !old.has(String(x.uid)) ||
        (old.get(String(x.uid)).date == null &&
          !old.get(String(x.uid)).checkedDate),
    )
    .map((x) => x.uid);
  if (missing.length) {
    const items = await mailSummaries(
      client,
      missing.join(","),
      false,
      limit > 20,
    );
    for (const m of items) {
      if (!missing.includes(m.uid)) throw Error("envelope");
      const e = m.envelope ?? {},
        id = String(m.uid);
      old.set(id, {
        ...threadFields(m),
        ...(receivedAt(m) == null ? { checkedDate: true } : {}),
        ...summaryFields(m),
        ...header(
          id,
          e.from?.[0]?.name || e.from?.[0]?.address,
          e.subject,
          receivedAt(m) ?? "",
        ),
        ...(e.from?.[0]?.name && e.from[0].address
          ? { sender: clean(e.from[0].address) }
          : {}),
      });
    }
  }
  return {
    epoch,
    hasMore,
    rows: recent
      .reverse()
      .filter((m) => old.has(String(m.uid)) && !m.flags?.has("\\Deleted"))
      .map((m) => {
        const row = old.get(String(m.uid));
        const { flagged, answered, ...rest } = row;
        return {
          ...rest,
          ...(m.flags?.has("\\Flagged") ? { flagged: true } : {}),
          ...(m.flags?.has("\\Answered") ? { answered: true } : {}),
          unread: !m.flags?.has("\\Seen"),
        };
      }),
  };
}
export async function popWindow(client, previous, limit = 20) {
  const { default: mime } = await import("libmime");
  const total = Number(String(await client.STAT()).split(" ")[0]);
  if (!Number.isSafeInteger(total) || total < 0) throw Error("count");
  const old = new Map(previous?.rows.map((r) => [r.id, r]));
  const rows = [];
  for (let i = total; i > Math.max(0, total - limit); i--) {
    const [n, id] = await client.UIDL(i);
    if (Number(n) !== i || !id || id.length > 70) throw Error("uidl");
    rows.push(old.get(id) ?? parseTop(id, await client.TOP(i, 0), mime));
  }
  return { epoch: "UIDL", rows };
}
export async function imapWork(client, previous, operation, size = 20) {
  if (operation?.probe) {
    const box = await client.mailboxOpen("INBOX", { readOnly: true });
    if (!box.readOnly || !box.uidValidity) throw Error("mailbox");
    return { epoch: "verify", rows: [] };
  }
  if (operation?.sent) {
    const sent =
      (await client.list()).find((f) => f.specialUse === "\\Sent") ??
      (await client.mailboxCreate("Sent"));
    if (!sent?.path) throw Error("scope");
    await client.mailboxOpen(sent.path, { readOnly: true });
    const existing = await client.search(
      { header: { "Message-ID": operation.messageId } },
      { uid: true },
    );
    if (!Array.isArray(existing)) throw Error("changed");
    if (
      !existing.length &&
      !(await client.append(sent.path, operation.raw, ["\\Seen"]))
    )
      throw Error("uncertain");
    return {};
  }
  if (operation?.watch) {
    if (!client.capabilities.has("IDLE")) return { available: false };
    await client.mailboxOpen("INBOX", { readOnly: true });
    // The window may have closed while this was still signing in.
    if (operation.signal?.aborted) return { available: true, changed: false };
    return await new Promise((resolve) => {
      const done = (changed) => {
        clearTimeout(timer);
        resolve({ available: true, changed });
      };
      const timer = setTimeout(() => done(false), 55000);
      client.once("exists", () => done(true));
      client.once("close", () => done(false));
      operation.signal?.addEventListener("abort", () => done(false), {
        once: true,
      });
      client.idle().catch(() => done(false));
    });
  }
  if (operation?.arrivals) return arrivals(client, operation);
  if (operation?.folderOp) return await folderOperation(client, operation);
  if (operation?.before)
    return await imapWindow(client, undefined, limit, operation);
  if (operation?.change) return await changeImap(client, operation);
  if (operation)
    return (await import("./content.mjs")).imapContent(client, operation);
  return await imapWindow(client, previous, size);
}
export async function readSocket(
  { kind, address, host, password, accessToken, port, login = address, manual },
  previous,
  operation,
  size = 20,
) {
  // Resolve on every connection and pin the checked address; TLS still verifies the DNS name.
  const target = manual ? await publicServer(host) : host;
  const options = {
    host: target,
    servername: host,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    logger: false,
    auth: accessToken
      ? { user: login, accessToken, ...(kind === "smtp" && { type: "OAuth2" }) }
      : { user: login, pass: password },
    secure: true,
    tls: { ...tls, servername: host },
  };
  if (kind === "imap") {
    const connect = async () => {
      const { ImapFlow } = await import("imapflow");
      const client = new ImapFlow({
        ...options,
        port: port ?? 993,
        disableAutoIdle: true,
        socketTimeout: operation?.watch ? 75000 : 30000,
        disableCompression: true,
      });
      client.on("error", () => client.close());
      try {
        await client.connect();
      } catch (e) {
        client.close();
        throw e;
      }
      return client;
    };
    const work = (client) => imapWork(client, previous, operation, size);
    if (operation?.watch || operation?.probe) {
      const client = await connect();
      try {
        return await work(client);
      } finally {
        client.close();
      }
    }
    // Credentials are part of the key, so a changed password signs in again.
    const key = createHash("sha256")
      .update(JSON.stringify([host, port, login, password, accessToken]))
      .digest("hex");
    return pool.use(key, connect, work);
  }
  if (kind === "pop") {
    const { default: Pop3Command } = await import("node-pop3");
    const client = new Pop3Command({
      host: target,
      servername: host,
      user: login,
      password,
      tls: true,
      tlsOptions: tls,
      port: port ?? 995,
      timeout: 10000,
      maxMailSize: 65536,
      parseStreamToString: !operation,
      streamReadTimeout: 10000,
    });
    try {
      if (operation?.probe) {
        await client.NOOP();
        return { epoch: "verify", rows: [] };
      }
      if (operation) {
        const { popContent } = await import("./content.mjs");
        return await popContent(client, operation);
      }
      return await popWindow(client, previous, size);
    } finally {
      await client.QUIT().catch(() => {});
    }
  }
  if (kind === "smtp") {
    const { default: nodemailer } = await import("nodemailer");
    const transport = nodemailer.createTransport({
      ...options,
      port: port ?? 465,
      secure: port !== 587,
      requireTLS: port === 587,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      if (operation?.draft) {
        if (operation.draft.messageId) {
          const composer = nodemailer.createTransport({
            streamTransport: true,
            buffer: true,
            newline: "windows",
            disableFileAccess: true,
            disableUrlAccess: true,
          });
          const { bcc, ...content } = operation.draft;
          const { message: raw } = await composer.sendMail({
            ...content,
            from: address,
            disableFileAccess: true,
            disableUrlAccess: true,
          });
          const receipt = await transport.sendMail({
            raw,
            envelope: {
              from: address,
              to: [...content.to, ...content.cc, ...(bcc || [])],
            },
          });
          return {
            accepted: receipt.accepted,
            rejected: receipt.rejected,
            raw,
          };
        }
        const receipt = await transport.sendMail({
          ...operation.draft,
          from: address,
          disableFileAccess: true,
          disableUrlAccess: true,
        });
        return { accepted: receipt.accepted, rejected: receipt.rejected };
      }
      await transport.verify();
      return { epoch: "verify", rows: [] };
    } finally {
      transport.close();
    }
  }
  throw Error("unsupported");
}

export async function json(url, send, options) {
  const response = await send(url, {
    ...options,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok)
    throw Error(
      response.status === 429
        ? "limited"
        : response.status === 401
          ? "expired"
          : "provider",
    );
  return response.json();
}
const gmail = "https://gmail.googleapis.com/gmail/v1/users/me";
const graph = "https://graph.microsoft.com/v1.0/me";
export async function readWeb(
  { kind, token },
  previous,
  send = fetch,
  limit = 20,
) {
  const get = (url) =>
    json(url, send, { headers: { Authorization: "Bearer " + token } });
  if (kind === "gmail") {
    const list = await get(
      gmail +
        "/messages?labelIds=INBOX&maxResults=" +
        limit +
        "&fields=messages(id)",
    );
    const old = new Map(previous?.rows.map((r) => [r.id, r]));
    const rows = [];
    for (const { id } of (list.messages ?? []).slice(0, limit)) {
      if (!/^[a-z0-9_-]{1,128}$/i.test(id)) throw Error("identifier");
      if (old.has(id)) {
        rows.push(old.get(id));
        continue;
      }
      const m = await get(
        gmail +
          "/messages/" +
          id +
          "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&fields=id,payload(headers)",
      );
      if (m.id !== id || !Array.isArray(m.payload?.headers))
        throw Error("metadata");
      const h = m.payload.headers;
      rows.push(
        header(id, fields(h, "from"), fields(h, "subject"), fields(h, "date")),
      );
    }
    return { epoch: "gmail", rows };
  }
  if (kind === "microsoft") {
    const data = await get(
      graph +
        "/mailFolders/inbox/messages?$select=id,from,subject,receivedDateTime,isRead&$orderby=receivedDateTime%20desc&$top=" +
        limit,
    );
    return {
      epoch: "graph",
      rows: data.value.slice(0, limit).map((m) => ({
        ...header(
          m.id,
          m.from?.emailAddress?.name || m.from?.emailAddress?.address,
          m.subject,
          m.receivedDateTime,
        ),
        ...(m.from?.emailAddress?.address && m.from.emailAddress.name
          ? { sender: clean(m.from.emailAddress.address) }
          : {}),
        unread: !m.isRead,
      })),
    };
  }
  throw Error("unsupported");
}

// No copy/delete fallback, sequence ranges, wildcards, or implicit folder creation.
export async function changeImap(client, { message, epoch, change, target }) {
  if (
    !["star", "read", "move"].includes(change) ||
    !/^[1-9][0-9]{0,9}$/.test(message) ||
    Number(message) > 4294967295
  )
    throw Error("invalid");
  const box = await client.mailboxOpen("INBOX", { readOnly: false });
  if (box.readOnly || String(box.uidValidity) !== epoch) throw Error("changed");
  const uid = Number(message);
  const current = await client.fetchOne(
    message,
    { uid: true, flags: true },
    { uid: true },
  );
  if (current?.uid !== uid) throw Error("changed");
  if (change === "move") {
    if (!client.capabilities.has("MOVE")) throw Error("scope");
    const folders = await client.list();
    if (
      !folders.some(
        (f) =>
          f.path === target &&
          !/^inbox$/i.test(target) &&
          !f.flags?.has("\\Noselect") &&
          !["\\Trash", "\\Junk"].includes(f.specialUse),
      )
    )
      throw Error("scope");
    if (!(await client.messageMove(message, target, { uid: true })))
      throw Error("uncertain");
  } else {
    const flag = change === "star" ? "\\Flagged" : "\\Seen";
    if (
      !current.flags?.has(flag) &&
      !(await client.messageFlagsAdd(message, [flag], { uid: true }))
    )
      throw Error("uncertain");
    const after = await client.fetchOne(
      message,
      { uid: true, flags: true },
      { uid: true },
    );
    if (after?.uid !== uid || !after.flags?.has(flag)) throw Error("uncertain");
  }
}
