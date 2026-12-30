// SPDX-License-Identifier: Apache-2.0
import { useState, useEffect, type ReactNode } from "react";
import { Bookmark, Trash2, SlidersHorizontal, X } from "lucide-react";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import type { useFolders } from "./MailFolders";
import type { Filters } from "./mail-tools";
function rangeDate(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
type Saved = { key: string; name: string; filters: Filters; folder: string };
export function SearchMail({
  state: s,
  field,
  tr,
}: {
  field: ReactNode;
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
  const filters = s.page?.filters ?? s.multi?.filters;
  const [elsewhere, results] = useState<
    { id: string; path: string; label: string }[]
  >([]);
  const [looking, lookup] = useState(false),
    [partial, skipped] = useState(false);
  const targets = s.accounts.filter(
    (a) => a.kind === "imap" && (!s.id || s.id === a.id),
  );
  const scope = JSON.stringify(
    targets.map((a) => [a.id, s.trees[a.id]?.folders]),
  );
  // Each account searches one folder at a time. No extra envelopes or message bodies.
  useEffect(() => {
    results([]);
    skipped(false);
    lookup(false);
    if (!filters || !Object.keys(filters).length || s.pending) return;
    let live = true;
    lookup(true);
    void Promise.all(
      targets.map(async (a) => {
        const tree = s.trees[a.id];
        if (!tree?.folders) {
          skipped(true);
          return;
        }
        for (const f of tree.folders) {
          if (!live) return;
          if (f.closed || f.path === s.folder) continue;
          try {
            const ask = { kind: "matches", folder: f.path, filters };
            const near = await s
              .send<{ found?: boolean }>(a.id, { ...ask, local: true })
              .catch(() => undefined);
            const match = near?.found
              ? near
              : await s.send<{ found?: boolean }>(a.id, ask);
            if (live && match.found)
              results((v) => [
                ...v,
                {
                  id: a.id,
                  path: f.path,
                  label: f.path + (targets.length > 1 ? " · " + a.address : ""),
                },
              ]);
          } catch {
            if (live) skipped(true);
          }
        }
      }),
    ).then(() => {
      if (live) lookup(false);
    });
    return () => {
      live = false;
    };
  }, [filters, scope, s.folder, !!s.pending]);
  useEffect(() => {
    edit(filters ?? {});
    note("");
    save(false);
    label("");
  }, [s.folder, filters]);
  const api = (op: string, more: object = {}) =>
    request<Saved[]>("searches", { id: s.id, op, ...more });
  useEffect(() => {
    if (!s.id) return;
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
    void s.find();
  }
  return (
    <>
      <div className="searchHead">
        {field}
        <button
          className="filterBtn"
          title={active?.name || tr("Advanced search", "Búsqueda avanzada")}
          aria-label={
            active?.name || tr("Advanced search", "Búsqueda avanzada")
          }
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <SlidersHorizontal size={15} />
          <span>{tr("Filters", "Filtros")}</span>
          {!active && items.length > 0 && <small>{items.length}</small>}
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
      <div className="quickViews">
        {(
          [
            ["", "All", "Todos"],
            ["unread", "Unread", "Sin leer"],
            ["star", "Starred", "Destacados"],
            ["file", "Attachments", "Con adjuntos"],
          ] as const
        ).map(([k, en, es]) => (
          <button
            key={k}
            aria-pressed={
              k ? !!filters?.[k] : !Object.keys(filters ?? {}).length
            }
            onClick={() => {
              toggle(false);
              const next = { ...filters };
              if (!k) return void s.find();
              if (next[k]) delete next[k];
              else next[k] = true;
              void s.find(next);
            }}
          >
            {tr(en, es)}
          </button>
        ))}
      </div>
      {filters && (
        <div className="queryChips">
          {(active || typeof filters.text === "string") && (
            <button onClick={clear}>
              {active?.name || "«" + filters.text + "»"}
              <X size={13} />
            </button>
          )}
          {Object.entries(filters).map(
            ([k, v]) =>
              typeof v === "string" &&
              k !== "text" && (
                <button
                  key={k}
                  onClick={() => {
                    const next = { ...filters };
                    delete next[k as keyof typeof next];
                    void s.find(next);
                  }}
                >
                  {
                    (
                      {
                        subject: tr("Subject", "Asunto"),
                        person: tr("From or to", "De o para"),
                        body: tr("Contains", "Contiene"),
                        since: tr("From", "Desde"),
                        before: tr("Before", "Antes de"),
                      } as Record<string, string>
                    )[k]
                  }{" "}
                  · {v} ×
                </button>
              ),
          )}
        </div>
      )}
      {!open && (looking || partial || elsewhere.length > 0) && (
        <div className="moreMatches">
          {looking && (
            <small role="status">
              {tr("Searching other folders…", "Buscando en otras carpetas…")}
            </small>
          )}
          {partial && (
            <small>
              {tr(
                "Some folders could not be searched.",
                "No se pudo buscar en algunas carpetas.",
              )}
            </small>
          )}
          {elsewhere.length > 0 && (
            <strong>
              {tr(
                "Matches in other folders",
                "Coincidencias en otras carpetas",
              )}
            </strong>
          )}
          {elsewhere.map((x) => (
            <button
              key={JSON.stringify([x.id, x.path])}
              onClick={() => void s.visit(x.path, filters, undefined, x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
      {open && (
        <form
          className="mailFilters searchPanel"
          onSubmit={(e) => {
            e.preventDefault();
            if (saving) {
              if (name.trim() && canSearch) void change();
            } else if (canSearch) {
              toggle(false);
              void s.find(values);
            }
          }}
        >
          <div className="searchDates">
            <strong>{tr("Date", "Fecha")}</strong>
            {[1, 7, 30].map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={
                  fields.since === rangeDate(days - 1) &&
                  fields.before === rangeDate(-1)
                }
                onClick={() =>
                  edit({
                    ...fields,
                    since: rangeDate(days - 1),
                    before: rangeDate(-1),
                  })
                }
              >
                {days === 1 ? tr("Today", "Hoy") : days + tr(" days", " días")}
              </button>
            ))}
          </div>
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
              hidden={!s.id}
              disabled={!s.id || (!saving && !canSearch)}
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
