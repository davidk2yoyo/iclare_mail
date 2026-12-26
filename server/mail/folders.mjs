// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { imapContent } from "./content.mjs";
const check = (ok) => {
  if (!ok) throw Error("changed");
};
export function threadFields(m) {
  const headers = String(m.headers ?? "").replace(/\r?\n[ \t]+/g, " ");
  const field = (name) =>
    headers.match(new RegExp("^" + name + ":\\s*([^\\r\\n]+)", "im"))?.[1] ??
    "";
  const e = m.envelope ?? {};
  const refs = [
    ...(field("References") + " " + (e.inReplyTo ?? "")).matchAll(
      /<[^<>\s]{1,250}@[^<>\s]{1,250}>/g,
    ),
  ]
    .map((x) => x[0])
    .slice(-30);
  return {
    ...(e.messageId ? { messageId: String(e.messageId).slice(0, 512) } : {}),
    ...(refs.length ? { refs } : {}),
    ...(e.from?.[0]?.address ? { sender: e.from[0].address } : {}),
    ...(/^(?:return-path:\s*<>|list-id:|precedence:\s*(?:bulk|list|junk)|auto-submitted:)/im.test(
      headers,
    )
      ? { robot: true }
      : {}),
  };
}
export const threadHeaders = [
  "References",
  "List-Id",
  "Return-Path",
  "Precedence",
  "Auto-Submitted",
];
function attachment(part) {
  return (
    !!part &&
    (part.disposition === "attachment" ||
      part.parameters?.name ||
      part.dispositionParameters?.filename ||
      part.childNodes?.some(attachment))
  );
}
export async function folderOperation(client, op) {
  if (op.kind === "folders")
    return (await client.list())
      .filter((f) => !f.flags?.has("\\Noselect"))
      .map((f) => ({
        path: f.path,
        role:
          f.specialUse?.slice(1).toLowerCase() ||
          (f.path === "INBOX" ? "inbox" : "custom"),
      }))
      .slice(0, 500);
  if (op.kind === "body") return imapContent(client, op);
  const write = op.kind === "edit";
  const box = await client.mailboxOpen(op.folder, { readOnly: !write });
  const epoch = String(box.uidValidity);
  check(box.uidValidity && (!op.epoch || epoch === op.epoch));
  if (write) {
    check(!box.readOnly && op.ids.every((id) => /^[1-9]\d*$/.test(id)));
    const range = op.ids.join(",");
    const flags = await client.fetchAll(
      range,
      { flags: true, uid: true },
      { uid: true },
    );
    check(
      flags.length === op.ids.length &&
        flags.every((m) => op.ids.includes(String(m.uid))),
    );
    if (op.target) {
      check(client.capabilities.has("MOVE") && op.folder !== op.target);
      const receipt = await client.messageMove(range, op.target, { uid: true });
      if (!receipt) throw Error("uncertain");
      const ids = op.ids
        .map((id) => receipt.uidMap?.get(Number(id)))
        .filter(Boolean)
        .map(String);
      return receipt.uidValidity && ids.length === op.ids.length
        ? {
            ids,
            epoch: String(receipt.uidValidity),
            folder: op.target,
            target: op.folder,
          }
        : null;
    }
    const flag = ["star", "unstar"].includes(op.action)
      ? "\\Flagged"
      : "\\Seen";
    const add = ["star", "read"].includes(op.action);
    const ids = flags
      .filter((m) => m.flags.has(flag) !== add)
      .map((m) => String(m.uid));
    if (
      ids.length &&
      !(await client[add ? "messageFlagsAdd" : "messageFlagsRemove"](
        ids.join(","),
        [flag],
        { uid: true },
      ))
    )
      throw Error("uncertain");
    return ids.length
      ? {
          ids,
          epoch,
          folder: op.folder,
          action: {
            read: "unread",
            unread: "read",
            star: "unstar",
            unstar: "star",
          }[op.action],
        }
      : null;
  }
  const q = op.filters ?? {};
  const where = {};
  if (q.person) where.or = [{ from: q.person }, { to: q.person }];
  if (q.subject) where.subject = q.subject;
  if (q.body) where.body = q.body;
  if (q.since) where.since = new Date(q.since + "T00:00:00Z");
  if (q.before) where.before = new Date(q.before + "T00:00:00Z");
  if (q.star) where.flagged = true;
  if (q.file) where.header = { "Content-Type": "multipart/" };
  const ids = box.exists
    ? await client.search(Object.keys(where).length ? where : { all: true }, {
        uid: true,
      })
    : [];
  check(Array.isArray(ids));
  const hits = ids
    .filter((id) => !op.before || id < Number(op.before))
    .slice(-100);
  const msgs = hits.length
    ? await client.fetchAll(
        hits.join(","),
        {
          uid: true,
          envelope: true,
          headers: threadHeaders,
          flags: true,
          bodyStructure: !!q.file,
        },
        { uid: true },
      )
    : [];
  return {
    epoch,
    cursor: hits.length ? String(hits[0]) : undefined,
    hasMore: ids.some((id) => id < hits[0]),
    rows: msgs
      .filter((m) => !q.file || attachment(m.bodyStructure))
      .sort((a, b) => b.uid - a.uid)
      .map((m) => ({
        id: String(m.uid),
        from:
          m.envelope?.from?.[0]?.name || m.envelope?.from?.[0]?.address || "",
        subject: m.envelope?.subject || "",
        date: +m.envelope?.date || null,
        unread: !m.flags.has("\\Seen"),
        flagged: m.flags.has("\\Flagged"),
        ...threadFields(m),
      })),
  };
}

export function folderService(socket, cache, history) {
  const views = new Map(),
    undo = new Map(),
    folders = new Map();
  function drop(id) {
    views.delete(id);
    undo.delete(id);
    folders.delete(id);
  }
  async function run(a, b) {
    const { id, kind } = b;
    check(a.kind === "imap");
    const call = (op) => socket(a, null, { ...op, folderOp: true });
    if (kind === "folders") {
      const list = await call({ kind });
      folders.set(id, list);
      return { folders: list };
    }
    const folder = b.folder ?? "INBOX";
    const allowed = (path) =>
      path === "INBOX" || folders.get(id)?.some((f) => f.path === path);
    check(allowed(folder));
    if (kind === "view") {
      const filters = b.filters ?? {};
      for (const [k, v] of Object.entries(filters))
        check(
          ["star", "file"].includes(k)
            ? typeof v === "boolean"
            : ["subject", "body", "person", "since", "before"].includes(k) &&
                typeof v === "string" &&
                v.length <= 240 &&
                !/[\x00-\x1f]/.test(v) &&
                (!v ||
                  !["since", "before"].includes(k) ||
                  /^\d{4}-\d{2}-\d{2}$/.test(v)),
        );
      if (b.before)
        check(
          views.get(id)?.folder === folder &&
            (views.get(id)?.cursor ?? views.get(id)?.rows.at(-1)?.id) ===
              b.before &&
            b.epoch === views.get(id)?.epoch,
        );
      const data = await call({
        kind,
        folder,
        filters,
        before: b.before,
        epoch: b.epoch,
      });
      check(data.rows.length <= 100);
      const view = { ...data, folder, filters, view: randomUUID() };
      views.set(id, view);
      return view;
    }
    if (kind === "undo") {
      const last = undo.get(id);
      check(last && last.key === b.key && last.until > Date.now());
      undo.delete(id);
      await call({ ...last.op, kind: "edit" });
      return {};
    }
    const page = b.view
      ? views.get(id)
      : [cache.load(id), history.get(id)].find(
          (p) =>
            p?.epoch === b.epoch &&
            b.ids?.every((x) => p.rows.some((m) => m.id === x)),
        );
    check(
      page &&
        page.epoch === b.epoch &&
        page.view === b.view &&
        (page.folder ?? "INBOX") === folder,
    );
    if (kind === "body") {
      check(page.rows.some((m) => m.id === b.message));
      return call({
        kind,
        folder,
        message: b.message,
        epoch: b.epoch,
        part: b.part,
      });
    }
    check(
      kind === "edit" &&
        Array.isArray(b.ids) &&
        b.ids.length > 0 &&
        b.ids.length <= 100 &&
        new Set(b.ids).size === b.ids.length &&
        b.ids.every((x) => page.rows.some((m) => m.id === x)),
    );
    check(
      b.target
        ? allowed(b.target) && folder !== b.target
        : ["star", "unstar", "read", "unread"].includes(b.action),
    );
    const op = await call({
      kind,
      folder,
      ids: b.ids,
      target: b.target,
      action: b.action,
      epoch: b.epoch,
    });
    const key = randomUUID();
    if (op && !b.automatic)
      undo.set(id, { op, key, until: Date.now() + 60000 });
    if (folder === "INBOX") {
      const snap = cache.load(id);
      if (snap?.epoch === b.epoch) {
        if (b.target)
          snap.rows = snap.rows.filter((x) => !b.ids.includes(x.id));
        else
          for (const m of snap.rows)
            if (b.ids.includes(m.id))
              Object.assign(
                m,
                ["star", "unstar"].includes(b.action)
                  ? { flagged: b.action === "star" }
                  : { unread: b.action === "unread" },
              );
        cache.commit(id, snap, snap);
      }
    }
    return { undo: op && !b.automatic ? key : undefined };
  }
  return { run, drop };
}
