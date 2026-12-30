import { Onboarding, setupKey, readSetup } from "./Onboarding";
import { LiveMail } from "./LiveMail";
import { sample } from "./live-sample";
import { AccountsPanel, Badge } from "./AccountsPanel";
import { syncDemo } from "./delta";
import { Organize } from "./Organize";
import { RefreshCw, Folder, FolderInput, Tag } from "lucide-react";
import { MessageBody } from "./MessageBody";
import { contactsFor, storeMessage, conversation, type Draft } from "./outbox";
import { lazy, Suspense } from "react";
const DraftEditor = lazy(() => import("./DraftEditor"));
import { Studio, Connections } from "./Studio";
import { view, addIdentity, upgrade } from "./accounts";
import { Palette, AtSign, SlidersHorizontal } from "lucide-react";

import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  PanelLeft,
  SquarePen,
  Inbox,
  Star,
  Archive,
  Trash2,
  Bot,
  Activity,
  Settings,
  Search,
  Moon,
  Sun,
  Sparkles,
  ArrowUp,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Plus,
  MailOpen,
  Mail,
  Download,
  Check,
  Undo2,
  Ellipsis,
  MessageSquare,
  Reply,
  Clock3,
  X,
} from "lucide-react";
import { AiCenter } from "./AiCenter";
import { SymbolIcon, type Glyph } from "./Icons";
import { AiSession, useAi } from "./AiSession";
import { isProvider, names } from "./ai-contract";
import {
  interpret,
  prompts,
  propose,
  execute,
  undo,
  reversible,
} from "./core.ts";
import type { Mail as Message, Plan, Operation } from "./core.ts";
import { openStore, cache, provider, initial } from "./provider.ts";
import type { Local } from "./provider.ts";
import { Avatar, IconButton as Btn, Modal, Waves } from "./ui";
import { labels } from "./i18n";
import "./style.css";
import "./account.css";
import "./composer.css";
import "./assistant.css";
import "./mail-polish.css";
import { Dictation } from "./Dictation";
import { ReadingAssistant } from "./WritingAssistant";
const nav: [string, Glyph][] = [
  ["home", "atom"],
  ["live", "mail-check"],
  ["inbox", "inbox"],
  ["star", "star"],
  ["drafts", "file-pencil"],
  ["sent", "send"],
  ["archive", "archive"],
  ["trash", "trash"],
  ["agents", "robot"],
  ["rules", "automation"],
  ["ai", "brain-ai"],
  ["connections", "plug"],
  ["activity", "activity"],
];
const categories = ["work", "finance", "follow", "news"];
const agents = ["assistant", "bills", "reminder"];
const icons = ["inbox", "finance", "follow"];
const download = (file: Blob, name: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function App({ db, data }: { db?: IDBDatabase; data: Local }) {
  const [local, setLocal] = useState(data),
    [lang, setLang] = useState(
      Number(
        localStorage.lang
          ? localStorage.lang === "es"
          : navigator.language.startsWith("es"),
      ),
    ),
    [dark, theme] = useState(localStorage.theme === "dark");
  const [setup, setSetup] = useState(readSetup);
  const [privateList, hideList] = useState(localStorage.privateList === "yes");
  function changePrivacy(value: boolean) {
    localStorage.privateList = value ? "yes" : "no";
    hideList(value);
  }
  const [page, setPage] = useState("home"),
    [modal, show] = useState(""),
    [drawer, toggle] = useState(false),
    [small, collapse] = useState(false);
  const [query, search] = useState(""),
    [filter, filterBy] = useState("all"),
    [current, select] = useState(""),
    [checked, check] = useState<string[]>([]);
  const [agent, pick] = useState(0),
    [prompt, type] = useState(""),
    [answer, setAnswer] = useState<string | null>(null),
    [menu, setMenu] = useState("");
  const [plan, preview] = useState<Plan>(),
    [chosen, choose] = useState<string[]>([]),
    [note, write] = useState("");
  const [narrow, restrict] = useState(""),
    [withFile, attachments] = useState(false),
    [advanced, expand] = useState(false);
  const [draft, edit] = useState<Draft>({
    account: "personal",
    from: "",
    subject: "",
    body: "",
    id: "",
  });
  const [toast, notify] = useState(""),
    [offline, fail] = useState(!db),
    [width, resize] = useState(380);
  const input = useRef<HTMLTextAreaElement>(null);
  const { box, notes, accounts, active } = local;
  const { mail, log } = view(box, active);
  const identity = (id: string) => accounts.find((a) => a.id === id)!;
  const account = identity(active);
  const senders = accounts.filter(
    (a) => a.id !== "all" && (active === "all" || a.id === active),
  );
  const all = active === "all";
  const collections = (local.collections ?? []).filter(
    (c) => all || c.account === active,
  );
  const custom = collections.find((c) => c.id === page);
  const marker = (m: Message) =>
    all ? (
      <span
        className="accountDot"
        title={identity(m.account).address}
        aria-label={identity(m.account).address}
        style={{ background: identity(m.account).color }}
      />
    ) : null;
  function resetFilters() {
    restrict("");
    attachments(false);
    expand(false);
  }
  function switchAccount(id: string) {
    if (!setData({ ...local, active: id })) return;
    go(custom ? "inbox" : page);
    preview(undefined);
    choose([]);
    notify("");
  }

  const tr = (en: string, es: string) => (lang ? es : en),
    t = (k: string) => labels[k]?.[lang] ?? k;
  const act = (k: string) => (labels[k + "Action"] ? t(k + "Action") : t(k));
  const locale = lang ? "es" : "en",
    time = (n: number) =>
      new Intl.DateTimeFormat(locale, {
        hour: "numeric",
        minute: "2-digit",
      }).format(n);
  const inbox = mail.filter((m) => m.folder === "inbox"),
    unread = inbox.filter((m) => m.unread).length,
    priority = inbox.filter((m) => m.star);
  const match = (m: Message) =>
    [m.subject, m.from, m.body, identity(m.account).address]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  const rows = mail
    .filter(
      (m) =>
        (!withFile || m.id === "3" || m.files?.length) &&
        [m.from, m.subject, m.body, identity(m.account).address]
          .join(" ")
          .toLowerCase()
          .includes(narrow.trim().toLowerCase()),
    )
    .filter((m) =>
      page.startsWith("tag:")
        ? m.tags?.includes(page) && m.folder !== "trash"
        : categories.includes(page)
          ? m.label === page && m.folder !== "trash"
          : page === "star"
            ? m.star && m.folder !== "trash"
            : page === m.folder,
    )
    .filter(
      (m) => filter === "all" || (filter === "unread" ? m.unread : m.star),
    );
  const selected = rows.find((m) => m.id === current) ?? rows[0];
  useEffect(() => {
    write("");
  }, [selected?.id]);
  const isHome = page === "home",
    isAgent = page === "agents",
    isMail =
      !isHome &&
      !isAgent &&
      !["activity", "ai", "connections", "rules", "live"].includes(page);
  useEffect(() => {
    if (page === "connections" && current === "mailSetup")
      document.getElementById("mailSetup")?.scrollIntoView({ block: "start" });
  }, [page, current]);
  const agentName = t(agents[agent]);
  const suggestions =
    agent === 1 ? [1, 5, 0] : agent === 2 ? [2, 3, 4] : [3, 0, 2];
  const response = answer === null ? null : interpret(answer, mail);
  const usage = new Blob([JSON.stringify(local)]).size;
  const setData = (value: Local, onSaved?: () => void) => {
    if (new Blob([JSON.stringify(value)]).size > value.quota * 1048576) {
      notify(tr("Demo quota exceeded", "Cuota excedida"));
      return false;
    }
    setLocal(value);
    if (db)
      cache(db, value)
        .then(() => onSaved?.())
        .catch(() => fail(true));
    return true;
  };
  const close = () => {
    show("");
    search("");
    setMenu("");
  };
  function go(k: string, id = "") {
    close();
    resetFilters();
    setPage(k);
    toggle(false);
    check([]);
    filterBy("all");
    select(id);
    setAnswer(null);
    type("");
    write("");
  }
  function open(m: Message) {
    go(m.folder, m.id);
  }
  function agentPage(i: number) {
    pick(i);
    go("agents");
  }
  function palette() {
    search("");
    show("search");
    toggle(false);
  }
  function compose(m?: Message, suggestion = "") {
    edit(
      m?.folder === "drafts"
        ? m
        : {
            id: "",
            account: m?.account ?? senders[0].id,
            from: m?.from ?? "",
            replyTo: m?.replyTo ?? m?.id,
            body: suggestion,
            subject: m ? "Re: " + m.subject.replace(/^re: */i, "") : "",
          },
    );
    show("compose");
  }
  function review(action: Operation, targets: Message[], actor = "you") {
    const p = propose(action, targets, actor);
    preview(p);
    choose(targets.map((m) => m.id));
    show("plan");
  }
  function commit(p: Plan, ids: string[]) {
    try {
      if (
        setData({ ...local, box: execute(box, p, ids, active) }, () =>
          notify(t("done") + " · " + ids.length),
        )
      ) {
        close();
        check([]);
        setAnswer(null);
      }
    } catch {
      notify(
        tr(
          "Messages changed. Review again.",
          "Los mensajes cambiaron. Vuelve a revisar.",
        ),
      );
    }
  }
  function quick(op: Operation, m: Message) {
    commit(propose(op, [m], "you"), [m.id]);
  }
  function run(q: string) {
    toggle(false);
    check([]);
    select("");
    if (!q.trim()) return;
    const result = interpret(q, mail);
    setMenu("");
    setAnswer(q);
    type("");
    setPage("agents");
    if (result?.action && result.rows.length)
      review(result.action, result.rows, agents[agent]);
  }
  function save(m: Message) {
    const next = storeMessage(
      box,
      m,
      senders.map((a) => a.id),
    );
    if (
      !setData({ ...local, box: next }, () =>
        notify(
          m.folder === "sent"
            ? tr("Simulated send · Local only", "Envío simulado · Solo local")
            : tr("Draft saved", "Borrador guardado"),
        ),
      )
    )
      return false;
    open(m);
    return true;
  }
  function syncInbox() {
    const value = syncDemo(local);
    const count = value.box.mail.length - box.mail.length;
    if (!count && value === local) {
      notify(tr("Demo inbox up to date", "Bandeja de prueba al día"));
      return;
    }
    if (
      setData(value, () =>
        notify(tr("Demo · New messages: ", "Demo · Mensajes nuevos: ") + count),
      )
    )
      go("inbox");
  }
  function changeTheme() {
    localStorage.theme = dark ? "light" : "dark";
    theme(!dark);
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.lang = locale;
  }, [lang]);
  useEffect(() => {
    if (setup) return;
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!modal) palette();
        else if (modal === "search") close();
      }
      if (e.key === "Escape" && !modal) {
        setMenu("");
        toggle(false);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, setup]);
  useEffect(() => {
    if (toast) {
      const h = setTimeout(() => notify(""), 3400);
      return () => clearTimeout(h);
    }
  }, [toast]);
  const listItem = ([key, glyph]: [string, Glyph]) => (
    <button
      key={key}
      className={page === key ? "active" : ""}
      onClick={() => go(key)}
    >
      <SymbolIcon name={glyph} />
      {t(key)}
      {["inbox", "drafts"].includes(key) && (
        <small>
          {key === "inbox"
            ? unread
            : mail.filter((m) => m.folder === "drafts").length}
        </small>
      )}
    </button>
  );
  const avatarList = (items: Message[]) =>
    items.length ? (
      items.map((m) => (
        <button className="row" key={m.id} onClick={() => open(m)}>
          <Avatar name={m.from} />
          <span className="grow">
            <b>
              {marker(m)}
              {m.from}
            </b>
            <span>{m.subject}</span>
          </span>
          <time>{time(m.date)}</time>
          <ChevronRight />
        </button>
      ))
    ) : (
      <p>{t("empty")}</p>
    );
  const pickAgents = agents.map((k, i) => (
    <button key={k} className="row" onClick={() => agentPage(i)}>
      <img width="40" src={"/brand/" + icons[i] + ".svg"} alt="" />
      <span className="grow">
        <b>{t(k)}</b>
        <span>
          {
            [
              tr("Organize and summarize mail", "Organiza y resume correo"),
              tr("Track invoices and payments", "Revisa facturas y pagos"),
              tr(
                "Find conversations to revisit",
                "Busca respuestas pendientes",
              ),
            ][i]
          }
        </span>
      </span>
      <ChevronRight />
    </button>
  ));
  const agentPanel = (
    <section className="glass card">
      <div className="line">
        <h2>{tr("Your agents", "Tus agentes")}</h2>
        <Btn label={t("agents")} onClick={() => agentPage(agent)}>
          <ArrowRight />
        </Btn>
      </div>
      {pickAgents}
    </section>
  );
  const name = (k: string) => (k === "you" ? t("you") : t(k));
  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? tr("Good morning", "Buenos días")
      : hour < 18
        ? tr("Good afternoon", "Buenas tardes")
        : tr("Good evening", "Buenas noches");
  const { profile } = useAi();
  const models =
    profile && isProvider(profile.writer)
      ? names[profile.writer]
      : tr("AI settings", "Configurar IA");
  if (setup)
    return (
      <Onboarding
        initial={setup}
        data={local}
        save={setData}
        tr={tr}
        t={t}
        lang={lang}
        setLang={setLang}
        dark={dark}
        changeTheme={changeTheme}
        privateList={privateList}
        changePrivacy={changePrivacy}
        offline={offline}
        finish={(destination) => {
          localStorage.setItem(setupKey, "done");
          setSetup(null);
          go(destination);
        }}
      />
    );
  return (
    <div
      className={
        "app " +
        (account.color !== "#3175fa" ? "tinted " : "") +
        (dark ? "dark " : "") +
        (small ? "mini " : "") +
        (drawer ? "drawer" : "")
      }
      style={{ "--tint": account.color } as React.CSSProperties}
      onClick={() => setMenu("")}
    >
      {drawer && (
        <button
          className="shade"
          aria-label={t("close")}
          onClick={() => toggle(false)}
        />
      )}
      <aside>
        <button className="brand" onClick={() => go("home")}>
          <img src="/brand/mark.svg" alt="" />
          iClare<span>Mail</span>
        </button>
        <button
          className="primary compose"
          onClick={() => {
            if (page === "live") {
              toggle(false);
              document.getElementById("liveWrite")?.click();
            } else compose();
          }}
        >
          <SquarePen />
          {t("compose")}
        </button>
        <nav>
          {nav.slice(0, 8).map(listItem)}
          <h3>{tr("Workspace", "Espacio")}</h3>
          {nav.slice(8).map(listItem)}
          <h3>{tr("Labels", "Etiquetas")}</h3>
          {categories.map((k) => (
            <button
              className={page === k ? "active" : ""}
              key={k}
              onClick={() => go(k)}
            >
              <i className={"dot " + k} />
              {t(k)}
            </button>
          ))}
          {collections.map((c) => (
            <button
              key={c.id}
              className={page === c.id ? "active" : ""}
              onClick={() => go(c.id)}
              title={identity(c.account).address}
            >
              {c.id.startsWith("tag:") ? <Tag /> : <Folder />}
              <span className="collectionName">{c.name}</span>
              {all && (
                <i
                  className="accountDot"
                  style={{ background: identity(c.account).color }}
                  aria-label={identity(c.account).address}
                />
              )}
            </button>
          ))}
        </nav>
        <footer>
          <button onClick={() => show("settings")}>
            <Settings />
            {t("settings")}
          </button>
          <button className="profile" onClick={() => show("accounts")}>
            <Badge identity={account} />
            <span className="grow">
              <b>{all ? t("unified") : account.name}</b>
              <span>
                {account.address || accounts.length - 1 + " " + t("mailboxes")}
              </span>
            </span>
            <Ellipsis />
          </button>
        </footer>
      </aside>
      <main>
        <header>
          <Btn
            label={t("menu")}
            onClick={() =>
              window.innerWidth <= 950 ? toggle(!drawer) : collapse(!small)
            }
          >
            <PanelLeft />
          </Btn>
          <strong>{custom?.name ?? t(page)}</strong>
          {page === "live" ? (
            <button
              aria-label={tr("Set up accounts", "Configurar cuentas")}
              className="liveSetup"
              onClick={() => go("connections", "mailSetup")}
            >
              <SymbolIcon name="mail-cog" />
              <span>{tr("Set up accounts", "Configurar cuentas")}</span>
            </button>
          ) : (
            <>
              <button
                className="accountSwitch"
                aria-label={t("accounts")}
                title={account.address || t("unified")}
                onClick={() => show("accounts")}
              >
                <Badge identity={account} />
                <span>{account.address || t("unified")}</span>
                <ChevronDown />
              </button>
              <button className="search" onClick={palette}>
                <Search />
                <span>
                  {tr("Search or run a command", "Buscar o ejecutar")}
                </span>
                <kbd>⌘ K</kbd>
              </button>
              <button className="demo" onClick={() => show("demo")}>
                <i />
                {t("demo")}
              </button>
            </>
          )}
          <Btn label={t("appearance")} onClick={changeTheme}>
            {dark ? <Sun /> : <Moon />}
          </Btn>
          <Btn label={t("activity")} onClick={() => go("activity")}>
            <Activity />
          </Btn>
        </header>
        {offline && (
          <div role="alert">
            {tr(
              "Storage unavailable. Changes may be temporary.",
              "Sin almacenamiento. Cambios temporales.",
            )}
          </div>
        )}
        {(isHome || isAgent) && (
          <div className="dashboard">
            <Waves />
            <div className="wrap">
              <div className="hero">
                <img
                  className={isHome && account.logo ? "orb customOrb" : "orb"}
                  src={
                    isHome
                      ? account.logo || "/brand/orbit.svg"
                      : "/brand/" + icons[agent] + ".svg"
                  }
                  alt=""
                />
                <h1>
                  {isHome ? (
                    <>
                      {greeting},{" "}
                      <em>
                        {all
                          ? identity("personal").name.split(" ")[0]
                          : account.name}
                      </em>
                    </>
                  ) : (
                    agentName
                  )}
                </h1>
                <p>
                  {isHome ? (
                    <>
                      {tr("You have ", "Tienes ")}
                      <b>
                        {unread}{" "}
                        {unread === 1
                          ? tr("unread email", "correo sin leer")
                          : tr("unread emails", "correos sin leer")}
                      </b>
                      {tr(" and ", " y ")}
                      <b>
                        {priority.length}{" "}
                        {priority.length === 1
                          ? tr(
                              "priority conversation",
                              "conversación prioritaria",
                            )
                          : tr(
                              "priority conversations",
                              "conversaciones prioritarias",
                            )}
                      </b>
                      .
                    </>
                  ) : (
                    tr(
                      "Simulated agent · Review every change before it runs.",
                      "Agente simulado · Revisa cada cambio antes de ejecutarlo.",
                    )
                  )}
                </p>
                {isAgent && (
                  <button
                    className="liveAgentLink"
                    onClick={() => go("live", "agent")}
                  >
                    <SymbolIcon name="sparkles" />
                    {tr(
                      "Open unified inbox agent",
                      "Abrir agente de correo unificado",
                    )}
                    <SymbolIcon name="arrow-right" />
                  </button>
                )}
              </div>
              <div className="ask">
                <textarea
                  ref={input}
                  maxLength={300}
                  rows={2}
                  value={prompt}
                  onChange={(e) => type(e.target.value)}
                  aria-label={t("agents")}
                  placeholder={tr(
                    "Ask iClare to find, summarize, or organize your mail…",
                    "Pide a iClare buscar, resumir u organizar tu correo…",
                  )}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      run(prompt);
                    }
                  }}
                />
                <div className="controls" onClick={(e) => e.stopPropagation()}>
                  <Btn
                    label={t("options")}
                    onClick={() => setMenu(menu === "plus" ? "" : "plus")}
                  >
                    <Plus />
                  </Btn>
                  <button
                    onClick={() => setMenu(menu === "agent" ? "" : "agent")}
                  >
                    <Bot />
                    {agentName}
                    <ChevronDown />
                  </button>
                  <button
                    className="model"
                    aria-label={t("ai")}
                    onClick={() => go("ai")}
                  >
                    <SymbolIcon name="brain-ai" />
                    {models}
                  </button>
                  <Dictation
                    tr={tr}
                    label={tr("Dictate command", "Dictar comando")}
                    insert={(words) => {
                      type(
                        [prompt, words].filter(Boolean).join(" ").slice(0, 300),
                      );
                      input.current?.focus();
                    }}
                  />
                  <button
                    aria-label={tr("Run command", "Ejecutar comando")}
                    className="primary submit"
                    onClick={() =>
                      prompt.trim() ? run(prompt) : setMenu("plus")
                    }
                  >
                    <ArrowUp />
                  </button>
                  {menu && (
                    <div className="glass dropdown">
                      {menu === "agent"
                        ? pickAgents
                        : prompts.map((p) => (
                            <button
                              key={p[0]}
                              onClick={() => {
                                type(p[lang]);
                                input.current?.focus();
                                setMenu("");
                              }}
                            >
                              {p[lang]}
                            </button>
                          ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="chips">
                {suggestions.map((v, i) => {
                  const I = [Sparkles, Archive, Clock3][i];
                  return (
                    <button key={v} onClick={() => run(prompts[v][lang])}>
                      <I />
                      {prompts[v][lang]}
                    </button>
                  );
                })}
              </div>
              {answer !== null ? (
                <section className="card glass results">
                  <div className="line">
                    <h2>{answer}</h2>
                    <Btn label={t("close")} onClick={() => setAnswer(null)}>
                      <X />
                    </Btn>
                  </div>
                  {!response ? (
                    <p>
                      {tr(
                        "I couldn’t match that request. Choose a supported command with + or try “Show emails from Maya Chen”.",
                        "Elige un comando con + o prueba “Mostrar correos de Maya Chen”.",
                      )}
                    </p>
                  ) : (
                    <>
                      <p>
                        {t("results")} · {response.rows.length}
                      </p>
                      {response.rows.map((m) => (
                        <button
                          className="result"
                          key={m.id}
                          onClick={() => open(m)}
                        >
                          <b>
                            {marker(m)}
                            {m.from} · {m.subject}
                          </b>
                          <span>{m.body.split(". ")[0]}.</span>
                        </button>
                      ))}
                      {response.rows.length > 0 && (
                        <button
                          className="primary"
                          onClick={() =>
                            review(
                              response.action ?? "archive",
                              response.rows,
                              agents[agent],
                            )
                          }
                        >
                          {t("preview")} · {act(response.action ?? "archive")}
                        </button>
                      )}
                    </>
                  )}
                </section>
              ) : (
                <div className="cards">
                  <section className="glass card">
                    <div className="line">
                      <h2>
                        {t("priority")} <small>{priority.length}</small>
                      </h2>
                      <button
                        className="link"
                        onClick={() => {
                          go("inbox");
                          filterBy("star");
                        }}
                      >
                        {t("see")}
                        <ArrowRight />
                      </button>
                    </div>
                    {avatarList(priority.slice(0, 4))}
                  </section>
                  {agentPanel}
                </div>
              )}
            </div>
          </div>
        )}
        {isMail && (
          <div
            className={"workspace " + (current ? "reading" : "")}
            style={{ "--width": width + "px" } as React.CSSProperties}
          >
            <section className="messages">
              <div className="filters">
                {["all", "unread", "star"].map((f) => (
                  <button
                    className={filter === f ? "active" : ""}
                    key={f}
                    onClick={() => {
                      filterBy(f);
                      check([]);
                      select("");
                    }}
                  >
                    {f === "unread" ? tr("Unread", "Sin leer") : t(f)}
                  </button>
                ))}
                {page === "inbox" && (
                  <Btn
                    label={tr(
                      "Sync demo inbox",
                      "Sincronizar bandeja de prueba",
                    )}
                    onClick={syncInbox}
                  >
                    <RefreshCw />
                  </Btn>
                )}
                <Btn
                  label={tr("Filter mail", "Filtrar correo")}
                  onClick={() => expand(!advanced)}
                >
                  <SlidersHorizontal
                    className={narrow || withFile ? "accent" : ""}
                  />
                </Btn>
              </div>
              {(advanced || narrow || withFile) && (
                <div className="narrow">
                  <input
                    type="search"
                    aria-label={tr("Filter messages", "Filtrar mensajes")}
                    placeholder={tr(
                      "Sender, subject, account…",
                      "Remitente, asunto, cuenta…",
                    )}
                    value={narrow}
                    onChange={(e) => {
                      restrict(e.target.value);
                      check([]);
                      select("");
                    }}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={withFile}
                      onChange={(e) => {
                        attachments(e.target.checked);
                        check([]);
                        select("");
                      }}
                    />
                    {tr("With attachments", "Con adjuntos")}
                  </label>
                  <Btn
                    label={t("close")}
                    onClick={() => {
                      resetFilters();
                      check([]);
                    }}
                  >
                    <X />
                  </Btn>
                </div>
              )}
              {checked.length > 0 && (
                <div className="tools">
                  <span>{checked.length}</span>
                  <Btn
                    label={act("archive")}
                    onClick={() =>
                      review(
                        "archive",
                        rows.filter((m) => checked.includes(m.id)),
                      )
                    }
                  >
                    <Archive />
                  </Btn>
                  <Btn
                    label={act("trash")}
                    onClick={() =>
                      review(
                        "trash",
                        rows.filter((m) => checked.includes(m.id)),
                      )
                    }
                  >
                    <Trash2 />
                  </Btn>
                  <Btn label={t("cancel")} onClick={() => check([])}>
                    <X />
                  </Btn>
                </div>
              )}
              {!rows.length && <p>{t("empty")}</p>}
              {rows.map((m) => (
                <div
                  className={"item " + (m === selected ? "selected" : "")}
                  key={m.id}
                >
                  <input
                    type="checkbox"
                    aria-label={privateList ? m.from : m.subject}
                    checked={checked.includes(m.id)}
                    onChange={(e) =>
                      check(
                        e.target.checked
                          ? [...checked, m.id]
                          : checked.filter((id) => id !== m.id),
                      )
                    }
                  />
                  <button
                    onClick={() => {
                      select(m.id);
                      write("");
                    }}
                  >
                    <span className="line">
                      <b>
                        {marker(m)}
                        {m.unread && <i className="dot work" />}
                        {m.from}
                      </b>
                      <time>{time(m.date)}</time>
                    </span>
                    <strong>
                      {privateList
                        ? tr("Subject hidden", "Asunto oculto")
                        : m.subject}
                    </strong>
                    {!privateList && <span>{m.body}</span>}
                  </button>
                  <Btn
                    label={m.star ? t("unstar") : act("star")}
                    onClick={() => quick(m.star ? "unstar" : "star", m)}
                  >
                    <Star className={m.star ? "gold" : ""} />
                  </Btn>
                </div>
              ))}
            </section>
            <div
              role="separator"
              aria-label={tr("Panel width", "Ancho")}
              aria-orientation="vertical"
              aria-valuenow={width}
              aria-valuemin={290}
              aria-valuemax={560}
              tabIndex={0}
              className="resize"
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  resize(
                    Math.max(
                      290,
                      Math.min(
                        560,
                        e.clientX -
                          e.currentTarget.parentElement!.getBoundingClientRect()
                            .left,
                      ),
                    ),
                  );
              }}
              onKeyDown={(e) =>
                resize(
                  Math.min(
                    560,
                    Math.max(
                      290,
                      width +
                        (e.key === "ArrowRight"
                          ? 10
                          : e.key === "ArrowLeft"
                            ? -10
                            : 0),
                    ),
                  ),
                )
              }
            />
            {selected && (
              <article>
                <div className="tools">
                  <button className="back" onClick={() => select("")}>
                    <ArrowLeft />
                    {t("back")}
                  </button>
                  <Btn
                    label={selected.unread ? t("read") : t("unread")}
                    onClick={() =>
                      quick(selected.unread ? "read" : "unread", selected)
                    }
                  >
                    {selected.unread ? <MailOpen /> : <Mail />}
                  </Btn>
                  {selected.folder === "inbox" ? (
                    <Btn
                      label={act("archive")}
                      onClick={() => quick("archive", selected)}
                    >
                      <Archive />
                    </Btn>
                  ) : (
                    !["drafts", "sent"].includes(selected.folder) && (
                      <button onClick={() => quick("inbox", selected)}>
                        <Inbox />
                        {act("inbox")}
                      </button>
                    )
                  )}
                  <Btn label={t("organize")} onClick={() => show("organize")}>
                    <FolderInput />
                  </Btn>
                  {selected.folder !== "trash" && (
                    <Btn
                      label={act("trash")}
                      onClick={() => review("trash", [selected])}
                    >
                      <Trash2 />
                    </Btn>
                  )}
                  <Btn
                    label={selected.star ? t("unstar") : act("star")}
                    onClick={() =>
                      quick(selected.star ? "unstar" : "star", selected)
                    }
                  >
                    <Star className={selected.star ? "gold" : ""} />
                  </Btn>
                </div>
                <h2>{selected.subject}</h2>
                {!!selected.tags?.length && (
                  <div className="tagList">
                    {collections
                      .filter((c) => selected.tags?.includes(c.id))
                      .map((c) => (
                        <button
                          key={c.id}
                          onClick={() => go(c.id, selected.id)}
                        >
                          <Tag />
                          {c.name}
                        </button>
                      ))}
                  </div>
                )}
                <button
                  className="mailAddress"
                  onClick={() => show("accounts")}
                >
                  <Badge identity={identity(selected.account)} />
                  {identity(selected.account).address}
                  <ChevronDown />
                </button>
                <div className="row">
                  <Avatar name={selected.from} />
                  <div className="grow">
                    <b>{selected.from}</b>
                    <span>
                      {selected.folder === "sent" ||
                      selected.folder === "drafts"
                        ? t("to")
                        : tr("to me", "para mí")}
                    </span>
                  </div>
                  <time>{new Date(selected.date).toLocaleString(locale)}</time>
                </div>
                {(selected.folder === "drafts" ||
                  selected.folder === "sent") && (
                  <>
                    {selected.cc && <p>Cc · {selected.cc}</p>}
                    {selected.bcc && (
                      <p>
                        {tr("Bcc", "Cco")} · {selected.bcc}
                      </p>
                    )}
                  </>
                )}
                {selected.body.trim() &&
                  !["drafts", "sent", "trash"].includes(selected.folder) && (
                    <ReadingAssistant
                      key={selected.id}
                      message={selected}
                      tr={tr}
                      reply={(text) => compose(selected, text)}
                    />
                  )}
                {selected.history && (
                  <details className="thread">
                    <summary>
                      {tr("Previous messages", "Mensajes anteriores")} (
                      {selected.history.length})
                    </summary>
                    {selected.history.map((h, i) => (
                      <div key={i}>
                        <b>{h.name}</b>
                        <p>{h.text}</p>
                      </div>
                    ))}
                  </details>
                )}
                {conversation(mail, selected).map((m) => (
                  <details className="thread" key={m.id}>
                    <summary>
                      {m.folder === "sent" ? t("you") : m.from} ·{" "}
                      {new Date(m.date).toLocaleString(locale)}
                    </summary>
                    {m.history?.map((h, i) => (
                      <div key={i}>
                        <b>{h.name}</b>
                        <p>{h.text}</p>
                      </div>
                    ))}
                    <MessageBody value={m} tr={tr} />
                  </details>
                ))}
                <MessageBody value={selected} tr={tr} />
                {selected.id === "3" && (
                  <button
                    onClick={async () =>
                      download(await provider.attachment("3"), "1042.txt")
                    }
                  >
                    <Download />
                    1042.txt
                  </button>
                )}
                <button className="outline" onClick={() => compose(selected)}>
                  <Reply />
                  {selected.folder === "drafts"
                    ? t("compose")
                    : tr("Reply", "Responder")}
                </button>
                <div className="notes">
                  <h2>
                    <MessageSquare />
                    {t("notes")}
                  </h2>
                  {notes[selected.id]?.map((n, i) => (
                    <p key={i}>{n}</p>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (
                        note.trim() &&
                        setData({
                          ...local,
                          notes: {
                            ...notes,
                            [selected.id]: [
                              ...(notes[selected.id] ?? []),
                              note,
                            ],
                          },
                        })
                      )
                        write("");
                    }}
                  >
                    <input
                      value={note}
                      onChange={(e) => write(e.target.value)}
                      placeholder={tr("Only visible to you", "Solo para ti")}
                      aria-label={t("notes")}
                    />
                    <button>{t("add")}</button>
                  </form>
                </div>
              </article>
            )}
          </div>
        )}
        {page === "rules" && (
          <Studio
            key={active}
            data={local}
            store={setData}
            t={t}
            tr={tr}
            run={(rule, items) => review(rule.action, items, "workflow")}
          />
        )}
        {page === "ai" && (
          <AiCenter
            initial={isProvider(current) ? current : undefined}
            initialDictation={current === "dictation"}
            tr={tr}
          />
        )}
        {page === "live" && (
          <LiveMail
            examples={sample}
            privateList={privateList}
            startAgent={current === "agent"}
            key={String(profile?.localRuntime)}
            local={!!profile?.localRuntime}
            tr={tr}
            setup={() => go("connections", "mailSetup")}
          />
        )}
        {page === "connections" && (
          <Connections
            openInbox={() => go("live")}
            ai={(id) => go("ai", id)}
            t={t}
            tr={tr}
            accounts={() => show("accounts")}
          />
        )}
        {page === "activity" && (
          <div className="history">
            <section className="glass card">
              <h2>{tr("Activity history", "Historial de actividad")}</h2>
              {!log.length && (
                <p>
                  {tr(
                    "Approved changes will appear here.",
                    "Aquí verás los cambios aprobados.",
                  )}
                </p>
              )}
              {log.map((e) => (
                <div className="entry" key={e.id}>
                  <div className="line">
                    <b>
                      {e.undoOf ? t("undo") + " · " : ""}
                      {act(e.action)} · {name(e.agent)}
                    </b>
                    {reversible(box, e) && (
                      <button
                        className="link"
                        onClick={() =>
                          setData({ ...local, box: undo(box, e.id, active) })
                        }
                      >
                        <Undo2 />
                        {t("undo")}
                      </button>
                    )}
                    {e.undone && t("undone")}
                  </div>
                  <p>
                    {e.targets
                      .map(
                        (target) =>
                          identity(target.account).address +
                          " · " +
                          mail.find((m) => m.id === target.id)?.subject,
                      )
                      .join(" · ")}
                  </p>
                  <time>{new Date(e.at).toLocaleString(locale)}</time>
                </div>
              ))}
            </section>
          </div>
        )}
      </main>
      {modal === "compose" && (
        <Suspense
          fallback={
            <div className="toast" role="status">
              {t("compose")}…
            </div>
          }
        >
          <DraftEditor
            close={close}
            draft={draft}
            contacts={contactsFor(mail, draft.account)}
            reply={
              mail.find(
                (m) => m.account === draft.account && m.id === draft.replyTo,
              )?.body
            }
            edit={edit}
            accounts={senders}
            save={save}
            t={t}
            tr={tr}
          />
        </Suspense>
      )}
      {modal && modal !== "compose" && (
        <Modal key={modal} title={t(modal)} close={close} exit={t("close")}>
          {modal === "organize" && selected && (
            <Organize
              message={selected}
              local={local}
              t={t}
              tr={tr}
              save={(value) => {
                if (setData(value, () => notify(t("organizeAction")))) {
                  const m = value.box.mail.find((m) => m.id === selected.id)!;
                  open(m);
                }
              }}
            />
          )}
          {(modal === "accounts" || modal === "customize") && (
            <AccountsPanel
              data={local}
              t={t}
              select={switchAccount}
              customize={modal === "customize"}
              save={(a) => {
                const next = { ...addIdentity(local, a), active: a.id };
                if (!setData(next)) return false;
                if (next.active !== active)
                  go(
                    !custom && accounts.some((item) => item.id === a.id)
                      ? page
                      : "inbox",
                  );
                else close();
                return true;
              }}
            />
          )}
          {modal === "search" && (
            <>
              <input
                autoFocus
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder={t("search")}
                aria-label={t("search")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const q = query;
                    close();
                    if (interpret(q, mail)) run(q);
                    else if (mail.find(match)) open(mail.find(match)!);
                    else run(q);
                  }
                }}
              />
              {nav
                .filter(([k]) =>
                  t(k).toLowerCase().includes(query.toLowerCase()),
                )
                .map(listItem)}
              {prompts
                .filter((p) =>
                  p[lang].toLowerCase().includes(query.toLowerCase()),
                )
                .map((p) => (
                  <button
                    key={p[0]}
                    onClick={() => {
                      close();
                      run(p[lang]);
                    }}
                  >
                    <Sparkles />
                    {p[lang]}
                  </button>
                ))}
              {avatarList(mail.filter(match))}
            </>
          )}
          {modal === "demo" && (
            <>
              <p>
                {tr(
                  "Fictional mail, local rules and simulated agents. No email is sent. External AI requires confirmation.",
                  "Correos ficticios, reglas locales y agentes simulados. No se envían correos. La IA externa requiere confirmación.",
                )}
              </p>
              <button onClick={() => show("settings")}>
                <Settings />
                {t("settings")}
              </button>
            </>
          )}
          {modal === "plan" && plan && (
            <>
              <h3>
                {t("demo")} · {name(plan.agent)}
              </h3>
              <h2>
                {act(plan.action)} · {chosen.length} / {plan.targets.length}
              </h2>
              <p>
                {tr(
                  "Only selected messages will change. Undo in Activity.",
                  "Solo se modificarán los correos seleccionados. Deshaz en Actividad.",
                )}
              </p>
              {plan.targets.map(({ id }) => {
                const m = mail.find((m) => m.id === id)!;
                return (
                  <label className="row" key={id}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(id)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...chosen, id]
                            : chosen.filter((x) => x !== id),
                        )
                      }
                    />
                    <span className="grow">
                      <b>
                        {marker(m)}
                        {m.from}
                      </b>
                      {m.subject}
                      <span>{identity(m.account).address}</span>
                    </span>
                  </label>
                );
              })}
              <div className="actions">
                <button onClick={close}>{t("cancel")}</button>
                <button
                  className="primary"
                  disabled={!chosen.length}
                  onClick={() => commit(plan, chosen)}
                >
                  <Check />
                  {t("approve")} ({chosen.length})
                </button>
              </div>
            </>
          )}
          {modal === "settings" && (
            <>
              <button
                onClick={() => {
                  close();
                  toggle(false);
                  setSetup({ step: 0, live: false });
                }}
              >
                <SymbolIcon name="sparkles" />
                {tr("Welcome tour", "Asistente de bienvenida")}
              </button>
              <label>
                {tr(
                  "Hide subjects and previews in mail lists",
                  "Ocultar asuntos y vistas previas en las listas de correo",
                )}
                <input
                  type="checkbox"
                  checked={privateList}
                  onChange={(e) => changePrivacy(e.target.checked)}
                />
              </label>
              <button onClick={() => go("ai")}>
                <SymbolIcon name="brain-ai" />
                {t("ai")}
              </button>
              <button onClick={() => show("accounts")}>
                <AtSign />
                {t("accounts")}
              </button>
              <button onClick={() => show("customize")}>
                <Palette />
                {t("customize")} · {all ? t("unified") : account.name}
              </button>
              <label>
                <span>
                  <SymbolIcon name="language" size={16} /> {t("language")}
                </span>
                <select value={lang} onChange={(e) => setLang(+e.target.value)}>
                  <option value="0">English</option>
                  <option value="1">Español</option>
                </select>
              </label>
              <button onClick={changeTheme}>
                <Sun />
                {t("appearance")} ·{" "}
                {dark ? tr("Dark", "Oscuro") : tr("Light", "Claro")}
              </button>
              <h3>
                <SymbolIcon name="database" size={16} />{" "}
                {tr("Storage simulation", "Simulación de almacenamiento")}
              </h3>
              <label>
                {tr("Mode", "Modo")}
                <select
                  value={local.mode}
                  onChange={(e) => setData({ ...local, mode: +e.target.value })}
                >
                  {[
                    tr("Provider-backed", "Proveedor"),
                    tr("Local desktop", "Escritorio local"),
                    tr("Authorized cloud", "Nube autorizada"),
                  ].map((v, i) => (
                    <option key={i} value={i}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("Cache window (days)", "Caché (días)")}
                <select
                  value={local.days}
                  onChange={(e) => setData({ ...local, days: +e.target.value })}
                >
                  {[7, 30, 90].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                {(usage / 1024).toLocaleString(locale, {
                  maximumFractionDigits: 1,
                })}{" "}
                KiB /{" "}
                <select
                  aria-label="MiB"
                  value={local.quota}
                  onChange={(e) =>
                    setData({ ...local, quota: +e.target.value })
                  }
                >
                  {[1, 5, 10].map((n) => (
                    <option value={n} key={n}>
                      {n} MiB
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {tr(
                  "Mode and retention are previews. Mail stays in this browser unless you approve AI requests. AI settings are separate.",
                  "Modo y retención de prueba. El correo queda en el navegador salvo que autorices solicitudes de IA. Sus ajustes se guardan por separado.",
                )}
              </p>
              <button
                onClick={() =>
                  download(
                    new Blob([JSON.stringify(local)], {
                      type: "application/json",
                    }),
                    "iclare-demo.json",
                  )
                }
              >
                <Download />
                {tr(
                  "Export all demo accounts",
                  "Exportar todas las cuentas de prueba",
                )}
              </button>
              <button onClick={() => show("restore")}>
                <Trash2 />
                {tr(
                  "Reset all demo accounts",
                  "Restablecer todas las cuentas de prueba",
                )}
              </button>
            </>
          )}
          {modal === "restore" && (
            <>
              <p>
                {tr(
                  "Erase all demo accounts, logos, rules, local mail changes, notes and activity and reload the sample inbox? This cannot be undone.",
                  "¿Eliminar todas las cuentas de prueba, logos, reglas, cambios, notas y actividad y restaurar la demo? Es irreversible.",
                )}
              </p>
              <button
                className="primary"
                onClick={async () => {
                  if (db) await cache(db, null);
                  setLocal(initial());
                  go("home");
                }}
              >
                {t("restore")}
              </button>
            </>
          )}
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button
            onClick={() => {
              go("activity");
              notify("");
            }}
          >
            {t("activity")}
            <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}
async function start() {
  let db: IDBDatabase | undefined, data: Local | undefined;
  try {
    db = await openStore();
    data = await cache(db);
    if (data && !data.accounts) {
      data = upgrade(data);
      await cache(db, data);
    }
    if (!data) {
      data = initial();
      await cache(db, data);
    }
  } catch {
    db = undefined;
  }
  createRoot(document.getElementById("root")!).render(
    <AiSession>
      <App db={db} data={data ?? initial()} />
    </AiSession>,
  );
}
start();
