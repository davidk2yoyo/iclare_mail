// SPDX-License-Identifier: Apache-2.0
import { useState, useEffect } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUp,
  Bot,
  BotMessageSquare,
  ChevronDown,
  CircleCheck,
  Inbox,
  Mails,
  Orbit,
  Plus,
  Plug,
  Settings2,
  Sparkles,
  Workflow,
  Archive,
  Search,
} from "lucide-react";
import { request, type Account } from "./MailConnections";
import type { Tr } from "./AiSession";
import type { Row } from "./MailFolders";
import { pendingChats } from "./MailChat";
import { Dictation } from "./Dictation";
import type { AiPart } from "./AiCenter";

export type Space =
  | "home"
  | "mail"
  | "agents"
  | "automation"
  | "activity"
  | "approval"
  | "integrations";
export function titles(t: Tr) {
  return {
    home: t("Command Center", "Centro de comandos"),
    mail: t("Mail", "Correo"),
    agents: t("Agents", "Agentes"),
    automation: t("Automations", "Automatizaciones"),
    integrations: t("Integrations", "Integraciones"),
    activity: t("Activity", "Actividad"),
    approval: t("Approvals", "Aprobaciones"),
  };
}
type Navigation = {
  go: (view: Space) => void;
  view: Space;
  t: Tr;
  settings: (part?: AiPart) => void;
  account: Account;
};
export function WorkspaceLinks({ go, t, settings, account, view }: Navigation) {
  const [count, set] = useState(0);
  useEffect(() => {
    if (account.kind !== "imap") return;
    let live = true;
    const check = () =>
      void request<{ events: { status: string }[] }>("workflows", {
        op: "list",
        id: account.id,
      })
        .then((s) => {
          if (live)
            set(
              s.events.filter((e) => e.status === "pending").length +
                pendingChats(account.id),
            );
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 12000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [account.id, view]);
  function link(k: Space, Icon: typeof Bot) {
    return (
      <button aria-pressed={view === k} onClick={() => go(k)}>
        <Icon size={17} />
        <span>{titles(t)[k]}</span>
        {k === "approval" && count > 0 && <b>{count}</b>}
      </button>
    );
  }
  return (
    <>
      <h3 className="spaceTitle">{t("Workspace", "Espacio de trabajo")}</h3>
      {link("agents", Bot)}
      {link("automation", Workflow)}
      {link("approval", CircleCheck)}
      <button onClick={() => settings("clara")}>
        <Settings2 size={17} />
        {t("AI settings", "Ajustes de IA")}
      </button>
      {link("integrations", Plug)}
      {link("activity", Activity)}
    </>
  );
}
export function WorkspaceHome({
  go,
  t,
  view,
  all,
  imap,
}: Pick<Navigation, "go" | "t" | "view"> & {
  all?: () => void;
  imap: boolean;
}) {
  return (
    <>
      <button aria-pressed={view === "home"} onClick={() => go("home")}>
        <Orbit size={17} />
        {titles(t).home}
      </button>
      {all && (
        <button onClick={all}>
          <Mails size={17} />
          {t("Unified mail", "Correo unificado")}
        </button>
      )}
      {!imap && (
        <button aria-pressed={view === "mail"} onClick={() => go("mail")}>
          <Inbox size={17} />
          {t("Inbox", "Entrada")}
        </button>
      )}
    </>
  );
}
export function agents(t: Tr) {
  return [
    [
      t("Inbox Agent", "Agente de entrada"),
      "inbox",
      t(
        "Classify and summarize incoming mail",
        "Clasifica y resume el correo entrante",
      ),
      "",
      "classify,summary",
    ],
    [
      t("Finance Agent", "Agente de finanzas"),
      "finance",
      t(
        "Extract invoice details and remind me",
        "Extrae datos de facturas y crea recordatorios",
      ),
      "factura|invoice",
      "extract,remind,label",
    ],
    [
      t("Follow-up Agent", "Agente de seguimiento"),
      "follow",
      t(
        "Remind me of unanswered messages",
        "Recuérdame los correos sin respuesta",
      ),
      "",
      "remind",
    ],
    [
      t("Sales Agent", "Agente de ventas"),
      "finance",
      t(
        "Flag new leads and draft replies",
        "Destaca oportunidades y prepara respuestas",
      ),
      "proposal|quote|propuesta|cotización",
      "star,reply",
    ],
    [
      t("Support Agent", "Agente de soporte"),
      "inbox",
      t(
        "Prepare replies to support requests",
        "Prepara respuestas a consultas de soporte",
      ),
      "support|soporte|ayuda|help",
      "reply",
    ],
    [
      t("Executive Agent", "Agente ejecutivo"),
      "orbit",
      t("Prepare a weekly digest", "Prepara un resumen semanal"),
      "",
      "summary,report",
    ],
    [
      t("Research Agent", "Agente de investigación"),
      "follow",
      t("Summarize research updates", "Resume novedades de investigación"),
      "research|investigación",
      "summary",
    ],
    [
      t("Custom agent", "Agente personalizado"),
      "mark",
      t("Choose conditions and actions", "Elige condiciones y acciones"),
      "",
      "star",
    ],
  ].map(([name, icon, description, match, steps], i) => ({
    name,
    icon,
    description,
    match,
    steps: steps.split(","),
    trigger: i === 2 ? "delay" : i === 5 ? "friday" : "arrival",
    target: steps.split(",").includes("label") ? t("Invoices", "Facturas") : "",
    es: t("en", "es") === "es",
  }));
}
export type AgentPreset = ReturnType<typeof agents>[number];
const wave = (
  <svg
    className="spaceWave"
    viewBox="0 0 1400 240"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {Array.from({ length: 43 }, (_, i) => (
      <path
        key={i}
        d={
          "M-10 " +
          (24 + 2.9 * i) +
          " C 218 " +
          (32 + 2 * i) +
          " 228 " +
          (272 - i * 1.25) +
          " 527 " +
          (183 - i * 1.9) +
          " S 810 " +
          (7 + 2 * i) +
          " 1050 " +
          (104 + i * 1.6) +
          " S 1300 " +
          (157 + i * 2) +
          " 1430 " +
          (64 + i * 1.25)
        }
      />
    ))}
  </svg>
);
export function CommandCenter({
  account,
  go,
  t,
  view,
  settings,
  rows,
  open,
  ask,
  create,
  privateList,
}: Navigation & {
  rows: Row[];
  open: (row: Row) => void;
  ask: (text: string) => void;
  create: (p: AgentPreset) => void;
  privateList: boolean;
}) {
  const [text, type] = useState(""),
    [role, setRole] = useState(0);
  const list = agents(t);
  const address = account.address.split("@")[0].replace(/[._-]/g, " ");
  const priority = rows.filter((r) => r.flagged || r.follow);
  const unread = rows.filter((r) => r.unread);
  const hour = new Date().getHours();
  const hello =
    hour < 12
      ? t("Good morning", "Buenos días")
      : hour < 19
        ? t("Good afternoon", "Buenas tardes")
        : t("Good evening", "Buenas noches");
  const shortcuts = [
    [Sparkles, t("Summarize priority emails", "Resumir correos prioritarios")],
    [Archive, t("Archive newsletters", "Archivar boletines")],
    [Search, t("Find follow-ups", "Buscar pendientes")],
  ] as const;
  const submit = (v: string) => {
    if (v.trim()) {
      ask(
        (role ? list[role].name + " · " + list[role].description + ". " : "") +
          v.trim(),
      );
      type("");
    }
  };
  const hub = view === "agents";
  return (
    <div className={"spaceCanvas" + (hub ? " agentHub" : "")}>
      {!hub && wave}
      <div className="spaceBody">
        {!hub && (
          <>
            <img className="spaceOrbit" alt="" src="/brand/orbit.svg" />
            <h1>
              {hello},{" "}
              <span>{address[0]?.toUpperCase() + address.slice(1)}</span>
            </h1>
            <div className="spaceStats">
              <b>{unread.length}</b> {t("unread", "sin leer")} <span>·</span>{" "}
              <b>{priority.length}</b> {t("priority", "prioritarios")}
            </div>
            <form
              className="spacePrompt"
              onSubmit={(e) => {
                e.preventDefault();
                submit(text);
              }}
            >
              <textarea
                value={text}
                aria-label={t("Ask Clara", "Pregúntale a Clara")}
                placeholder={t(
                  "Ask Clara to find, summarize or organize your mail…",
                  "Pídele a Clara que busque, resuma u organice tu correo…",
                )}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    submit(text);
                  }
                }}
              />
              <div className="spaceToolbar">
                <button
                  type="button"
                  title={t("New automation", "Nueva automatización")}
                  onClick={() => go("automation")}
                >
                  <Plus />
                </button>
                <label>
                  <BotMessageSquare />
                  <select
                    value={role}
                    aria-label={t("Assistant profile", "Perfil del asistente")}
                    onChange={(e) => setRole(Number(e.target.value))}
                  >
                    {list.slice(0, -1).map((a, i) => (
                      <option key={i} value={i}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
                <button
                  className="aiShortcut"
                  type="button"
                  onClick={() => settings("clara")}
                  title={t("AI settings", "Ajustes de IA")}
                >
                  <Settings2 />
                  <span>{t("AI settings", "Ajustes de IA")}</span>
                </button>
                <Dictation
                  tr={t}
                  insert={(s) => type((v) => [v, s].filter(Boolean).join(" "))}
                />
                <button
                  type="submit"
                  className="spaceSend"
                  aria-label={t("Ask", "Consultar")}
                >
                  <ArrowUp />
                </button>
              </div>
            </form>
            <div className="spaceChips">
              {shortcuts.map(([Icon, label]) => (
                <button key={label} onClick={() => submit(label)}>
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="spaceCards">
          {!hub && (
            <section>
              <button className="spaceHeading" onClick={() => go("mail")}>
                {priority.length
                  ? t("Priority inbox", "Prioritarios")
                  : t("Recent mail", "Correo reciente")}
                <ArrowRight />
              </button>
              {(priority.length ? priority : rows).slice(0, 3).map((r) => (
                <button className="spaceRow" key={r.id} onClick={() => open(r)}>
                  <i>{privateList ? "•" : r.from.slice(0, 1).toUpperCase()}</i>
                  <span>
                    <b>
                      {privateList
                        ? t("Private message", "Correo privado")
                        : r.from}
                    </b>
                    <small>{privateList ? "••••" : r.subject}</small>
                  </span>
                  <time>
                    {r.date
                      ? new Date(r.date).toLocaleDateString(t("en", "es"), {
                          month: "short",
                          day: "numeric",
                        })
                      : ""}
                  </time>
                </button>
              ))}
              {!rows.length && (
                <p>{t("No recent messages", "Sin correos recientes")}</p>
              )}
            </section>
          )}
          <section>
            {hub ? (
              <>
                <h2>{titles(t).agents}</h2>
                <p>
                  {t(
                    "Choose a template to configure it for",
                    "Elige una plantilla para configurarla en",
                  )}{" "}
                  {account.address}
                </p>
              </>
            ) : (
              <button className="spaceHeading" onClick={() => go("agents")}>
                {t("Your agents", "Tus agentes")}
                <ArrowRight />
              </button>
            )}
            <div className="agentTemplates">
              {list.slice(0, hub ? list.length : 3).map((a) => (
                <button
                  key={a.name}
                  className="spaceRow"
                  onClick={() => create(a)}
                >
                  <img src={"/brand/" + a.icon + ".svg"} alt="" />
                  <span>
                    <b>{a.name}</b>
                    <small>{a.description}</small>
                  </span>
                  {hub && <ArrowRight />}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
