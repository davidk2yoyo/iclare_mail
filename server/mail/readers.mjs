import { publicServer } from "./endpoint.mjs";
import { imapContent, popContent } from "./content.mjs";
// Desktop-only transports. A sync reads a rolling INBOX window, never bodies.
import { ImapFlow } from "imapflow";
import Pop3Command from "node-pop3";
import nodemailer from "nodemailer";
import mime from "libmime";
export const limit = 20;
const tls = { rejectUnauthorized: true, minVersion: "TLSv1.2" };
const clean = (value) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .trim()
    .slice(0, 320);
function header(id, from, subject, date) {
  if (typeof id !== "string" || !id || id.length > 1000)
    throw Error("identifier");
  const time = Date.parse(date);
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
function parseTop(id, raw) {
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
export async function imapWindow(client, previous) {
  const box = await client.mailboxOpen("INBOX", { readOnly: true });
  if (!box.readOnly || !box.uidValidity || !Number.isSafeInteger(box.exists))
    throw Error("mailbox");
  const epoch = String(box.uidValidity);
  const old = new Map(
    (previous?.epoch === epoch ? previous.rows : []).map((r) => [r.id, r]),
  );
  if (!box.exists) return { epoch, rows: [] };
  const recent = await client.fetchAll(
    Math.max(1, box.exists - limit + 1) + ":" + box.exists,
    { uid: true, flags: true },
  );
  if (
    recent.length > limit ||
    recent.some((x) => !Number.isSafeInteger(x.uid) || x.uid < 1)
  )
    throw Error("window");
  const missing = recent
    .filter((x) => !old.has(String(x.uid)))
    .map((x) => x.uid);
  if (missing.length) {
    const items = await client.fetchAll(
      missing.join(","),
      { uid: true, envelope: true },
      { uid: true },
    );
    for (const m of items) {
      if (!m.envelope || !missing.includes(m.uid)) throw Error("envelope");
      const e = m.envelope,
        id = String(m.uid);
      old.set(
        id,
        header(
          id,
          e.from?.[0]?.name || e.from?.[0]?.address,
          e.subject,
          e.date,
        ),
      );
    }
  }
  return {
    epoch,
    rows: recent.reverse().map((m) => {
      const row = old.get(String(m.uid));
      if (!row) throw Error("changed");
      return { ...row, unread: !m.flags?.has("\\Seen") };
    }),
  };
}
export async function popWindow(client, previous) {
  const total = Number(String(await client.STAT()).split(" ")[0]);
  if (!Number.isSafeInteger(total) || total < 0) throw Error("count");
  const old = new Map(previous?.rows.map((r) => [r.id, r]));
  const rows = [];
  for (let i = total; i > Math.max(0, total - limit); i--) {
    const [n, id] = await client.UIDL(i);
    if (Number(n) !== i || !id || id.length > 70) throw Error("uidl");
    rows.push(old.get(id) ?? parseTop(id, await client.TOP(i, 0)));
  }
  return { epoch: "UIDL", rows };
}
export async function readSocket(
  { kind, address, host, password, port, login = address, manual },
  previous,
  operation,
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
    auth: { user: login, pass: password },
    secure: true,
    tls: { ...tls, servername: host },
  };
  if (kind === "imap") {
    const client = new ImapFlow({
      ...options,
      port: port ?? 993,
      disableAutoIdle: true,
      disableCompression: true,
    });
    client.on("error", () => client.close());
    try {
      await client.connect();
      if (operation) return await imapContent(client, operation);
      return await imapWindow(client, previous);
    } finally {
      client.close();
    }
  }
  if (kind === "pop") {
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
      if (operation) return await popContent(client, operation);
      return await popWindow(client, previous);
    } finally {
      await client.QUIT().catch(() => {});
    }
  }
  if (kind === "smtp") {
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
export async function readWeb({ kind, token }, previous, send = fetch) {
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
        unread: !m.isRead,
      })),
    };
  }
  throw Error("unsupported");
}
