import { validProposal } from "./agent-contract";
import { useAi, errorText } from "./AiSession";
import { useReplies } from "./MyReplies";
import { isProvider, names } from "./ai-contract";
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState, useRef } from "react";
import { X, Sparkles, ArrowUp, Pause, Play, ChevronRight } from "lucide-react";
import { request, type Account, type Header } from "./MailConnections";
import type { Tr } from "./AiSession";
import { calendar } from "./MailAgent";
import "./desk.css";
type Plan = {
  match: string;
  trigger: string;
  target: string;
  steps: string[];
  es: boolean;
};
type Event = {
  key: string;
  created?: number;
  message: string;
  epoch: string;
  subject: string;
  status: string;
  steps: string[];
  draft?: string;
  sources?: { id: string; subject: string }[];
  changes?: string[];
  target: string;
  at?: number;
  due?: string;
  summary?: string;
  quote?: string;
  issuer?: string;
  type?: string;
  matches?: boolean;
  pdf?: boolean;
};
type View = {
  jobs: (Plan & { id: string })[];
  events: Event[];
  paused: boolean;
  full?: boolean;
};
type Props = {
  tr: Tr;
  accounts: Account[];
  rows: (Header & { a: Account; epoch: string })[];
  initial: string;
  close: () => void;
  open: (id: string, msg: string, epoch: string, text?: string) => void;
  legacy: (id: string, flows: boolean) => void;
};
export function AgentDesk(props: Props) {
  const { tr: t, close, accounts } = props;
  const [id, pick] = useState(props.initial || accounts[0].id);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="mailAgent desk"
      aria-label={t("Inbox agent", "Agente de correo")}
      onCancel={close}
    >
      <div>
        <div className="agentHeading">
          <Sparkles />
          <h2>{t("Inbox agent", "Agente de correo")}</h2>
          <button aria-label={t("Close", "Cerrar")} onClick={close}>
            <X />
          </button>
        </div>
        <label className="agentAccount">
          {t("Account", "Cuenta")}
          <select value={id} onChange={(e) => pick(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.address}
              </option>
            ))}
          </select>
        </label>
        {accounts.find((a) => a.id === id)?.kind === "imap" && (
          <Studio key={id} {...props} id={id} />
        )}
        <div className="deskLine">
          <button onClick={() => props.legacy(id, true)}>
            {t("Rules and history", "Reglas e historial")}
          </button>
          <button onClick={() => props.legacy(id, false)}>
            {t("Follow-ups and queries", "Seguimientos y consultas")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
function Studio({ tr: t, rows, id, open }: Props & { id: string }) {
  const es = t("en", "es") === "es",
    list = rows.filter((r) => r.a.id === id);
  const labels: Record<string, string> = {
    classify: t("Classify", "Clasificar"),
    summary: t("Summarize", "Resumir"),
    extract: t("Extract · PDF", "Extraer · PDF"),
    label: t("Label", "Etiquetar"),
    star: t("Star", "Destacar"),
    read: t("Mark read", "Marcar leído"),
    move: t("Move", "Mover"),
    remind: t("Remind", "Recordar"),
    reply: t("Draft reply", "Preparar respuesta"),
    report: t("Report", "Reporte"),
  };
  const samples: [string, string, string[], string][] = [
    [
      t("Invoices", "Facturas"),
      "factura|invoice",
      ["extract", "remind", "reply"],
      "arrival",
    ],
    [
      t("Key customers", "Clientes importantes"),
      "",
      ["star", "reply"],
      "arrival",
    ],
    [
      t("No reply for 5 days", "Sin respuesta en 5 días"),
      "",
      ["remind"],
      "delay",
    ],
    [
      t("Newsletters", "Boletines"),
      "newsletter|boletín",
      ["summary", "label"],
      "arrival",
    ],
    [
      t("Friday digest", "Resumen del viernes"),
      "",
      ["summary", "report"],
      "friday",
    ],
  ];
  const [q, ask] = useState(""),
    [plan, set] = useState<Plan>(),
    [view, show] = useState<View>({ jobs: [], events: [], paused: false }),
    [info, say] = useState(""),
    [busy, wait] = useState(false),
    [preview, display] = useState<Event>(),
    [hits, answer] = useState<typeof list>(),
    [uid, pick] = useState(list[0]?.id),
    [tab, select] = useState(0);
  const { profile, invoke } = useAi();
  const provider = profile?.routes?.automation ?? profile?.writer;
  const guide = useReplies(id)?.current.rules.rule;
  const [consent, remember] = useState(false);
  async function propose() {
    if (!isProvider(provider) || !profile || !q.trim()) return;
    const key = JSON.stringify([
      provider,
      profile.models[provider],
      profile.revision,
      "workflow",
    ]);
    wait(true);
    say("");
    try {
      const { allowed } = await request<{ allowed: boolean }>("permissions", {
        id,
        key,
        op: "check",
      });
      if (!allowed) {
        if (
          !confirm(
            t(
              "Share only these instructions with ",
              "¿Compartir solo estas instrucciones con ",
            ) +
              names[provider] +
              " · " +
              profile.models[provider] +
              "?\n" +
              q +
              "\n" +
              (guide || "") +
              "\n" +
              t(
                "Up to two API calls. No mail included.",
                "Hasta dos solicitudes. Sin correos.",
              ),
          )
        )
          return;
        if (consent) await request("permissions", { id, key, op: "allow" });
      }
      const v: unknown = JSON.parse(
        await invoke("write", {
          task: "workflow",
          text: q,
          guide,
          language: es ? "es" : "en",
        }),
      );
      if (!validProposal(v)) {
        say(
          t(
            "No safe proposal. Choose a template.",
            "Sin propuesta válida. Elige una plantilla.",
          ),
        );
        return;
      }
      edit({ ...v, es });
      say(
        t(
          "Review the steps before enabling.",
          "Revisa los pasos antes de activar.",
        ),
      );
    } catch (e) {
      say(errorText(e, t));
    } finally {
      wait(false);
    }
  }
  const row = list.find((r) => r.id === uid);
  const pending = view.events.filter((e) => e.status === "pending");
  const state: Record<string, string> = {
    queued: t("Waiting to read", "En cola de lectura"),
    reading: t("Reading…", "Leyendo…"),
    failed: t(
      "Could not read the message or PDF",
      "No se pudo leer el correo o el PDF",
    ),
    interrupted: t(
      "Interrupted before completion",
      "Se interrumpió la lectura",
    ),
    pending: t("To approve", "Por aprobar"),
    uncertain: t(
      "Check the provider. No retry.",
      "Comprueba el proveedor. No se repetirá.",
    ),
    done: t("Done", "Listo"),
    dismissed: t("Closed", "Cerrado"),
    paused: t("Paused", "En pausa"),
  };
  const api = (op: string, extra: object = {}) =>
    request<View>("workflows", { id, op, ...extra });
  useEffect(() => {
    let alive = true;
    const reload = () =>
      void api("list")
        .then((v) => {
          if (alive) show(v);
        })
        .catch(() => {
          if (alive) say(t("Sync the account", "Sincroniza la cuenta"));
        });
    reload();
    const timer = setInterval(reload, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id]);
  async function run(op: string, extra: object = {}) {
    wait(true);
    say("");
    display(undefined);
    try {
      const data = {
        plan,
        message: uid,
        epoch: row?.epoch,
        confirm: true,
        ...extra,
      };
      if (op === "preview")
        display(await request<Event>("workflows", { id, op, ...data }));
      else {
        show(await api(op, data));
        if (["create", "once"].includes(op)) {
          set(undefined);
          select(op === "once" ? 2 : 0);
          say(
            op === "once"
              ? t("See activity", "Consulta la actividad")
              : t("Agent saved", "Agente guardado"),
          );
        }
      }
    } catch {
      say(
        t(
          "Check the account, PDF and folder. Refresh before continuing.",
          "Revisa la cuenta, el PDF y la carpeta. Actualiza antes de continuar.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  function edit(p: Plan) {
    display(undefined);
    set(p);
    answer(undefined);
    say("");
  }
  function template(i: number) {
    const [, match, steps, trigger] = samples[i];
    edit({ match, steps, trigger, target: i === 3 ? samples[3][0] : "", es });
  }
  function interpret() {
    const s = q.trim().toLowerCase();
    if (!s) return;
    if (/^(cada|cuando|siempre|every|when)/.test(s)) {
      template(
        /factur|invoice/.test(s)
          ? 0
          : /viernes|friday/.test(s)
            ? 4
            : /bolet|newsletter/.test(s)
              ? 3
              : /cinco|five|5/.test(s)
                ? 2
                : 1,
      );
      set(
        (p) =>
          p && { ...p, match: s.match(/[\w.+-]+@[\w.-]+/)?.[0] ?? p.match },
      );
      say(
        t(
          "Review the suggested steps before enabling.",
          "Revisa los pasos sugeridos antes de activar.",
        ),
      );
      return;
    }
    const action = /resum|summari/.test(s)
      ? "summary"
      : /marca.*le[ií]do|mark read/.test(s)
        ? "read"
        : /destaca|^star/.test(s)
          ? "star"
          : /rec[uú]e|remind/.test(s)
            ? "remind"
            : /prepara|draft/.test(s)
              ? "reply"
              : "";
    if (action) {
      edit({ match: "", trigger: "arrival", target: "", steps: [action], es });
      return;
    }
    const words =
      s.match(/[\w.+-]+@[\w.-]+/g) ??
      s
        .split(/[^\p{L}\d]+/u)
        .filter(
          (w) =>
            w.length > 3 &&
            !/correo|busca|mensaje|tengo|cuáles|muestra|email|mail|show|find|from/.test(
              w,
            ),
        );
    const results = list.filter((r) =>
      /sin leer|no le[ií]dos|unread/.test(s)
        ? r.unread
        : words.some((w) =>
            (r.subject + " " + r.from + " " + r.sender)
              .toLowerCase()
              .includes(w.replace(/s$/, "")),
          ),
    );
    set(undefined);
    answer(results);
    say(
      t("Matches in current inbox", "Coincidencias en la bandeja actual") +
        " · " +
        results.length,
    );
  }
  function details(e: Event) {
    return (
      <>
        {e.matches === false && (
          <b>{t("Condition not met", "No cumple la condición")}</b>
        )}
        <small>{e.steps.map((k) => labels[k]).join(" → ")}</small>
        {e.type && (
          <p>
            {
              (
                {
                  invoice: t("Invoice", "Factura"),
                  general: "General",
                  meeting: t("Meeting", "Reunión"),
                  client: t("Customer", "Cliente"),
                  news: t("Newsletter", "Boletín"),
                } as Record<string, string>
              )[e.type]
            }{" "}
            · {e.issuer}
          </p>
        )}
        {e.summary && <p>{e.summary}</p>}
        {e.quote && (
          <blockquote>
            {e.pdf ? "PDF · " : ""}
            {e.quote}
          </blockquote>
        )}
        {e.draft && <p style={{ whiteSpace: "pre-line" }}>{e.draft}</p>}
        {e.at && (
          <p>
            {t("Reminder", "Recordatorio")} ·{" "}
            {new Date(e.at).toLocaleString(es ? "es" : "en")}
          </p>
        )}
      </>
    );
  }
  return (
    <section>
      <div className="deskLine">
        {[
          t("Agents", "Agentes"),
          t("To approve", "Por aprobar") + " · " + pending.length,
          t("Activity", "Actividad"),
        ].map((v, i) => (
          <button key={v} aria-pressed={tab === i} onClick={() => select(i)}>
            {v}
          </button>
        ))}
      </div>
      {view.full && (
        <p role="alert">
          {t(
            "Activity is full. Some messages could not be queued. Review pending tasks and run skipped messages manually.",
            "La actividad está llena. Quedaron mensajes sin procesar. Revisa las tareas pendientes y ejecuta los mensajes omitidos manualmente.",
          )}
        </p>
      )}
      {!tab ? (
        <>
          <form
            className="deskAsk"
            onSubmit={(e) => {
              e.preventDefault();
              interpret();
            }}
          >
            <label>
              {t(
                "What should I do with your mail?",
                "¿Qué quieres que haga con tu correo?",
              )}
              <input
                value={q}
                onChange={(e) => ask(e.target.value)}
                placeholder={t(
                  "Find invoices, summarize, every time…",
                  "Busca facturas, resume, cada vez que…",
                )}
              />
            </label>
            <button className="primary" aria-label={t("Continue", "Continuar")}>
              <ArrowUp />
            </button>
          </form>
          {isProvider(provider) && q.trim() && (
            <div className="deskLine">
              <button disabled={busy} onClick={propose}>
                <Sparkles />
                {t("Plan with ", "Planear con ")}
                {names[provider]}
              </button>
              <label>
                <input
                  type="checkbox"
                  style={{ display: "inline", width: "auto" }}
                  checked={consent}
                  onChange={(e) => remember(e.target.checked)}
                />
                {t("Remember permission", "Recordar permiso")}
              </label>
            </div>
          )}
          <div className="deskLine">
            {samples.map(([name], i) => (
              <button key={name} onClick={() => template(i)}>
                {name}
              </button>
            ))}
          </div>
          {hits?.map((r) => (
            <button
              key={r.id}
              className="deskLink"
              onClick={() => open(id, r.id, r.epoch)}
            >
              {r.from} · {r.subject} <ChevronRight />
            </button>
          ))}
          {plan && (
            <div className="deskCard">
              <label>
                1 · {t("When", "Cuándo")}
                <select
                  value={plan.trigger}
                  onChange={(e) => edit({ ...plan, trigger: e.target.value })}
                >
                  {["arrival", "delay", "friday"].map((v, i) => (
                    <option key={v} value={v}>
                      {
                        [
                          t("New mail", "Al recibir un correo"),
                          samples[2][0],
                          samples[4][0],
                        ][i]
                      }
                    </option>
                  ))}
                </select>
              </label>
              <label>
                2 ·{" "}
                {t(
                  "Sender or subject includes (blank means all)",
                  "Remitente o asunto contiene (vacío incluye todos)",
                )}
                <input
                  value={plan.match}
                  maxLength={120}
                  onChange={(e) => edit({ ...plan, match: e.target.value })}
                />
              </label>
              <b>3 · {plan.steps.map((k) => labels[k]).join(" → ")}</b>
              <div className="deskLine">
                {Object.keys(labels).map((k) => (
                  <button
                    key={k}
                    aria-pressed={plan.steps.includes(k)}
                    onClick={() =>
                      edit({
                        ...plan,
                        steps: plan.steps.includes(k)
                          ? plan.steps.filter((x) => x !== k)
                          : [...plan.steps, k],
                      })
                    }
                  >
                    {labels[k]}
                  </button>
                ))}
              </div>
              {plan.steps.some((k) => k === "move" || k === "label") && (
                <label>
                  {t("Folder or label", "Carpeta o etiqueta")}
                  <input
                    maxLength={120}
                    value={plan.target}
                    onChange={(e) => edit({ ...plan, target: e.target.value })}
                  />
                </label>
              )}
              <label>
                {t("Sample email", "Correo elegido")}
                <select
                  value={uid}
                  onChange={(e) => {
                    pick(e.target.value);
                    display(undefined);
                  }}
                >
                  {list.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.subject}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {t(
                  "Local only. Extraction reads the first PDF. Mailbox changes and replies require approval.",
                  "Procesamiento local. Extraer lee el primer PDF. Los cambios de buzón y respuestas pasan por aprobación.",
                )}
              </small>
              <div className="deskLine">
                <button
                  disabled={!row || busy || !plan.steps.length}
                  onClick={() => run("preview")}
                >
                  {t("Test now", "Probar ahora")}
                </button>
                <button
                  disabled={
                    !row ||
                    busy ||
                    !plan.steps.length ||
                    view.paused ||
                    preview?.matches === false
                  }
                  onClick={() => run("once")}
                >
                  {t("Run once", "Ejecutar una vez")}
                </button>
                <button
                  className="primary"
                  disabled={busy || !plan.steps.length}
                  onClick={() => run("create")}
                >
                  {t("Activate agent", "Activar agente")}
                </button>
              </div>
              {preview && (
                <div role="status">
                  <b>
                    {t("Preview · no changes", "Vista previa · sin cambios")}
                  </b>
                  {details(preview)}
                </div>
              )}
            </div>
          )}
          {view.jobs.map((j) => (
            <div key={j.id} className="deskCard">
              <b>
                {j.match || t("All", "Todos")} ·{" "}
                {j.steps.map((k) => labels[k]).join(" → ")}
              </b>
              <button onClick={() => run("remove", { job: j.id })}>
                {t("Remove", "Quitar")}
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
          {!(tab === 1 ? pending : view.events).length && (
            <p>{t("Nothing here yet", "Todavía no hay actividad")}</p>
          )}
          {(tab === 1 ? pending : view.events).map((e) => (
            <div key={e.key} className="deskCard">
              <b>{state[e.status]}</b>
              {e.created && (
                <small>
                  {new Date(e.created).toLocaleString(es ? "es" : "en", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </small>
              )}
              {["failed", "interrupted", "paused"].includes(e.status) && (
                <button
                  disabled={busy || view.paused}
                  onClick={() => run("retry", { key: e.key })}
                >
                  {t("Retry reading", "Reintentar lectura")}
                </button>
              )}
              <button
                className="deskLink"
                onClick={() => open(id, e.message, e.epoch)}
              >
                {e.subject}
                <ChevronRight />
              </button>
              {details(e)}
              {e.sources && (
                <details>
                  <summary>{t("Source messages", "Correos incluidos")}</summary>
                  {e.sources.map((r) => (
                    <button
                      className="deskLink"
                      key={r.id}
                      onClick={() => open(id, r.id, e.epoch)}
                    >
                      {r.subject}
                      <ChevronRight />
                    </button>
                  ))}
                </details>
              )}
              {e.at && (
                <button onClick={() => calendar(t, crypto.randomUUID(), e.at)}>
                  {t("Export", "Exportar")} .ics
                </button>
              )}
              {e.status === "pending" && e.changes?.length ? (
                <button
                  disabled={busy || view.paused}
                  className="primary"
                  onClick={() =>
                    run("approve", {
                      key: e.key,
                      action: e.changes?.[0],
                      target: e.target,
                    })
                  }
                >
                  {t("Approve", "Aprobar")} · {labels[e.changes[0]]} {e.target}
                </button>
              ) : e.draft && e.status === "pending" ? (
                <button
                  className="primary"
                  onClick={() => open(id, e.message, e.epoch, e.draft)}
                >
                  {t("Review reply", "Revisar respuesta")}
                </button>
              ) : null}
              {["done", "pending", "failed"].includes(e.status) && (
                <button onClick={() => run("dismiss", { key: e.key })}>
                  {t("Dismiss", "Cerrar tarea")}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <p role="status">{busy ? t("Reading…", "Leyendo…") : info}</p>
      <div className="deskLine">
        <small>
          {t(
            "Agents work while the app is open.",
            "Los agentes trabajan con la aplicación abierta.",
          )}
        </small>
        <button onClick={() => run(view.paused ? "resume" : "pause")}>
          {view.paused ? <Play /> : <Pause />}
          {view.paused
            ? t("Resume agents", "Reanudar agentes")
            : t("Pause all", "Pausar todo")}
        </button>
      </div>
    </section>
  );
}
