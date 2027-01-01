// SPDX-License-Identifier: Apache-2.0
// The mailbox as plain functions. Every change is written down before it is
// made and can be undone. Nothing here sends mail or erases it.
import { randomUUID, randomBytes } from "node:crypto";
import { documentText } from "./pdf.mjs";
import { validateFilters } from "./searches.mjs";
import { mailbox } from "./delivery.mjs";
import { toolList, wrong } from "./tool-list.mjs";
/** A problem the assistant can read and correct. */
export class ToolError extends Error {}
const need = (ok, message) => {
  if (!ok) throw new ToolError(message);
};
const roles = {
  inbox: ["inbox", "entrada", "bandeja de entrada", "recibidos"],
  archive: ["archive", "archivo", "archivar"],
  trash: ["trash", "papelera", "bin"],
  junk: ["spam", "junk", "correo no deseado"],
};
const names = { archive: "Archive", trash: "Trash", junk: "Junk" };
const same = (a, b) =>
  a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
const short = (id) => id.slice(0, 12);
export const encodeId = (id, epoch, uid, folder) =>
  [short(id), epoch, encodeURIComponent(uid), folder].join(":");
export function decodeId(value) {
  const m = /^([a-f0-9]{12}):([^:]{1,40}):([^:]{1,600}):(.{1,512})$/.exec(
    String(value),
  );
  need(m, "Unknown message id. Use the ids returned by search_mail.");
  return {
    short: m[1],
    epoch: m[2],
    uid: decodeURIComponent(m[3]),
    folder: m[4],
  };
}
const iso = (n) => (n ? new Date(n).toISOString() : null);
export function mailTools({
  store,
  accounts,
  cache,
  socket,
  turn,
  release,
  folders,
  filters,
  content,
  outgoing,
  saved,
}) {
  const inboxes = (ctx) =>
    [...accounts].filter(
      ([id, a]) =>
        a.kind !== "smtp" && (!ctx.accounts || ctx.accounts.includes(id)),
    );
  const smtp = (a) =>
    [...accounts].find(([, s]) => s.kind === "smtp" && s.address === a.address);
  const addresses = (ctx) =>
    [...new Set(inboxes(ctx).map(([, a]) => a.address))].join(", ");
  function locate(ctx, address, imap = true) {
    const all = inboxes(ctx);
    need(all.length, "No mail account is connected or shared.");
    const fits = address
      ? all.filter(
          ([id, a]) => same(a.address, address.trim()) || id === address,
        )
      : all;
    const usable = imap ? fits.filter(([, a]) => a.kind === "imap") : fits;
    need(fits.length, "Unknown account. Accounts: " + addresses(ctx));
    need(usable.length, "This account can only be read, not organized.");
    need(
      usable.length === 1 || (address && usable[0]),
      "Say which account. Accounts: " + addresses(ctx),
    );
    return usable[0];
  }
  function owner(ctx, value) {
    const ref = decodeId(value);
    const found = inboxes(ctx).find(([id]) => short(id) === ref.short);
    need(found, "That message belongs to an account that is not available.");
    return { ...ref, id: found[0], a: found[1] };
  }
  async function locked(id, job) {
    const a = await turn(id);
    try {
      return await job(a);
    } finally {
      release(id);
    }
  }
  const work = (a, op) => socket(a, null, { ...op, folderOp: true });
  const tree = async (a) =>
    (await work(a, { kind: "folders" })).filter((f) => !f.closed);
  const listed = (all) =>
    all
      .filter((f) => !["all", "flagged"].includes(f.role))
      .map((f) => f.path)
      .slice(0, 60)
      .join(", ");
  /** By path, then by name, then by its usual purpose. */
  function pick(all, wanted) {
    const w = wanted.trim();
    if (same(w, "inbox")) return all.find((f) => f.role === "inbox");
    const exact =
      all.find((f) => f.path === w) ?? all.find((f) => same(f.path, w));
    if (exact) return exact;
    const named = all.filter((f) => same(f.name, w));
    need(
      named.length < 2,
      "Several folders have that name. Use the full path: " +
        named.map((f) => f.path).join(", "),
    );
    if (named[0]) return named[0];
    const role = Object.keys(roles).find((r) =>
      roles[r].some((x) => same(x, w)),
    );
    return (
      role &&
      (all.find((f) => f.role === role) ??
        (role === "archive" ? all.find((f) => f.role === "all") : undefined))
    );
  }
  async function destination(id, a, wanted, create) {
    const all = await tree(a);
    const found = pick(all, wanted);
    if (found) return { path: found.path, role: found.role, created: false };
    const role = Object.keys(names).find((r) =>
      roles[r].some((x) => same(x, wanted.trim())),
    );
    need(
      create || role,
      "The folder '" +
        wanted +
        "' does not exist. Folders: " +
        listed(all) +
        ". Use create to make it.",
    );
    const { path } = await folders
      .run(a, {
        id,
        kind: "create",
        name: role ? names[role] : wanted.trim(),
      })
      .catch((e) => {
        throw e.message === "invalid"
          ? new ToolError("'" + wanted + "' is not a valid folder name.")
          : e;
      });
    return { path, role: role ?? "custom", created: true };
  }
  // ---- Log of changes
  const memory = new Map();
  const durable = (id) => !!(store.persistent && accounts.get(id)?.remember);
  const log = (id) =>
    (durable(id) ? store.feature("actions", id) : memory.get(id)) ?? [];
  function write(id, entry) {
    if (!accounts.has(id)) return;
    const next = [entry, ...log(id).filter((e) => e.id !== entry.id)].slice(
      0,
      200,
    );
    if (durable(id)) store.writeFeature("actions", id, next, 30 * 86400000);
    else memory.set(id, next);
  }
  const visible = (id, e) => ({
    action: e.id,
    account: accounts.get(id)?.address,
    at: iso(e.at),
    by: e.by,
    did: e.did,
    count: e.count,
    ...(e.folder ? { folder: e.folder } : {}),
    ...(e.subjects?.length ? { subjects: e.subjects } : {}),
    status: e.status,
    can_undo: e.status === "done" && e.undo.length > 0,
    // One moved message: its identifier in the new folder.
    ...(e.did === "move" && e.undo.length === 1 && e.undo[0].ids.length === 1
      ? {
          new_id: encodeId(
            id,
            e.undo[0].epoch,
            e.undo[0].ids[0],
            e.undo[0].folder,
          ),
        }
      : {}),
  });
  /** Keep the inbox on screen in step with what was just done. */
  function trim(id, epoch, folder, uids, patch) {
    const snap = folder === "INBOX" && cache.load(id);
    if (!snap || snap.epoch !== epoch) return [];
    const set = new Set(uids);
    const hit = snap.rows.filter((m) => set.has(m.id));
    const subjects = hit.map((m) => m.subject.slice(0, 120));
    if (patch) hit.forEach((m) => Object.assign(m, patch));
    else snap.rows = snap.rows.filter((m) => !set.has(m.id));
    cache.commit(id, snap, snap);
    return subjects;
  }
  /** Change messages of one account. The lock is already held. */
  async function change(ctx, id, a, refs, did, target) {
    const entry = {
      id: randomUUID(),
      at: Date.now(),
      by: ctx.by,
      did,
      count: 0,
      folder: target?.path,
      created: target?.created || undefined,
      subjects: [],
      undo: [],
      status: "uncertain",
    };
    const groups = Map.groupBy(refs, (r) =>
      JSON.stringify([r.folder, r.epoch]),
    );
    write(id, entry);
    let failure;
    for (const group of groups.values()) {
      const { folder, epoch } = group[0];
      if (folder === target?.path) continue;
      const all = [...new Set(group.map((r) => r.uid))];
      for (let i = 0; i < all.length && !failure; i += 50) {
        const uids = all.slice(i, i + 50);
        try {
          const receipt = await work(a, {
            kind: "edit",
            folder,
            epoch,
            ids: uids,
            action: target ? undefined : did,
            target: target?.path,
          });
          entry.count += target && receipt ? receipt.ids.length : uids.length;
          if (receipt) entry.undo.push(receipt);
          entry.subjects.push(
            ...trim(
              id,
              epoch,
              folder,
              uids,
              target
                ? undefined
                : did.includes("star")
                  ? { flagged: did === "star" }
                  : { unread: did === "unread" },
            ),
          );
        } catch (e) {
          failure = e;
        }
      }
    }
    entry.subjects = entry.subjects.slice(0, 5);
    // A lost answer after the change stays marked, and is never repeated.
    entry.status =
      failure && !["changed", "scope"].includes(failure.message)
        ? "uncertain"
        : entry.count
          ? "done"
          : "failed";
    write(id, entry);
    if (failure && !entry.count)
      throw failure.message === "changed"
        ? new ToolError("Those messages are no longer there. Search again.")
        : failure;
    return { ...visible(id, entry), ...(failure ? { incomplete: true } : {}) };
  }
  async function byAccount(ctx, values, job) {
    const refs = values.map((v) => owner(ctx, v));
    need(
      refs.every((r) => r.a.kind === "imap"),
      "This account can only be read, not organized.",
    );
    const done = [];
    for (const [id, group] of Map.groupBy(refs, (r) => r.id))
      done.push(await locked(id, (a) => job(id, a, group)));
    return done;
  }
  const summary = (id, a, folder, epoch) => (m) => ({
    id: encodeId(id, epoch, m.id, folder),
    account: a.address,
    folder,
    from: m.from || m.sender || "",
    ...(m.sender && m.sender !== m.from ? { address: m.sender } : {}),
    ...(m.to ? { to: m.to } : {}),
    subject: m.subject,
    date: iso(m.date),
    unread: !!m.unread,
    ...(m.flagged ? { starred: true } : {}),
    ...(m.hasFile ? { has_attachment: true } : {}),
    ...(m.robot ? { automatic: true } : {}),
    ...(m.snippet ? { preview: m.snippet } : {}),
  });
  function query(v) {
    const q = {
      ...(v.text?.trim() ? { text: v.text.trim() } : {}),
      ...(v.from?.trim() ? { person: v.from.trim() } : {}),
      ...(v.subject?.trim() ? { subject: v.subject.trim() } : {}),
      ...(v.body?.trim() ? { body: v.body.trim() } : {}),
      ...(v.since ? { since: v.since } : {}),
      ...(v.before ? { before: v.before } : {}),
      ...(v.unread ? { unread: true } : {}),
      ...(v.starred ? { star: true } : {}),
      ...(v.has_attachment ? { file: true } : {}),
    };
    try {
      return validateFilters(q);
    } catch {
      throw new ToolError(
        "Check the search. Dates are YYYY-MM-DD and since must be earlier than before.",
      );
    }
  }
  /** Accounts without server search are read from the synced window. */
  function local(id, a, v) {
    const snap = cache.load(id);
    if (!snap) return [];
    const has = (s, w) =>
      !w ||
      String(s ?? "")
        .toLowerCase()
        .includes(w.trim().toLowerCase());
    return snap.rows
      .filter(
        (m) =>
          has([m.from, m.sender, m.subject].join(" "), v.text || v.body) &&
          has([m.from, m.sender].join(" "), v.from) &&
          has(m.subject, v.subject) &&
          (!v.unread || m.unread) &&
          (!v.since || m.date >= Date.parse(v.since)) &&
          (!v.before || m.date < Date.parse(v.before)),
      )
      .map(summary(id, a, "INBOX", snap.epoch));
  }
  const rule = (r) => ({
    filter: r.id,
    conditions: Object.fromEntries(
      ["from", "to", "subject", "contains", "excludes", "file"]
        .filter((k) => r.input[k])
        .map((k) => [k === "file" ? "has_attachment" : k, r.input[k]]),
    ),
    match: r.input.mode,
    actions: {
      ...(r.input.move ? { move_to: r.input.move } : {}),
      ...(r.input.archive ? { archive: true } : {}),
      ...(r.input.trash ? { trash: true } : {}),
      ...(r.input.label ? { label: r.input.label } : {}),
      ...(r.input.read ? { mark_read: true } : {}),
      ...(r.input.star ? { star: true } : {}),
    },
    paused: r.paused,
    ...(r.error ? { problem: r.error } : {}),
  });
  function conditions(v) {
    const input = { mode: v.match ?? "all" };
    for (const k of ["from", "to", "subject", "contains", "excludes"])
      if (v[k]?.trim()) input[k] = v[k].trim();
    if (v.has_attachment) input.file = true;
    need(Object.keys(input).length > 1, "Give at least one condition.");
    return input;
  }
  // Only the desktop review path receives a capability. Keep message ids server-side.
  const reviews = new Map();
  const signature = (id, v) =>
    JSON.stringify([
      id,
      conditions(v),
      v.move_to,
      v.create,
      v.label,
      v.mark_read,
      v.star,
      v.archive,
    ]);
  const fingerprint = (batch) => JSON.stringify([batch.epoch, batch.ids]);
  const filterRun = (id, b, inspect) =>
    filters.run({ id, ...b }, inspect, b.source).catch((e) => {
      throw (
        {
          stale: new ToolError("The inbox changed meanwhile. Try again."),
          quota: new ToolError("There are already 100 filters."),
          invalid: new ToolError(
            "Check the conditions and actions of the filter.",
          ),
          scope: new ToolError("That destination cannot be used in a filter."),
        }[e.message] ?? e
      );
    });
  // Automatic senders are not people someone wants to write to.
  const machine =
    /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounces?|notifications?|notificaciones)[@+._-]/i;
  /** People in one account, from what is already on this computer. */
  async function people(id, a, word) {
    const found = new Map();
    const add = (address, name, at, mine, robot) => {
      const key = String(address ?? "")
        .trim()
        .toLowerCase();
      try {
        mailbox(key);
      } catch {
        return;
      }
      if (same(key, a.address) || machine.test(key)) return;
      const p = found.get(key) ?? {
        address: key,
        name: "",
        messages: 0,
        written: 0,
        last: 0,
        robot: true,
      };
      const label = String(name ?? "")
        .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "")
        .trim()
        .slice(0, 120);
      // The newest name wins, unless it only repeats the address.
      if (label && !label.includes("@") && (!p.name || at >= p.last))
        p.name = label;
      if (at) p.messages++;
      if (mine) p.written++;
      if (!robot) p.robot = false;
      p.last = Math.max(p.last, at || 0);
      found.set(key, p);
    };
    const from = (m) =>
      add(
        m.sender || m.from,
        m.sender ? m.from : "",
        m.date || 1,
        false,
        m.robot,
      );
    const to = (m) =>
      (m.rcpt ?? []).forEach((x) => add(x.address, x.name, m.date || 1, true));
    // The newest ones, and everything kept here that mentions the name.
    const kept = async (folder) => [
      ...(saved?.page(id, folder)?.rows ?? []),
      ...((await saved?.find(id, folder, { filters: { person: word } }))
        ?.rows ?? []),
    ];
    const once = (rows) => [...new Map(rows.map((m) => [m.id, m])).values()];
    once([...(await kept("INBOX")), ...(cache.load(id)?.rows ?? [])]).forEach(
      from,
    );
    const sent = saved?.folders(id)?.folders.find((f) => f.role === "sent");
    if (sent) once(await kept(sent.path)).forEach(to);
    const sender = smtp(a);
    for (const c of sender ? outgoing.peek(sender[0]).contacts : [])
      add(c, "", 0, true);
    return [...found.values()];
  }
  const list = (s) =>
    s
      ?.split(/[,;]/)
      .map((x) => x.trim())
      .filter(Boolean) ?? [];
  const run = {
    list_accounts: async (_, ctx) => ({
      accounts: inboxes(ctx).map(([id, a]) => ({
        account: a.address,
        type: a.kind,
        unread_in_recent:
          cache.load(id)?.rows.filter((m) => m.unread).length ?? null,
        can_organize: a.kind === "imap",
        can_draft: !!smtp(a),
      })),
    }),
    async list_folders(v, ctx) {
      const [id, a] = locate(ctx, v.account);
      const { all, counts } = await locked(id, async (a) => {
        const all = await tree(a);
        const paths = all
          .filter((f) => !["all", "sent", "trash", "flagged"].includes(f.role))
          .slice(0, 60)
          .map((f) => f.path);
        return {
          all,
          counts: await work(a, { kind: "counts", paths }).catch(() => ({})),
        };
      });
      return {
        account: a.address,
        folders: all.map((f) => ({
          folder: f.path,
          type: f.role,
          ...(counts[f.path] !== undefined ? { unread: counts[f.path] } : {}),
        })),
      };
    },
    async search_mail(v, ctx) {
      const limit = v.limit ?? 25,
        filter = query(v);
      const everywhere =
        !!v.folder &&
        ["all", "*", "todas"].includes(v.folder.trim().toLowerCase());
      let from;
      if (v.cursor) {
        from = /^([a-f0-9]{12}):([^:]{1,40}):([1-9]\d{0,9})$/.exec(v.cursor);
        need(from && !everywhere, "That cursor is not valid for this search.");
      }
      const chosen = v.account ? [locate(ctx, v.account, false)] : inboxes(ctx);
      need(chosen.length, "No mail account is connected or shared.");
      const wanted = from
        ? chosen.filter(([id]) => short(id) === from[1])
        : chosen;
      const messages = [],
        failed = [];
      let total = 0,
        cursor,
        more = false;
      await Promise.all(
        wanted.map(async ([id, a]) => {
          if (a.kind !== "imap") {
            const rows = local(id, a, v);
            total += rows.length;
            messages.push(...rows);
            return;
          }
          try {
            const all = v.folder ? await locked(id, tree) : [];
            const target =
              v.folder && !everywhere ? pick(all, v.folder) : undefined;
            need(
              !v.folder || everywhere || target || chosen.length > 1,
              "The folder '" +
                v.folder +
                "' does not exist. Folders: " +
                listed(all),
            );
            if (v.folder && !everywhere && !target) return;
            const every = all.find((f) => f.role === "all");
            const paths = !everywhere
              ? [target?.path ?? "INBOX"]
              : every
                ? [every.path]
                : all
                    .filter(
                      (f) => !["trash", "junk", "flagged"].includes(f.role),
                    )
                    .slice(0, 40)
                    .map((f) => f.path);
            for (const folder of paths) {
              // One folder at a time, so opening a message never waits for all.
              const page = await locked(id, (a) =>
                work(a, {
                  kind: "view",
                  folder,
                  filters: filter,
                  size: limit,
                  ...(from ? { epoch: from[2], before: from[3] } : {}),
                }),
              );
              total += page.total;
              messages.push(
                ...page.rows.map(summary(id, a, folder, page.epoch)),
              );
              if (page.hasMore) {
                more = true;
                if (paths.length === 1 && page.cursor)
                  cursor = [short(id), page.epoch, page.cursor].join(":");
              }
            }
          } catch (e) {
            if (e instanceof ToolError || wanted.length === 1) throw e;
            failed.push(a.address);
          }
        }),
      );
      messages.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      const cutShort = messages.length > limit;
      return {
        total,
        messages: messages.slice(0, limit),
        ...(more || cutShort
          ? wanted.length === 1 && cursor && !cutShort
            ? { next_cursor: cursor }
            : {
                more: "Narrow the search or choose one account and folder to see the rest.",
              }
          : {}),
        ...(failed.length ? { not_searched: failed } : {}),
      };
    },
    async read_mail(v, ctx) {
      const max = v.max_chars ?? 8000,
        out = [];
      for (const value of [...new Set(v.ids)]) {
        const r = owner(ctx, value);
        const row =
          r.folder === "INBOX"
            ? cache.load(r.id)?.rows.find((m) => m.id === r.uid)
            : undefined;
        try {
          const b = await locked(r.id, (a) => content(r.id, a, r));
          const text = b.runs
            .map((x) => x.text)
            .join("")
            .trim();
          out.push({
            id: value,
            account: r.a.address,
            folder: r.folder,
            from: b.fromAddress || row?.from || "",
            to: b.to,
            ...(b.cc.length ? { cc: b.cc } : {}),
            ...(row ? { subject: row.subject, date: iso(row.date) } : {}),
            text: text.slice(0, max),
            ...(text.length > max ? { cut: text.length - max } : {}),
            attachments: b.files.map((f) => ({
              attachment: f.id,
              name: f.name,
              size: f.size,
            })),
          });
        } catch (e) {
          if (!["changed", "invalid", "size"].includes(e.message)) throw e;
          out.push({
            id: value,
            error:
              e.message === "size"
                ? "The message is too large."
                : "The message is no longer there.",
          });
        }
      }
      return { messages: out };
    },
    async read_attachment(v, ctx) {
      const r = owner(ctx, v.id);
      const file = await locked(r.id, (a) =>
        content(r.id, a, { ...r, part: v.attachment }),
      );
      try {
        return { name: file.name, text: await documentText(file) };
      } catch {
        throw new ToolError(
          "Only the text of PDF, TXT and CSV files can be read.",
        );
      }
    },
    async list_filters(v, ctx) {
      const [id, a] = locate(ctx, v.account);
      const s = await locked(id, () => filterRun(id, { op: "list" }));
      return { account: a.address, filters: s.rules.map(rule) };
    },
    async preview_filter(v, ctx) {
      const [id, a] = locate(ctx, v.account);
      let batch;
      const p = await locked(id, () =>
        filterRun(
          id,
          { op: "preview", input: conditions(v) },
          (b) => (batch = fingerprint(b)),
        ),
      );
      if (ctx.review) {
        for (const [key, item] of reviews)
          if (item.until <= Date.now()) reviews.delete(key);
        if (reviews.size >= 64) reviews.delete(reviews.keys().next().value);
        reviews.set(p.ticket, {
          signature: signature(id, v),
          batch,
          until: Date.now() + 300000,
        });
      }
      return {
        ...(ctx.review ? { ticket: p.ticket } : {}),
        account: a.address,
        count: p.count,
        examples: p.rows
          .slice(0, 20)
          .map((m) => ({ from: m.from, subject: m.subject })),
      };
    },
    recent_actions: async (v, ctx) => ({
      actions: (v.account ? [locate(ctx, v.account)] : inboxes(ctx))
        .flatMap(([id]) => log(id).map((e) => visible(id, e)))
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 50),
    }),
    async move_mail(v, ctx) {
      const done = await byAccount(ctx, v.ids, async (id, a, refs) => {
        const target = await destination(id, a, v.folder, v.create);
        need(
          !["all", "flagged", "sent", "drafts"].includes(target.role) ||
            same(v.folder, "archive"),
          "Messages cannot be moved to that folder.",
        );
        if (refs.every((r) => r.folder === target.path))
          throw new ToolError(
            "Those messages are already in " + target.path + ".",
          );
        return change(ctx, id, a, refs, "move", target);
      });
      return { moved: done.reduce((n, d) => n + d.count, 0), actions: done };
    },
    async mark_mail(v, ctx) {
      const done = await byAccount(ctx, v.ids, (id, a, refs) =>
        change(ctx, id, a, refs, v.as),
      );
      return { marked: done.reduce((n, d) => n + d.count, 0), actions: done };
    },
    async create_folder(v, ctx) {
      const [id, a] = locate(ctx, v.account);
      return locked(id, async (a) => {
        const parent = v.parent ? pick(await tree(a), v.parent) : undefined;
        need(!v.parent || parent, "The parent folder does not exist.");
        const r = await folders
          .run(a, { id, kind: "create", name: v.name, parent: parent?.path })
          .catch((e) => {
            throw e.message === "duplicate"
              ? new ToolError("That folder already exists.")
              : e.message === "invalid"
                ? new ToolError("That folder name is not valid.")
                : e;
          });
        return { account: a.address, folder: r.path };
      });
    },
    async rename_folder(v, ctx) {
      const [id] = locate(ctx, v.account);
      return locked(id, async (a) => {
        const f = pick(await tree(a), v.folder);
        need(f?.role === "custom", "Only personal folders can be renamed.");
        const r = await folders.run(a, {
          id,
          kind: "rename",
          folder: f.path,
          name: v.name,
        });
        return { folder: r.path, paused_filters: filters.changed(id, f.path) };
      });
    },
    async delete_folder(v, ctx) {
      const [id] = locate(ctx, v.account);
      return locked(id, async (a) => {
        const f = pick(await tree(a), v.folder);
        need(f?.role === "custom", "Only personal folders can be deleted.");
        await folders
          .run(a, { id, kind: "remove", folder: f.path })
          .catch((e) => {
            throw e.message === "notEmpty"
              ? new ToolError(
                  "The folder is not empty. Move its messages first.",
                )
              : e;
          });
        return { deleted: f.path, paused_filters: filters.changed(id, f.path) };
      });
    },
    async create_filter(v, ctx) {
      const [id, a] = locate(ctx, v.account);
      const base = conditions(v);
      need(
        v.move_to || v.label || v.mark_read || v.star || v.archive,
        "Give at least one action: move_to, label, mark_read, star or archive.",
      );
      need(!(v.move_to && v.archive), "Choose move_to or archive, not both.");
      return locked(id, async (a) => {
        const review = ctx.review && reviews.get(v.ticket);
        const check = (batch) => {
          if (ctx.review)
            need(
              review &&
                review.until > Date.now() &&
                review.signature === signature(id, v) &&
                review.batch === fingerprint(batch),
              "The reviewed selection changed or expired. Preview again.",
            );
        };
        if (ctx.review) {
          reviews.delete(v.ticket);
          await filterRun(id, { op: "preview", input: base }, check);
        }
        const target = v.move_to
          ? await destination(id, a, v.move_to, v.create)
          : undefined;
        const p = await filterRun(
          id,
          {
            op: "preview",
            input: {
              ...base,
              ...(target ? { move: target.path } : {}),
              ...(v.label ? { label: v.label } : {}),
              ...(v.mark_read ? { read: true } : {}),
              ...(v.star ? { star: true } : {}),
              ...(v.archive ? { archive: true } : {}),
            },
          },
          check,
        );
        const known = new Set(
          (await filterRun(id, { op: "list" })).rules.map((r) => r.id),
        );
        const s = await filterRun(id, {
          op: "activate",
          source:
            ctx.by === "Clara"
              ? "clara"
              : ctx.by === "Agente"
                ? "agent"
                : "integration",
          ticket: p.ticket,
          confirm: true,
          apply: v.apply_to_existing === true,
        });
        const made = s.rules.find((r) => !known.has(r.id));
        const entry = {
          id: randomUUID(),
          at: Date.now(),
          by: ctx.by,
          did: "filter",
          count: v.apply_to_existing ? p.count : 0,
          folder: target?.path,
          subjects: [],
          undo:
            made && !made.paused && v.apply_to_existing
              ? filters.way(id, made.id, p.count)
              : [],
          ...(made ? { rule: made.id } : {}),
          status: made?.paused ? "uncertain" : "done",
        };
        write(id, entry);
        return {
          account: a.address,
          ...(made ? rule(made) : {}),
          matched_now: p.count,
          applied: v.apply_to_existing === true ? p.count : 0,
          ...(entry.undo.length ? { action: entry.id, can_undo: true } : {}),
        };
      });
    },
    async pause_filter(v, ctx) {
      const [id] = locate(ctx, v.account);
      const s = await locked(id, () => filterRun(id, { op: "list" }));
      need(
        s.rules.some((r) => r.id === v.filter),
        "Unknown filter.",
      );
      await locked(id, () => filterRun(id, { op: "pause", rule: v.filter }));
      return { paused: v.filter };
    },
    async delete_filter(v, ctx) {
      const [id] = locate(ctx, v.account);
      const s = await locked(id, () => filterRun(id, { op: "list" }));
      need(
        s.rules.some((r) => r.id === v.filter),
        "Unknown filter.",
      );
      await locked(id, () => filterRun(id, { op: "remove", rule: v.filter }));
      return { deleted: v.filter };
    },
    async undo_action(v, ctx) {
      const found = inboxes(ctx).find(([id]) =>
        log(id).some((e) => e.id === v.action),
      );
      need(found, "Unknown action. See recent_actions.");
      const [id] = found;
      return locked(id, async (a) => {
        const entry = log(id).find((e) => e.id === v.action);
        need(
          entry.status === "done" && entry.undo.length,
          "This action cannot be undone.",
        );
        write(id, { ...entry, status: "uncertain" });
        let back = 0;
        const left = [...entry.undo];
        try {
          while (left.length) {
            const u = left.at(-1);
            const receipt = await work(a, { ...u, kind: "edit" });
            left.pop();
            back += u.ids.length;
            // A message that returns gets a new number. It is not new mail.
            if (u.target === "INBOX" && receipt)
              filters.restored(id, receipt.epoch, receipt.ids);
          }
        } catch (e) {
          const gone = e.message === "changed";
          write(id, {
            ...entry,
            undo: left,
            status: gone ? "done" : "uncertain",
          });
          throw gone
            ? new ToolError(
                "Some messages have moved since. Undone: " + back + ".",
              )
            : e;
        }
        if (entry.rule) filters.reverted(id, entry.rule, entry.at);
        write(id, { ...entry, undo: [], status: "undone" });
        const before = cache.load(id);
        const next = await socket(a, before, undefined, 100);
        if (accounts.get(id) === a) cache.commit(id, before, next);
        return { undone: back };
      });
    },
    async find_people(v, ctx) {
      const fold = (s) =>
        s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const words = fold(v.name)
        .split(/[\s,<>"]+/)
        .filter(Boolean);
      need(words.length, "Say a name or part of an address.");
      const fits = (name, address) => {
        const all = fold(name + " " + address);
        return words.every((w) => all.includes(w));
      };
      const chosen = v.account ? [locate(ctx, v.account, false)] : inboxes(ctx);
      need(chosen.length, "No mail account is connected or shared.");
      const merged = new Map();
      const put = (p, account) => {
        const old = merged.get(p.address);
        if (!old) merged.set(p.address, { ...p, accounts: [account] });
        else {
          old.messages += p.messages;
          old.written += p.written;
          if (p.name && (!old.name || p.last > old.last)) old.name = p.name;
          old.last = Math.max(old.last, p.last);
          old.accounts.push(account);
        }
      };
      for (const [id, a] of chosen)
        for (const p of await people(id, a, words[0]))
          if (fits(p.name, p.address)) put(p, a.address);
      // Not on this computer: ask the server, in every folder.
      if (!merged.size)
        for (const [id, a] of chosen) {
          if (a.kind !== "imap") continue;
          const r = await run
            .search_mail(
              { account: id, from: v.name, folder: "all", limit: 50 },
              ctx,
            )
            .catch((e) => {
              if (chosen.length === 1) throw e;
              return { messages: [] };
            });
          for (const m of r.messages) {
            const address = String(m.address ?? m.from).toLowerCase();
            if (!fits(m.from, address) || same(address, a.address)) continue;
            try {
              mailbox(address);
            } catch {
              continue;
            }
            put(
              {
                address,
                name: m.from.includes("@") ? "" : m.from,
                messages: 1,
                written: 0,
                last: Date.parse(m.date) || 0,
                robot: !!m.automatic,
              },
              a.address,
            );
          }
        }
      const score = (p) =>
        (p.written ? 1000 : 0) + (p.robot && !p.written ? 0 : 500) + p.messages;
      const found = [...merged.values()].sort(
        (x, y) => score(y) - score(x) || y.last - x.last,
      );
      return {
        people: found.slice(0, v.limit ?? 8).map((p) => ({
          name: p.name,
          address: p.address,
          messages: p.messages,
          you_have_written: p.written > 0,
          last: p.last > 1 ? iso(p.last) : null,
          accounts: [...new Set(p.accounts)],
        })),
        ...(found.length
          ? found.length > 1
            ? { note: "Several people fit. Ask the user which one." }
            : {}
          : { note: "Nobody fits. Ask the user for the address." }),
      };
    },
    async draft_status(v, ctx) {
      for (const [, a] of inboxes(ctx)) {
        const sender = smtp(a);
        const item =
          sender &&
          outgoing.peek(sender[0]).items.find((i) => i.key === v.draft);
        if (!item) continue;
        const status = {
          draft: item.ask
            ? "waiting: the person has not pressed Send yet"
            : item.by
              ? "saved in Drafts"
              : "the person is editing it",
          scheduled: "scheduled: it leaves at the given time",
          sent: "sent",
          copyFailed: "sent",
          verify: "uncertain: the person must check the Sent folder",
        }[item.state];
        return {
          draft: v.draft,
          subject: item.subject,
          status,
          ...(item.state === "scheduled" ? { leaves: iso(item.at) } : {}),
        };
      }
      return { draft: v.draft, status: "discarded or no longer kept" };
    },
    async create_draft(v, ctx) {
      const r = v.reply_to ? owner(ctx, v.reply_to) : undefined;
      const [, a] = r ? [r.id, r.a] : locate(ctx, v.account, false);
      const sender = smtp(a);
      need(
        sender,
        "Sending is not set up for " + a.address + ", so it has no drafts.",
      );
      let form = { cc: "", bcc: "", subject: "" };
      if (r) {
        const b = await locked(r.id, (a) => content(r.id, a, r));
        const row = cache
          .load(r.id)
          ?.rows.find((m) => m.id === r.uid && r.folder === "INBOX");
        const subject = v.subject?.trim() || row?.subject || "";
        need(b.reply || v.to, "That message has no address to answer.");
        form = {
          ...form,
          to: b.reply,
          subject: /^re:/i.test(subject) ? subject : "Re: " + subject,
          mode: "reply",
          inReplyTo: b.messageId,
          refs: row?.refs,
          contact: row?.from || b.reply,
          mismatch: !!b.fromAddress && b.reply !== b.fromAddress,
          quote: (subject + "\n" + b.runs.map((x) => x.text).join("")).slice(
            0,
            4001,
          ),
        };
      } else form.subject = v.subject?.trim() ?? "";
      const to = v.to ? list(v.to) : list(form.to);
      try {
        [...to, ...list(v.cc)].forEach(mailbox);
      } catch {
        throw new ToolError(
          "Check the addresses: name@example.com, separated by commas.",
        );
      }
      need(to.length, "Say who receives it, or give reply_to.");
      const everyone = [...to, ...list(v.cc)].map((x) => x.toLowerCase());
      need(
        everyone.length <= 25 && new Set(everyone).size === everyone.length,
        "Use up to 25 different recipients.",
      );
      if (v.ready) {
        need(form.subject.trim(), "Give a subject.");
        need(v.text.trim(), "Write the text of the message.");
        need(
          !/\{\{[^}]*\}\}|\[(?:PENDIENTE|PENDING|MISSING)/i.test(
            v.text + form.subject,
          ),
          "The text still has gaps to fill. Ask the person for that data first.",
        );
      }
      if (v.draft) {
        const old = outgoing
          .peek(sender[0])
          .items.find((i) => i.key === v.draft);
        need(
          old?.state === "draft" && old.by === ctx.by,
          "That draft was sent, discarded or edited by the person. Do not replace it: ask the person.",
        );
      }
      const composeId = v.draft ?? randomBytes(16).toString("hex");
      outgoing.run(
        {
          id: sender[0],
          op: "save",
          composeId,
          ask: v.ready === true,
          form: {
            ...form,
            composeId,
            id: sender[0],
            account: a.address,
            to: to.join(", "),
            cc: list(v.cc).join(", "),
            subject: form.subject.slice(0, 300),
            text: v.text,
          },
        },
        ctx.by,
      );
      return {
        draft: composeId,
        from: a.address,
        to,
        subject: form.subject,
        status: v.ready
          ? "Shown in iClare Mail with a Send button. It has not been sent: the person decides."
          : "Saved in Drafts of iClare Mail. The person reviews and sends it.",
      };
    },
  };
  const known = {
    expired: "The account is not connected any more.",
    busy: "The account is busy. Try again in a moment.",
    changed: "The mailbox changed. Search again.",
    scope: "The mail server does not allow that.",
    uncertain:
      "The connection was lost. Check recent_actions before repeating.",
    size: "The message is too large.",
  };
  return {
    /** ctx says who asks, which kinds of tool it has and which accounts it sees. */
    async call(name, args = {}, ctx) {
      const def = toolList.find((t) => t.name === name);
      need(def && ctx.levels.includes(def.level), "Unknown tool " + name);
      const problem = wrong(def.inputSchema, args);
      need(!problem, problem);
      try {
        return await run[name](args, ctx);
      } catch (e) {
        if (e instanceof ToolError) throw e;
        throw Object.assign(
          new ToolError(
            known[e.message] ??
              "The mail server could not be reached. Try again.",
          ),
          { code: e.message },
        );
      }
    },
    drop: (id) => memory.delete(id),
  };
}
