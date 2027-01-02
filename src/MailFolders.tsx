import { memory } from "./desktop-memory";
import { MailboxMark } from "./MailboxLogo";
import { FolderPicker, Panel } from "./FolderPicker";
import { FolderGlyph, FolderIconPicker } from "./FolderIconPicker";
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState, useRef } from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Inbox,
  FolderPlus,
  ListFilter,
  Star,
  Trash2,
  ShieldAlert,
  ShieldCheck,
  Send,
  FilePen,
  MailOpen,
  Mail,
  Mails,
  FolderInput,
  MoreHorizontal,
  Clock,
  Command,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { request, type Account, type Header } from "./MailConnections";
import { readMailbox, reason } from "./mail-read";
import {
  type Filters,
  type FolderPage,
  type Folder,
  folderTree,
  leafName,
  roleNames,
} from "./mail-tools";
const icons: Record<string, typeof Inbox> = {
  archive: Archive,
  inbox: Inbox,
  trash: Trash2,
  junk: ShieldAlert,
  sent: Send,
  drafts: FilePen,
  flagged: Star,
  all: Mails,
};
export type Row = Header & {
  a: Account;
  epoch: string;
  snippet?: string;
  hasFile?: boolean;
};
export const rowKey = (m: Row) => JSON.stringify([m.a.id, m.epoch, m.id]);
export type Patch = { gone?: boolean; unread?: boolean; flagged?: boolean };
type Destination = { target?: string; role?: "archive" | "trash" | "junk" };
type Tree = { folders?: Folder[]; failed?: boolean };
type Undo = { id: string; key: string; folder: string };
const label = (f: Folder, tr: Tr) =>
  roleNames[f.role] ? tr(...roleNames[f.role]) : leafName(f);

export function useFolders(
  accounts: Account[],
  current: Account | undefined,
  tr: Tr,
  hooks: {
    reset: () => void;
    note: (s: string) => void;
    reload: () => Promise<void>;
    enter: (id: string) => void;
    applied: (keys: string[], change: Patch) => void;
  },
) {
  const [deletion, reviewDeletion] = useState<{
    page: FolderPage;
    rows?: Row[];
  }>();
  const live = useRef(hooks);
  live.current = hooks;
  const mounted = useRef(true);
  const [moving, move] = useState<Row[]>(),
    [formError, showError] = useState("");
  const drag = useRef<Row[]>([]);
  // True while the server confirms a list that is already on screen.
  const [checking, confirmWith] = useState(false);
  const [trees, plant] = useState<Record<string, Tree>>(() =>
      Object.fromEntries(
        accounts.flatMap(({ id }) => {
          const folders = memory.tree(id);
          return folders ? [[id, { folders }]] : [];
        }),
      ),
    ),
    [counts, count] = useState<Record<string, Record<string, number>>>({}),
    [page, put] = useState<FolderPage>(),
    [multi, merge] = useState<{ filters: Filters; pages: FolderPage[] }>(),
    [pending, expect] = useState<{ id: string; path: string }>(),
    [checked, check] = useState<string[]>([]),
    [overlay, cover] = useState<Record<string, Patch>>({}),
    [toast, tell] = useState<{ text: string; undo: Undo[] }>(),
    [working, work] = useState(0);
  const seq = useRef(0),
    latest = useRef(page),
    queue = useRef(Promise.resolve()),
    timers = useRef(new Map<string, number>());
  latest.current = page;
  const imap = accounts.filter((a) => a.kind === "imap");
  const id = page?.id ?? (current?.kind === "imap" ? current.id : undefined);
  const folder = page?.folder ?? "INBOX";
  const boxes = (id && trees[id]?.folders) || [];
  const role =
    folder === "INBOX"
      ? "inbox"
      : (boxes.find((f) => f.path === folder)?.role ?? "custom");
  const note = (s: string) => live.current.note(s);
  const send = <T,>(account: string, body: object) =>
    readMailbox<T>("folder", { id: account, ...body });

  function recount(account: string, delay = 1200) {
    clearTimeout(timers.current.get(account));
    timers.current.set(
      account,
      window.setTimeout(() => {
        request<{ counts: Record<string, number> }>("folder", {
          id: account,
          kind: "counts",
        })
          .then((r) => {
            if (mounted.current && r.counts)
              count((v) => ({ ...v, [account]: r.counts }));
          })
          .catch(() => {});
      }, delay),
    );
  }
  async function list(account: string, attempt = 0) {
    const before = memory.generation;
    plant((v) => ({ ...v, [account]: { ...v[account], failed: false } }));
    if (!attempt)
      await send<{ folders?: Folder[]; counts?: Record<string, number> }>(
        account,
        { kind: "folders", local: true },
      )
        .then((near) => {
          const folders = near.folders;
          if (!mounted.current || !folders) return;
          if (!memory.tree(account)) memory.saveTree(account, folders, before);
          plant((v) =>
            v[account]?.folders ? v : { ...v, [account]: { folders } },
          );
          count((v) => ({ [account]: near.counts ?? {}, ...v }));
        })
        .catch(() => {});
    if (!mounted.current || !asked.current.has(account)) return;
    if (!navigator.onLine) return;
    try {
      const r = await send<{ folders: Folder[] }>(account, { kind: "folders" });
      if (!mounted.current) return;
      memory.saveTree(account, r.folders, before);
      plant((v) => ({ ...v, [account]: { folders: r.folders } }));
      recount(account, 200);
    } catch {
      if (!mounted.current) return;
      const wait = [2000, 6000, 15000][attempt];
      if (wait)
        window.setTimeout(() => {
          if (mounted.current) void list(account, attempt + 1);
        }, wait);
      else
        plant((v) => ({
          ...v,
          [account]: { ...v[account], failed: !v[account]?.folders },
        }));
    }
  }
  const ids = imap.map((a) => a.id).join();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      seq.current++;
      asked.current.clear();
      timers.current.forEach((t) => clearTimeout(t));
    };
  }, []);
  useEffect(() => {
    merge(undefined);
    const present = ids.split(",").filter(Boolean);
    for (const known of [...asked.current])
      if (!present.includes(known)) {
        asked.current.delete(known);
        plant(({ [known]: _, ...rest }) => rest);
        if (latest.current?.id === known) put(undefined);
      }
    for (const account of present)
      if (!asked.current.has(account)) {
        asked.current.add(account);
        void list(account);
      }
  }, [ids]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => tell(undefined), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  async function visit(
    path: string,
    filters: Filters = {},
    older?: { before?: string; epoch?: string },
    account = id,
  ) {
    if (!account) return;
    const token = ++seq.current;
    live.current.reset();
    merge(undefined);
    live.current.enter(account);
    check([]);
    confirmWith(false);
    if (path === "INBOX" && !Object.keys(filters).length && !older) {
      expect(undefined);
      put(undefined);
      await live.current.reload().catch((e) => {
        if (seq.current === token) note(reason(e, tr));
      });
      return;
    }
    const ask = { kind: "view", folder: path, filters, ...older };
    const before = memory.generation;
    const place = (data: FolderPage) => {
      const next = {
        ...data,
        id: account,
        filters,
        spot: token,
        older: !!older,
      };
      put(next);
      memory.savePage(next, before);
    };
    const recent =
      !older && !Object.keys(filters).length && memory.page(account, path);
    let shown = !!recent;
    if (recent) {
      put({ ...recent, spot: token });
      expect(undefined);
      confirmWith(true);
    } else expect({ id: account, path: filters.star ? "*" : path });
    try {
      // First what is on this device. The server confirms it afterwards.
      const near = await send<FolderPage>(account, {
        ...ask,
        local: true,
      }).catch(() => undefined);
      if (seq.current !== token) return;
      if (near?.local) {
        shown = true;
        place(near);
        expect(undefined);
        if (older) return;
        confirmWith(true);
      }
      if (!navigator.onLine) {
        if (!shown)
          note(
            tr(
              "This folder isn't saved on this device yet.",
              "Esta carpeta aún no está guardada en el equipo.",
            ),
          );
        return;
      }
      const data = await send<FolderPage>(account, ask);
      if (seq.current !== token) return;
      place(data);
      if (older && !data.rows.length)
        note(tr("No earlier messages.", "No hay mensajes anteriores."));
    } catch (e) {
      if (seq.current === token)
        note(
          shown
            ? tr(
                "No connection. Showing the mail saved on this computer.",
                "Sin conexión. Ves el correo guardado en este equipo.",
              )
            : reason(e, tr),
        );
    } finally {
      if (seq.current === token) {
        expect(undefined);
        confirmWith(false);
      }
    }
  }
  /** Repaint the open list from this device, without moving the reader. */
  async function repaint(remote = false) {
    const p = latest.current;
    if (!p || p.older || p.filters.text) return;
    const before = memory.generation;
    const near = await send<FolderPage>(p.id, {
      kind: "view",
      folder: p.folder,
      filters: p.filters,
      ...(remote ? {} : { local: true }),
    }).catch(() => undefined);
    if (
      near &&
      (remote || near.local) &&
      latest.current === p &&
      seq.current === p.spot &&
      before === memory.generation
    ) {
      const next = { ...near, id: p.id, filters: p.filters, spot: p.spot };
      memory.savePage(next, before);
      put(next);
    }
  }
  useEffect(() => {
    function resume() {
      for (const account of asked.current) void list(account);
      void repaint(true);
    }
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, [ids]);
  async function find(filters: Filters = {}, older = false) {
    if (id) return visit(folder, filters);
    const token = ++seq.current;
    live.current.reset();
    check([]);
    put(undefined);
    if (!Object.keys(filters).length) {
      merge(undefined);
      expect(undefined);
      return;
    }
    expect({ id: "", path: "INBOX" });
    let saved: FolderPage[] = [];
    if (!older) {
      const near = (
        await Promise.all(
          imap.map((a) =>
            send<FolderPage>(a.id, { kind: "view", filters, local: true })
              .then((p) => (p.local ? [{ ...p, id: a.id }] : []))
              .catch(() => []),
          ),
        )
      ).flat();
      if (seq.current !== token || !mounted.current) return;
      saved = near;
      if (near.length) {
        merge({ filters, pages: near });
        expect(undefined);
        confirmWith(true);
      }
    }
    const pages = await Promise.allSettled(
      imap.map(async (a) => {
        const prev = older
          ? multi?.pages.find((p) => p.id === a.id)
          : undefined;
        if (older && !prev?.hasMore) return;
        const data = await send<FolderPage>(a.id, {
          kind: "view",
          folder: "INBOX",
          filters,
          before: prev?.cursor,
          epoch: prev?.epoch,
        });
        return { ...data, id: a.id };
      }),
    );
    if (seq.current !== token || !mounted.current) return;
    expect(undefined);
    confirmWith(false);
    merge({
      filters,
      // An account without connection keeps what this device found.
      pages: pages.flatMap((p, i) =>
        p.status === "fulfilled"
          ? (p.value ?? [])
          : saved.filter((x) => x.id === imap[i].id),
      ),
    });
    const failed = imap.filter((_, i) => pages[i].status === "rejected");
    if (failed.length && failed.every((a) => saved.some((x) => x.id === a.id)))
      note(
        tr(
          "No connection. Showing the mail saved on this computer.",
          "Sin conexión. Ves el correo guardado en este equipo.",
        ),
      );
    else if (failed.length)
      note(
        tr("Could not search: ", "No se pudo buscar en: ") +
          failed.map((a) => a.address).join(", "),
      );
    else if (imap.length !== accounts.length)
      note(
        tr(
          "Search covers IMAP inboxes only.",
          "La búsqueda incluye solo las bandejas IMAP.",
        ),
      );
  }
  function patchPage(keys: string[], change: Patch) {
    const patch = (p: FolderPage) => ({
      ...p,
      rows: p.rows
        .filter(
          (m) =>
            !change.gone ||
            !keys.includes(JSON.stringify([p.id, p.epoch, m.id])),
        )
        .map((m) =>
          keys.includes(JSON.stringify([p.id, p.epoch, m.id]))
            ? { ...m, ...change }
            : m,
        ),
    });
    put((p) => p && patch(p));
    merge((v) => v && { ...v, pages: v.pages.map(patch) });
    live.current.applied(keys, change);
  }
  /** Apply at once on screen, then confirm with each account in order. */
  function edit(
    rows: Row[],
    action: string,
    to: Destination = {},
    automatic = false,
  ) {
    rows = rows.filter((r) => r.a.kind === "imap");
    if (!rows.length) return;
    const gone = !!(to.target || to.role || action === "delete");
    const change: Patch = gone
      ? { gone }
      : action.includes("star")
        ? { flagged: action === "star" }
        : { unread: action === "unread" };
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const k = JSON.stringify([r.a.id, r.epoch]);
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const from = latest.current;
    const keys = rows.map(rowKey);
    cover((v) => ({
      ...v,
      ...Object.fromEntries(keys.map((k) => [k, { ...v[k], ...change }])),
    }));
    if (!automatic) check([]);
    const lift = (list: string[]) =>
      cover((v) =>
        Object.fromEntries(
          Object.entries(v).filter(([k]) => !list.includes(k)),
        ),
      );
    work((n) => n + 1);
    queue.current = queue.current.then(async () => {
      const undo: Undo[] = [];
      let done = 0,
        failure: unknown;
      for (const group of groups.values()) {
        const { a, epoch } = group[0];
        const view =
          from?.id === a.id ? from : multi?.pages.find((p) => p.id === a.id);
        const source = view?.folder ?? "INBOX";
        const mine = group.map(rowKey);
        try {
          const r = await send<{ undo?: string }>(a.id, {
            kind: "edit",
            view: view?.view,
            folder: source,
            epoch,
            ids: group.map((m) => m.id),
            action,
            ...to,
            automatic,
          });
          done += group.length;
          if (r.undo) undo.push({ id: a.id, key: r.undo, folder: source });
          patchPage(mine, change);
          if (to.target === "INBOX")
            await readMailbox("sync", { id: a.id }).catch(() => {});
          if (source === "INBOX" || to.target === "INBOX")
            await live.current.reload().catch(() => {});
          if (!gone) lift(mine);
          recount(a.id);
        } catch (e) {
          failure = e;
          lift(mine);
        }
      }
      if (!mounted.current) return;
      work((n) => n - 1);
      if (failure && !automatic) note(reason(failure, tr));
      if (gone && done)
        tell({
          text:
            (action === "delete"
              ? tr("Deleted permanently", "Eliminado definitivamente")
              : to.role === "archive"
                ? tr("Archived", "Archivado")
                : to.role === "trash"
                  ? tr("Moved to trash", "Movido a la papelera")
                  : to.role === "junk"
                    ? tr("Marked as spam", "Marcado como spam")
                    : tr("Moved", "Movido")) + (done > 1 ? " · " + done : ""),
          undo,
        });
    });
  }
  async function reverse() {
    const items = toast?.undo ?? [];
    tell(undefined);
    work((n) => n + 1);
    try {
      for (const u of items) {
        await send(u.id, { kind: "undo", key: u.key });
        if (u.folder === "INBOX") await readMailbox("sync", { id: u.id });
        recount(u.id);
      }
      cover({});
      await live.current.reload();
      const p = latest.current;
      if (p) await visit(p.folder, p.filters, undefined, p.id);
      else if (multi) await find(multi.filters);
      note(tr("Change undone", "Cambio deshecho"));
    } catch (e) {
      note(reason(e, tr));
    } finally {
      work((n) => n - 1);
    }
  }
  /** Create, rename or remove a folder. Resolves to true when it worked. */
  async function create(account: string, name: string) {
    const before = memory.generation;
    const r = await send<{ folders: Folder[]; path: string }>(account, {
      kind: "create",
      name,
    });
    memory.saveTree(account, r.folders, before);
    plant((v) => ({ ...v, [account]: { folders: r.folders } }));
    if (!r.path) throw Error("changed");
    return r.path;
  }
  async function manage(account: string, body: object) {
    showError("");
    const before = memory.generation;
    try {
      const r = await send<{
        folders: Folder[];
        path?: string;
        pausedFilters?: number;
      }>(account, body);
      if (r.pausedFilters)
        tell({
          text: tr(
            "Folder changed. Review paused filters.",
            "La carpeta cambió. Revisa los filtros en pausa.",
          ),
          undo: [],
        });
      memory.saveTree(account, r.folders, before);
      plant((v) => ({ ...v, [account]: { folders: r.folders } }));
      if ((body as { kind?: string }).kind !== "style") recount(account, 100);
      if (r.path) {
        await visit(r.path, {}, undefined, account);
        return true;
      }
      const p = latest.current;
      if (
        p?.id === account &&
        p.folder !== "INBOX" &&
        !r.folders.some((f) => f.path === p.folder)
      )
        await visit("INBOX", {}, undefined, account);
      return true;
    } catch (e) {
      showError(reason(e, tr));
      return false;
    }
  }
  /** Act on every message in the open folder. */
  async function whole(kind: "seen" | "empty") {
    if (!id) return;
    const p = latest.current;
    work((n) => n + 1);
    try {
      await send(id, { kind, folder, view: p?.view, epoch: p?.epoch });
      if (p) await visit(p.folder, p.filters, undefined, id);
      else {
        await readMailbox("sync", { id });
        await live.current.reload();
      }
      recount(id, 200);
      note(
        kind === "seen"
          ? tr("Everything marked as read", "Todo marcado como leído")
          : tr("Folder emptied", "Carpeta vaciada"),
      );
    } catch (e) {
      note(reason(e, tr));
    } finally {
      work((n) => n - 1);
    }
  }
  return {
    on: imap.length > 0,
    id,
    accounts,
    trees,
    counts,
    boxes,
    page,
    multi,
    find,
    pending,
    folder,
    role,
    title:
      folder === "INBOX"
        ? tr(...roleNames[page?.filters.star ? "flagged" : "inbox"])
        : label(
            boxes.find((f) => f.path === folder) ?? {
              path: folder,
              role: "custom",
            },
            tr,
          ),
    list,
    recount,
    visit,
    edit,
    manage,
    create,
    moving,
    move,
    drag,
    formError,
    showError,
    send,
    whole,
    deletion,
    reviewDeletion,
    toast,
    dismiss: () => tell(undefined),
    reverse,
    checked,
    check,
    overlay,
    working: working > 0,
    busy: !!pending,
    checking,
    repaint,
    home: () => {
      seq.current++;
      merge(undefined);
      check([]);
      put(undefined);
      expect(undefined);
      confirmWith(false);
    },
  };
}

export type FolderState = ReturnType<typeof useFolders>;

function NameForm({
  tr,
  initial = "",
  done,
  save,
}: {
  tr: Tr;
  initial?: string;
  done: () => void;
  save: (name: string) => Promise<boolean>;
}) {
  const [name, set] = useState(initial),
    [busy, wait] = useState(false);
  return (
    <form
      className="folderName"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        wait(true);
        if (await save(name.trim())) done();
        else wait(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") done();
      }}
    >
      <input
        autoFocus
        required
        maxLength={100}
        aria-label={tr("Folder name", "Nombre de la carpeta")}
        placeholder={tr("Folder name", "Nombre de la carpeta")}
        value={name}
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" disabled={busy || !name.trim()}>
        {tr("Save", "Guardar")}
      </button>
      <button type="button" onClick={done}>
        {tr("Cancel", "Cancelar")}
      </button>
    </form>
  );
}
export function FolderRail({
  workspace,
  outside,
  filters,
  state: s,
  scope,
  all,
  color,
  top,
  tr,
}: {
  /** Compose lives here while the folders are visible. */
  top?: React.ReactNode;
  workspace?: React.ReactNode;
  outside?: boolean;
  state: FolderState;
  filters: () => void;
  scope: string;
  all: () => void;
  color: (a: Account) => string;
  tr: Tr;
}) {
  const several = s.accounts.length > 1;
  const [collapsed, setCollapsed] = useState<string[]>([]);

  const [shut, fold] = useState<string[]>(() => {
      try {
        return JSON.parse(localStorage.getItem("mail.folded") || "[]");
      } catch {
        return [];
      }
    }),
    [adding, add] = useState<string>(),
    [over, highlight] = useState(""),
    [menu, open] = useState<{ a: Account; f: Folder; x: number; y: number }>(),
    [mode, setMode] = useState(""),
    [remove, inspect] = useState<{ count: number; ticket: string }>();
  useEffect(() => {
    try {
      localStorage.setItem("mail.folded", JSON.stringify(shut));
    } catch {}
  }, [shut]);
  function close() {
    open(undefined);
    setMode("");
    inspect(undefined);
    s.showError("");
  }
  function context(a: Account, f: Folder, e: React.MouseEvent) {
    e.preventDefault();
    close();
    open({ a, f, x: e.clientX, y: e.clientY });
  }
  const choices = menu
    ? (s.trees[menu.a.id]?.folders || []).filter(
        (x) =>
          x.path !== menu.f.path &&
          !x.closed &&
          !["trash", "junk", "all", "flagged"].includes(x.role) &&
          !(
            menu.f.delimiter &&
            x.path.startsWith(menu.f.path + menu.f.delimiter)
          ),
      )
    : [];
  async function saveMenu(body: object) {
    if (!menu) return false;
    return s.manage(menu.a.id, { folder: menu.f.path, ...body });
  }
  const failure = s.formError && <p role="alert">{s.formError}</p>;
  const place = s.pending ?? {
    id: s.page?.id ?? (scope || (several ? "" : s.accounts[0]?.id)),
    path: s.page?.filters.star ? "*" : s.folder,
  };
  function entry(a: Account, f: Folder, depth = 0, own = false) {
    const StandardIcon = icons[f.role];
    const key = a.id + f.path;
    const unread = s.counts[a.id]?.[f.path];
    const mayDrop = () =>
      !f.closed &&
      !["*", "all", "flagged", "sent", "drafts"].includes(f.role) &&
      f.path !== "*" &&
      f.path !== s.folder &&
      s.drag.current.length > 0 &&
      s.drag.current.every((r) => r.a.id === a.id);
    return (
      <div
        className={"folderEntry" + (over === key ? " dropHere" : "")}
        onContextMenu={(e) => {
          if (!f.closed && f.path !== "*") context(a, f, e);
        }}
        onDragOver={(e) => {
          if (mayDrop()) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            highlight(key);
          }
        }}
        onDragLeave={() => highlight("")}
        onDrop={(e) => {
          e.preventDefault();
          highlight("");
          if (mayDrop()) s.edit(s.drag.current, "move", { target: f.path });
          s.drag.current = [];
        }}
        key={key}
        style={{ "--depth": depth } as React.CSSProperties}
      >
        <button
          title={f.path === "*" ? undefined : f.path}
          disabled={f.closed}
          aria-pressed={!outside && place.id === a.id && place.path === f.path}
          onClick={() =>
            void (f.path === "*"
              ? s.visit("INBOX", { star: true }, undefined, a.id)
              : s.visit(f.path, {}, undefined, a.id))
          }
        >
          {StandardIcon ? (
            <StandardIcon size={17} />
          ) : (
            <FolderGlyph folder={f} size={17} />
          )}
          <span>{label(f, tr)}</span>
          {!!unread && (
            <b aria-label={unread + " " + tr("unread", "sin leer")}>
              {unread > 999 ? "999+" : unread}
            </b>
          )}
        </button>
        {own && !f.closed && (
          <button
            className="folderMore"
            aria-label={tr("Edit folder ", "Editar carpeta ") + leafName(f)}
            title={tr("Edit folder", "Editar carpeta")}
            onClick={(e) => context(a, f, e)}
          >
            <MoreHorizontal size={15} />
          </button>
        )}
      </div>
    );
  }
  return (
    <nav className="folderRail" aria-label={tr("Folders", "Carpetas")}>
      {top}
      {several && (
        <button
          aria-pressed={!s.page && !s.pending && !scope}
          onClick={() => all()}
        >
          <Mails size={17} />
          <span>{tr("All inboxes", "Todas las entradas")}</span>
        </button>
      )}
      {s.accounts.map((a) => {
        const tree = s.trees[a.id];
        const { main, own } = folderTree(tree?.folders ?? []);
        const known = [
          { role: "inbox", path: "INBOX" },
          ...(main.some((f) => f.role === "flagged") || a.kind !== "imap"
            ? []
            : [{ role: "flagged", path: "*" }]),
          ...main.filter((f) => f.path !== "INBOX"),
        ];
        const closed = several && shut.includes(a.id);
        const hideOwn = collapsed.includes(a.id);
        const createLabel = tr("New folder", "Nueva carpeta");
        const startFolder = () => {
          setCollapsed((ids) => ids.filter((x) => x !== a.id));
          s.showError("");
          add(a.id);
        };
        return (
          <section className="railAccount" key={a.id}>
            {several && (
              <button
                className="railTitle"
                aria-expanded={!closed}
                title={a.address}
                onClick={() =>
                  fold(
                    closed ? shut.filter((x) => x !== a.id) : [...shut, a.id],
                  )
                }
              >
                {closed ? (
                  <ChevronRight size={14} />
                ) : (
                  <ChevronDown size={14} />
                )}
                <MailboxMark id={a.id} color={color(a)} />
                <span>{a.address}</span>
              </button>
            )}
            {!closed && (
              <>
                {entry(a, known[0])}
                {a.kind === "imap" && tree?.folders && (
                  <div className="myFolders">
                    <div className="ownTitle">
                      <button
                        aria-expanded={!hideOwn}
                        onClick={() =>
                          setCollapsed((ids) =>
                            hideOwn
                              ? ids.filter((x) => x !== a.id)
                              : [...ids, a.id],
                          )
                        }
                      >
                        {hideOwn ? (
                          <ChevronRight size={14} />
                        ) : (
                          <ChevronDown size={14} />
                        )}
                        <span>{tr("My folders", "Mis carpetas")}</span>
                      </button>
                      <button
                        className="railAdd"
                        title={createLabel}
                        aria-label={createLabel}
                        onClick={startFolder}
                      >
                        <FolderPlus size={16} />
                      </button>
                    </div>
                    {adding === a.id && (
                      <NameForm
                        tr={tr}
                        done={() => add(undefined)}
                        save={(name) =>
                          s.manage(a.id, { kind: "create", name })
                        }
                      />
                    )}
                    {adding === a.id && failure}
                    {!hideOwn && (
                      <div className="ownTree">
                        {own.map((f) => entry(a, f, f.depth, true))}
                      </div>
                    )}
                  </div>
                )}
                {known.slice(1).map((f) => entry(a, f))}
                {a.kind === "imap" &&
                  (tree?.failed ? (
                    <button onClick={() => void s.list(a.id)}>
                      <span>
                        {tr(
                          "Can’t load folders. Retry",
                          "No se cargaron las carpetas. Reintentar",
                        )}
                      </span>
                    </button>
                  ) : !tree?.folders ? (
                    <small className="railLabel" role="status">
                      {tr("Loading folders…", "Cargando carpetas…")}
                    </small>
                  ) : null)}
              </>
            )}
          </section>
        );
      })}
      {workspace}
      <button className="railFilters" onClick={filters}>
        <ListFilter size={17} />
        <span>{tr("Mail rules", "Reglas de correo")}</span>
      </button>
      {menu &&
        (mode === "style" && menu.f.role === "custom" ? (
          <FolderIconPicker
            folder={menu.f}
            error={s.formError}
            tr={tr}
            onClose={close}
            onSave={({ icon, color }) =>
              saveMenu({
                kind: "style",
                icon: icon ?? "",
                color: color ?? "",
              })
            }
          />
        ) : mode === "parent" || mode === "rescue" ? (
          <FolderPicker
            id={menu.a.id}
            tr={tr}
            root={mode === "parent"}
            folders={choices}
            close={close}
            title={
              mode === "parent"
                ? tr("Move folder", "Mover carpeta")
                : tr(
                    "Move messages and delete folder",
                    "Mover los correos y eliminar la carpeta",
                  )
            }
            description={
              leafName(menu.f) +
              (remove
                ? " · " + remove.count + " " + tr("messages", "correos")
                : "")
            }
            pick={async (path) => {
              const op =
                mode === "parent"
                  ? { kind: "rename", parent: path, name: leafName(menu.f) }
                  : { kind: "rescue", target: path, ticket: remove?.ticket };
              if (
                mode === "rescue" &&
                !confirm(
                  tr(
                    "Move messages and delete the empty folder? ",
                    "¿Mover los correos y eliminar la carpeta vacía? ",
                  ) +
                    remove?.count +
                    " → " +
                    path,
                )
              )
                throw Error("invalid");
              if (!(await saveMenu(op))) throw Error("uncertain");
            }}
          />
        ) : (
          <Panel
            key={mode}
            point={!mode ? menu : undefined}
            cls="folderOptions"
            title={leafName(menu.f)}
            close={close}
          >
            {mode === "rename" || mode === "child" ? (
              <NameForm
                tr={tr}
                initial={mode === "rename" ? leafName(menu.f) : ""}
                done={close}
                save={(name) =>
                  saveMenu(
                    mode === "rename"
                      ? { kind: "rename", name }
                      : { kind: "create", parent: menu.f.path, name },
                  )
                }
              />
            ) : remove ? (
              <>
                <p>
                  {remove.count} {tr("messages", "correos")}
                </p>
                <button className="primary" onClick={() => setMode("rescue")}>
                  {tr(
                    "Move messages to… and delete",
                    "Mover los correos a… y eliminar",
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    void s.visit(menu.f.path, {}, undefined, menu.a.id);
                    close();
                  }}
                >
                  {tr("Open", "Abrir")}
                </button>
                {!!menu.f.delimiter && (
                  <button onClick={() => setMode("child")}>
                    {tr("New subfolder", "Nueva subcarpeta")}
                  </button>
                )}
                {menu.f.role === "custom" && (
                  <>
                    <button onClick={() => setMode("style")}>
                      {tr("Change icon", "Cambiar icono")}
                    </button>
                    <button onClick={() => setMode("rename")}>
                      {tr("Rename", "Cambiar nombre")}
                    </button>
                    <button onClick={() => setMode("parent")}>
                      {tr("Move folder…", "Mover carpeta…")}
                    </button>
                  </>
                )}
                <button
                  onClick={async () => {
                    try {
                      await s.send(menu.a.id, {
                        kind: "seen",
                        folder: menu.f.path,
                      });
                      s.recount(menu.a.id, 100);
                      await s.visit(menu.f.path, {}, undefined, menu.a.id);
                      close();
                    } catch (e) {
                      s.showError(reason(e, tr));
                    }
                  }}
                >
                  {tr("Mark all read", "Marcar todo como leído")}
                </button>
                {menu.f.role === "custom" && (
                  <button
                    className="danger"
                    onClick={async () => {
                      try {
                        const r = await s.send<{
                          count: number;
                          ticket: string;
                        }>(menu.a.id, { kind: "inspect", folder: menu.f.path });
                        if (r.count) inspect(r);
                        else if (
                          confirm(
                            tr(
                              "Delete empty folder? ",
                              "¿Eliminar la carpeta vacía? ",
                            ) + leafName(menu.f),
                          ) &&
                          (await saveMenu({ kind: "remove" }))
                        )
                          close();
                      } catch (e) {
                        s.showError(reason(e, tr));
                      }
                    }}
                  >
                    {tr("Delete folder", "Eliminar carpeta")}
                  </button>
                )}
              </>
            )}
            {failure}
          </Panel>
        ))}
    </nav>
  );
}
/** Shared by the toolbar and the keyboard so both follow the same rules. */
export function perform(
  s: FolderState,
  rows: Row[],
  what: "archive" | "trash" | "junk" | "inbox" | "read" | "star",
  tr: Tr,
) {
  if (!rows.length) return;
  if (what === "read")
    s.edit(rows, rows.some((r) => r.unread) ? "read" : "unread");
  else if (what === "star")
    s.edit(rows, rows.some((r) => !r.flagged) ? "star" : "unstar");
  else if (what === "inbox") s.edit(rows, "move", { target: "INBOX" });
  else if (what === "trash" && ["trash", "junk"].includes(s.role)) {
    if (s.page) s.reviewDeletion({ page: s.page, rows: [...rows] });
  } else if (what === "archive" && !canArchive(s.role)) return;
  else if (what === "junk" && s.role === "junk") return;
  else s.edit(rows, "move", { role: what });
}
export function DeleteReview({ state: s, tr }: { state: FolderState; tr: Tr }) {
  const review = s.deletion;
  if (!review) return null;
  const { page, rows } = review;
  const total = rows?.length ?? page.total ?? 0;
  const account = s.accounts.find((a) => a.id === page.id);
  const current = s.page;
  // A read receipt can replace the page object without changing the targets.
  // A whole-folder action must still refer to the original server view.
  const matches =
    !!account &&
    !!current &&
    current.id === page.id &&
    current.folder === page.folder &&
    current.epoch === page.epoch &&
    total > 0 &&
    ["trash", "junk"].includes(s.role) &&
    (rows
      ? rows.every(
          (row) =>
            row.a.id === page.id &&
            row.epoch === page.epoch &&
            current.rows.some((m) => m.id === row.id) &&
            page.rows.some((m) => m.id === row.id),
        )
      : current.view === page.view && current.total === page.total);
  const valid =
    matches && !s.working && !s.checking && !s.busy && !current.local;
  const close = () => s.reviewDeletion(undefined);
  const folder = page.folder;
  const title = rows
    ? tr("Delete permanently?", "¿Eliminar definitivamente?")
    : tr("Empty folder?", "¿Vaciar la carpeta?");
  return (
    <Panel title={title} close={close} cls="deleteReview">
      <div className="deleteScope">
        <div>
          <Trash2 size={21} />
        </div>
        <section>
          <strong>
            {total}{" "}
            {total === 1 ? tr("message", "correo") : tr("messages", "correos")}
          </strong>
          <small>
            {rows
              ? tr("Selection in ", "Selección en ")
              : tr("Entire folder · ", "Carpeta completa · ")}
            {folder}
          </small>
          <small>{account?.address}</small>
        </section>
      </div>
      <p>
        {total === 1
          ? tr(
              "This message will be deleted from the mail server. You can’t undo this.",
              "Se eliminará del servidor de correo. Esta acción no se puede deshacer.",
            )
          : tr(
              "These messages will be deleted from the mail server. You can’t undo this.",
              "Se eliminarán del servidor de correo. Esta acción no se puede deshacer.",
            )}
      </p>
      {matches && !valid && (
        <p role="status">
          {tr("Checking messages…", "Verificando los correos…")}
        </p>
      )}
      {!matches && (
        <p role="alert">
          {tr(
            "The folder changed or is syncing. Cancel and review the selection again.",
            "La carpeta cambió o se está actualizando. Cancela y revisa la selección.",
          )}
        </p>
      )}
      <div className="reviewButtons">
        <button className="outline" onClick={close}>
          {tr("Cancel", "Cancelar")}
        </button>
        <button
          className="eraseMail"
          disabled={!valid}
          onClick={() => {
            if (!valid) return;
            close();
            if (rows) s.edit(rows, "delete");
            else void s.whole("empty");
          }}
        >
          <Trash2 size={16} />
          {tr("Delete", "Eliminar")} {total}
        </button>
      </div>
    </Panel>
  );
}
const canArchive = (role: string) => ["inbox", "custom"].includes(role);
export function MailTools({
  state: s,
  rows,
  tr,
  snooze,
}: {
  state: FolderState;
  rows: Row[];
  tr: Tr;
  snooze?: () => void;
}) {
  const unread = rows.some((r) => r.unread),
    plain = rows.some((r) => !r.flagged);
  const owners = [...new Set(rows.map((r) => r.a.id))];
  const forever = ["trash", "junk"].includes(s.role);
  const tools = [
    [
      "star",
      plain ? tr("Star", "Destacar") : tr("Unstar", "Quitar destacado"),
      Star,
      true,
    ],
    [
      "read",
      unread
        ? tr("Mark read", "Marcar leído")
        : tr("Mark unread", "Marcar no leído"),
      unread ? MailOpen : Mail,
      true,
    ],
    ["archive", tr("Archive", "Archivar"), Archive, canArchive(s.role)],
    [
      "inbox",
      s.role === "junk"
        ? tr("Not spam", "No es spam")
        : tr("Move to inbox", "Mover a entrada"),
      s.role === "junk" ? ShieldCheck : Inbox,
      ["junk", "trash", "archive", "all"].includes(s.role),
    ],
    [
      "junk",
      tr("Mark as spam", "Marcar como spam"),
      ShieldAlert,
      ["inbox", "custom", "archive"].includes(s.role),
    ],
    [
      "trash",
      forever
        ? tr("Delete permanently", "Eliminar definitivamente")
        : tr("Move to trash", "Mover a papelera"),
      Trash2,
      true,
    ],
  ] as const;
  return (
    <div className="mailTools">
      {tools.map(
        ([k, text, Icon, shown]) =>
          shown && (
            <button
              title={text}
              aria-label={text}
              key={k}
              onClick={() => perform(s, rows, k, tr)}
            >
              <Icon
                size={16}
                fill={k === "star" && !plain ? "currentColor" : "none"}
              />
              <span className="toolName">{text}</span>
            </button>
          ),
      )}
      {owners.length === 1 && (
        <button
          title={tr("Move to… (V)", "Mover a… (V)")}
          aria-label={tr("Move", "Mover")}
          onClick={() => s.move(rows)}
        >
          <FolderInput size={16} />
          {tr("Move to…", "Mover a…")}
        </button>
      )}
      {snooze && s.role === "inbox" && (
        <button
          title={tr("Snooze", "Posponer")}
          aria-label={tr("Snooze", "Posponer")}
          onClick={snooze}
        >
          <Clock size={16} />
        </button>
      )}
    </div>
  );
}
export function Commands({
  find,
  tr,
  compose,
  letters,
  act,
}: {
  tr: Tr;
  find?: () => void;
  compose: () => void;
  letters?: () => void;
  act: (what: "move" | "archive" | "trash" | "read" | "star" | "reply") => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const actions: [string, string, () => void][] = [
    [tr("Compose", "Redactar"), "C", compose],
    [
      tr("Search", "Buscar"),
      "/",
      find ??
        (() =>
          document.querySelector<HTMLInputElement>(".liveFind input")?.focus()),
    ],
    [tr("Next", "Siguiente"), "J", () => step(1)],
    [tr("Previous", "Anterior"), "K", () => step(-1)],
    [tr("Move", "Mover"), "V", () => act("move")],
    [tr("Reply", "Responder"), "R", () => act("reply")],
    [tr("Archive", "Archivar"), "E", () => act("archive")],
    [tr("Delete", "Eliminar"), "DELETE", () => act("trash")],
    [tr("Read or unread", "Leído o no leído"), "U", () => act("read")],
    [tr("Star", "Destacar"), "S", () => act("star")],
    ...(letters
      ? ([
          [
            tr("Personalised messages", "Mensajes personalizados"),
            "P",
            letters,
          ],
        ] as [string, string, () => void][])
      : []),
  ];
  function step(n: number) {
    const items = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button.liveRow"),
    );
    items[
      Math.max(0, items.findIndex((i) => i.ariaPressed === "true") + n)
    ]?.click();
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        document.querySelector("dialog[open]") ||
        (e.target as Element)?.closest?.(
          "input,textarea,select,[contenteditable],#claraDock",
        )
      )
        return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "k") {
          e.preventDefault();
          dialog.current?.showModal();
        }
        return;
      }
      const action = actions.find((x) => x[1] === e.key.toUpperCase());
      if (action) {
        e.preventDefault();
        action[2]();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <>
      <button
        className="openCommands"
        title={tr("Commands", "Comandos") + " · Ctrl K"}
        aria-label={tr("Commands", "Comandos")}
        onClick={() => dialog.current?.showModal()}
      >
        <Command size={17} />
        <span>
          {tr("Search or run a command", "Buscar o ejecutar un comando")}
        </span>
        <kbd>⌘ K</kbd>
      </button>
      <dialog className="commandList" ref={dialog}>
        <button onClick={() => dialog.current?.close()}>×</button>
        {actions.map(([label, k, act]) => (
          <button
            key={k}
            onClick={() => {
              dialog.current?.close();
              act();
            }}
          >
            {label}
            <kbd>{k === "DELETE" ? tr("Del", "Supr") : k}</kbd>
          </button>
        ))}
      </dialog>
    </>
  );
}

export function MoveMail({ s, tr }: { s: FolderState; tr: Tr }) {
  const rows = s.moving;
  if (!rows?.length) return null;
  const { id, address } = rows[0].a;
  return (
    <FolderPicker
      id={id}
      tr={tr}
      description={
        address +
        " · " +
        rows.length +
        " " +
        tr("selected", rows.length === 1 ? "seleccionado" : "seleccionados")
      }
      close={() => s.move(undefined)}
      folders={(s.trees[id]?.folders ?? []).filter(
        (f) =>
          f.path !== s.folder &&
          !["all", "flagged", "drafts", "sent"].includes(f.role),
      )}
      create={(name) => s.create(id, name)}
      pick={(target) => s.edit(rows, "move", { target })}
    />
  );
}
