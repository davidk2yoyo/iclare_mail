import { useEffect, useState, useRef } from "react";
import {
  Archive,
  Inbox,
  Folder as FolderIcon,
  Star,
  Trash2,
  ShieldAlert,
  Send,
  FilePen,
  MailOpen,
  Mail,
  SlidersHorizontal,
  FolderInput,
  Clock,
  Command,
} from "lucide-react";
import type { Tr } from "./AiSession";
import { request, type Account, type Header } from "./MailConnections";
import {
  type Filters,
  type FolderPage,
  type Folder,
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
};
export function useFolders(
  a: Account | undefined,
  tr: Tr,
  reset: () => void,
  note: (s: string) => void,
  reload: () => Promise<void>,
) {
  const id = a?.id;
  const [boxes, set] = useState<Folder[]>([]),
    [page, put] = useState<FolderPage>(),
    [checked, check] = useState<string[]>([]),
    [undo, remember] = useState<string>(),
    [busy, wait] = useState(false);
  const seq = useRef(0);
  const folder = page?.folder || "INBOX";
  const run = <T,>(body: object) => request<T>("folder", { id, ...body });
  const failure = () =>
    note(
      tr(
        "Could not confirm this change. Refresh before trying again.",
        "No se pudo confirmar el cambio. Actualiza antes de repetirlo.",
      ),
    );
  useEffect(() => {
    set([]);
    put(undefined);
    check([]);
    remember(undefined);
    if (!a) return;
    let current = true;
    run<{ folders: Folder[] }>({ kind: "folders" })
      .then((r) => {
        if (current && Array.isArray(r.folders)) set(r.folders);
      })
      .catch(() => {
        if (current)
          note(
            tr(
              "Can’t load folders. Check the connection.",
              "No se pudieron cargar las carpetas. Comprueba la conexión.",
            ),
          );
      });
    return () => {
      current = false;
      seq.current++;
    };
  }, [id]);
  async function visit(path: string, filters: Filters = {}, older = false) {
    if (!id) return;
    const token = ++seq.current;
    wait(true);
    reset();
    check([]);
    try {
      if (path === "INBOX" && !Object.keys(filters).length && !older) {
        put(undefined);
        await reload();
        return;
      }
      const data = await run<FolderPage>({
        kind: "view",
        folder: path,
        filters,
        ...(older
          ? {
              before: page?.cursor ?? page?.rows.at(-1)?.id,
              epoch: page?.epoch,
            }
          : {}),
      });
      if (seq.current === token) put({ ...data, id });
    } catch {
      if (seq.current === token)
        note(
          tr(
            "Can’t open this folder or search. Check your connection.",
            "No se pudo abrir la carpeta o buscar. Revisa la conexión.",
          ),
        );
    } finally {
      if (seq.current === token) wait(false);
    }
  }
  async function edit(
    ids: string[],
    epoch: string,
    action: string,
    target?: string,
    automatic = false,
  ) {
    if (!id || !ids.length || busy) return;
    wait(true);
    try {
      const r = await run<{ undo?: string }>({
        kind: "edit",
        view: page?.view,
        folder,
        epoch,
        ids,
        action,
        target,
        automatic,
      });
      if (!automatic) {
        remember(r.undo);
        check([]);
      }
      if (page)
        put({
          ...page,
          rows: page.rows
            .filter((m) => !target || !ids.includes(m.id))
            .map((m) =>
              !ids.includes(m.id)
                ? m
                : {
                    ...m,
                    ...(action.includes("star")
                      ? { flagged: action === "star" }
                      : { unread: action === "unread" }),
                  },
            ),
        });
      else await reload();
      if (!automatic)
        note(
          tr("Updated messages", "Mensajes actualizados") + " · " + ids.length,
        );
    } catch {
      if (!automatic) failure();
    } finally {
      wait(false);
    }
  }
  async function reverse() {
    wait(true);
    remember(undefined);
    try {
      await run({ kind: "undo", key: undo });
      await reload();
      if (page) await visit(folder, page.filters);
      note(tr("Change undone", "Cambio deshecho"));
    } catch {
      failure();
    } finally {
      wait(false);
    }
  }
  return {
    id,
    boxes,
    page,
    folder,
    visit,
    edit,
    undo,
    reverse,
    checked,
    check,
    busy,
    home: () => {
      seq.current++;
      check([]);
      put(undefined);
      wait(false);
    },
  };
}
type State = ReturnType<typeof useFolders>;
export function FolderRail({ state: s, tr }: { state: State; tr: Tr }) {
  const list = [
    { role: "inbox", path: "INBOX" },
    { role: "flagged", path: "*" },
    ...s.boxes.filter((f) => f.path !== "INBOX" && f.role !== "flagged"),
  ];
  return (
    <nav className="folderRail" aria-label={tr("Folders", "Carpetas")}>
      {list.map((f) => {
        const Icon = icons[f.role] ?? FolderIcon;
        const label = roleNames[f.role] ? tr(...roleNames[f.role]) : f.path;
        return (
          <button
            key={f.path}
            title={f.path}
            aria-pressed={
              s.page?.filters.star ? f.path === "*" : s.folder === f.path
            }
            onClick={() =>
              void (f.path === "*"
                ? s.visit("INBOX", { star: true })
                : s.visit(f.path))
            }
          >
            <Icon size={17} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
export function FilterForm({ state: s, tr }: { state: State; tr: Tr }) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button
        className="filterBtn"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <SlidersHorizontal size={15} />
        {tr("Search server", "Buscar en servidor")}
      </button>
      {open && (
        <form
          className="mailFilters"
          onSubmit={(e) => {
            e.preventDefault();
            const q = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Filters;
            if (q.file) q.file = true;
            void s.visit(s.folder, q);
          }}
        >
          {(
            [
              ["person", "From or to", "De o para"],
              ["subject", "Subject", "Asunto"],
              ["body", "Contains", "Contiene"],
              ["since", "From date", "Desde"],
              ["before", "Before", "Antes"],
            ] as const
          ).map(([k, en, es], i) => (
            <label key={k}>
              {tr(en, es)}
              <input name={k} maxLength={240} type={i >= 3 ? "date" : "text"} />
            </label>
          ))}
          <label>
            <input type="checkbox" name="file" />
            {tr("Has attachment", "Con adjunto")}
          </label>
          <button className="primary" disabled={s.busy}>
            {tr("Search", "Buscar")}
          </button>
          <button
            type="button"
            onClick={() => {
              toggle(false);
              void s.visit("INBOX");
            }}
          >
            {tr("Clear", "Limpiar")}
          </button>
        </form>
      )}
    </>
  );
}
export function MailTools({
  state: s,
  row,
  tr,
  snooze,
}: {
  state: State;
  row: Header & { epoch: string };
  tr: Tr;
  snooze: () => void;
}) {
  const ids = s.checked.length ? s.checked : [row.id];
  function apply(action: string, target?: string) {
    void s.edit(ids, row.epoch, action, target);
  }
  return (
    <div className="mailTools">
      {s.checked.length > 0 && (
        <button onClick={() => s.check([])}>{s.checked.length} ×</button>
      )}
      {(
        [
          [
            "star",
            row.flagged
              ? tr("Unstar", "Quitar destacado")
              : tr("Star", "Destacar"),
            Star,
          ],
          [
            "read",
            row.unread
              ? tr("Mark read", "Marcar leído")
              : tr("Mark unread", "Marcar no leído"),
            row.unread ? MailOpen : Mail,
          ],
          ["archive", tr("Archive", "Archivar"), Archive],
          ["junk", "Spam", ShieldAlert],
          ["trash", tr("Move to trash", "Mover a papelera"), Trash2],
        ] as const
      ).map(([k, label, Icon]) => {
        const target = s.boxes.find((f) => f.role === k)?.path;
        if (!["read", "star"].includes(k) && (!target || target === s.folder))
          return null;
        return (
          <button
            disabled={s.busy}
            title={label}
            aria-label={label}
            key={k}
            onClick={() =>
              apply(
                k === "star" && row.flagged
                  ? "unstar"
                  : k === "read" && !row.unread
                    ? "unread"
                    : k,
                target,
              )
            }
          >
            <Icon
              size={16}
              fill={k === "star" && row.flagged ? "currentColor" : "none"}
            />
          </button>
        );
      })}
      <label title={tr("Move", "Mover")}>
        <FolderInput size={16} />
        <select
          aria-label={tr("Move", "Mover")}
          value=""
          onChange={(e) => apply("move", e.target.value)}
        >
          <option value="" disabled>
            {tr("Move", "Mover")}
          </option>
          {s.boxes
            .filter((f) => f.path !== s.folder)
            .map((f) => (
              <option key={f.path} value={f.path}>
                {roleNames[f.role] ? tr(...roleNames[f.role]) : f.path}
              </option>
            ))}
        </select>
      </label>
      {!s.checked.length && (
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
export function Commands({ tr, compose }: { tr: Tr; compose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const actions: [string, string, () => void][] = [
    [tr("Compose", "Redactar"), "C", compose],
    [
      tr("Search", "Buscar"),
      "/",
      () =>
        document.querySelector<HTMLInputElement>(".liveFind input")?.focus(),
    ],
    [tr("Next", "Siguiente"), "J", () => step(1)],
    [tr("Previous", "Anterior"), "K", () => step(-1)],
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
          "input,textarea,select,[contenteditable]",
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
        title={tr("Commands", "Comandos") + " · Ctrl K"}
        aria-label={tr("Commands", "Comandos")}
        onClick={() => dialog.current?.showModal()}
      >
        <Command size={16} />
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
            <kbd>{k}</kbd>
          </button>
        ))}
      </dialog>
    </>
  );
}
