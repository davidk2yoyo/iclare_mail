import { useRef, useState, useEffect } from "react";
import {
  Workflow,
  X,
  ArrowDown,
  Sparkles,
  Inbox,
  SlidersHorizontal,
  Zap,
  Pause,
  Play,
  Trash2,
  RotateCw,
} from "lucide-react";
import { request, type Account } from "./MailConnections";
import { MailboxAi, useAi, type Tr } from "./AiSession";
import { Dictation } from "./Dictation";
import { names, isProvider } from "./ai-contract";
import "./automations.css";

type Input = { from: string; subject: string; action: string; target: string };
type Rule = Input & { id: string; paused: boolean };
type Entry = {
  id: string;
  rule?: string;
  message?: string;
  epoch?: string;
  subject?: string;
  from?: string;
  status: string;
  at: number;
};
type View = {
  rules: Rule[];
  events: Entry[];
  persistent: boolean;
  at?: number;
  error?: boolean;
};
type Preview = {
  ticket: string;
  input: Input;
  matches: number;
  persistent: boolean;
};
const blank: Input = { from: "", subject: "", action: "follow", target: "" };
type Props = {
  accounts: Account[];
  initial: string;
  subject: string;
  privateList: boolean;
  tr: Tr;
  /** Only manage what already exists. New ones are filters or Clara's. */
  old?: boolean;
  close: () => void;
  open: (account: string, message: string, epoch: string) => void;
};
export function Automations(props: Props) {
  const { accounts, initial, tr: t, close } = props;
  const [id, choose] = useState(initial || accounts[0].id);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const account = accounts.find((a) => a.id === id);
  return (
    <dialog
      ref={dialog}
      className="flowModal"
      aria-labelledby="flowTitle"
      onCancel={close}
    >
      <div>
        <div className="flowFlex">
          <span className="flowMark">
            <Workflow />
          </span>
          <h2 id="flowTitle">
            {props.old
              ? t("Previous rules", "Reglas anteriores")
              : t("Automations", "Automatizaciones")}
          </h2>
          <button
            className="icon"
            aria-label={t("Close", "Cerrar")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <select
          aria-label={t("Mailbox", "Buzón")}
          value={id}
          onChange={(e) => choose(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.address} · {a.kind.toUpperCase()}
            </option>
          ))}
        </select>
        {account && (
          <MailboxAi mailbox={id}>
            <Editor
              old={props.old}
              subject={id === initial ? props.subject : ""}
              privateList={props.privateList}
              key={id}
              account={account}
              t={t}
              open={props.open}
            />
          </MailboxAi>
        )}
      </div>
    </dialog>
  );
}
function Editor({
  account,
  t,
  open,
  subject,
  privateList,
  old,
}: {
  old?: boolean;
  subject: string;
  privateList: boolean;
  account: Account;
  t: Tr;
  open: Props["open"];
}) {
  const { profile, invoke } = useAi();
  const [view, set] = useState<View>(),
    [input, edit] = useState({ ...blank, subject }),
    [plan, preview] = useState<Preview>(),
    [tab, show] = useState(old ? "rules" : "new"),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [prompt, type] = useState("");
  const [confirmation, ask] = useState<{ text: string; accept: () => void }>();
  const writer = profile?.routes?.automation ?? profile?.writer;
  const imap = account.kind === "imap";
  const actions: Record<string, string> = {
    follow: t("Follow up", "Crear seguimiento"),
    label: t("Add label", "Añadir etiqueta"),
    ...(imap
      ? {
          star: t("Star", "Destacar"),
          read: t("Mark as read in IMAP", "Marcar como leído en IMAP"),
          move: t("Move with approval", "Mover con aprobación"),
        }
      : {}),
  };
  const status: Record<string, string> = {
    follow: t("Follow-up", "Seguimiento"),
    label: t("Labeled", "Etiquetado"),
    pending: t("Awaiting approval", "Por aprobar"),
    done: t("Done", "Completado"),
    applied: t("Applied", "Aplicado"),
    uncertain: t(
      "Check server before resuming",
      "Verifica el servidor antes de reanudar",
    ),
    quota: t(
      "Resolve pending tasks to resume",
      "Resuelve pendientes para reanudar",
    ),
    reset: t(
      "Inbox changed. Rules paused.",
      "El buzón cambió. Reglas en pausa.",
    ),
    stale: t("Expired", "Caducado"),
  };
  const title = (r: Input) =>
    [
      r.from && t("From", "De") + " · " + r.from,
      r.subject && t("Subject", "Asunto") + " · " + r.subject,
    ]
      .filter(Boolean)
      .join(" + ");
  const effect = (r: Input) =>
    actions[r.action] + (r.target ? " → " + r.target : "");
  const date = (at: number) =>
    new Date(at).toLocaleString(t("en", "es"), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  async function run(op: string, params: Record<string, unknown> = {}) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const body = { id: account.id, op, ...params };
      if (op === "preview") {
        preview(await request<Preview>("automations", body));
        return;
      }
      const v = await request<View>("automations", body);
      set(v);
      if (op === "activate") {
        preview(undefined);
        edit(blank);
        type("");
        show("rules");
      }
      if (op === "list" && !subject && !view && v.rules.length) show("rules");
    } catch (e) {
      preview(undefined);
      warn(
        e instanceof Error && e.message === "duplicate"
          ? t("Rule already active.", "La regla ya existe.")
          : t(
              "Check your connection and sync this inbox before retrying.",
              "Comprueba la conexión y sincroniza este buzón antes de reintentar.",
            ),
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run("list");
  }, []);
  async function suggest() {
    if (!isProvider(writer)) return;
    wait(true);
    warn("");
    try {
      const obj = JSON.parse(
        await invoke("write", {
          task: "rule",
          language: t("en", "es") === "es" ? "es" : "en",
          text: prompt,
        }),
      );
      if (
        !obj ||
        Object.keys(obj).length !== 4 ||
        !Object.keys(blank).every(
          (k) =>
            typeof obj[k] === "string" &&
            obj[k].length <= 120 &&
            !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(obj[k]),
        ) ||
        !Object.hasOwn(actions, obj.action) ||
        !(obj.from.trim() || obj.subject.trim())
      )
        throw Error();
      edit(obj);
    } catch {
      warn(
        t(
          "No compatible suggestion. Edit the steps below.",
          "Sin sugerencia compatible. Edita los pasos de abajo.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  if (!view && error)
    return (
      <div role="alert">
        {error}
        <button onClick={() => run("list")}>{t("Retry", "Reintentar")}</button>
      </div>
    );
  if (confirmation)
    return (
      <div className="flowReview">
        <p>{confirmation.text}</p>
        <div className="flowFlex">
          <button onClick={() => ask(undefined)}>
            {t("Cancel", "Cancelar")}
          </button>
          <button
            className="primary"
            onClick={() => {
              ask(undefined);
              confirmation.accept();
            }}
          >
            {t("Confirm", "Confirmar")}
          </button>
        </div>
      </div>
    );
  const target = input.action === "move" || input.action === "label";
  return (
    <>
      <div className="flowTabs">
        {[
          ...(old ? [] : [["new", t("Create", "Crear")]]),
          ["rules", t("Rules", "Reglas") + " · " + (view?.rules.length ?? 0)],
          ["log", t("Activity", "Actividad")],
        ].map(([value, label]) => (
          <button
            key={value}
            disabled={busy}
            aria-pressed={tab === value}
            onClick={() => {
              show(value);
              preview(undefined);
              void run("list");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {view?.error && (
        <p role="alert">
          {t(
            "Sync failed. Retrying automatically.",
            "Falló la sincronización. Se reintentará automáticamente.",
          )}
        </p>
      )}
      {busy && <small role="status">{t("Processing…", "Procesando…")}</small>}
      {tab === "new" && !plan && (
        <fieldset disabled={busy || !view}>
          {isProvider(writer) && (
            <div className="flowFlex flowAI">
              <input
                aria-label={t("Instruction", "Instrucción")}
                maxLength={480}
                placeholder={t(
                  "Follow up on incoming invoices…",
                  "Dar seguimiento a las facturas…",
                )}
                value={prompt}
                onChange={(e) => type(e.target.value)}
              />
              <Dictation
                label={t("Dictate rule", "Dictar regla")}
                tr={t}
                insert={(s) =>
                  type((old) =>
                    [old, s].filter(Boolean).join(" ").slice(0, 480),
                  )
                }
              />
              <button
                disabled={!prompt.trim()}
                onClick={() =>
                  ask({
                    text:
                      t(
                        "Share only this instruction with ",
                        "Compartir solo esta instrucción con ",
                      ) +
                      names[writer] +
                      "? " +
                      prompt,
                    accept: suggest,
                  })
                }
              >
                <Sparkles />
                {t("Suggest", "Sugerir")}
              </button>
            </div>
          )}
          <div className="flowStep">
            <b>
              <Inbox />
              {t("New mail", "Correo entrante")}
            </b>
            <small>
              {t(
                "Every 2 min while the app is running, even in the background.",
                "Cada 2 min mientras la app esté abierta, incluso en segundo plano.",
              )}
            </small>
          </div>
          <ArrowDown />
          <div className="flowStep">
            <b>
              <SlidersHorizontal />
              {t(
                "Match all filled fields",
                "Cumplir todos los campos indicados",
              )}
            </b>
            <div className="flowGrid">
              {(["from", "subject"] as const).map((k) => (
                <label key={k}>
                  {k === "from"
                    ? t("Sender contains", "Remitente contiene")
                    : t("Subject contains", "Asunto contiene")}
                  <input
                    value={input[k]}
                    maxLength={120}
                    placeholder={
                      k === "from" ? "Atlas" : t("Invoice", "Factura")
                    }
                    onChange={(e) => edit({ ...input, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          </div>
          <ArrowDown />
          <div className="flowStep">
            <b>
              <Zap />
              {t("Action", "Acción")}
            </b>
            <select
              aria-label={t("Action", "Acción")}
              value={input.action}
              onChange={(e) =>
                edit({ ...input, action: e.target.value, target: "" })
              }
            >
              {Object.entries(actions).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
            {target && (
              <label>
                {input.action === "move"
                  ? t("Existing folder path", "Ruta de carpeta existente")
                  : t("Label", "Etiqueta")}
                <input
                  maxLength={120}
                  value={input.target}
                  onChange={(e) => edit({ ...input, target: e.target.value })}
                />
              </label>
            )}
          </div>
          <button
            className="primary"
            disabled={
              !view ||
              !(input.from.trim() || input.subject.trim()) ||
              (target && !input.target.trim())
            }
            onClick={() => run("preview", { input })}
          >
            {t("Review rule", "Revisar regla")}
          </button>
        </fieldset>
      )}
      {tab === "new" && plan && (
        <div className="flowReview">
          <h3>{title(plan.input)}</h3>
          <strong>{effect(plan.input)}</strong>
          <p>
            {t("Current matches", "Coincidencias actuales")} · {plan.matches}.{" "}
            {t(
              "Only newly detected messages will be processed.",
              "Solo se procesarán mensajes recién detectados.",
            )}
          </p>
          <p>
            {t(
              "Check up to 100 recent headers every 2 minutes. Matching sender text does not verify identity.",
              "Consultar hasta 100 encabezados recientes cada 2 minutos. El remitente mostrado no verifica la identidad.",
            )}
          </p>
          <p>
            {plan.persistent
              ? t(
                  "Saved encrypted on this device until you remove the rule or disconnect.",
                  "Se guarda cifrada en este equipo hasta eliminarla o desconectar la cuenta.",
                )
              : t(
                  "Session only. Save the account with encrypted storage for persistence.",
                  "Solo esta sesión. Guarda la cuenta con almacenamiento cifrado para conservar la regla.",
                )}
          </p>
          {["read", "star", "move"].includes(plan.input.action) && (
            <p>
              {t(
                "Single flag changes affect your real inbox automatically. Moves and batches require approval in Activity.",
                "Las marcas individuales cambian automáticamente tu buzón real. Los traslados y lotes requieren aprobación en Actividad.",
              )}
            </p>
          )}
          <div className="flowFlex">
            <button disabled={busy} onClick={() => preview(undefined)}>
              {t("Edit", "Editar")}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run("activate", { ticket: plan.ticket })}
            >
              {t("Authorize and activate", "Autorizar y activar")}
            </button>
          </div>
        </div>
      )}
      {tab !== "new" && (
        <div className="flowFlex">
          <small>
            {view?.persistent
              ? t("Encrypted on device", "Cifrado en el equipo")
              : t("Session only", "Solo esta sesión")}{" "}
            {view?.at && " · " + date(view.at)}
          </small>
          <button
            className="icon"
            aria-label={t("Refresh", "Actualizar")}
            disabled={busy}
            onClick={() => run("list")}
          >
            <RotateCw />
          </button>
        </div>
      )}
      {tab === "rules" &&
        (!view?.rules.length ? (
          <p>{t("No rules yet.", "Aún no hay reglas.")}</p>
        ) : (
          view.rules.map((r) => (
            <article key={r.id}>
              <small>
                {r.paused ? t("Paused", "En pausa") : t("Active", "Activa")}
              </small>
              <b>{title(r)}</b>
              <p>{effect(r)}</p>
              <div className="flowFlex">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(r.paused ? "resume" : "pause", { rule: r.id })
                  }
                >
                  {r.paused ? <Play /> : <Pause />}
                  {r.paused ? t("Resume", "Reanudar") : t("Pause", "Pausar")}
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    ask({
                      text:
                        title(r) +
                        " · " +
                        t(
                          "Remove rule and local activity?",
                          "¿Eliminar regla y actividad local?",
                        ),
                      accept: () => run("remove", { rule: r.id }),
                    });
                  }}
                >
                  <Trash2 />
                  {t("Remove", "Eliminar")}
                </button>
              </div>
            </article>
          ))
        ))}
      {tab === "log" &&
        (!view?.events.length ? (
          <p>
            {t(
              "Matches will appear here.",
              "Las coincidencias aparecerán aquí.",
            )}
          </p>
        ) : (
          view.events.map((e) => {
            const r = view.rules.find((x) => x.id === e.rule);
            return (
              <article key={e.id}>
                <small>
                  {status[e.status]} · {date(e.at)}
                </small>
                <b>
                  {privateList && e.subject
                    ? t("Subject hidden", "Asunto oculto")
                    : e.subject}
                </b>
                <p>
                  {e.from} {r && " · " + effect(r)}
                </p>
                <div className="flowFlex">
                  {e.message && e.epoch && (
                    <button
                      onClick={() => open(account.id, e.message!, e.epoch!)}
                    >
                      {t("Open", "Abrir")}
                    </button>
                  )}
                  {e.status === "pending" && r && (
                    <button
                      className="primary"
                      disabled={busy || r.paused}
                      onClick={() => {
                        ask({
                          text: [
                            account.address,
                            e.from,
                            e.subject,
                            "UID " + e.message,
                            effect(r),
                          ].join(" · "),
                          accept: () => run("apply", { event: e.id }),
                        });
                      }}
                    >
                      {t("Approve", "Aprobar")}
                    </button>
                  )}
                  {["pending", "follow", "label"].includes(e.status) && (
                    <button
                      disabled={busy}
                      onClick={() => run("dismiss", { event: e.id })}
                    >
                      {t("Dismiss", "Descartar")}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        ))}
    </>
  );
}
