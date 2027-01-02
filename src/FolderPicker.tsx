// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FolderPlus, X, Clock3 } from "lucide-react";
import type { Tr } from "./AiSession";
import { folderTree, roleNames, leafName, type Folder } from "./mail-tools";
import { FolderGlyph } from "./FolderIconPicker";
import { reason } from "./mail-read";
export function Panel({
  children,
  close,
  title,
  cls = "",
  point,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  cls?: string;
  point?: { x: number; y: number };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    if (point) {
      d.style.margin = "0";
      d.style.left =
        Math.max(6, Math.min(innerWidth - d.offsetWidth - 8, point.x)) + "px";
      d.style.top =
        Math.max(6, Math.min(innerHeight - d.offsetHeight - 8, point.y)) + "px";
    }
    return () => d.close();
  }, []);
  return (
    <dialog
      className={"mailPanel " + cls}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // Escape in a window opened from this one closes only that window.
        if (e.target === e.currentTarget) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current!.getBoundingClientRect();
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close();
        }
      }}
      onKeyDown={(e) => {
        if (!["ArrowDown", "ArrowUp"].includes(e.key) || !point) return;
        const bs = Array.from(
          ref.current!.querySelectorAll("button:not(:disabled)"),
        ) as HTMLButtonElement[];
        const i = bs.indexOf(document.activeElement as HTMLButtonElement);
        bs[
          (i + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length
        ]?.focus();
        e.preventDefault();
      }}
    >
      <header>
        <strong>{title}</strong>
        <button aria-label="×" onClick={close}>
          <X size={17} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
const recent = new Map<string, string[]>();
export function FolderPicker({
  id,
  tr,
  folders,
  close,
  pick,
  create,
  root = false,
  title,
  description,
}: {
  id: string;
  tr: Tr;
  folders: Folder[];
  close: () => void;
  pick: (path: string) => void | Promise<void>;
  create?: (name: string) => Promise<string>;
  root?: boolean;
  title?: string;
  description?: string;
}) {
  const [query, set] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const tree = folderTree(folders);
  const q = query.trim(),
    norm = (s: string) =>
      s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const name = (f: Folder) =>
    roleNames[f.role] ? tr(...roleNames[f.role]) : leafName(f);
  const list: Folder[] = [...tree.main, ...tree.own].filter(
    (f) => !f.closed && norm(f.path + " " + name(f)).includes(norm(q)),
  );
  const last = (recent.get(id) ?? []).flatMap((p) =>
    list.filter((f) => f.path === p),
  );
  async function choose(value: string, make = false) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const path = make && create ? await create(value) : value;
      await pick(path);
      if (path)
        recent.set(
          id,
          [path, ...(recent.get(id) ?? []).filter((p) => p !== path)].slice(
            0,
            4,
          ),
        );
      close();
    } catch (e) {
      warn(reason(e, tr));
      wait(false);
    }
  }
  const row = (f: Folder, short = false) => (
    <button
      key={f.path}
      disabled={busy}
      title={f.path}
      style={{
        paddingInlineStart:
          12 + (short || q ? 0 : "depth" in f ? Number(f.depth) * 16 : 0),
      }}
      onClick={() => choose(f.path)}
    >
      {short && !(f.role === "custom" && (f.icon || f.color)) ? (
        <Clock3 size={16} />
      ) : (
        <FolderGlyph folder={f} size={16} />
      )}
      <span>
        {name(f)}
        {(q || short) && f.parent && <small> · {f.parent}</small>}
      </span>
    </button>
  );
  const canMake = create && q && !folders.some((f) => norm(f.path) === norm(q));
  return (
    <Panel
      cls="destination"
      title={title || tr("Move to…", "Mover a…")}
      close={close}
    >
      {description && <small>{description}</small>}
      <input
        autoFocus
        type="search"
        aria-label={tr("Find folder", "Buscar carpeta")}
        placeholder={tr("Find or create a folder", "Buscar o crear carpeta")}
        value={query}
        onChange={(e) => {
          set(e.target.value);
          warn("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q) {
            e.preventDefault();
            const exact = list.find((f) => norm(f.path) === norm(q));
            if (exact) void choose(exact.path);
            else if (canMake) void choose(q, true);
            else if (list.length === 1) void choose(list[0].path);
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      {canMake && (
        <button
          disabled={busy}
          className="newTarget"
          onClick={() => choose(q, true)}
        >
          <FolderPlus size={17} />
          {tr("Create folder", "Crear carpeta")} «{q}»
        </button>
      )}
      <div className="pickerList">
        {root && !q && (
          <button disabled={busy} onClick={() => choose("")}>
            {tr("Top level", "Nivel principal")}
          </button>
        )}
        {!q && last.length > 0 && (
          <>
            <small>{tr("Recent", "Recientes")}</small>
            {last.map((f) => row(f, true))}
          </>
        )}
        {list.length > 0 && <small>{tr("Folders", "Carpetas")}</small>}
        {list.map((f) => row(f))}
        {!list.length && !canMake && (
          <p>{tr("No available destinations", "Sin destinos disponibles")}</p>
        )}
      </div>
    </Panel>
  );
}
