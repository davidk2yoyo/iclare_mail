import { MailFilters } from "./MailFilters";
import { Backup } from "./Backup";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Moon,
  Sun,
  Inbox,
  Settings,
  MailPlus,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import "./style.css";
import "./account.css";
import "./assistant.css";
import "./composer.css";
import { AiSession, type Tr } from "./AiSession";
import { AiCenter, type AiPart } from "./AiCenter";
import { MailConnections, request, type Status } from "./MailConnections";
import { LiveMail } from "./LiveMail";
import "./desktop.css";
import { AlertSettings } from "./MailAlerts";
import "./super.css";
import { DraftWindow, detached } from "./DraftWindow";
import "./draft.css";

import { MyReplies } from "./MyReplies";
import { MessagesSquare, ListFilter } from "lucide-react";
type Page = "replies" | "inbox" | "accounts" | "settings" | "ai";

function Desktop() {
  const [lang, language] = useState(localStorage.lang === "en" ? "en" : "es");
  const [dark, theme] = useState(localStorage.theme === "dark");
  const [privacy, hide] = useState(localStorage.privateList === "yes");
  const [filters, filter] = useState(false);
  const [part, focus] = useState<AiPart>();
  const [adding, add] = useState(false);
  const [page, show] = useState<Page>();
  const [failed, error] = useState(false);
  const [attempt, retry] = useState(0);
  const [busy, wait] = useState(false);
  const [dirty, mark] = useState(false);
  const tr: Tr = (en, es) => (lang === "es" ? es : en);
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.lang = lang;
    localStorage.theme = dark ? "dark" : "light";
    localStorage.privateList = privacy ? "yes" : "no";
  }, [lang, dark, privacy]);
  useEffect(() => {
    let active = true;
    error(false);
    request<Status>("status")
      .then((status) => {
        if (active)
          show(
            status.accounts.some((a) => a.kind !== "smtp")
              ? "inbox"
              : "accounts",
          );
      })
      .catch(() => {
        if (active) error(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const onStatus = useCallback(
    (_: Status | undefined, pending: boolean) => wait(pending),
    [],
  );
  const onEdit = useCallback((changed: boolean, pending: boolean) => {
    wait(pending);
    mark(changed);
  }, []);
  function go(next: Page) {
    if (busy || next === page) return;
    if (
      dirty &&
      !confirm(
        tr("Discard unsaved settings?", "¿Descartar los ajustes sin guardar?"),
      )
    )
      return;
    mark(false);
    add(false);
    focus(undefined);
    show(next);
  }
  const sections = [
    ["inbox", Inbox, tr("Inbox", "Bandeja")],
    ["accounts", Settings, tr("Settings", "Ajustes")],
  ] as const;
  const tabs = [
    ["accounts", MailPlus, tr("Accounts", "Cuentas")],
    ["replies", MessagesSquare, tr("My replies", "Mis respuestas")],
    ["ai", Sparkles, tr("AI", "IA")],
    ["settings", ShieldCheck, tr("Privacy", "Privacidad")],
  ] as const;
  return (
    <div className={"app nativeMail" + (dark ? " dark" : "")}>
      <main>
        <header className="nativeHeader">
          <div className="nativeBrand">
            <img src="/brand/mark.svg" alt="" />
            iClare<span>Mail</span>
          </div>
          {page && (
            <div role="navigation" aria-label={tr("Main", "Principal")}>
              {sections.map(([id, Icon, label]) => (
                <button
                  key={id}
                  disabled={busy}
                  aria-current={
                    (id === "inbox" ? page === "inbox" : page !== "inbox")
                      ? "page"
                      : undefined
                  }
                  aria-label={label}
                  onClick={() => {
                    if (page === "inbox" || id === "inbox") go(id);
                  }}
                >
                  <Icon />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
          <div className="nativeOptions">
            <select
              aria-label={tr("Language", "Idioma")}
              value={lang}
              onChange={(e) => language(e.target.value)}
            >
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
            <button
              aria-label={
                dark
                  ? tr("Light mode", "Modo claro")
                  : tr("Dark mode", "Modo oscuro")
              }
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </header>
        {!page && (
          <div className="nativeStart" role="status">
            <img src="/brand/mark.svg" alt="" width={56} />
            {failed ? (
              <>
                <p>
                  {tr(
                    "The local mail service is unavailable.",
                    "El servicio de correo local no está disponible.",
                  )}
                </p>
                <button className="primary" onClick={() => retry(attempt + 1)}>
                  {tr("Retry", "Reintentar")}
                </button>
              </>
            ) : (
              tr("Opening your mail…", "Abriendo tu correo…")
            )}
          </div>
        )}
        {page === "inbox" && (
          <LiveMail
            local
            restore
            tr={tr}
            privateList={privacy}
            startAgent={false}
            setup={() => go("accounts")}
            ai={(part) => {
              go("ai");
              focus(part);
            }}
            addAccount={() => {
              go("accounts");
              add(true);
            }}
          />
        )}
        {page && page !== "inbox" && (
          <div
            className="settingsTabs"
            role="group"
            aria-label={tr("Settings categories", "Secciones de ajustes")}
          >
            <button disabled={busy} onClick={() => filter(true)}>
              <ListFilter size={17} />
              {tr("Filters", "Filtros")}
            </button>
            {tabs.map(([id, Icon, label]) => (
              <button
                key={id}
                disabled={busy}
                aria-pressed={page === id}
                onClick={() => go(id)}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
        )}
        {filters && (
          <MailFilters
            tr={tr}
            close={() => filter(false)}
            privateList={privacy}
          />
        )}
        {page === "accounts" && (
          <div className="history studio nativeAccounts">
            <MailConnections
              startNew={adding}
              tr={tr}
              native
              onStatus={onStatus}
              openInbox={() => go("inbox")}
            />
          </div>
        )}
        {page === "settings" && (
          <div className="history nativeSettings">
            <section className="glass">
              <h2>
                <Settings />
                {tr("Privacy and display", "Privacidad y presentación")}
              </h2>
              <label>
                <input
                  type="checkbox"
                  checked={privacy}
                  onChange={(e) => hide(e.target.checked)}
                />
                {tr(
                  "Hide subjects in message lists",
                  "Ocultar asuntos en las listas de correo",
                )}
              </label>
              <p>
                {tr(
                  "Messages open on demand. Remote images are blocked. Choose an account in the inbox to change its color, add a logo or pause periodic sync.",
                  "Los mensajes se abren al seleccionarlos. Las imágenes remotas están bloqueadas. Elige una cuenta en la bandeja para cambiar su color, añadir un logo o pausar la sincronización periódica.",
                )}
              </p>
              <label>
                {tr("Undo send (seconds)", "Deshacer envío (segundos)")}
                <input
                  type="number"
                  min="1"
                  max="120"
                  defaultValue={localStorage.undoSeconds ?? 10}
                  onChange={(e) => {
                    if (e.target.validity.valid)
                      localStorage.undoSeconds = e.target.value;
                  }}
                />
              </label>
              <AlertSettings tr={tr} />
              <Backup tr={tr} />
              <p>
                {tr(
                  "Windows · Use the tray icon to hide the app or start it at login.",
                  "Windows · Desde el icono junto al reloj puedes ocultar la aplicación o iniciar con Windows.",
                )}
              </p>
              <small>iClare Mail · 0.26.0</small>
            </section>
          </div>
        )}
        {page === "replies" && <MyReplies tr={tr} />}
        {page === "ai" && (
          <AiCenter
            native
            start={part}
            replies={() => go("replies")}
            tr={tr}
            onEdit={onEdit}
          />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <AiSession>{detached ? <DraftWindow /> : <Desktop />}</AiSession>,
);
