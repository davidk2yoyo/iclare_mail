import { InvoiceReview } from "./InvoiceReview";
import { validProposal } from "./agent-contract";
import { useAi, errorText } from "./AiSession";
import { useReplies } from "./MyReplies";
import { isProvider, names } from "./ai-contract";
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import {
  X,
  Minus,
  Sparkles,
  ArrowUp,
  Pause,
  Play,
  Folder,
  Tag,
  FlaskConical,
  ChevronRight,
  Settings,
} from "lucide-react";
import { request, type Account, type Header } from "./MailConnections";
import type { Tr } from "./AiSession";
import { calendar } from "./MailAgent";
import { MailChat, scopedTool, pendingChats } from "./MailChat";
import type { AiPart } from "./AiCenter";
import "./desk.css";
type Plan = {
  field?: string;
  exclude?: string;
  weekday?: number;
  time?: string;
  catchUp?: boolean;
  branch?: string;
  name?: string;
  icon?: string;
  instructions?: string;
  match: string;
  trigger: string;
  target: string;
  steps: string[];
  es: boolean;
  auto?: boolean;
};
type Event = {
  job?: string;
  name?: string;
  actions?: string[];
  engine?: "ai" | "local";
  request?: string;
  reason?: string;
  until?: number;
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
  jobs: (Plan & {
    id: string;
    paused?: boolean;
    cursor?: { backlog?: boolean };
    ai?: { provider: string; model: string; daily: number; revision?: string };
  })[];
  events: Event[];
  paused: boolean;
  full?: boolean;
};
type Props = {
  seed?: string;
  tr: Tr;
  accounts: Account[];
  rows: (Header & { a: Account; epoch: string })[];
  initial: string;
  close: () => void;
  open: (
    id: string,
    msg: string,
    epoch: string,
    text?: string,
    place?: { folder: string; subject: string },
  ) => void;
  changed: () => void;
  /** Opens the AI settings, the only place where they are changed. */
  settings: (part?: AiPart) => void;
};
export function AgentDesk(
  props: Props & { minimize: () => void; minimized: boolean },
) {
  const { tr: t, close, accounts } = props;
  const [id, pick] = useState(props.initial || accounts[0].id);
  const [mode, view] = useState<"chat" | "agents">("chat");
  // Text handed from one side to the other. The key starts it only once.
  const [handed, hand] = useState<{ text: string; n: number } | undefined>(
    props.seed ? { text: props.seed, n: 1 } : undefined,
  );
  const pass = (to: "chat" | "agents", text: string) => {
    hand((h) => ({ text, n: (h?.n ?? 0) + 1 }));
    view(to);
  };
  return (
    <aside
      id="claraDock"
      className="mailAgent desk"
      aria-label="Clara"
      hidden={props.minimized}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !document.querySelector("dialog:modal")
        ) {
          e.preventDefault();
          props.minimize();
        }
      }}
    >
      <div>
        <div className="agentHeading">
          <Sparkles />
          <h2>Clara</h2>
          <button
            aria-label={t("AI settings", "Ajustes de IA")}
            title={t("AI settings", "Ajustes de IA")}
            onClick={() => props.settings()}
          >
            <Settings />
          </button>
          <button
            aria-label={t("Minimize Clara", "Minimizar Clara")}
            title={t("Minimize Clara", "Minimizar Clara")}
            onClick={props.minimize}
          >
            <Minus />
          </button>
          <button
            aria-label={t("Close", "Cerrar")}
            title={t("Close Clara", "Cerrar Clara")}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="agentTabs" role="group">
          {(["chat", "agents"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={mode === v}
              onClick={() => {
                hand(undefined);
                view(v);
              }}
            >
              {v === "chat"
                ? t("Chat", "Conversar")
                : t("Automatic", "Automático")}
            </button>
          ))}
        </div>
        {mode === "chat" ? (
          <MailChat
            key={handed?.n ?? 0}
            tr={t}
            rows={props.rows.filter((r) => r.a.id === id)}
            open={props.open}
            mailbox={accounts.find((a) => a.id === id)!}
            changed={props.changed}
            initial={handed?.text}
            automate={(text) => pass("agents", text)}
            settings={props.settings}
          />
        ) : (
          <>
            <label className="agentAccount">
              {t("Account", "Cuenta")}
              <select
                value={id}
                onChange={(e) => {
                  hand(undefined);
                  pick(e.target.value);
                }}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.address}
                  </option>
                ))}
              </select>
            </label>
            {accounts.find((a) => a.id === id)?.kind === "imap" && (
              <Studio
                key={id + (handed?.n ?? "")}
                {...props}
                id={id}
                wish={handed?.text}
                chat={(text) => pass("chat", text)}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}
export function Studio({
  initialTab = 0,
  preset,
  tr: t,
  rows,
  id,
  open,
  chat,
  changed,
  wish,
  settings,
}: Props & {
  initialTab?: number;
  preset?: Plan;
  id: string;
  wish?: string;
  chat: (text: string) => void;
}) {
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
    sort: t("Sort into my folders", "Ordenar en mis carpetas"),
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
    [
      t("Clara sorts what arrives", "Clara ordena lo que llega"),
      "",
      ["sort"],
      "arrival",
    ],
  ];
  const [editing, revise] = useState<string>();
  const [q, ask] = useState(wish ?? ""),
    [plan, set] = useState<Plan | undefined>(preset),
    [view, show] = useState<View>({ jobs: [], events: [], paused: false }),
    [info, say] = useState(""),
    [busy, wait] = useState(false),
    [preview, display] = useState<Event>(),
    [hits, answer] = useState<typeof list>(),
    [uid, pick] = useState(
      list.find(
        (r) =>
          preset?.match &&
          preset.match
            .split("|")
            .some((w) =>
              [r.from, r.sender, r.subject]
                .join(" ")
                .toLowerCase()
                .includes(w.toLowerCase()),
            ),
      )?.id ?? list[0]?.id,
    ),
    [tab, select] = useState(initialTab);
  const { profile, invoke } = useAi();
  const provider = profile?.routes?.automation ?? profile?.writer;
  const guide = useReplies(id)?.current.rules.rule;
  const model = isProvider(provider) ? profile?.models[provider] : undefined;
  const [consent, remember] = useState(false),
    [useAiHere, allowAi] = useState(true),
    [daily, cap] = useState(20);
  /** The user sees what leaves the computer before it does. */
  async function permit(name: string, message: string) {
    if (!isProvider(provider) || !profile) return false;
    const key = JSON.stringify([provider, model, profile.revision, name]);
    const { allowed } = await request<{ allowed: boolean }>("permissions", {
      id,
      key,
      op: "check",
    });
    if (allowed) return true;
    if (!confirm(message)) return false;
    if (consent) await request("permissions", { id, key, op: "allow" });
    return true;
  }
  useEffect(() => {
    if (wish) void propose(wish);
  }, []);
  async function propose(q: string) {
    if (!isProvider(provider) || !profile || !q.trim()) return;
    wait(true);
    say("");
    try {
      if (
        !(await permit(
          "workflow",
          t(
            "Share only these instructions with ",
            "¿Compartir solo estas instrucciones con ",
          ) +
            names[provider] +
            " · " +
            model +
            "?\n" +
            q +
            "\n" +
            (guide || "") +
            "\n" +
            t(
              "Up to two API calls. No mail included.",
              "Hasta dos solicitudes. Sin correos.",
            ),
        ))
      )
        return;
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
  const readable = !!plan?.steps.some((k) =>
    ["classify", "summary", "extract", "reply", "report", "sort"].includes(k),
  );
  const moving = !!plan?.steps.includes("move");
  const [destinations, loadFolders] = useState<string[]>([]);
  const [failedFolders, folderError] = useState(false);
  useEffect(() => {
    if (!moving) return;
    let alive = true;
    folderError(false);
    void request<{
      folders: { path: string; role: string; closed?: boolean }[];
    }>("folder", { id, kind: "folders" })
      .then((r) => {
        if (alive)
          loadFolders(
            r.folders
              .filter(
                (f) =>
                  !f.closed &&
                  ![
                    "inbox",
                    "flagged",
                    "sent",
                    "drafts",
                    "all",
                    "junk",
                    "trash",
                  ].includes(f.role),
              )
              .map((f) => f.path),
          );
      })
      .catch(() => {
        if (alive) folderError(true);
      });
    return () => {
      alive = false;
    };
  }, [id, moving]);
  const sorting = !!plan?.steps.includes("sort");
  const withAi = (useAiHere || sorting) && readable && isProvider(provider);
  const acts = !!plan?.steps.some((k) =>
    ["sort", "move", "read", "star"].includes(k),
  );
  const blocked =
    (moving && !destinations.includes(plan?.target ?? "")) ||
    (sorting && !withAi) ||
    (plan?.trigger === "friday" && plan.time === "") ||
    (!!plan?.steps.some((s) => s === "move" || s === "label") &&
      !plan.target.trim());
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
    verified: t("Checked manually", "Revisado manualmente"),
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
      const ai =
        plan && withAi && isProvider(provider)
          ? { provider, model, daily, revision: profile?.revision }
          : undefined;
      const data = {
        ...(op === "update" ? { job: editing } : {}),
        plan: plan && {
          ...plan,
          auto: (acts && plan.auto) || undefined,
          ai,
        },
        message: uid,
        epoch: row?.epoch,
        confirm: true,
        ...extra,
      };
      if (op === "preview")
        display(await request<Event>("workflows", { id, op, ...data }));
      else {
        show(await api(op, data));
        if (op === "approve") changed();
        if (["create", "update", "once"].includes(op)) {
          revise(undefined);
          set(undefined);
          select(op === "once" ? 2 : 0);
          say(
            op === "once"
              ? t("See activity", "Consulta la actividad")
              : t("Saved", "Guardado"),
          );
        }
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("ai:")) {
        say(errorText(Error(e.message.slice(3)), t));
        return;
      }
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
    // Try it on a message it is meant for, not simply on the newest one.
    const words = p.match.toLowerCase().split("|").filter(Boolean);
    const fits = (r?: (typeof list)[number]) =>
      !!r &&
      words.some((w) =>
        [r.from, r.sender, r.subject].join(" ").toLowerCase().includes(w),
      );
    if (words.length && p.match !== plan?.match && !fits(row)) {
      const match = list.find(fits);
      if (match) pick(match.id);
    }
    set(p);
    display(undefined);
    answer(undefined);
    say("");
  }
  function template(i: number) {
    revise(undefined);
    const [name, match, steps, trigger] = samples[i];
    edit({
      name,
      match,
      steps,
      trigger,
      target: i === 3 ? samples[3][0] : "",
      es,
    });
  }
  function interpret() {
    revise(undefined);
    const s = q.trim().toLowerCase();
    if (!s) return;
    const rule = /^(cada|cuando|siempre|av[ií]same|every|when|always|notify)/;
    if (isProvider(provider)) {
      // Direct mailbox actions keep their reviewed editor. The rest is read.
      if (rule.test(s)) {
        void propose(q);
        return;
      }
      if (!/^(marca|destaca|recu[eé]rdame|mark|star|remind)/.test(s)) {
        chat(q);
        return;
      }
    }
    if (rule.test(s)) {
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
        <small>
          {e.steps.map((k) => labels[k]).join(" → ")}
          {e.engine &&
            " · " +
              (e.engine === "ai"
                ? t("With AI", "Con IA")
                : t("Without AI", "Sin IA"))}
        </small>
        {e.target && e.steps.includes("label") && (
          <span className="activityLabel">
            <Tag size={14} />
            {e.target}
          </span>
        )}
        {e.reason && (
          <p role="note">
            {e.reason === "cap"
              ? t(
                  "Daily maximum for this agent reached. It continues tomorrow.",
                  "Llegó a su máximo diario. Continúa mañana.",
                )
              : errorText(Error(e.reason), t)}
          </p>
        )}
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
        {e.request && (
          <p>
            <b>{t("They ask you", "Te piden")}:</b> {e.request}
          </p>
        )}
        {e.summary && <p style={{ whiteSpace: "pre-line" }}>{e.summary}</p>}
        {e.pdf && <small>PDF</small>}
        <InvoiceReview tr={t} proof={e} />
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
          t("My automations", "Lo que hace sola"),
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
                "What should happen by itself?",
                "¿Qué quieres que se haga solo?",
              )}
              <input
                value={q}
                onChange={(e) => ask(e.target.value)}
                placeholder={t(
                  "Every time an invoice arrives…",
                  "Cada vez que llegue una factura…",
                )}
              />
            </label>
            <button className="primary" aria-label={t("Continue", "Continuar")}>
              <ArrowUp />
            </button>
          </form>
          {isProvider(provider) ? (
            q.trim() && (
              <div className="deskLine">
                <button disabled={busy} onClick={() => propose(q)}>
                  <Sparkles />
                  {t("Prepare it", "Prepararlo")}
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
            )
          ) : (
            <div className="deskLine">
              <small>
                {t(
                  "Without AI: only keyword search and templates.",
                  "Sin IA: solo búsqueda por palabras y plantillas.",
                )}
              </small>
              <button onClick={() => settings()}>
                {t("Connect my AI", "Conectar mi IA")}
              </button>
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
            <div className="deskCard flowEditor">
              <div className="flowIdentity">
                <img alt="" src={"/brand/" + (plan.icon || "orbit") + ".svg"} />
                <label>
                  {t("Agent name", "Nombre del agente")}
                  <input
                    maxLength={80}
                    value={plan.name ?? ""}
                    onChange={(e) => edit({ ...plan, name: e.target.value })}
                  />
                </label>
                <select
                  aria-label={t("Icon", "Icono")}
                  value={plan.icon ?? "orbit"}
                  onChange={(e) => edit({ ...plan, icon: e.target.value })}
                >
                  {["orbit", "inbox", "finance", "follow", "mark"].map(
                    (k, i) => (
                      <option key={k} value={k}>
                        {
                          [
                            t("Orbit", "Órbita"),
                            t("Mail", "Correo"),
                            t("Finance", "Finanzas"),
                            t("Follow-up", "Seguimiento"),
                            "iClare",
                          ][i]
                        }
                      </option>
                    ),
                  )}
                </select>
              </div>
              {editing && (
                <small>
                  {t(
                    "Saving replaces this version and cancels its unfinished tasks.",
                    "Guardar reemplaza esta versión y cancela sus tareas pendientes.",
                  )}
                </small>
              )}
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
                          t("Weekly", "Semanal"),
                        ][i]
                      }
                    </option>
                  ))}
                </select>
              </label>
              {plan.trigger === "friday" && (
                <div className="scheduleFields">
                  <label>
                    {t("Day", "Día")}
                    <select
                      value={plan.weekday ?? 5}
                      onChange={(e) =>
                        edit({ ...plan, weekday: Number(e.target.value) })
                      }
                    >
                      {Array.from({ length: 7 }, (_, i) => (
                        <option key={i} value={i}>
                          {new Date(2025, 5, i + 1).toLocaleDateString(
                            es ? "es" : "en",
                            { weekday: "long" },
                          )}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("From (local time)", "Desde las (hora local)")}
                    <input
                      type="time"
                      required
                      value={plan.time ?? "00:00"}
                      onChange={(e) => edit({ ...plan, time: e.target.value })}
                    />
                  </label>
                </div>
              )}
              {plan.trigger === "arrival" && (
                <label className="deskAi">
                  <input
                    type="checkbox"
                    checked={!!plan.catchUp}
                    onChange={(e) =>
                      edit({ ...plan, catchUp: e.target.checked })
                    }
                  />
                  {t(
                    "Include arrivals while closed or paused on the next sync",
                    "Procesar también lo recibido con la app cerrada o en pausa al sincronizar",
                  )}
                </label>
              )}
              <label>
                2 · {t("Check", "Revisar")}{" "}
                <select
                  value={plan.field ?? "either"}
                  onChange={(e) => edit({ ...plan, field: e.target.value })}
                >
                  <option value="either">
                    {t("Sender or subject", "Remitente o asunto")}
                  </option>
                  <option value="sender">{t("Sender", "Remitente")}</option>
                  <option value="subject">{t("Subject", "Asunto")}</option>
                </select>
              </label>
              <label>
                {t(
                  "Contains (separate options with |, blank matches all)",
                  "Contiene (separa opciones con |, vacío incluye todos)",
                )}
                <input
                  value={plan.match}
                  maxLength={120}
                  onChange={(e) => edit({ ...plan, match: e.target.value })}
                />
              </label>
              <label>
                {t(
                  "Skip if sender or subject contains",
                  "Omitir si el remitente o asunto contiene",
                )}
                <input
                  maxLength={120}
                  value={plan.exclude ?? ""}
                  onChange={(e) => edit({ ...plan, exclude: e.target.value })}
                />
              </label>
              {plan.trigger === "arrival" && (
                <label>
                  {t(
                    "Also remind me if the subject contains",
                    "Añadir recordatorio si el asunto contiene",
                  )}
                  <input
                    maxLength={120}
                    value={plan.branch ?? ""}
                    onChange={(e) => edit({ ...plan, branch: e.target.value })}
                  />
                </label>
              )}
              <b>3 · {plan.steps.map((k) => labels[k]).join(" → ")}</b>
              <div className="deskLine">
                {Object.keys(labels).map((k) => (
                  <button
                    key={k}
                    aria-pressed={plan.steps.includes(k)}
                    onClick={() =>
                      edit({
                        ...plan,
                        target: ["move", "label", "sort"].includes(k)
                          ? ""
                          : plan.target,
                        steps: plan.steps.includes(k)
                          ? plan.steps.filter((x) => x !== k)
                          : [
                              // One destination: a folder, or the one Clara picks.
                              ...plan.steps.filter(
                                (x) =>
                                  !["move", "sort", "label"].includes(k) ||
                                  !["move", "sort", "label"].includes(x),
                              ),
                              k,
                            ],
                      })
                    }
                  >
                    {labels[k]}
                  </button>
                ))}
              </div>
              {moving && (
                <div className="actionField">
                  <label>
                    <span>
                      <Folder size={16} />
                      {t("Destination folder", "Carpeta de destino")}
                    </span>
                    <select
                      value={plan.target}
                      onChange={(e) =>
                        edit({ ...plan, target: e.target.value })
                      }
                    >
                      <option value="">
                        {t(
                          "Choose a folder in this account",
                          "Elige una carpeta de esta cuenta",
                        )}
                      </option>
                      {destinations.map((path) => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>
                    {failedFolders
                      ? t(
                          "Could not load folders. Reconnect and retry.",
                          "No se pudieron cargar las carpetas. Vuelve a conectar e inténtalo de nuevo.",
                        )
                      : t(
                          "Choose an existing folder or create one in My folders first.",
                          "Elige una carpeta existente o créala primero en Mis carpetas.",
                        )}
                  </small>
                </div>
              )}
              {plan.steps.includes("label") && (
                <div className="actionField">
                  <label>
                    <span>
                      <Tag size={16} />
                      {t("Local label", "Etiqueta local")}
                    </span>
                    <input
                      maxLength={120}
                      value={plan.target}
                      placeholder={t("e.g. Invoices", "Por ejemplo, Facturas")}
                      onChange={(e) =>
                        edit({ ...plan, target: e.target.value })
                      }
                    />
                  </label>
                  <div className="deskLine">
                    {Array.from(
                      new Set([
                        t("Invoices", "Facturas"),
                        t("Sales", "Ventas"),
                        t("Follow-up", "Seguimiento"),
                        ...view.jobs
                          .filter((j) => j.steps.includes("label"))
                          .map((j) => j.target),
                      ]),
                    )
                      .slice(0, 8)
                      .map((v) => (
                        <button
                          key={v}
                          aria-pressed={plan.target === v}
                          onClick={() => edit({ ...plan, target: v })}
                        >
                          {v}
                        </button>
                      ))}
                  </div>
                  <small>
                    {t(
                      "Shown in this inbox and Activity. It does not change the provider’s labels.",
                      "Se muestra en esta bandeja y en Actividad. No cambia las etiquetas del proveedor.",
                    )}
                  </small>
                </div>
              )}
              <label className="actionField">
                <span>
                  <FlaskConical size={16} />
                  {t("Email for testing", "Correo para probar el agente")}
                </span>
                <small>
                  {t(
                    "Preview this example. Your conditions determine which emails the agent handles.",
                    "Usa este ejemplo para la vista previa. Las condiciones determinan qué correos procesará el agente.",
                  )}
                </small>
                <select
                  value={uid}
                  onChange={(e) => {
                    pick(e.target.value);
                    display(undefined);
                  }}
                >
                  {list.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.from} · {r.subject || t("No subject", "Sin asunto")}
                    </option>
                  ))}
                </select>
              </label>
              {acts && (
                <label className="deskAi">
                  <input
                    type="checkbox"
                    checked={!!plan.auto}
                    onChange={(e) => edit({ ...plan, auto: e.target.checked })}
                  />
                  {t(
                    "Do it without asking me. I can undo it.",
                    "Hacerlo sin preguntarme. Lo puedo deshacer.",
                  )}
                </label>
              )}
              {sorting && !withAi && (
                <small role="alert">
                  {t(
                    "Connect an AI provider in Settings to sort into folders.",
                    "Conecta un proveedor de IA en Ajustes para ordenar en carpetas.",
                  )}
                </small>
              )}
              {withAi && (
                <label>
                  {t(
                    "AI instructions for this agent",
                    "Instrucciones de IA para este agente",
                  )}
                  <input
                    maxLength={600}
                    value={plan.instructions ?? ""}
                    onChange={(e) =>
                      edit({ ...plan, instructions: e.target.value })
                    }
                  />
                </label>
              )}
              {readable && isProvider(provider) && (
                <>
                  <label className="deskAi">
                    <input
                      type="checkbox"
                      checked={useAiHere || sorting}
                      disabled={sorting}
                      onChange={(e) => {
                        allowAi(e.target.checked);
                        display(undefined);
                      }}
                    />
                    {t("Read with ", "Leer con ")}
                    {names[provider]} · {model}
                  </label>
                  {useAiHere && (
                    <label className="deskAi">
                      {t("Maximum per day", "Máximo de correos al día")}
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={daily}
                        onChange={(e) =>
                          cap(
                            Math.min(
                              100,
                              Math.max(1, Math.round(+e.target.value) || 1),
                            ),
                          )
                        }
                      />
                    </label>
                  )}
                </>
              )}
              <small>
                {withAi
                  ? t(
                      "The sender, subject, text and first PDF of each matching message are sent to this provider, with cost. Replies always wait for your approval.",
                      "Se envían a este proveedor el remitente, asunto, texto y primer PDF de cada correo que coincida, con coste. Las respuestas siempre esperan tu aprobación.",
                    ) +
                    (sorting
                      ? t(
                          " Your folder names are sent too. Mail that fits no folder stays in the inbox.",
                          " También los nombres de tus carpetas. Lo que no encaje en ninguna se queda en la bandeja.",
                        )
                      : "")
                  : t(
                      "Without AI: fixed rules on this computer. Replies always wait for your approval.",
                      "Sin IA: reglas fijas en este equipo. Las respuestas siempre esperan tu aprobación.",
                    )}
              </small>
              <div className="deskLine">
                <button
                  disabled={!row || busy || blocked || !plan.steps.length}
                  onClick={() => run("preview")}
                >
                  {t("Test now", "Probar ahora")}
                </button>
                <button
                  disabled={
                    !row ||
                    busy ||
                    blocked ||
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
                  disabled={busy || blocked || !plan.steps.length}
                  onClick={() => run(editing ? "update" : "create")}
                >
                  {editing
                    ? t("Save changes", "Guardar cambios")
                    : withAi
                      ? t("Activate with AI", "Activar con IA")
                      : t("Activate", "Activar")}
                </button>
              </div>
              <button
                onClick={() => {
                  revise(undefined);
                  set(undefined);
                  display(undefined);
                }}
              >
                {t("Cancel", "Cancelar")}
              </button>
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
            <div key={j.id} className="deskCard savedAgent">
              <div className="flowIdentity">
                <img alt="" src={"/brand/" + (j.icon || "orbit") + ".svg"} />
                <strong>{j.name || t("Automation", "Automatización")}</strong>
                <small>
                  {j.paused || view.paused
                    ? t("Paused", "En pausa")
                    : t("Active", "Activo")}
                </small>
              </div>
              {j.cursor?.backlog && (
                <small>
                  {t(
                    "More arrivals on the next sync",
                    "Quedan correos para la próxima sincronización",
                  )}
                </small>
              )}
              <small>
                {j.trigger === "friday"
                  ? new Date(2025, 5, (j.weekday ?? 5) + 1).toLocaleDateString(
                      es ? "es" : "en",
                      { weekday: "long" },
                    ) +
                    " · " +
                    (j.time ?? "00:00")
                  : j.trigger === "delay"
                    ? samples[2][0]
                    : t("New mail", "Correo nuevo")}
              </small>
              <b>
                {j.match || t("All", "Todos")} ·{" "}
                {j.steps.map((k) => labels[k]).join(" → ")}
              </b>
              <small>
                {j.ai
                  ? t("With AI", "Con IA") +
                    " · " +
                    j.ai.model +
                    " · " +
                    j.ai.daily +
                    t(" per day", " al día") +
                    (j.ai.provider !== provider ||
                    j.ai.model !== model ||
                    (j.ai.revision
                      ? j.ai.revision !== profile?.revision
                      : profile?.independent)
                      ? t(
                          " · AI paused. Edit and authorize the agent again.",
                          " · IA en pausa. Edita y vuelve a autorizar al agente.",
                        )
                      : "")
                  : t("Without AI", "Sin IA")}
              </small>
              {j.auto && (
                <small>
                  {t(
                    "Acts without asking. You can undo it in Activity.",
                    "Actúa sin preguntar. Puedes deshacerlo en Actividad.",
                  )}
                </small>
              )}
              <div className="deskLine">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(j.paused ? "enable" : "disable", { job: j.id })
                  }
                >
                  {j.paused ? t("Resume", "Reanudar") : t("Pause", "Pausar")}
                </button>
                {[false, true].map((copy) => (
                  <button
                    key={String(copy)}
                    disabled={busy}
                    onClick={() => {
                      const { id, paused, ai, cursor, ...base } = j;
                      revise(copy ? undefined : id);
                      allowAi(!!ai);
                      cap(ai?.daily ?? 20);
                      edit({
                        ...base,
                        auto: copy ? false : base.auto,
                        name: copy
                          ? (
                              (base.name || "") +
                              " " +
                              t("Copy", "Copia")
                            ).slice(-80)
                          : base.name,
                      });
                      requestAnimationFrame(() =>
                        document
                          .querySelector(".flowEditor")
                          ?.scrollIntoView({ block: "center" }),
                      );
                    }}
                  >
                    {copy ? t("Duplicate", "Duplicar") : t("Edit", "Editar")}
                  </button>
                ))}
                <button
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          "Remove this agent and cancel its pending tasks?",
                          "¿Quitar este agente y cancelar sus tareas pendientes?",
                        ),
                      )
                    )
                      void run("remove", { job: j.id });
                  }}
                >
                  {t("Remove", "Quitar")}
                </button>
              </div>
            </div>
          ))}
        </>
      ) : (
        <>
          {tab === 1 && pendingChats(id) > 0 && (
            <button className="deskLink" onClick={() => chat("")}>
              {t("Review in Clara", "Revisar en Clara")} · {pendingChats(id)}{" "}
              <ChevronRight />
            </button>
          )}
          {tab === 2 && <ActionHistory id={id} t={t} changed={changed} />}
          {!(tab === 1 ? pending : view.events).length && (
            <p>
              {t("No agent tasks here yet", "Todavía no hay tareas de agentes")}
            </p>
          )}
          {(tab === 1 ? pending : view.events).map((e) => (
            <div key={e.key} className="deskCard">
              <b>
                {e.name && e.name + " · "}
                {state[e.status]}
              </b>
              {e.status === "uncertain" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          "Have you checked the result on the server? This closes the task without repeating it.",
                          "¿Comprobaste el resultado en el servidor? Se cerrará la tarea sin repetirla.",
                        ),
                      )
                    )
                      void run("acknowledge", { key: e.key });
                  }}
                >
                  {t("Mark as checked", "Marcar como revisada")}
                </button>
              )}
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
              {!!e.actions?.length && e.target && (
                <small>
                  {t("Moved to ", "Movido a ")}
                  {e.target}
                </small>
              )}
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
                  disabled={
                    busy ||
                    view.paused ||
                    view.jobs.some((j) => j.id === e.job && j.paused)
                  }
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
              {!!e.actions?.length && e.status !== "dismissed" && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    wait(true);
                    try {
                      for (const action of [...e.actions!].reverse())
                        await scopedTool(id)("undo_action", { action });
                      show(await api("dismiss", { key: e.key }));
                      changed();
                      say(t("Undone", "Deshecho"));
                    } catch {
                      say(
                        t(
                          "It could not be undone. The message may have moved.",
                          "No se pudo deshacer. Puede que el correo ya no esté ahí.",
                        ),
                      );
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  {t("Undo", "Deshacer")}
                </button>
              )}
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
            "This works while the app is open.",
            "Esto funciona con la aplicación abierta.",
          )}
        </small>
        <button onClick={() => run(view.paused ? "resume" : "pause")}>
          {view.paused ? <Play /> : <Pause />}
          {view.paused
            ? t("Resume all", "Reanudar todo")
            : t("Pause all", "Pausar todo")}
        </button>
      </div>
    </section>
  );
}

type ActionRow = {
  key: string;
  by: string;
  at: number;
  subject: string;
  status: string;
  undo: boolean;
  filter: boolean;
};
function ActionHistory({
  id,
  t,
  changed,
}: {
  id: string;
  t: Tr;
  changed: () => void;
}) {
  const [items, set] = useState<ActionRow[]>([]);
  const [error, show] = useState(false),
    [busy, wait] = useState(false),
    [revision, reload] = useState(0);
  useEffect(() => {
    let live = true;
    const labels: Record<string, string> = {
      star: t("Star", "Destacar"),
      unstar: t("Unstar", "Quitar estrella"),
      move: t("Move", "Mover"),
      read: t("Read", "Leído"),
      unread: t("Unread", "Sin leer"),
      filter: t("Filter", "Filtro"),
    };
    Promise.all([
      scopedTool(id)<{
        actions: {
          action: string;
          by: string;
          at: string;
          did: string;
          subjects?: string[];
          folder?: string;
          count: number;
          status: string;
          can_undo: boolean;
        }[];
      }>("recent_actions", {}),
      request<{
        events: {
          at: number;
          status: string;
          key: string;
          subject?: string;
          message: string;
          folder?: string;
        }[];
      }>("filters", { op: "history", id }),
    ])
      .then(([tools, filters]) => {
        if (live)
          set(
            [
              ...tools.actions.map((a) => ({
                key: a.action,
                by: a.by + " · " + (labels[a.did] ?? a.did) + " × " + a.count,
                at: Date.parse(a.at),
                subject: [a.subjects?.join(", "), a.folder]
                  .filter(Boolean)
                  .join(" → "),
                status: a.status,
                undo: a.can_undo,
                filter: false,
              })),
              ...filters.events.map((e) => ({
                key: e.key,
                by: labels.filter,
                at: e.at,
                subject: [e.subject || e.message, e.folder]
                  .filter(Boolean)
                  .join(" → "),
                status: e.status,
                undo: e.status === "done",
                filter: true,
              })),
            ].sort((a, b) => b.at - a.at),
          );
      })
      .catch(() => {
        if (live) show(true);
      });
    return () => {
      live = false;
    };
  }, [id, revision]);
  async function undo(row: ActionRow) {
    wait(true);
    show(false);
    try {
      if (row.filter)
        await request("filters", { id, op: "undo", key: row.key });
      else await scopedTool(id)("undo_action", { action: row.key });
      changed();
      reload((r) => r + 1);
    } catch {
      show(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="deskCard">
      <div className="deskLine">
        <b>
          {t("Clara and filters", "Clara y filtros")} · {items.length}
        </b>
        <button
          disabled={busy}
          onClick={() => {
            show(false);
            reload((r) => r + 1);
          }}
        >
          {t("Refresh", "Actualizar")}
        </button>
      </div>
      {error && (
        <small role="alert">
          {t(
            "Check the mailbox and refresh.",
            "Comprueba la cuenta y actualiza.",
          )}
        </small>
      )}
      {items.map((r) => (
        <div className="historyChange" key={r.key}>
          <span>
            <b>{r.by}</b> · {new Date(r.at).toLocaleString(t("en", "es"))}
            <br />
            {r.subject}
          </span>
          {r.undo ? (
            <button disabled={busy} onClick={() => void undo(r)}>
              {t("Undo", "Deshacer")}
            </button>
          ) : (
            <small>
              {r.status === "undone"
                ? t("Undone", "Deshecho")
                : r.status === "done"
                  ? t("Done", "Hecho")
                  : t("Check server", "Verifica en el servidor")}
            </small>
          )}
        </div>
      ))}
    </div>
  );
}
