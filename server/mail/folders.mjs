import { matching } from "./filters.mjs";
import { validateFilters } from "./searches.mjs";
import {
  decorateFolders,
  parseFolderStyle,
  renameFolderStyles,
} from "../../src/folder-icons.ts";
// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { ANSWERED, STARRED, UNREAD } from "./store.mjs";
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
// Mail servers may omit the Date envelope field or return a non-ISO string.
export function receivedAt(m) {
  const raw = String(m.headers ?? "").match(/^date:[ \t]*([^\r\n]+)/im)?.[1];
  for (const value of [m.envelope?.date, raw, m.internalDate]) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isFinite(time)) return time;
  }
  return null;
}
export function decodePreview(bytes, charset) {
  // Some senders declare Latin-1 but send UTF-8. Prefer valid UTF-8 in this case.
  if (/^(?:iso-8859-1|latin-?1|us-ascii|windows-1252)$/i.test(charset || "")) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {}
  }
  try {
    return new TextDecoder(charset || "utf-8", { fatal: true }).decode(bytes, {
      stream: true,
    });
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
export const threadHeaders = [
  "Date",
  "References",
  "List-Id",
  "Return-Path",
  "Precedence",
  "Auto-Submitted",
];
// Only a bounded PEEK of the first plain-text part. Never request attachments.
export async function mailSummaries(
  client,
  uids,
  flags = false,
  detail = true,
) {
  const fields = {
    uid: true,
    envelope: true,
    internalDate: true,
    headers: threadHeaders,
    ...(flags ? { flags: true } : {}),
  };
  if (!detail) return client.fetchAll(uids, fields, { uid: true });
  let messages;
  try {
    messages = await client.fetchAll(
      uids,
      { ...fields, bodyStructure: true },
      { uid: true },
    );
  } catch {
    return client.fetchAll(uids, fields, { uid: true });
  }
  const groups = new Map();
  for (const m of messages) {
    if (attachment(m.bodyStructure)) m.hasFile = true;
    const invite = invitation(m.bodyStructure);
    if (invite) m.invite = invite;
    let p = m.bodyStructure;
    while (
      p?.childNodes?.length &&
      p.disposition !== "attachment" &&
      p.type?.startsWith("multipart/")
    )
      p = p.childNodes[0];
    if (
      p?.type !== "text/plain" ||
      attachment(p) ||
      p.parameters?.name ||
      !Number.isSafeInteger(m.uid)
    )
      continue;
    const part = p.part || "1";
    if (!/^\d+(\.\d+)*$/.test(part)) continue;
    if (!groups.has(part)) groups.set(part, []);
    groups.get(part).push({ m, p });
  }
  for (const [part, list] of groups) {
    for (let i = 0; i < list.length; i += 50) {
      const batch = new Map(list.slice(i, i + 50).map((x) => [x.m.uid, x]));
      try {
        const result = await client.fetchAll(
          [...batch.keys()].join(","),
          { uid: true, bodyParts: [{ key: part, start: 0, maxLength: 512 }] },
          { uid: true },
        );
        for (const item of result) {
          const entry = batch.get(item.uid),
            raw = item.bodyParts?.get(part);
          if (!entry || !raw?.length || raw.length > 512) continue;
          const { p, m } = entry;
          try {
            const enc = p.encoding?.toLowerCase();
            const bytes =
              enc === "base64"
                ? Buffer.from(raw.toString("ascii"), "base64")
                : enc === "quoted-printable"
                  ? Buffer.from(
                      raw
                        .toString("latin1")
                        .replace(/=\r?\n/g, "")
                        .replace(/=([0-9a-f]{2})/gi, (_, h) =>
                          String.fromCharCode(parseInt(h, 16)),
                        ),
                      "latin1",
                    )
                  : raw;
            const text = decodePreview(bytes, p.parameters?.charset)
              .replace(/[\s\p{Cc}\p{Cf}]+/gu, " ")
              .trim()
              .slice(0, 140)
              .replace(/\uFFFD$/, "");
            if (text) m.snippet = text;
          } catch {
            /* unknown charset */
          }
        }
      } catch {
        /* Optional on servers with no partial FETCH. */
      }
    }
  }
  return messages;
}
export function summaryFields(m) {
  return {
    ...(m.snippet ? { snippet: m.snippet } : {}),
    ...(m.hasFile ? { hasFile: true } : {}),
    ...(m.invite ? { invite: m.invite } : {}),
  };
}
export const invites = (type, name) =>
  /^(?:text\/calendar|application\/ics)(?:;|$)/i.test(type ?? "") ||
  /\.ics$/i.test(name ?? "");
/** The part of an invitation, if the message has one. */
function invitation(part) {
  if (!part) return;
  const name = part.dispositionParameters?.filename || part.parameters?.name;
  if (!part.childNodes?.length)
    return invites(part.type, name) ? part.part || "1" : undefined;
  if (/^message\//i.test(part.type ?? "")) return;
  for (const p of part.childNodes) {
    const found = invitation(p);
    if (found) return found;
  }
}
function attachment(part) {
  return (
    !!part &&
    (part.disposition === "attachment" ||
      part.parameters?.name ||
      part.dispositionParameters?.filename ||
      part.childNodes?.some(attachment))
  );
}
const has = (f, flag) =>
  [...(f.flags ?? [])].some((x) => x.toLowerCase() === flag);
const inbox = (path) => path.toUpperCase() === "INBOX";
async function listFolders(client) {
  const all = await client.list();
  return all
    .filter(
      (f) =>
        !(has(f, "\\noselect") || has(f, "\\nonexistent")) ||
        all.some((x) => f.delimiter && x.path.startsWith(f.path + f.delimiter)),
    )
    .map((f) => ({
      path: f.path,
      name: f.name || f.path,
      parent: f.parentPath || "",
      delimiter: f.delimiter || "",
      role:
        f.specialUse?.slice(1).toLowerCase() ||
        (inbox(f.path) ? "inbox" : "custom"),
      ...(has(f, "\\noselect") || has(f, "\\nonexistent")
        ? { closed: true }
        : {}),
    }))
    .slice(0, 500);
}
// Unread totals come from STATUS on a separate connection. Bounded per request.
async function countFolders(client, paths) {
  const counts = {};
  for (const path of paths) {
    try {
      const s = await client.status(path, { unseen: true });
      if (Number.isSafeInteger(s?.unseen)) counts[path] = s.unseen;
    } catch (e) {
      if (!client.usable) throw e;
    }
  }
  return counts;
}
/** What tells whether a folder changed since the last look. */
async function folderMarks(client, paths) {
  const marks = {};
  for (const path of paths) {
    try {
      const s = await client.status(path, {
        messages: true,
        uidNext: true,
        uidValidity: true,
        unseen: true,
        highestModseq: true,
      });
      if (s?.uidValidity)
        marks[path] = {
          epoch: String(s.uidValidity),
          next: Number(s.uidNext),
          messages: s.messages,
          unseen: s.unseen,
          ...(s.highestModseq ? { modseq: String(s.highestModseq) } : {}),
        };
    } catch (e) {
      if (!client.usable) throw e;
    }
  }
  return marks;
}
/** Numbers and flags only. The list is complete from `low` up. */
async function scanFolder(client, box, op) {
  const find = async (where) => {
    const ids = box.exists ? await client.search(where, { uid: true }) : [];
    check(Array.isArray(ids));
    return ids.sort((a, b) => a - b);
  };
  const all = await find({ deleted: false });
  const recent = op.since
    ? await find({ deleted: false, since: new Date(op.since) })
    : all;
  const floor = all.at(-50000) ?? 1;
  const low = Math.max(
    floor,
    Math.min(
      op.low ?? Infinity,
      recent[0] ?? Infinity,
      all.at(-100) ?? all[0] ?? 1,
    ),
  );
  const ids = all.filter((id) => id >= low);
  const marks = [];
  for (let i = 0; i < ids.length; i += 5000) {
    const part = ids.slice(i, i + 5000),
      wanted = new Set(part);
    for (const m of await client.fetchAll(
      part[0] + ":" + part.at(-1),
      { uid: true, flags: true },
      { uid: true },
    ))
      if (wanted.has(m.uid))
        marks.push({
          uid: m.uid,
          flags:
            (m.flags.has("\\Seen") ? 0 : UNREAD) |
            (m.flags.has("\\Flagged") ? STARRED : 0) |
            (m.flags.has("\\Answered") ? ANSWERED : 0),
        });
  }
  return {
    epoch: String(box.uidValidity),
    low,
    hasOlder: all.length > ids.length,
    total: all.length,
    newest: all.length ? String(all.at(-1)) : undefined,
    recent,
    marks,
  };
}
/** A few messages at a time. Attachments are listed, never downloaded. */
async function folderTexts(client, ids) {
  const { contentFields, messageContent } = await import("./content.mjs");
  const out = [];
  const found = await client.fetchAll(ids.join(","), contentFields, {
    uid: true,
  });
  for (const m of found) {
    if (!ids.includes(m.uid)) continue;
    try {
      out.push({
        uid: m.uid,
        body: await messageContent(client, m, undefined, 2 * 1024 * 1024),
      });
    } catch (e) {
      if (!client.usable) throw e;
      // Unreadable or too large to fetch ahead of time.
    }
  }
  return out;
}
const folderRow = (m) => ({
  id: String(m.uid),
  from: m.envelope?.from?.[0]?.name || m.envelope?.from?.[0]?.address || "",
  to: (m.envelope?.to ?? [])
    .slice(0, 4)
    .map((x) => x.name || x.address)
    .filter(Boolean)
    .join(", ")
    .slice(0, 320),
  // Kept so a person can be found by name in what was sent.
  rcpt: (m.envelope?.to ?? [])
    .filter((x) => x.address)
    .slice(0, 4)
    .map((x) => ({
      name: String(x.name ?? "").slice(0, 120),
      address: x.address.slice(0, 254),
    })),
  subject: m.envelope?.subject || "",
  date: receivedAt(m),
  unread: !m.flags.has("\\Seen"),
  flagged: m.flags.has("\\Flagged"),
  ...threadFields(m),
  ...summaryFields(m),
});
async function manageFolder(client, op) {
  if (op.kind === "create") {
    const made = await client.mailboxCreate(
      op.parent ? op.parent + op.delimiter + op.name : op.name,
    );
    if (!made) throw Error("scope");
    return { path: made.path };
  }
  if (op.kind === "rename") {
    if (!(await client.mailboxRename(op.folder, op.path))) throw Error("scope");
    return { path: op.path };
  }
  // Removing a folder that still has mail would erase it on most servers.
  const s = await client.status(op.folder, { messages: true });
  if (s?.messages !== 0) throw Error("notEmpty");
  if (!(await client.mailboxDelete(op.folder))) throw Error("scope");
  return {};
}
const roleFolder = { archive: "Archive", trash: "Trash", junk: "Junk" };
export async function folderOperation(client, op) {
  if (op.kind === "folders") return listFolders(client);
  // Display roles may be guessed from localized names. Never use a guess
  // to move a draft automatically, even if the path still exists.
  if (op.kind === "draftTarget") {
    const listed = (await client.list()).filter(
      (f) => !has(f, "\\noselect") && !has(f, "\\nonexistent"),
    );
    const trash = listed.filter((f) => has(f, "\\trash"));
    check(
      trash.length === 1 &&
        listed.some((f) => f.path === op.folder && has(f, "\\drafts")),
    );
    return trash[0].path;
  }
  if (op.kind === "counts") return countFolders(client, op.paths);
  if (op.kind === "marks") return folderMarks(client, op.paths);
  if (["create", "rename", "remove"].includes(op.kind))
    return manageFolder(client, op);
  if (["body", "resume", "forward"].includes(op.kind))
    return (await import("./content.mjs")).imapContent(client, op);
  const write = ["edit", "seen", "empty"].includes(op.kind);
  const box = await client.mailboxOpen(op.folder, { readOnly: !write });
  const epoch = String(box.uidValidity);
  check(box.uidValidity && (!op.epoch || epoch === op.epoch));
  if (write) check(!box.readOnly);
  if (op.kind === "identity") return { epoch };
  if (op.kind === "scan") return scanFolder(client, box, op);
  if (op.kind === "heads")
    return (await mailSummaries(client, op.ids.join(","), true))
      .filter((m) => op.ids.includes(m.uid))
      .map(folderRow);
  if (op.kind === "texts") return folderTexts(client, op.ids);
  if (op.kind === "match") return matching(client, box, op, attachment);
  if (op.kind === "inspect") {
    const ids = box.exists
      ? await client.search({ all: true }, { uid: true })
      : [];
    check(Array.isArray(ids));
    return { epoch, ids: ids.map(String) };
  }
  if (op.kind === "seen") {
    const ids = box.exists
      ? await client.search({ seen: false, deleted: false }, { uid: true })
      : [];
    check(Array.isArray(ids));
    if (
      ids.length &&
      !(await client.messageFlagsAdd(ids.join(","), ["\\Seen"], { uid: true }))
    )
      throw Error("uncertain");
    return { count: ids.length };
  }
  if (op.kind === "empty") {
    // Never reach beyond the newest message the person was looking at.
    const ids = box.exists
      ? await client.search({ uid: "1:" + op.upto }, { uid: true })
      : [];
    check(Array.isArray(ids) && ids.every((id) => id <= Number(op.upto)));
    if (ids.length) await erase(client, ids);
    return { count: ids.length };
  }
  if (write) {
    check(op.ids.every((id) => /^[1-9]\d*$/.test(id)));
    const found = await client.fetchAll(
      op.ids.join(","),
      { flags: true, uid: true },
      { uid: true },
    );
    // Another device may have removed some of them. Act only on what is left.
    const flags = found.filter((m) => op.ids.includes(String(m.uid)));
    check(flags.length > 0 && flags.length === found.length);
    const present = flags.map((m) => String(m.uid));
    if (op.strict) check(present.length === op.ids.length);
    const range = present.join(",");
    if (op.action === "delete") {
      await erase(client, present);
      return null;
    }
    if (op.target) {
      check(op.folder !== op.target);
      // Without MOVE, imapflow copies first and then expunges only these UIDs.
      if (
        !client.capabilities.has("MOVE") &&
        !client.capabilities.has("UIDPLUS")
      )
        throw Error("scope");
      if (op.targetEpoch) {
        const verify = await client.mailboxOpen(op.target, { readOnly: true });
        check(String(verify.uidValidity) === op.targetEpoch);
        const again = await client.mailboxOpen(op.folder, { readOnly: false });
        check(!again.readOnly && String(again.uidValidity) === epoch);
      }
      const receipt = await client.messageMove(range, op.target, { uid: true });
      if (!receipt) throw Error("uncertain");
      const ids = (op.strict ? op.ids : present)
        .map((id) => receipt.uidMap?.get(Number(id)))
        .filter(Boolean)
        .map(String);
      return receipt.uidValidity && ids.length === present.length
        ? {
            ids,
            epoch: String(receipt.uidValidity),
            folder: op.target,
            target: op.folder,
            from: op.strict ? op.ids : present,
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
  const where = { deleted: false };
  if (q.text) where.text = q.text;
  if (q.person) where.or = [{ from: q.person }, { to: q.person }];
  if (q.subject) where.subject = q.subject;
  if (q.body) where.body = q.body;
  if (q.since) where.since = new Date(q.since + "T00:00:00Z");
  if (q.before) where.before = new Date(q.before + "T00:00:00Z");
  if (q.star) where.flagged = true;
  if (q.unread) where.seen = false;
  if (q.file) where.header = { "Content-Type": "multipart/" };
  const ids = box.exists ? await client.search(where, { uid: true }) : [];
  check(Array.isArray(ids));
  if (op.kind === "matches") {
    if (!q.file) return { found: ids.length > 0 };
    for (let i = 0; i < ids.length; i += 100) {
      const parts = await client.fetchAll(
        ids.slice(i, i + 100).join(","),
        { uid: true, bodyStructure: true },
        { uid: true },
      );
      if (parts.some((m) => attachment(m.bodyStructure)))
        return { found: true };
    }
    return { found: false };
  }
  ids.sort((a, b) => a - b);
  const hits = ids
    .filter((id) => !op.before || id < Number(op.before))
    .slice(-Math.min(100, op.size ?? 100));
  const msgs = hits.length
    ? await mailSummaries(client, hits.join(","), true)
    : [];
  return {
    epoch,
    total: ids.length,
    newest: ids.length ? String(ids.at(-1)) : undefined,
    cursor: hits.length ? String(hits[0]) : undefined,
    hasMore: ids.some((id) => id < hits[0]),
    rows: msgs
      .filter((m) => !q.file || attachment(m.bodyStructure))
      .sort((a, b) => b.uid - a.uid)
      .map(folderRow),
  };
}
async function erase(client, ids) {
  if (!client.capabilities.has("UIDPLUS")) throw Error("scope");
  if (!(await client.messageDelete(ids.join(","), { uid: true })))
    throw Error("uncertain");
}
const validName = (name, delimiter) =>
  typeof name === "string" &&
  !!name.trim() &&
  name.length <= 100 &&
  !/[\x00-\x1f\x7f%*\\"\u202a-\u202e\u2066-\u2069]/.test(name) &&
  !(delimiter && name.includes(delimiter)) &&
  !inbox(name.trim());

export function folderService(socket, cache, history, copy, store, accounts) {
  const removals = new Map();
  const views = new Map(),
    undo = new Map(),
    folders = new Map(),
    tempStyles = new Map();
  const persisted = (a) => !!store && (a?.remember || !store.persistent);
  function loadStyles(id, a = accounts?.get(id)) {
    const raw = persisted(a)
      ? store.feature("folder-styles", id)
      : tempStyles.get(id);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  }
  function saveStyles(id, a, map) {
    if (persisted(a)) {
      if (Object.keys(map).length) store.writeFeature("folder-styles", id, map);
      else store.dropFeature("folder-styles", id);
    } else if (Object.keys(map).length) tempStyles.set(id, map);
    else tempStyles.delete(id);
  }
  function clearStyle(id, a, folder) {
    const existing = loadStyles(id, a);
    if (!Object.hasOwn(existing, folder)) return;
    const next = {};
    for (const [k, v] of Object.entries(existing))
      if (k !== folder) next[k] = v;
    saveStyles(id, a, next);
  }
  function keep(id) {
    const saved = tempStyles.get(id);
    if (!saved) return;
    tempStyles.delete(id);
    if (store && Object.keys(saved).length)
      store.writeFeature("folder-styles", id, saved);
  }
  function drop(id) {
    removals.delete(id);
    views.delete(id);
    undo.delete(id);
    folders.delete(id);
    tempStyles.delete(id);
  }
  // Keep a few pages so an action queued just before navigating still works.
  function adopt(id, folder, filters, data) {
    const view = { ...data, folder, filters, view: randomUUID() };
    views.set(id, [view, ...(views.get(id) ?? [])].slice(0, 8));
    return view;
  }
  /** What is already on this device. Never waits for the server. */
  async function near(b) {
    const { id, kind } = b,
      folder = b.folder ?? "INBOX";
    if (kind === "folders") {
      const saved = copy.folders(id);
      if (!saved) return { missing: true };
      return {
        ...saved,
        folders: decorateFolders(saved.folders, loadStyles(id)),
      };
    }
    check(kind === "view" || kind === "matches");
    const filters = b.filters ?? {};
    validateFilters(filters);
    if (kind === "matches")
      return {
        found: !!(await copy.find(id, folder, { filters }))?.rows.length,
      };
    if (b.before) check(/^[1-9]\d{0,9}$/.test(b.before));
    const { complete, ...page } =
      (await copy.find(id, folder, {
        filters,
        before: b.before,
        epoch: b.epoch,
      })) ?? {};
    if (!page.rows || (b.before && !complete)) return { missing: true };
    return { ...adopt(id, folder, filters, page), local: true };
  }
  async function run(a, b) {
    const { id, kind } = b;
    if (a.kind !== "imap") throw Error("scope");
    const call = (op) => socket(a, null, { ...op, folderOp: true });
    async function refresh() {
      const list = await call({ kind: "folders" });
      folders.set(id, list);
      return decorateFolders(list, loadStyles(id, a));
    }
    if (kind === "folders") return { folders: await refresh() };
    if (kind === "style") {
      if (typeof b.folder !== "string" || !b.folder || inbox(b.folder))
        throw Error("invalid");
      const list =
        folders.get(id) ??
        copy?.folders(id)?.folders ??
        (await call({ kind: "folders" }));
      if (!folders.has(id)) folders.set(id, list);
      const target = list.find((f) => f.path === b.folder && !f.closed);
      if (!target || target.role !== "custom") throw Error("invalid");
      const parsed = parseFolderStyle({ icon: b.icon, color: b.color });
      const existing = loadStyles(id, a);
      const next = {};
      for (const [k, v] of Object.entries(existing))
        if (k !== b.folder) next[k] = v;
      if (parsed) {
        if (Object.keys(next).length >= 500) {
          const present = new Set(list.map((f) => f.path));
          for (const k of Object.keys(next))
            if (!present.has(k)) delete next[k];
        }
        if (Object.keys(next).length >= 500) throw Error("quota");
        next[b.folder] = parsed;
      }
      saveStyles(id, a, next);
      return { folders: decorateFolders(list, next) };
    }
    // A restart or a saved search may ask for a folder before it was listed.
    const known = async () => folders.get(id) ?? (await refresh());
    const find = async (path) => {
      const match = (f) => f.path === path && !f.closed;
      return (await known()).find(match) ?? (await refresh()).find(match);
    };
    if (kind === "counts") {
      const paths = (await known())
        .filter((f) => !f.closed && !["all", "sent", "trash"].includes(f.role))
        .slice(0, 60)
        .map((f) => f.path);
      return { counts: await call({ kind, paths }) };
    }
    if (kind === "create") {
      const list = await known();
      const parent = b.parent
        ? list.find((f) => f.path === b.parent)
        : undefined;
      if (b.parent && !parent?.delimiter) throw Error("invalid");
      const delimiter = parent?.delimiter || list[0]?.delimiter;
      if (!validName(b.name, delimiter)) throw Error("invalid");
      const name = b.name.trim();
      if (
        list.some(
          (f) =>
            (f.name ?? f.path).toLowerCase() === name.toLowerCase() &&
            (parent ? f.parent === parent.path : !f.parent || inbox(f.parent)),
        )
      )
        throw Error("duplicate");
      const { path } = await call({
        kind,
        name,
        parent: parent?.path,
        delimiter,
      });
      const updated = await refresh();
      return {
        path:
          path ||
          updated.find(
            (f) => f.name === name && (!parent || f.parent === parent.path),
          )?.path,
        folders: updated,
      };
    }
    const folder = b.folder ?? "INBOX";
    const current = folder === "INBOX" ? undefined : await find(folder);
    check(folder === "INBOX" || current);
    if (kind === "inspect" || kind === "rescue") {
      const list = await refresh();
      check(
        list.some((f) => f.path === folder && f.role === "custom" && !f.closed),
      );
      if (list.some((f) => f.parent === folder)) throw Error("notEmpty");
      const data = await call({ kind: "inspect", folder });
      if (kind === "inspect") {
        const ticket = randomUUID();
        removals.set(id, {
          folder,
          ticket,
          ...data,
          until: Date.now() + 300000,
        });
        return { count: data.ids.length, ticket };
      }
      const intent = removals.get(id);
      if (intent?.ticket === b.ticket) removals.delete(id);
      check(
        intent &&
          intent.ticket === b.ticket &&
          intent.folder === folder &&
          intent.until > Date.now() &&
          intent.epoch === data.epoch &&
          intent.ids.join() === data.ids.join(),
      );
      check(
        b.target !== folder &&
          list.some(
            (f) =>
              f.path === b.target &&
              !f.closed &&
              !["trash", "junk", "all", "flagged"].includes(f.role),
          ),
      );
      for (let i = 0; i < data.ids.length; i += 100) {
        try {
          await call({
            kind: "edit",
            folder,
            epoch: data.epoch,
            ids: data.ids.slice(i, i + 100),
            target: b.target,
          });
        } catch {
          throw Error("uncertain");
        }
      }
      await call({ kind: "remove", folder });
      clearStyle(id, a, folder);
      views.delete(id);
      return { folders: await refresh(), path: b.target };
    }
    if (kind === "rename" || kind === "remove") {
      if (current?.role !== "custom") throw Error("invalid");
      if (kind === "remove") {
        if (folders.get(id).some((f) => f.parent === folder))
          throw Error("notEmpty");
        await call({ kind, folder });
        clearStyle(id, a, folder);
      } else {
        if (!validName(b.name, current.delimiter)) throw Error("invalid");
        const parent = b.parent ?? current.parent;
        if (
          parent &&
          (!current.delimiter ||
            parent === folder ||
            parent.startsWith(folder + current.delimiter) ||
            !folders
              .get(id)
              .some(
                (f) => f.path === parent && f.delimiter === current.delimiter,
              ))
        )
          throw Error("invalid");
        const path = (parent ? parent + current.delimiter : "") + b.name.trim();
        if (folders.get(id).some((f) => f.path === path))
          throw Error("duplicate");
        await call({ kind, folder, path });
        const existing = loadStyles(id, a);
        if (Object.keys(existing).length)
          saveStyles(
            id,
            a,
            renameFolderStyles(existing, folder, path, current.delimiter),
          );
        views.delete(id);
        return { path, folders: await refresh() };
      }
      removals.delete(id);
      views.delete(id);
      return { folders: await refresh() };
    }
    if (kind === "matches") {
      validateFilters(b.filters);
      check(Object.keys(b.filters).length > 0);
      return call({ kind, folder, filters: b.filters });
    }
    if (kind === "view") {
      const filters = b.filters ?? {};
      validateFilters(filters);
      if (b.before)
        check(/^[1-9]\d{0,9}$/.test(b.before) && typeof b.epoch === "string");
      const data = await call({
        kind,
        folder,
        filters,
        before: b.before,
        epoch: b.epoch,
      });
      check(data.rows.length <= 100);
      if (
        !b.before &&
        ["text", "person", "subject", "body"].some((k) => filters[k])
      ) {
        // The copy also finds words written without their accents.
        const near = await copy?.find(id, folder, {
          filters,
          epoch: data.epoch,
        });
        const have = new Set(data.rows.map((m) => m.id));
        const extra = (near?.rows ?? [])
          .filter((m) => !have.has(m.id))
          .slice(0, 100 - data.rows.length);
        if (extra.length) {
          data.rows = [...data.rows, ...extra].sort((x, y) => y.id - x.id);
          data.total += extra.length;
        }
      }
      return adopt(id, folder, filters, data);
    }
    const trim = (test, patch) => {
      const snap = folder === "INBOX" && cache.load(id);
      if (!snap || (b.epoch && snap.epoch !== b.epoch)) return;
      if (patch) snap.rows.filter(test).forEach((m) => Object.assign(m, patch));
      else snap.rows = snap.rows.filter((m) => !test(m));
      cache.commit(id, snap, snap);
    };
    if (kind === "undo") {
      const last = undo.get(id);
      check(last && last.key === b.key && last.until > Date.now());
      undo.delete(id);
      await call({ ...last.op, kind: "edit" });
      return {};
    }
    if (kind === "seen") {
      const r = await call({ kind, folder });
      trim(() => true, { unread: false });
      return r;
    }
    const page = b.view
      ? views.get(id)?.find((v) => v.view === b.view)
      : [cache.load(id), history.get(id)].find(
          (p) =>
            p?.epoch === b.epoch &&
            b.ids?.every((x) => p.rows.some((m) => m.id === x)),
        );
    check(
      page && page.epoch === b.epoch && (page.folder ?? "INBOX") === folder,
    );
    if (kind === "empty") {
      if (!["trash", "junk"].includes(current?.role) || !page.newest)
        throw Error("invalid");
      return call({ kind, folder, epoch: b.epoch, upto: page.newest });
    }
    if (kind === "resume" || kind === "forward") {
      check(
        (kind === "forward" || current?.role === "drafts") &&
          b.part === undefined &&
          page.rows.some((m) => m.id === b.message),
      );
      return call({ kind, folder, message: b.message, epoch: b.epoch });
    }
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
    let target = b.target;
    if (b.role) {
      if (!Object.hasOwn(roleFolder, b.role)) throw Error("invalid");
      const pick = (list) =>
        (
          list.find((f) => f.role === b.role && !f.closed) ??
          // Gmail archives by leaving a message only in All Mail.
          (b.role === "archive" && list.find((f) => f.role === "all"))
        )?.path;
      target = pick(await known()) || pick(await refresh());
      if (!target) {
        const made = await call({ kind: "create", name: roleFolder[b.role] });
        await refresh();
        target = pick(folders.get(id)) ?? made.path;
      }
    } else if (target) check(target === "INBOX" || (await find(target)));
    if (b.action === "delete") {
      // Permanent removal is only offered from Trash and Spam.
      if (!["trash", "junk"].includes(current?.role) || target)
        throw Error("invalid");
    }
    check(
      target
        ? folder !== target
        : ["star", "unstar", "read", "unread", "delete"].includes(b.action),
    );
    const op = await call({
      kind,
      folder,
      ids: b.ids,
      target,
      action: b.action,
      epoch: b.epoch,
    });
    const key = randomUUID();
    if (op && !b.automatic)
      undo.set(id, { op, key, until: Date.now() + 60000 });
    trim(
      (m) => b.ids.includes(m.id),
      target
        ? undefined
        : ["star", "unstar"].includes(b.action)
          ? { flagged: b.action === "star" }
          : { unread: b.action === "unread" },
    );
    return { undo: op && !b.automatic ? key : undefined, target };
  }
  // Internal only. Never accept a target or a list of UIDs from a compose form.
  async function retireDraft(a, { folder, epoch, message }) {
    const target = await socket(a, null, {
      folderOp: true,
      kind: "draftTarget",
      folder,
    });
    check(target && target !== folder);
    await socket(a, null, {
      folderOp: true,
      kind: "edit",
      folder,
      epoch,
      ids: [message],
      target,
      strict: true,
    });
  }
  return { run, near, drop, keep, retireDraft };
}
