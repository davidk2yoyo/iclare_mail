import { ClaraStatus } from "./MailChat";
import { MailFilters } from "./MailFilters";
import { Contacts } from "./AddressBook";
import { BookUser } from "lucide-react";
import { Backup } from "./Backup";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Download,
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
import { AiConsent, AiSession, type Tr } from "./AiSession";
import type { AiPart } from "./AiCenter";
import { MailboxAiSettings } from "./MailboxAiSettings";
import { MailConnections, request, type Status } from "./MailConnections";
import { LiveMail, type Inbox as InboxSnapshot } from "./LiveMail";
import "./desktop.css";
import { ArrivalCenter, type Arrival } from "./ArrivalCenter";
import { AlertSettings } from "./MailAlerts";
import "./super.css";
import { DraftWindow, detached } from "./DraftWindow";
import "./draft.css";

import { MyReplies } from "./MyReplies";
import { ArrowLeft, HardDrive, ListFilter, MessagesSquare } from "lucide-react";
import { CopySettings } from "./MailCopy";
import { usePreferenceChange } from "./preferences";
import "./shell.css";
import "./workspace.css";
import "./refinements.css";
import "./mail-polish.css";
import { framed, WindowFrame } from "./WindowFrame";
import { Updates, UpdateNotice, useUpdates } from "./Updates";
import { version } from "./desktop-version";
import { ReadyMail } from "./ReadyMail";
type Page =
  | "contacts"
  | "updates"
  | "replies"
  | "inbox"
  | "accounts"
  | "settings"
  | "ai"
  | "copy";

function Desktop() {
  const updates = useUpdates();
  const [lang, language] = useState(localStorage.lang === "en" ? "en" : "es");
  const [dark, theme] = useState(localStorage.theme === "dark");
  const [privacy, hide] = useState(localStorage.privateList === "yes");
  const [filters, filter] = useState(false);
  const [part, focus] = useState<AiPart>();
  const [adding, add] = useState(false);
  const [page, show] = useState<Page>();
  const [arrival, selectArrival] = useState<Arrival>();
  const [startup, setStartup] = useState<InboxSnapshot>();
  const [failed, error] = useState(false);
  const [attempt, retry] = useState(0);
  const [busy, wait] = useState(false);
  const [dirty, mark] = useState(false);
  const tr: Tr = (en, es) => (lang === "es" ? es : en);
  usePreferenceChange((key, value) =>
    key === "lang"
      ? language(value === "en" ? "en" : "es")
      : theme(value === "dark"),
  );
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.lang = lang;
    localStorage.theme = dark ? "dark" : "light";
    localStorage.privateList = privacy ? "yes" : "no";
  }, [lang, dark, privacy]);
  useEffect(() => {
    let active = true;
    error(false);
    request<InboxSnapshot>("inbox")
      .then((inbox) => {
        if (!active) return;
        if (inbox.accounts.some((a) => a.kind !== "smtp")) {
          setStartup(inbox);
          show("inbox");
          // Settings opens with this instead of an empty page. The start
          // itself only needs the inbox.
          setTimeout(() => void request("status").catch(() => {}), 4000);
        } else show("accounts");
      })
      .catch(() => {
        if (active) error(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  // Hand off once. Later visits can render the last snapshot while sessions are checked.
  useEffect(() => {
    if (startup) setStartup(undefined);
  }, [startup]);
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
  useEffect(() => {
    const show = () => go("inbox");
    window.addEventListener("iclare-clara", show);
    return () => window.removeEventListener("iclare-clara", show);
  });
  useEffect(() => {
    if (!page || page === "inbox") return;
    const narrow = matchMedia("(max-width: 760px)");
    const reveal = () => {
      if (narrow.matches)
        document
          .querySelector('.settingsTabs [aria-pressed="true"]')
          ?.scrollIntoView({ block: "nearest", inline: "center" });
    };
    reveal();
    narrow.addEventListener("change", reveal);
    return () => narrow.removeEventListener("change", reveal);
  }, [page]);
  const tabs = [
    ["accounts", MailPlus, tr("Accounts", "Cuentas")],
    ["copy", HardDrive, tr("Saved mail", "Correo guardado")],
    ["contacts", BookUser, tr("Contacts", "Contactos")],
    ["replies", MessagesSquare, tr("My replies", "Mis respuestas")],
    ["ai", Sparkles, tr("AI", "IA")],
    [
      "settings",
      ShieldCheck,
      tr("General and privacy", "General y privacidad"),
    ],
    ["updates", Download, tr("Updates", "Actualizaciones")],
  ] as const;
  const brand = (
    <div className="nativeBrand">
      <img src="/brand/mark.svg" alt="" />
      <b>
        iClare<span>Mail</span>
      </b>
    </div>
  );
  const themeButton = (
    <button
      className="themeSwitch"
      title={
        dark ? tr("Light mode", "Modo claro") : tr("Dark mode", "Modo oscuro")
      }
      aria-label={
        dark ? tr("Light mode", "Modo claro") : tr("Dark mode", "Modo oscuro")
      }
      onClick={() => theme(!dark)}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
  return (
    <div className={"app nativeMail" + (dark ? " dark" : "")}>
      <main>
        <WindowFrame tr={tr} />
        {page !== "inbox" && (
          <header className="nativeHeader">
            {page ? (
              <button
                className="backToMail"
                aria-label={tr("Inbox", "Bandeja")}
                disabled={busy}
                onClick={() => go("inbox")}
              >
                <ArrowLeft />
                <Inbox />
                <span>{tr("Inbox", "Bandeja")}</span>
              </button>
            ) : (
              brand
            )}
            <div className="nativeOptions">
              <ClaraStatus tr={tr} />
              <span id="settingsNotifications" />
              <select
                aria-label={tr("Language", "Idioma")}
                value={lang}
                onChange={(e) => language(e.target.value)}
              >
                <option value="es">Español</option>
                <option value="en">English</option>
              </select>
              {themeButton}
            </div>
          </header>
        )}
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
            startup={startup}
            arrival={arrival}
            arrivalOpened={() => selectArrival(undefined)}
            local
            restore
            tr={tr}
            privateList={privacy}
            startAgent={false}
            brand={brand}
            controls={
              <span className="nativeOptions">
                <span id="mailNotifications" />
                <button
                  title={tr("Settings", "Ajustes")}
                  aria-label={tr("Settings", "Ajustes")}
                  disabled={busy}
                  onClick={() => go("accounts")}
                >
                  <Settings />
                </button>
                {themeButton}
              </span>
            }
            storage={() => go("copy")}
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
          <div className="settingsPage">
            <div
              className="settingsTabs"
              role="group"
              aria-label={tr("Settings categories", "Secciones de ajustes")}
            >
              <h1>{tr("Settings", "Ajustes")}</h1>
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
              <button disabled={busy} onClick={() => filter(true)}>
                <ListFilter size={17} />
                {tr("Filters", "Filtros")}
              </button>
              <small>iClare Mail · {version}</small>
            </div>
            {page === "updates" && <Updates tr={tr} u={updates} />}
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
            {page === "copy" && (
              <div className="history nativeSettings">
                <CopySettings tr={tr} />
              </div>
            )}
            {page === "settings" && (
              <div className="history nativeSettings">
                <section className="glass">
                  <header>
                    <h2>{tr("General and privacy", "General y privacidad")}</h2>
                    <p>
                      {tr(
                        "Remote images stay blocked until you allow them in each message.",
                        "Las imágenes remotas se bloquean hasta que las permites en cada mensaje.",
                      )}
                    </p>
                  </header>
                  <label className="settingRow">
                    <span>
                      <b>{tr("Hide subjects", "Ocultar asuntos")}</b>
                      <small>
                        {tr(
                          "The list shows only who wrote and when.",
                          "La lista muestra solo quién escribe y cuándo.",
                        )}
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={privacy}
                      onChange={(e) => hide(e.target.checked)}
                    />
                  </label>
                  <label className="settingRow">
                    <span>
                      <b>{tr("Undo send", "Deshacer envío")}</b>
                      <small>
                        {tr(
                          "Seconds to change your mind after Send.",
                          "Segundos para arrepentirte después de Enviar.",
                        )}
                      </small>
                    </span>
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
                  {framed && (
                    <label className="settingRow">
                      <span>
                        <b>
                          {tr(
                            "Keep mail running when closing the window",
                            "Seguir recibiendo correo al cerrar la ventana",
                          )}
                        </b>
                        <small>
                          {tr(
                            "Choose Quit from the tray icon to stop the app.",
                            "Usa Salir en el icono junto al reloj para cerrar la aplicación.",
                          )}
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        defaultChecked={localStorage.keepWindow === "yes"}
                        onChange={(e) => {
                          localStorage.keepWindow = e.target.checked
                            ? "yes"
                            : "no";
                        }}
                      />
                    </label>
                  )}
                  <Backup tr={tr} />
                  <p>
                    {tr(
                      "Windows · Use the tray icon to hide the app or start it at login.",
                      "Windows · Desde el icono junto al reloj puedes ocultar la aplicación o iniciar con Windows.",
                    )}
                  </p>
                </section>
              </div>
            )}
            {page === "contacts" && <Contacts tr={tr} />}
            {page === "replies" && <MyReplies tr={tr} />}
            {page === "ai" && (
              <MailboxAiSettings
                busy={busy}
                dirty={dirty}
                start={part}
                replies={() => go("replies")}
                tr={tr}
                onEdit={onEdit}
              />
            )}
          </div>
        )}
        <ArrivalCenter
          tr={tr}
          privateList={privacy}
          open={(item) => {
            if (busy || dirty) return;
            selectArrival(item);
            go("inbox");
          }}
        />
        {page === "inbox" && !filters && !busy && (
          <UpdateNotice u={updates} tr={tr} view={() => go("updates")} />
        )}
        {!!page && <ReadyMail tr={tr} />}
        {filters && (
          <MailFilters
            tr={tr}
            automations={(id) => {
              localStorage.setItem("mail.active", id);
              sessionStorage.setItem("mail.openAutomation", id);
              filter(false);
              go("inbox");
            }}
            close={() => filter(false)}
            privateList={privacy}
          />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <AiSession>
    {detached ? <DraftWindow /> : <Desktop />}
    <AiConsent />
  </AiSession>,
);
