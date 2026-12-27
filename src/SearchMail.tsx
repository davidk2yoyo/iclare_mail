// SPDX-License-Identifier: Apache-2.0
import { useState, useEffect } from "react";
import { Bookmark, Trash2, SlidersHorizontal, X } from "lucide-react";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import type { useFolders } from "./MailFolders";
import type { Filters } from "./mail-tools";
type Saved = { key: string; name: string; filters: Filters; folder: string };
export function SearchMail({
  state: s,
  tr,
}: {
  state: ReturnType<typeof useFolders>;
  tr: Tr;
}) {
  const [open, toggle] = useState(false),
    [items, set] = useState<Saved[]>([]),
    [fields, edit] = useState<Filters>(s.page?.filters ?? {}),
    [name, label] = useState(""),
    [saving, save] = useState(false),
    [msg, note] = useState(""),
    [busy, wait] = useState(false);
  const filters = s.page?.filters;
  useEffect(() => {
    edit(filters ?? {});
    note("");
    save(false);
    label("");
  }, [s.folder, filters]);
  const api = (op: string, more: object = {}) =>
    request<Saved[]>("searches", { id: s.id, op, ...more });
  useEffect(() => {
    let live = true;
    void api("list")
      .then((v) => {
        if (live) set(v);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [s.id]);
  const values = Object.fromEntries(
    Object.entries(fields).filter(([, v]) =>
      typeof v === "string" ? v.trim() : v,
    ),
  );
  const invalid = !!(
    fields.since &&
    fields.before &&
    fields.since >= fields.before
  );
  const canSearch =
    !!Object.keys(values).length && !invalid && !busy && !s.busy;
  const active = items.find(
    (i) =>
      i.folder === s.folder &&
      JSON.stringify(i.filters) === JSON.stringify(filters),
  );
  async function change(item?: Saved) {
    wait(true);
    note("");
    try {
      const next = await api(
        item ? "remove" : "save",
        item ? { key: item.key } : { name, filters: values, folder: s.folder },
      );
      set(next);
      label("");
      save(false);
      note(
        item
          ? tr("Removed", "Búsqueda eliminada")
          : tr("Saved for this account", "Guardada en esta cuenta"),
      );
    } catch {
      note(
        tr(
          "Choose a unique name or check the account.",
          "Usa un nombre distinto o revisa la cuenta.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  function clear() {
    edit({});
    note("");
    label("");
    save(false);
    toggle(false);
    void s.visit(s.folder);
  }
  return (
    <>
      <div className="searchHead">
        <button
          className="filterBtn"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <SlidersHorizontal size={15} />
          {active?.name ||
            (typeof filters?.text === "string" && "«" + filters.text + "»") ||
            tr("Search server", "Buscar en servidor")}
          {!active && items.length > 0 && " · " + items.length}
        </button>
        {filters && Object.keys(filters).length > 0 && (
          <button
            aria-label={tr("Clear search", "Quitar búsqueda")}
            onClick={clear}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {open && (
        <form
          className="mailFilters searchPanel"
          onSubmit={(e) => {
            e.preventDefault();
            if (saving) {
              if (name.trim() && canSearch) void change();
            } else if (canSearch) {
              toggle(false);
              void s.visit(s.folder, values);
            }
          }}
        >
          {!!items.length && (
            <div className="savedFinds">
              <strong>{tr("Saved searches", "Búsquedas guardadas")}</strong>
              {items.map((v) => (
                <div key={v.key}>
                  <button
                    type="button"
                    disabled={s.busy}
                    title={v.folder}
                    onClick={() => {
                      toggle(false);
                      edit(v.filters);
                      void s.visit(v.folder, v.filters);
                    }}
                  >
                    <Bookmark size={15} />
                    {v.name}
                  </button>
                  <button
                    type="button"
                    aria-label={tr("Delete ", "Eliminar ") + v.name}
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          tr(
                            "Delete this saved search? ",
                            "¿Eliminar esta búsqueda guardada? ",
                          ) + v.name,
                        )
                      )
                        void change(v);
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {(
            [
              ["text", "Anywhere", "En todo el correo"],
              ["person", "From or to", "De o para"],
              ["subject", "Subject", "Asunto"],
              ["body", "Contains", "Contiene"],
              ["since", "From date", "Desde"],
              ["before", "Before", "Antes de"],
            ] as const
          ).map(([k, en, es], i) => (
            <label key={k}>
              {tr(en, es)}
              <input
                name={k}
                type={i >= 4 ? "date" : "text"}
                maxLength={240}
                value={String(fields[k] ?? "")}
                onChange={(e) => edit({ ...fields, [k]: e.target.value })}
              />
            </label>
          ))}
          {invalid && (
            <small role="alert">
              {tr(
                "End date must be later.",
                "La fecha final debe ser posterior.",
              )}
            </small>
          )}
          <div className="searchChoices">
            {(
              [
                ["file", "Attachment", "Adjunto"],
                ["unread", "Unread", "Sin leer"],
                ["star", "Starred", "Destacado"],
              ] as const
            ).map(([k, en, es]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  name={k}
                  checked={!!fields[k]}
                  onChange={(e) => edit({ ...fields, [k]: e.target.checked })}
                />
                {tr(en, es)}
              </label>
            ))}
          </div>
          {saving && (
            <label>
              {tr("Name", "Nombre")}
              <input
                autoFocus
                required
                maxLength={60}
                value={name}
                onChange={(e) => label(e.target.value)}
              />
            </label>
          )}
          <div className="searchChoices">
            <button
              disabled={!canSearch || (saving && !name.trim())}
              className="primary"
            >
              {saving ? tr("Save", "Guardar") : tr("Search", "Buscar")}
            </button>
            <button
              type="button"
              disabled={!saving && !canSearch}
              onClick={() => save(!saving)}
            >
              {saving
                ? tr("Cancel", "Cancelar")
                : tr("Save search", "Guardar búsqueda")}
            </button>
            <button type="button" onClick={clear}>
              {tr("Clear", "Limpiar")}
            </button>
          </div>
          {msg && <small role="status">{msg}</small>}
        </form>
      )}
    </>
  );
}
