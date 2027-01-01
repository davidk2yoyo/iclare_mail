// SPDX-License-Identifier: Apache-2.0
import { readers, preferred, memory } from "./desktop-memory";
import { useEffect, useState } from "react";
import {
  FolderInput,
  Plus,
  ArrowUp,
  ArrowDown,
  ListFilter,
  Undo2,
} from "lucide-react";
import { request, type Account, type Status } from "./MailConnections";
import type { Tr } from "./AiSession";
import { Panel, FolderPicker } from "./FolderPicker";
import { folderLabel, type Folder } from "./mail-tools";
import { readMailbox, reason } from "./mail-read";
import { Automations } from "./Automations";
type Spec = {
  name?: string;
  mode: "all" | "any";
  from?: string;
  to?: string;
  subject?: string;
  contains?: string;
  excludes?: string;
  file?: boolean;
  read?: boolean;
  star?: boolean;
  move?: string;
  archive?: boolean;
  trash?: boolean;
  label?: string;
};
type Rule = {
  id: string;
  paused: boolean;
  waiting?: string[];
  input: Spec;
  source?: string;
  created?: number;
  error?: string;
  target?: { path: string };
};
type Log = {
  status: string;
  subject?: string;
  key: string;
  at: number;
  rule: string;
  message: string;
  folder?: string;
  label?: string;
};
type Change = { id: string; at: number; action: string; name: string };
export type FilterRegistry = {
  persistent: boolean;
  rules: Rule[];
  events: Log[];
  changes?: Change[];
};
type State = FilterRegistry;
type Preview = {
  count: number;
  rows: { subject: string; from: string; id: string }[];
  ticket: string;
  target?: string;
};
type Props = {
  locked?: string;
  tr: Tr;
  initial?: string;
  rule?: string;
  automations?: (id: string) => void;
  sender?: string;
  close: () => void;
  privateList: boolean;
};
export function MailFilters(p: Props) {
  const [accounts, set] = useState<Account[] | undefined>(() =>
      readers()?.filter(
        (a) => a.kind === "imap" && (!p.locked || a.id === p.locked),
      ),
    ),
    [id, choose] = useState(
      p.initial || (accounts && preferred(accounts)?.id) || "",
    ),
    [legacy, old] = useState(false),
    [past, count] = useState(0);
  const t = p.tr;
  useEffect(() => {
    let alive = true;
    void request<Status>("status")
      .then(({ accounts }) => {
        if (!alive) return;
        const a = accounts.filter(
          (a) => a.kind === "imap" && (!p.locked || a.id === p.locked),
        );
        set(a);
        choose(
          (current) => a.find((v) => v.id === current)?.id || a[0]?.id || "",
        );
      })
      .catch(() => set((previous) => previous ?? []));
    return () => {
      alive = false;
    };
  }, []);
  // Rules from earlier versions keep working. They are managed here only while
  // some remain, so nobody meets two ways of creating the same thing.
  useEffect(() => {
    count(0);
    if (!id || legacy) return;
    let alive = true,
      timer: ReturnType<typeof setTimeout>;
    const look = (tries: number) =>
      void request<{ rules: unknown[]; events: { status: string }[] }>(
        "automations",
        { id, op: "list" },
      ).then(
        (v) => {
          if (alive)
            count(
              v.rules.length ||
                v.events.filter((e) => e.status === "pending").length,
            );
        },
        () => {
          // The mailbox may be busy with another request.
          if (alive && tries) timer = setTimeout(() => look(tries - 1), 700);
        },
      );
    look(8);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, legacy]);
  return (
    <Panel cls="filterCenter" close={p.close} title={t("Filters", "Filtros")}>
      {accounts?.length === 0 ? (
        <p>
          {t(
            "Add an IMAP account in Settings.",
            "Añade una cuenta IMAP en Ajustes.",
          )}
        </p>
      ) : (
        accounts && (
          <>
            <div className="filterTop">
              <select
                value={id}
                aria-label={t("Account", "Cuenta")}
                onChange={(e) => choose(e.target.value)}
              >
                {accounts.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.address}
                  </option>
                ))}
              </select>
              {p.automations && id && (
                <button className="outline" onClick={() => p.automations?.(id)}>
                  {t("Open automations", "Ver automatizaciones")}
                </button>
              )}
              {!!past && (
                <button onClick={() => old(true)}>
                  {t("Previous rules", "Reglas anteriores")} · {past}
                </button>
              )}
            </div>
            <Editor
              key={id}
              {...p}
              id={id}
              sender={id === p.initial ? p.sender : undefined}
              rule={id === p.initial ? p.rule : undefined}
            />
            {legacy && (
              <Automations
                old
                accounts={accounts}
                initial={id}
                privateList={p.privateList}
                tr={t}
                close={() => old(false)}
                open={() => old(false)}
                subject=""
              />
            )}
          </>
        )
      )}
    </Panel>
  );
}
function Editor({
  id,
  tr: t,
  sender,
  privateList,
  rule: highlighted,
}: Props & { id: string }) {
  const [state, show] = useState<State | undefined>(
      () => memory.settings(id)?.filters,
    ),
    [boxes, set] = useState<Folder[]>([]),
    [edit, change] = useState<Spec | undefined>(
      sender !== undefined ? { mode: "all", from: sender } : undefined,
    ),
    [rule, select] = useState<string>(),
    [preview, see] = useState<Preview>(),
    [apply, include] = useState(true),
    [picker, choose] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [log, history] = useState(false);
  const api = <T,>(op: string, args = {}) =>
    request<T>("filters", { id, op, ...args });
  function start(input?: Spec, key?: string) {
    select(key);
    see(undefined);
    include(!key);
    warn("");
    change(input);
  }
  async function run(op: string, args = {}) {
    wait(true);
    warn("");
    try {
      const next = await api<State>(op, args);
      show(next);
      start();
      if (op === "activate") history(false);
    } catch (e) {
      if (op === "activate" && edit) {
        see(undefined);
        change({ ...edit });
      }
      warn(reason(e, t));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    let live = true;
    void api<State>("registry")
      .then((next) => {
        if (!live) return;
        show(next);
        const target = next.rules.find((r) => r.id === highlighted);
        if (target) start(target.input, target.id);
      })
      .catch((e) => {
        if (live) warn(reason(e, t));
      });
    return () => {
      live = false;
    };
  }, [id]);
  async function chooseFolder() {
    warn("");
    wait(true);
    try {
      const { folders } = await readMailbox<{ folders: Folder[] }>("folder", {
        id,
        kind: "folders",
      });
      set(folders);
      choose(true);
    } catch (e) {
      warn(reason(e, t));
    } finally {
      wait(false);
    }
  }
  const hasConditions = !!(
    edit &&
    (edit.from?.trim() ||
      edit.to?.trim() ||
      edit.subject?.trim() ||
      edit.contains?.trim() ||
      edit.excludes?.trim() ||
      edit.file)
  );
  useEffect(() => {
    if (!edit || !hasConditions) return;
    let alive = true;
    const timer = setTimeout(() => {
      void api<Preview>("preview", { input: edit, rule })
        .then((p) => {
          if (alive) {
            warn("");
            see(p);
          }
        })
        .catch((e) => {
          if (alive)
            warn(
              e instanceof Error && e.message === "scope"
                ? t(
                    "Choose an existing folder in this account.",
                    "Elige una carpeta existente de esta cuenta.",
                  )
                : reason(e, t),
            );
        });
    }, 280);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [edit, rule]);
  function patch(v: Partial<Spec>) {
    warn("");
    see(undefined);
    change({ ...edit!, ...v });
  }
  const labels = {
    from: t("From", "De"),
    to: t("To", "Para"),
    subject: t("Subject", "Asunto"),
    contains: t("Contains", "Contiene"),
    excludes: t("Does not contain", "No contiene"),
  };
  const actions = (v: Spec) =>
    [
      v.read && t("Mark read", "Marcar como leído"),
      v.star && t("Star", "Destacar"),
      v.archive && t("Archive", "Archivar"),
      v.trash && t("Move to trash", "Enviar a papelera"),
      v.move && t("Move to ", "Mover a ") + folderLabel(v.move),
      v.label?.trim() && t("Label ", "Etiqueta ") + v.label,
    ]
      .filter(Boolean)
      .join(" · ");
  const summary = (v: Spec) =>
    v.name ||
    Object.entries(labels)
      .map(([k, label]) =>
        v[k as keyof typeof labels]
          ? label + " · " + v[k as keyof typeof labels]
          : "",
      )
      .filter(Boolean)
      .join(v.mode === "all" ? t(" and ", " y ") : t(" or ", " o ")) ||
    t("With attachment", "Con adjunto");
  return (
    <>
      {state && !state.persistent && (
        <p className="sessionHint">
          {t(
            "This account is temporary. Its filters last only for this session.",
            "Esta cuenta es temporal. Sus filtros solo durarán esta sesión.",
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy} className="filterField">
        {edit ? (
          <>
            <div className="filterColumns">
              <div>
                <div className="filterTop">
                  <strong>
                    {rule
                      ? t("Edit filter", "Editar filtro")
                      : t("Create filter", "Crear filtro")}
                  </strong>
                  <select
                    aria-label={t("Match", "Cumplir")}
                    value={edit.mode}
                    onChange={(e) =>
                      patch({ mode: e.target.value as Spec["mode"] })
                    }
                  >
                    <option value="all">
                      {t("All conditions", "Todas las condiciones")}
                    </option>
                    <option value="any">
                      {t("Any condition", "Cualquier condición")}
                    </option>
                  </select>
                </div>
                {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
                  <label className="filterLine" key={key}>
                    {labels[key]}
                    <input
                      maxLength={160}
                      value={edit[key] || ""}
                      onChange={(e) => patch({ [key]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={!!edit.file}
                    onChange={(e) => patch({ file: e.target.checked })}
                  />
                  {t("Has attachment", "Tiene adjunto")}
                </label>
                <h3>{t("Actions", "Acciones")}</h3>
                <div className="filterTop">
                  <button
                    className="pickFilterFolder"
                    onClick={() => void chooseFolder()}
                  >
                    <FolderInput size={16} />
                    {edit.move
                      ? folderLabel(edit.move)
                      : t("Move to…", "Mover a…")}
                  </button>
                  {edit.move && (
                    <button onClick={() => patch({ move: "" })}>×</button>
                  )}
                </div>
                <div className="filterChecks">
                  {(["read", "star", "archive", "trash"] as const).map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={!!edit[k]}
                        onChange={(e) =>
                          patch({
                            ...(k === "trash" || k === "archive"
                              ? { move: "", trash: false, archive: false }
                              : {}),
                            [k]: e.target.checked,
                          })
                        }
                      />
                      {actions({ mode: "all", [k]: true })}
                    </label>
                  ))}
                </div>
                <label className="filterLine">
                  {t("Label", "Etiqueta")}
                  <input
                    maxLength={100}
                    value={edit.label || ""}
                    onChange={(e) => patch({ label: e.target.value })}
                  />
                </label>
              </div>
              <div className="filterSamples">
                <strong role="status">
                  {preview
                    ? t("Matches ", "Coincide con ") +
                      preview.count +
                      (preview.count === 1
                        ? t(" message", " correo")
                        : t(" messages", " correos"))
                    : hasConditions
                      ? error
                        ? t("Check the filter", "Revisa el filtro")
                        : t("Looking for matches…", "Buscando coincidencias…")
                      : t("Choose a condition", "Elige una condición")}
                </strong>
                {preview && (
                  <>
                    <div className="matchList">
                      {preview.rows.map((r) => (
                        <div key={r.id}>
                          <b>{r.from}</b>
                          <small>
                            {privateList
                              ? t("Hidden subject", "Asunto oculto")
                              : r.subject}
                          </small>
                        </div>
                      ))}
                    </div>
                    {preview.count > 100 && (
                      <small>
                        {t(
                          "Showing the most recent 100",
                          "Se muestran los 100 más recientes",
                        )}
                      </small>
                    )}
                    {!!preview.count && (
                      <label className="applyExisting">
                        <input
                          type="checkbox"
                          checked={apply}
                          onChange={(e) => include(e.target.checked)}
                        />
                        <span>
                          {t(
                            "Also apply to existing messages",
                            "Aplicar también a los correos que ya tengo",
                          )}{" "}
                          <strong>({preview.count})</strong>
                        </span>
                      </label>
                    )}
                  </>
                )}
                <p>{actions(edit)}</p>
                {preview?.target && (
                  <b>
                    {t("Destination", "Destino")} ·{" "}
                    {folderLabel(preview.target)}
                  </b>
                )}
                <small>
                  {t(
                    "Applies automatically to future matches.",
                    "Se aplicará también a los correos futuros que coincidan.",
                  )}
                </small>
              </div>
            </div>
            <div className="filterFoot">
              <button onClick={() => start()}>{t("Cancel", "Cancelar")}</button>
              <button
                className="primary"
                disabled={!preview || !actions(edit)}
                onClick={() =>
                  run("activate", {
                    ticket: preview?.ticket,
                    confirm: true,
                    apply,
                    rule,
                  })
                }
              >
                {t("Activate filter", "Activar filtro")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="filterTop">
              <button
                className="primary"
                onClick={() => start({ mode: "all" })}
              >
                <Plus size={16} />
                {t("New filter", "Nuevo filtro")}
              </button>
              <button onClick={() => history(!log)}>
                <ListFilter size={16} />
                {log
                  ? t("My filters", "Mis filtros")
                  : t("History", "Historial")}
              </button>
            </div>
            {log && !!state?.changes?.length && (
              <details className="filterChanges" open>
                <summary>{t("Rule changes", "Cambios en las reglas")}</summary>
                {state.changes.map((entry) => {
                  const labels: Record<string, string> = {
                    created: t("Created", "Creado"),
                    updated: t("Updated", "Actualizado"),
                    pause: t("Paused", "Pausado"),
                    remove: t("Removed", "Eliminado"),
                    order: t("Reordered", "Reordenado"),
                  };
                  return (
                    <p key={entry.id}>
                      {labels[entry.action]} ·{" "}
                      {entry.name || t("Filter", "Filtro")} ·{" "}
                      {new Date(entry.at).toLocaleString()}
                    </p>
                  );
                })}
              </details>
            )}
            {log
              ? state?.events.map((e) => (
                  <div className="filterItem" key={e.key}>
                    <b>
                      {(!privateList && e.subject) ||
                        t("Message", "Correo") + " " + e.message}
                    </b>
                    <small>
                      {new Date(e.at).toLocaleString()} ·{" "}
                      {(e.folder && folderLabel(e.folder)) ||
                        e.label ||
                        t("Inbox", "Entrada")}
                    </small>
                    {e.status === "done" ? (
                      <button onClick={() => run("undo", { key: e.key })}>
                        <Undo2 size={15} />
                        {t("Undo", "Deshacer")}
                      </button>
                    ) : e.status === "undone" ? (
                      t("Undone", "Deshecho")
                    ) : (
                      t(
                        "Verify on server. No retry.",
                        "Verifica en el servidor. No se repetirá.",
                      )
                    )}
                  </div>
                ))
              : state?.rules.map((r, i) => (
                  <div className="filterItem" key={r.id}>
                    <div className="ruleHeading">
                      <b>{summary(r.input)}</b>
                      <span className="ruleStatus" data-paused={r.paused}>
                        {r.paused
                          ? t("Paused", "En pausa")
                          : t("Active", "Activo")}
                      </span>
                    </div>
                    <p>{actions(r.input)}</p>
                    <small>
                      {r.source === "clara"
                        ? t("Created by Clara", "Creado por Clara")
                        : r.source === "agent"
                          ? t(
                              "Created by an automation",
                              "Creado por una automatización",
                            )
                          : r.source === "integration"
                            ? t(
                                "Created by an integration",
                                "Creado por una integración",
                              )
                            : t("Mailbox filter", "Filtro de correo")}
                      {r.created
                        ? " · " + new Date(r.created).toLocaleDateString()
                        : ""}
                    </small>
                    {!!r.waiting?.length && (
                      <p role="status">
                        {t(
                          "Waiting for automations",
                          "En espera de las automatizaciones",
                        )}{" "}
                        · {r.waiting.length}.{" "}
                        {t(
                          "Review Approvals and Activity. The filter checks again at the next sync.",
                          "Revisa Aprobaciones y Actividad. El filtro se volverá a comprobar al sincronizar.",
                        )}
                      </p>
                    )}
                    {r.error && (
                      <p role="alert">
                        {r.error === "destination"
                          ? t(
                              "The folder changed. Select it again.",
                              "La carpeta cambió. Vuelve a elegirla.",
                            )
                          : t(
                              "Check the mailbox before reactivating. No changes will be retried.",
                              "Comprueba el buzón antes de reactivar. No se repetirán cambios.",
                            )}
                      </p>
                    )}
                    <div className="ruleActions">
                      <button onClick={() => start(r.input, r.id)}>
                        {t("Edit", "Editar")}
                      </button>
                      <button onClick={() => start({ ...r.input })}>
                        {t("Duplicate", "Duplicar")}
                      </button>
                      <button
                        onClick={() =>
                          r.paused
                            ? start(r.input, r.id)
                            : run("pause", { rule: r.id })
                        }
                      >
                        {r.paused
                          ? t("Review and resume", "Revisar y reanudar")
                          : t("Pause", "Pausar")}
                      </button>
                      {([-1, 1] as const).map((step) => (
                        <button
                          key={step}
                          aria-label={
                            step < 0
                              ? t("Move up", "Subir")
                              : t("Move down", "Bajar")
                          }
                          disabled={!state.rules[i + step]}
                          onClick={() => run("order", { rule: r.id, step })}
                        >
                          {step < 0 ? (
                            <ArrowUp size={15} />
                          ) : (
                            <ArrowDown size={15} />
                          )}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              t(
                                "Delete this filter?",
                                "¿Eliminar este filtro?",
                              ),
                            )
                          )
                            void run("remove", { rule: r.id });
                        }}
                      >
                        {t("Delete", "Eliminar")}
                      </button>
                    </div>
                  </div>
                ))}
            {state && !(log ? state.events : state.rules).length && (
              <p>
                {log
                  ? t(
                      "No processed messages yet",
                      "Todavía no hay correos procesados",
                    )
                  : t(
                      "No filters for this account. Filters created with Clara appear here.",
                      "Esta cuenta no tiene filtros. Los filtros creados con Clara aparecen aquí.",
                    )}
              </p>
            )}
          </>
        )}
      </fieldset>
      {picker && (
        <FolderPicker
          id={id}
          close={() => choose(false)}
          tr={t}
          folders={boxes.filter(
            (f) =>
              ![
                "inbox",
                "flagged",
                "sent",
                "drafts",
                "all",
                "junk",
                "trash",
              ].includes(f.role),
          )}
          create={async (name) => {
            const r = await request<{ folders: Folder[]; path: string }>(
              "folder",
              { id, kind: "create", name },
            );
            set(r.folders);
            return r.path;
          }}
          pick={(move) => patch({ move, trash: false, archive: false })}
        />
      )}
    </>
  );
}
