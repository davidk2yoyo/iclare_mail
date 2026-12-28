import { useEffect, useRef, useState } from "react";
import { type Tr, useAi, errorText } from "./AiSession";
import { isProvider, names } from "./ai-contract";
import { Dictation } from "./Dictation";
import { SymbolIcon as Icon } from "./Icons";
import { request, type Account } from "./MailConnections";
import {
  type AgentCall,
  type AgentView,
  type AgentHeader,
  inboxAgent,
  suggestedCommand,
} from "./inbox-agent";
import "./mail-agent.css";

type Scope = { a: Account; epoch: string; rows: AgentHeader[] };
type Props = {
  automate: (id: string, subject: string) => void;
  local: boolean;
  scopes: Scope[];
  initial: string;
  tr: Tr;
  close: () => void;
  open: (account: string, message: string, epoch: string) => void;
  demo: (id: string) => ReturnType<typeof inboxAgent>;
};
export function calendar(tr: Tr, uid: string, at?: number) {
  const time = (date: Date) =>
    date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);
  if (at) start.setTime(at);
  const data = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//INNOVALY BUSINESS//iClare Mail//EN",
    "BEGIN:VEVENT",
    "UID:" + uid + "@iclare.local",
    "DTSTAMP:" + time(new Date()),
    "DTSTART:" + time(start),
    "DURATION:PT15M",
    "SUMMARY:" +
      tr(
        "Review iClare Mail follow-ups",
        "Revisar seguimientos de iClare Mail",
      ),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([data], { type: "text/calendar;charset=utf-8" }),
  );
  link.download = "iclare.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
export function MailAgent(props: Props) {
  const { scopes, initial, tr, close } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [id, choose] = useState(initial || scopes[0]?.a.id);
  const current = scopes.find((s) => s.a.id === id);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const title = tr("Follow-ups and queries", "Seguimientos y consultas");
  return (
    <dialog ref={ref} className="mailAgent" aria-label={title} onCancel={close}>
      <div>
        <div className="agentHeading">
          <img src="/brand/orbit.svg" alt="" width="42" />
          <div>
            <h2>{title}</h2>
            <span>
              {props.local
                ? tr("On this computer", "En este equipo")
                : tr("Fictional mail · Demo", "Correo ficticio · Demo")}
            </span>
          </div>
          <button aria-label={tr("Close", "Cerrar")} onClick={close}>
            <Icon name="x" />
          </button>
        </div>
        <label className="agentAccount">
          <Icon name="mail-check" />
          {tr("Account", "Cuenta")}
          <select value={id} onChange={(e) => choose(e.target.value)}>
            {scopes.map(({ a }) => (
              <option key={a.id} value={a.id}>
                {a.address} · {a.kind.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        {current?.epoch ? (
          <AgentPanel
            {...props}
            key={id + ":" + current.epoch}
            scope={current}
          />
        ) : (
          <p>
            {tr("Sync headers first.", "Sincroniza los encabezados primero.")}
          </p>
        )}
      </div>
    </dialog>
  );
}
function AgentPanel({
  automate,
  tr,
  local,
  scope,
  open,
  demo,
}: Props & { scope: Scope }) {
  const { a, rows, epoch } = scope;
  const { profile, invoke } = useAi();
  const writer = profile?.routes?.automation ?? profile?.writer;
  const [view, set] = useState<AgentView>(),
    [tab, select] = useState<"ask" | "tasks" | "history">("ask"),
    [selected, check] = useState<string[]>([]),
    [command, type] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [notice, note] = useState(""),
    [transfer, ask] = useState(false),
    [level, permit] = useState<"read" | "copilot">("read");
  const controller = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const es = tr("en", "es") === "es";
  const plan = view?.plan;
  const stamp = (time: number) =>
    new Date(time).toLocaleTimeString(es ? "es-ES" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const labels = {
    grant: tr("Permission granted", "Permiso concedido"),
    revoke: tr("Access revoked", "Acceso revocado"),
    expired: tr("Access expired", "Acceso caducado"),
    search: tr("Headers matched", "Coincidencias"),
    follow: tr("Follow-ups created", "Seguimientos creados"),
    cancel: tr("Review canceled", "Revisión cancelada"),
    stale: tr("Mailbox changed", "La bandeja cambió"),
    undo: tr("Follow-ups undone", "Seguimientos deshechos"),
    watch: tr("Rule enabled", "Regla activada"),
    automatic: tr("Rule ran", "Regla ejecutada"),
    stop: tr("Rule stopped", "Regla detenida"),
    pause: tr("Rule paused", "Regla en pausa"),
    resume: tr("Rule resumed", "Regla reanudada"),
  };
  const examples = [
    tr("Show unread", "Mostrar no leídos"),
    tr("Show today", "Mostrar hoy"),
    tr("Show all", "Mostrar todos"),
  ];
  if (view?.level === "copilot")
    examples.push(
      tr("Follow up on unread", "Dar seguimiento a los no leídos"),
      tr("Watch subject Atlas", "Vigila asunto Atlas"),
    );
  async function act(action: AgentCall) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    note("");
    ask(false);
    try {
      const v = local
        ? await request<AgentView>("agent", { id: a.id, action })
        : demo(a.id).run(action, { epoch, rows });
      set(v);
      if (action.op === "state")
        check((before) =>
          before.filter(
            (id) =>
              v.plan?.items.some((m) => m.id === id) &&
              !v.tasks.some((t) => t.message === id && t.epoch === epoch),
          ),
        );
      if (action.op === "plan")
        check(
          v.plan?.items
            .filter(
              (m) =>
                !v.tasks.some((t) => t.epoch === epoch && t.message === m.id),
            )
            .map((m) => m.id) ?? [],
        );
      if (action.op === "approve") {
        type("");
        select("tasks");
        note(v.rule && action.ids.length === 0 ? labels.watch : labels.follow);
      }
      if (action.op === "revoke") {
        type("");
        select("ask");
        permit("read");
      }
      if (action.op === "undo") note(labels.undo);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      warn(
        code === "command"
          ? tr(
              "Try one command, such as “Show from Maya” or “Show subject Atlas”.",
              "Prueba una orden como «Mostrar de Maya» o «Mostrar asunto Atlas».",
            )
          : code === "scope"
            ? tr(
                "This action needs Copilot access. Revoke read access to change it.",
                "Se requiere permiso de copiloto. Revoca el acceso de lectura para cambiarlo.",
              )
            : code === "flags"
              ? tr(
                  "This provider does not report unread status. Try Show all.",
                  "El proveedor no indica qué correos se han leído. Prueba Mostrar todos.",
                )
              : code === "quota"
                ? tr(
                    "100 tasks reached. Undo a batch first.",
                    "Límite de 100 tareas. Deshaz un lote primero.",
                  )
                : tr(
                    "The session or selection changed. Refresh the review.",
                    "Cambió la sesión o la selección. Actualiza la revisión.",
                  ),
      );
      if (code === "scope" || code === "expired") {
        try {
          set(
            local
              ? await request<AgentView>("agent", {
                  id: a.id,
                  action: { op: "state" },
                })
              : demo(a.id).run({ op: "state" }, { epoch, rows }),
          );
        } catch {
          set(undefined);
        }
      } else set((v) => v && { ...v, plan: undefined });
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    void act({ op: "state" });
    return () => controller.current?.abort();
  }, []);
  useEffect(() => {
    if (!view?.until) return;
    const timeout = setTimeout(
      () => {
        void act({ op: "state" });
      },
      Math.max(
        0,
        Math.min(view.until, plan?.until ?? Infinity) - Date.now() + 50,
      ),
    );
    return () => clearTimeout(timeout);
  }, [view?.until, plan?.until]);
  useEffect(() => {
    if (view?.rule) void act({ op: "state" });
  }, [rows.map((m) => m.id).join("\n")]);
  async function suggest() {
    const c = new AbortController();
    controller.current = c;
    wait(true);
    warn("");
    note("");
    try {
      const text = await invoke(
        "write",
        { task: "plan", language: es ? "es" : "en", text: command },
        c.signal,
      );
      if (!c.signal.aborted) {
        type(suggestedCommand(text));
        note(
          tr(
            "Suggested command. Check it before continuing.",
            "Orden sugerida. Revísala antes de continuar.",
          ),
        );
      }
    } catch (e) {
      if (!c.signal.aborted)
        warn(
          e instanceof SyntaxError ||
            (e instanceof Error && e.message === "command")
            ? tr(
                "The model did not suggest a supported command.",
                "El modelo no propuso una orden compatible.",
              )
            : errorText(e, tr),
        );
    } finally {
      wait(false);
      ask(false);
      controller.current = null;
    }
  }
  const canWrite = view?.level === "copilot";
  const events = [...new Set(view?.tasks.map((t) => t.event))];
  const rule = view?.rule;
  return (
    <>
      <div className="agentTabs">
        {(["ask", "tasks", "history"] as const).map((key, i) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              select(key);
              note("");
              warn("");
              ask(false);
            }}
          >
            <Icon
              name={
                i === 0 ? "sparkles" : i === 1 ? "circle-check" : "activity"
              }
            />
            {
              [
                tr("Assistant", "Asistente"),
                tr("Follow-ups", "Seguimientos"),
                tr("Activity", "Actividad"),
              ][i]
            }
            {key === "tasks" && !!view?.tasks.length && (
              <b>{view.tasks.length}</b>
            )}
          </button>
        ))}
      </div>
      {view?.level && (
        <div className="agentGrant">
          <Icon name="shield-check" />
          <span>
            {canWrite
              ? tr("Copilot", "Copiloto")
              : tr("Read only", "Solo lectura")}{" "}
            · {tr("until", "hasta")} {stamp(view.until!)}
          </span>
          <button disabled={busy} onClick={() => act({ op: "revoke" })}>
            {tr("Revoke", "Revocar")}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p className="agentSuccess" role="status">
          {notice}
        </p>
      )}
      {!view && busy && <p>{tr("Loading…", "Cargando…")}</p>}
      {view && tab === "ask" && !view.level && (
        <div className="grantChoice">
          <h3>{tr("What can the agent do?", "¿Qué puede hacer el agente?")}</h3>
          <p>
            {tr(
              "Grant access to this account for up to 15 minutes. The agent only sees up to 100 recent headers.",
              "Autoriza esta cuenta hasta por 15 minutos. El agente solo verá hasta 100 encabezados recientes.",
            )}
          </p>
          {(["read", "copilot"] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={level === mode}
              onClick={() => permit(mode)}
            >
              <Icon name={mode === "read" ? "search" : "automation"} />
              <span>
                <b>
                  {mode === "read"
                    ? tr("Read only", "Solo lectura")
                    : tr("Copilot", "Copiloto")}
                </b>
                {mode === "read"
                  ? tr(
                      "Search by sender, subject or date.",
                      "Buscar por remitente, asunto o fecha.",
                    )
                  : tr(
                      "Search and create local follow-ups after review.",
                      "Buscar y crear seguimientos locales con tu aprobación.",
                    )}
              </span>
              <Icon name={level === mode ? "circle-check" : "circle-plus"} />
            </button>
          ))}
          <div className="agentBottom">
            <span>
              {tr(
                "No access to bodies, attachments or sending.",
                "Sin acceso al contenido, los adjuntos ni el envío.",
              )}
            </span>
            <button
              className="primary"
              disabled={busy}
              onClick={() => act({ op: "grant", level })}
            >
              <Icon name="lock-open" />
              {tr("Allow access", "Permitir acceso")}
            </button>
          </div>
        </div>
      )}
      {view?.level &&
        tab === "ask" &&
        (!plan ? (
          <div className="agentAsk">
            <h3>
              {tr("What would you like to review?", "¿Qué quieres revisar?")}
            </h3>
            {!transfer ? (
              <>
                <div className="agentPrompt">
                  <textarea
                    rows={2}
                    autoFocus
                    maxLength={240}
                    disabled={busy}
                    value={command}
                    aria-label={tr("Agent command", "Instrucción del agente")}
                    placeholder={tr("Show from Maya…", "Mostrar de Maya…")}
                    onChange={(e) => type(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        if (command.trim()) void act({ op: "plan", command });
                      }
                    }}
                  />
                  <div>
                    <Dictation
                      tr={tr}
                      label={tr("Dictate command", "Dictar orden")}
                      insert={(text) => type(text.slice(0, 240))}
                    />
                    {isProvider(writer) && (
                      <button
                        disabled={!command.trim() || busy}
                        onClick={() => ask(true)}
                      >
                        <Icon name="wand" />
                        {tr("Interpret with AI", "Interpretar con IA")}
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={!command.trim() || busy}
                      onClick={() => act({ op: "plan", command })}
                    >
                      {tr("Preview", "Vista previa")}
                      <Icon name="arrow-right" />
                    </button>
                  </div>
                </div>
                <div className="agentExamples">
                  {examples.map((e, i) => (
                    <button key={e} disabled={busy} onClick={() => type(e)}>
                      <Icon
                        name={
                          i === 4
                            ? "automation"
                            : i === 3
                              ? "circle-check"
                              : "search"
                        }
                      />
                      {e}
                    </button>
                  ))}
                </div>
                <p>
                  {tr(
                    "Preview uses local rules. Type one request or choose an example.",
                    "La vista previa usa reglas locales. Escribe una orden o elige un ejemplo.",
                  )}
                </p>
              </>
            ) : (
              isProvider(writer) &&
              profile && (
                <div className="agentTransfer">
                  <b>
                    {names[writer]} · {profile.models[writer]}
                  </b>
                  <p>
                    {tr(
                      "Only this instruction will be shared. Provider charges may apply.",
                      "Solo se compartirá esta instrucción. El proveedor puede cobrar por la solicitud.",
                    )}
                  </p>
                  <blockquote>{command}</blockquote>
                  <div className="agentBottom">
                    <button
                      onClick={() => {
                        controller.current?.abort();
                        ask(false);
                      }}
                    >
                      {tr("Cancel", "Cancelar")}
                    </button>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={suggest}
                    >
                      {busy ? "…" : tr("Authorize once", "Autorizar una vez")}
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        ) : (
          <div className="agentReview">
            <h3>
              {plan.tool === "watch"
                ? tr("Review automation", "Revisar automatización")
                : plan.tool === "follow"
                  ? tr("Create follow-ups", "Crear seguimientos")
                  : tr("Matching messages", "Mensajes encontrados")}
            </h3>
            {plan.tool === "watch" ? (
              <p>
                {local
                  ? tr(
                      "Set up a separate rule for new subjects containing",
                      "Configura una regla independiente para asuntos nuevos que contengan",
                    )
                  : tr(
                      "On each sync, create local follow-ups for up to 5 new messages whose subject contains",
                      "En cada sincronización, crea seguimientos locales para un máximo de 5 mensajes nuevos cuyo asunto contenga",
                    )}{" "}
                <b>“{plan.value}”</b>.{" "}
                {!local &&
                  tr(
                    "Stops when access expires. Existing mail is excluded.",
                    "Se detiene al caducar el acceso. Excluye los mensajes actuales.",
                  )}
              </p>
            ) : (
              <>
                <p>
                  {plan.items.length}{" "}
                  {tr(
                    "matches in this account",
                    "coincidencias en esta cuenta",
                  )}{" "}
                  ·{" "}
                  {plan.tool === "follow"
                    ? tr("Local tasks only", "Solo tareas locales")
                    : tr(
                        "Select a message to open it",
                        "Elige un mensaje para abrirlo",
                      )}
                </p>
                <div className="agentList">
                  {plan.items.map((m) => {
                    const exists = view.tasks.some(
                      (t) => t.message === m.id && t.epoch === epoch,
                    );
                    const row = (
                      <span>
                        <b>{m.from}</b>
                        {m.subject}
                      </span>
                    );
                    return plan.tool === "search" ? (
                      <button
                        key={m.id}
                        onClick={() => open(a.id, m.id, epoch)}
                      >
                        {row}
                        <Icon name="chevron-right" />
                      </button>
                    ) : (
                      <label key={m.id}>
                        <input
                          type="checkbox"
                          checked={selected.includes(m.id)}
                          disabled={exists || busy}
                          onChange={(e) =>
                            check(
                              e.target.checked
                                ? [...selected, m.id]
                                : selected.filter((i) => i !== m.id),
                            )
                          }
                        />
                        {row}
                        {exists && <Icon name="circle-check" />}
                      </label>
                    );
                  })}
                </div>
              </>
            )}
            <div className="agentBottom">
              <button
                disabled={busy}
                onClick={() => act({ op: "cancel", ticket: plan.ticket })}
              >
                {tr("Back", "Volver")}
              </button>
              {plan.tool !== "search" && (
                <button
                  className="primary"
                  disabled={
                    busy ||
                    (plan.tool === "watch"
                      ? !local && !!rule
                      : !selected.length)
                  }
                  onClick={() =>
                    local && plan.tool === "watch"
                      ? automate(a.id, plan.value)
                      : act({
                          op: "approve",
                          ticket: plan.ticket,
                          ids: plan.tool === "watch" ? [] : selected,
                        })
                  }
                >
                  <Icon name="check" />
                  {plan.tool === "watch"
                    ? local
                      ? tr("Set up rule", "Configurar regla")
                      : rule
                        ? tr("Stop current rule first", "Detén la regla actual")
                        : tr("Activate rule", "Activar regla")
                    : tr("Approve", "Aprobar") + " (" + selected.length + ")"}
                </button>
              )}
            </div>
          </div>
        ))}
      {view && tab === "tasks" && (
        <>
          {rule && (
            <div className="agentRule">
              <strong>
                <Icon name="automation" />
                {tr("Subject contains", "El asunto contiene")} “{rule.value}”
              </strong>
              <p>
                {tr(
                  "New messages only · Remaining",
                  "Solo mensajes nuevos · Restantes",
                )}{" "}
                {rule.remaining} / 5
              </p>
              <div className="agentBottom">
                <button
                  disabled={busy}
                  onClick={() => act({ op: rule.paused ? "resume" : "pause" })}
                >
                  {rule.paused
                    ? tr("Resume", "Reanudar")
                    : tr("Pause", "Pausar")}
                </button>
                <button disabled={busy} onClick={() => act({ op: "stop" })}>
                  {tr("Stop rule", "Detener regla")}
                </button>
              </div>
            </div>
          )}
          {!events.length ? (
            <p>
              {tr(
                "Your follow-ups will appear here.",
                "Aquí aparecerán tus seguimientos.",
              )}
            </p>
          ) : (
            <>
              <div className="agentList">
                {events.map((event) => (
                  <div key={event} className="agentBatch">
                    {view.tasks
                      .filter((t) => t.event === event)
                      .map((t) => {
                        const row =
                          t.epoch === epoch &&
                          rows.find((m) => m.id === t.message);
                        return (
                          <button
                            key={t.message}
                            disabled={!row}
                            onClick={() => open(a.id, t.message, t.epoch)}
                          >
                            <Icon name="clock" />
                            <span>
                              <b>
                                {row
                                  ? row.from
                                  : tr(
                                      "Outside current window",
                                      "Fuera de la vista actual",
                                    )}
                              </b>
                              {row && row.subject}
                            </span>
                            <Icon name="chevron-right" />
                          </button>
                        );
                      })}
                    <button
                      disabled={!canWrite || busy}
                      onClick={() => act({ op: "undo", event })}
                    >
                      {tr("Undo batch", "Deshacer lote")} (
                      {view.tasks.filter((t) => t.event === event).length})
                    </button>
                  </div>
                ))}
              </div>
              <button
                className="agentExport"
                onClick={() => calendar(tr, events[0])}
              >
                <Icon name="download" />
                {tr(
                  "Calendar reminder · tomorrow at 9 AM",
                  "Recordatorio de calendario · mañana a las 9",
                )}
              </button>
              <p>
                {tr(
                  "The .ics file contains no email data. Undo does not change imported calendars.",
                  "El archivo .ics no contiene datos del correo. Deshacer no modifica calendarios importados.",
                )}
              </p>
            </>
          )}
        </>
      )}
      {view && tab === "history" && (
        <div className="agentList">
          {!view.history.length && (
            <p>{tr("No activity yet.", "Todavía no hay actividad.")}</p>
          )}
          {view.history.map((e) => (
            <div className="agentHistory" key={e.id}>
              <Icon name="activity" />
              <span>
                {labels[e.event]}
                {e.targets.length ? " · " + e.targets.length : ""}
              </span>
              <time>{stamp(e.at)}</time>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
