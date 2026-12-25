import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Sun, Moon, ChevronDown } from "lucide-react";
import { AccountsPanel, Badge } from "./AccountsPanel";
import { addIdentity, colors } from "./accounts";
import { AiCenter } from "./AiCenter";
import { useAi, type Tr } from "./AiSession";
import { names, providers, isProvider } from "./ai-contract";
import { Brand, SymbolIcon as Icon, type Glyph } from "./Icons";
import { MailboxColor, useMailboxColors } from "./MailboxColor";
import { MailConnections, request, type Status } from "./MailConnections";
import type { Local } from "./provider";
import { Modal, Waves } from "./ui";
import "./onboarding.css";

export const setupKey = "iclare.welcome.v1";
type Progress = { step: number; live: boolean };
export function readSetup(): Progress | null {
  const value = localStorage.getItem(setupKey);
  if (value === "done") return null;
  if (value && /^[0-6]:(live|demo)$/.test(value))
    return { step: Number(value[0]), live: value.endsWith(":live") };
  return { step: 0, live: false };
}
type Props = {
  initial: Progress;
  data: Local;
  save: (value: Local) => boolean;
  tr: Tr;
  t: (key: string) => string;
  lang: number;
  setLang: (lang: number) => void;
  dark: boolean;
  changeTheme: () => void;
  privateList: boolean;
  changePrivacy: (v: boolean) => void;
  offline: boolean;
  finish: (destination: "home" | "live" | "inbox") => void;
};

function WelcomeArt() {
  return (
    <div className="welcomeArt" aria-hidden>
      <Waves />
      <div className="orbitTrack">
        <div className="orbitTile">
          <Icon name="sparkles" />
        </div>
        <div className="orbitTile">
          <Icon name="shield-check" />
        </div>
        <div className="orbitTile">
          <Icon name="waveform" />
        </div>
        <div className="orbitTile">
          <Icon name="robot" />
        </div>
        <img src="/brand/mark.svg" alt="" />
      </div>
    </div>
  );
}

export function Onboarding({
  initial,
  data,
  save,
  tr,
  t,
  lang,
  setLang,
  dark,
  changeTheme,
  privateList,
  changePrivacy,
  offline,
  finish,
}: Props) {
  const [{ step, live }, move] = useState(initial);
  const [edit, customize] = useState<"identity" | "accounts">();
  const [advanced, expand] = useState(false);
  const [dirty, mark] = useState(false);
  const [busy, wait] = useState(false);
  const [status, update] = useState<Status>();
  const { color, change, temporary } = useMailboxColors();
  const [outgoingId, setupOutgoing] = useState("");
  const [unavailable, fail] = useState(false);
  const [error, warn] = useState(false);
  const { profile, pending } = useAi();
  const title = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const identity = data.accounts.find((a) => a.id === data.active)!;
  const sessions =
    status?.accounts.filter((a) => !a.until || a.until > Date.now()) ?? [];
  const accounts = sessions.filter((a) => a.kind !== "smtp");
  const outgoing = accounts.find((a) => a.id === outgoingId);
  const senders = new Set(
    sessions.filter((a) => a.kind === "smtp").map((a) => a.address),
  );
  const needsSending = accounts.some(
    (a) => (a.kind === "imap" || a.kind === "pop") && !senders.has(a.address),
  );
  const connected = !!profile?.localRuntime && !!accounts.length;
  const writer =
    profile && isProvider(profile.writer)
      ? names[profile.writer]
      : profile?.writer === "device"
        ? tr("On-device AI", "IA del dispositivo")
        : tr("Local templates", "Plantillas locales");
  const onStatus = useCallback(
    (s: Status | undefined, b: boolean) => {
      if (s || !outgoingId) update(s);
      wait(b);
    },
    [outgoingId],
  );
  useEffect(() => {
    if (outgoingId && (!outgoing || senders.has(outgoing.address)))
      setupOutgoing("");
  }, [outgoingId, status]);
  const onEdit = useCallback((d: boolean, b: boolean) => {
    mark(d);
    wait(b);
  }, []);
  useEffect(() => {
    localStorage.setItem(setupKey, step + ":" + (live ? "live" : "demo"));
    if (scroll.current) scroll.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [step, live, outgoingId]);
  // On resume, verify sessions with the local server. Never restore authorization from the wizard.
  useEffect(() => {
    if (!live || step < 3 || !profile?.localRuntime) return;
    let active = true;
    function verify() {
      request<Status>("status")
        .then((value) => {
          if (active) {
            update(value);
            fail(false);
          }
        })
        .catch(() => {
          if (active) {
            update(undefined);
            fail(true);
          }
        });
    }
    verify();
    window.addEventListener("focus", verify);
    return () => {
      active = false;
      window.removeEventListener("focus", verify);
    };
  }, [live, step, profile?.localRuntime]);
  function canLeave() {
    return (
      !busy &&
      (!dirty ||
        confirm(
          tr(
            "Discard unsaved AI settings?",
            "¿Descartar los ajustes de IA sin guardar?",
          ),
        ))
    );
  }
  function go(next: number, real = live) {
    if (!canLeave()) return;
    setupOutgoing("");
    mark(false);
    expand(false);
    warn(false);
    move({ step: next, live: real });
  }
  function apply(next: Local) {
    const ok = save(next);
    warn(!ok);
    return ok;
  }
  const light = tr("Light", "Claro"),
    night = tr("Dark", "Oscuro");
  const demo = tr("Explore demo", "Explorar demo");
  const next = tr("Continue", "Continuar");
  const headings = [
    tr("Welcome to", "Te damos la bienvenida a"),
    tr("Make it yours", "Personaliza tu espacio"),
    tr("Choose your inbox", "Elige tu bandeja"),
    outgoing
      ? tr("Outgoing mail", "Correo de salida")
      : tr("Your accounts", "Tus cuentas"),
    tr("Privacy and storage", "Privacidad y almacenamiento"),
    tr("Writing and dictation", "Escritura y dictado"),
    tr("You're all set", "Todo listo"),
  ];
  const descriptions = [
    tr(
      "Your inbox. Your agents. Your rules.",
      "Tu bandeja. Tus agentes. Tus reglas.",
    ),
    tr(
      "Choose a theme and a color for your workspace.",
      "Elige un tema y un color para tu espacio de trabajo.",
    ),
    live
      ? tr(
          "Set up incoming mail and optional SMTP sending for the same address.",
          "Configura la recepción y, si quieres enviar desde esta dirección, activa la salida SMTP.",
        )
      : tr(
          "Connect an existing account or try iClare with fictional messages.",
          "Conecta una cuenta existente o prueba iClare con mensajes ficticios.",
        ),
    live
      ? needsSending
        ? tr(
            "Your inbox is connected. Set up SMTP to send from the same address, or continue with incoming mail only.",
            "Tu bandeja ya está conectada. Configura SMTP para enviar desde la misma dirección o continúa solo con recepción.",
          )
        : tr(
            "Pick a color for each connected inbox.",
            "Asigna un color a cada bandeja conectada.",
          )
      : tr(
          "Choose your starting view. Edit a demo account to add a logo or signature.",
          "Elige una vista inicial. Edita una cuenta de prueba para añadir un logo o una firma.",
        ),
    tr(
      "Choose what appears in your inbox lists.",
      "Elige qué se muestra en las listas de tu bandeja.",
    ),
    tr(
      "AI is optional. You can set it up now or later in Settings.",
      "La IA es opcional. Puedes configurarla ahora o más tarde en Ajustes.",
    ),
    tr(
      "Revisit this tour anytime from Settings.",
      "Puedes volver al asistente cuando quieras desde Ajustes.",
    ),
  ];
  const icons: Glyph[] = [
    "atom",
    "palette",
    "mail-cog",
    "user-circle",
    "shield-check",
    "brain-ai",
    "circle-check",
  ];
  const checking =
    live &&
    step >= 3 &&
    ((!profile && pending) ||
      (!!profile?.localRuntime && !status && !unavailable));
  const lost = live && step >= 3 && !checking && !connected;
  useEffect(() => {
    if (lost) {
      wait(false);
      mark(false);
      expand(false);
    }
  }, [lost]);
  const wide = (step === 2 && live) || !!outgoing || (step === 5 && advanced);
  const inbox = live
    ? tr("Open unified inbox", "Abrir bandeja unificada")
    : tr("Open demo inbox", "Abrir bandeja de prueba");
  const destination = live ? "live" : "inbox";
  const appearance = dark ? night : light;
  const rows: [Glyph, string, string, number][] = [
    ["palette", t("appearance"), appearance, 1],
    [
      "inbox",
      t("accounts"),
      live
        ? accounts.length === 1
          ? accounts[0].address
          : String(accounts.length) + " " + t("mailboxes")
        : tr("Demo", "Demo") + " · " + (identity.address || t("unified")),
      3,
    ],
    [
      "shield-check",
      tr("Subjects in lists", "Asuntos en listas"),
      privateList ? tr("Hidden", "Ocultos") : tr("Visible", "Visibles"),
      4,
    ],
    ["brain-ai", tr("Writing", "Redacción"), writer, 5],
  ];
  return (
    <div className={"app welcome" + (dark ? " dark" : "")}>
      <div className="welcomeBar">
        <div className="welcomeBrand">
          <img src="/brand/mark.svg" alt="" />
          iClare<span>Mail</span>
        </div>
        <div className="welcomeLang">
          <Icon name="world" />
          <select
            aria-label={t("language")}
            value={lang}
            onChange={(e) => setLang(+e.target.value)}
          >
            <option value="0">English</option>
            <option value="1">Español</option>
          </select>
          <ChevronDown />
        </div>
        <button
          aria-label={dark ? light : night}
          title={dark ? light : night}
          onClick={changeTheme}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </div>
      <div className="welcomeScroll" ref={scroll}>
        {step === 0 ? (
          <div className="welcomeIntro">
            <WelcomeArt />
            <h1 tabIndex={-1} ref={title}>
              {headings[0]} <span>iClare Mail</span>
            </h1>
            <p>{descriptions[0]}</p>
            <button className="primary" onClick={() => go(1, false)}>
              {tr("Get started", "Empezar")}
              <ArrowRight />
            </button>
            <button className="demoLink" onClick={() => finish("home")}>
              <Icon name="eye" />
              {demo}
            </button>
          </div>
        ) : (
          <div className={"welcomePanel glass" + (wide ? " wideSetup" : "")}>
            <div
              className="stepProgress"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={7}
              aria-valuenow={step + 1}
              aria-label={tr("Setup progress", "Progreso de configuración")}
            >
              <span>
                {tr("Step", "Paso")} {step + 1} {tr("of", "de")} 7
              </span>
              {headings.map((h, i) => (
                <i key={h} className={step >= i ? "filled" : ""} />
              ))}
            </div>
            <div key={step} className="welcomeBody">
              <div className="welcomeHeading">
                <Icon name={icons[step]} />
                <h1 ref={title} tabIndex={-1}>
                  {headings[step]}
                </h1>
              </div>
              <p>
                {outgoing
                  ? tr(
                      "Use your provider’s outgoing server. Enter the password again and enable sending after review. Connecting does not send a message.",
                      "Usa el servidor de salida de tu proveedor. Vuelve a escribir la contraseña y habilita el envío con revisión. Conectar no envía ningún mensaje.",
                    )
                  : descriptions[step]}
              </p>
              {checking ? (
                <p role="status">
                  {tr(
                    "Checking local sessions…",
                    "Comprobando sesiones locales…",
                  )}
                </p>
              ) : lost ? (
                <div role="alert">
                  <p>
                    {tr(
                      "No active inbox found. Reconnect or continue with demo mail.",
                      "No hay una bandeja activa. Vuelve a conectar o continúa con la demo.",
                    )}
                  </p>
                  <button className="outline" onClick={() => go(2, true)}>
                    {tr("Review connections", "Revisar conexiones")}
                  </button>
                </div>
              ) : (
                <>
                  {step === 1 && (
                    <>
                      <div className="themeChoices">
                        {[light, night].map((label, i) => (
                          <button
                            key={i}
                            aria-pressed={dark === !!i}
                            onClick={() => {
                              if (dark !== !!i) changeTheme();
                            }}
                          >
                            <span
                              className={"miniMail" + (i ? " nightMail" : "")}
                              style={
                                {
                                  "--choice": identity.color,
                                } as React.CSSProperties
                              }
                              aria-hidden
                            >
                              <span>
                                <img src="/brand/mark.svg" alt="" />
                                <i />
                                <i />
                                <i />
                              </span>
                              <span>
                                <i />
                                <i />
                                <i />
                              </span>
                            </span>
                            <span>
                              {i ? <Moon /> : <Sun />}
                              {label}
                              {dark === !!i && <Icon name="circle-check" />}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="setupLabel">{t("background")}</div>
                      <div className="setupSwatches">
                        {colors.map((c) => (
                          <button
                            key={c}
                            aria-label={c}
                            aria-pressed={identity.color === c}
                            style={{ background: c }}
                            onClick={() =>
                              apply(
                                addIdentity(data, { ...identity, color: c }),
                              )
                            }
                          >
                            {identity.color === c && <Icon name="check" />}
                          </button>
                        ))}
                      </div>
                      <button
                        className="welcomeRow"
                        onClick={() => customize("identity")}
                      >
                        <Badge identity={identity} />
                        <span>
                          {tr("Workspace logo", "Logo del espacio")}
                          <small>
                            {identity.address || t("unified")} ·{" "}
                            {tr("Demo", "Demo")}
                          </small>
                        </span>
                        <Icon name="chevron-right" />
                      </button>
                    </>
                  )}
                  {step === 2 &&
                    (!live ? (
                      <>
                        <button
                          className="welcomeRow"
                          onClick={() => go(2, true)}
                        >
                          <Icon name="mail-cog" />
                          <span>
                            {tr("Connect my email", "Conectar mi correo")}
                            <small>
                              Gmail · Microsoft 365 · IMAP · POP3 · SMTP
                            </small>
                          </span>
                          <Icon name="chevron-right" />
                        </button>
                        <button
                          className="welcomeRow"
                          onClick={() => go(3, false)}
                        >
                          <Icon name="inbox" />
                          <span>
                            {tr("Use demo accounts", "Usar cuentas de prueba")}
                            <small>
                              {tr(
                                "Try the inbox without credentials.",
                                "Prueba la bandeja sin credenciales.",
                              )}
                            </small>
                          </span>
                          <Icon name="chevron-right" />
                        </button>
                      </>
                    ) : (
                      <div className="studio">
                        <MailConnections tr={tr} onStatus={onStatus} />
                      </div>
                    ))}
                  {step === 3 &&
                    (outgoing ? (
                      <div className="studio">
                        <MailConnections
                          key={outgoing.id}
                          tr={tr}
                          outgoingFor={outgoing.address}
                          onStatus={onStatus}
                        />
                      </div>
                    ) : live ? (
                      <>
                        {accounts.map((a, i) => {
                          const enabled = senders.has(a.address);
                          const shade = color(a.id, i);
                          const protocol =
                            a.kind === "pop"
                              ? "POP3"
                              : a.kind === "microsoft"
                                ? "Microsoft 365"
                                : a.kind === "gmail"
                                  ? "Gmail"
                                  : "IMAP";
                          const supportsSetup =
                            a.kind === "imap" || a.kind === "pop";
                          return (
                            <div
                              key={a.id}
                              className="welcomeRow mailPair"
                              style={{ borderInlineStartColor: shade }}
                            >
                              <div className="mailPairIdentity">
                                <Brand id={a.kind} />
                                <span>
                                  {a.address}
                                  <small>
                                    {protocol} ·{" "}
                                    {enabled
                                      ? tr(
                                          "Receiving and sending (SMTP)",
                                          "Recepción y envío (SMTP)",
                                        )
                                      : tr("Receiving only", "Solo recepción")}
                                  </small>
                                </span>
                                <MailboxColor
                                  tr={tr}
                                  address={a.address}
                                  value={shade}
                                  onChange={(hex) => change(a.id, hex)}
                                />
                              </div>
                              {supportsSetup && !enabled && (
                                <button
                                  className="outline"
                                  disabled={busy}
                                  onClick={() => setupOutgoing(a.id)}
                                >
                                  <Icon name="send" />
                                  {tr(
                                    "Set up sending (SMTP)",
                                    "Configurar envío (SMTP)",
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {temporary && (
                          <p role="status">
                            {tr(
                              "Color changes last until this view closes. Check device storage.",
                              "El color solo se conservará en esta vista. Revisa el almacenamiento del equipo.",
                            )}
                          </p>
                        )}
                        <button
                          className="demoLink"
                          onClick={() => go(2, true)}
                        >
                          <Icon name="circle-plus" />
                          {tr("Add another account", "Añadir otra cuenta")}
                        </button>
                      </>
                    ) : (
                      <>
                        {data.accounts.map((a) => (
                          <button
                            className="welcomeRow"
                            key={a.id}
                            aria-pressed={a.id === data.active}
                            onClick={() => apply({ ...data, active: a.id })}
                          >
                            <Badge identity={a} />
                            <span>
                              {a.id === "all" ? t("unified") : a.name}
                              {a.address && <small>{a.address}</small>}
                            </span>
                            {a.id === data.active && (
                              <Icon name="circle-check" />
                            )}
                          </button>
                        ))}
                        <button
                          className="demoLink"
                          onClick={() => customize("accounts")}
                        >
                          <Icon name="settings" />
                          {tr(
                            "Add or edit demo accounts",
                            "Añadir o editar cuentas de prueba",
                          )}
                        </button>
                      </>
                    ))}
                  {step === 4 && (
                    <>
                      <label className="welcomeRow">
                        <Icon name="eye-off" />
                        <span>
                          {tr(
                            "Hide subjects and previews",
                            "Ocultar asuntos y vistas previas",
                          )}
                          <small>
                            {tr(
                              "Applies to the inbox lists only. Open messages are still visible.",
                              "Solo en las listas de correo. Los mensajes abiertos siguen visibles.",
                            )}
                          </small>
                        </span>
                        <input
                          type="checkbox"
                          checked={privateList}
                          onChange={(e) => changePrivacy(e.target.checked)}
                        />
                      </label>
                      {live ? (
                        <div className="welcomeRow">
                          <Icon name="database" />
                          <span>
                            {tr("Manual sync", "Sincronización manual")}
                            <small>
                              {tr(
                                "Up to 20 recent headers per inbox. Attachments load on request. Enable periodic checks separately in the unified inbox.",
                                "Hasta 20 encabezados recientes por buzón. Los adjuntos se cargan a petición. Puedes activar revisiones periódicas en la bandeja unificada.",
                              )}
                            </small>
                          </span>
                        </div>
                      ) : (
                        <>
                          <label className="welcomeRow">
                            <Icon name="database" />
                            <span>
                              {tr(
                                "Demo storage limit",
                                "Límite de almacenamiento de la demo",
                              )}
                            </span>
                            <select
                              value={data.quota}
                              onChange={(e) =>
                                apply({ ...data, quota: +e.target.value })
                              }
                            >
                              {[1, 5, 10].map((n) => (
                                <option key={n} value={n}>
                                  {n} MiB
                                </option>
                              ))}
                            </select>
                          </label>
                          <p className="setupHint">
                            {tr(
                              "Fictional messages and logos stay on this device. No mailbox is synced.",
                              "Los mensajes ficticios y logos se guardan en este dispositivo. No se sincroniza ningún buzón.",
                            )}
                          </p>
                        </>
                      )}
                    </>
                  )}
                  {step === 5 &&
                    (!advanced ? (
                      <>
                        <div className="welcomeRow">
                          <Icon name="writing" />
                          <span>
                            {tr("Writing", "Redacción")}
                            <small>{writer}</small>
                          </span>
                          <Icon name="waveform" />
                          <span>
                            {tr("Dictation", "Dictado")}
                            <small>
                              {!profile || profile.voice === "local"
                                ? tr("On device", "En el equipo")
                                : profile.voice}
                            </small>
                          </span>
                        </div>
                        <button
                          className="welcomeRow"
                          onClick={() => expand(true)}
                        >
                          <Icon name="brain-ai" />
                          <span>
                            {tr(
                              "Set up AI and Whisper",
                              "Configurar IA y Whisper",
                            )}
                            <small>
                              {providers.map((id) => names[id]).join(" · ")}
                            </small>
                          </span>
                          <Icon name="chevron-right" />
                        </button>
                        <p className="setupHint">
                          {tr(
                            "Nothing is sent to a model during setup unless you request a test.",
                            "Durante la configuración solo se contacta al modelo si solicitas una prueba.",
                          )}
                        </p>
                      </>
                    ) : (
                      <AiCenter tr={tr} onEdit={onEdit} />
                    ))}
                  {step === 6 &&
                    rows.map(([icon, name, value, index]) => (
                      <button
                        className="welcomeRow"
                        key={index}
                        onClick={() => go(index)}
                      >
                        <Icon name={icon} />
                        <span>
                          {name}
                          <small>{value}</small>
                        </span>
                        <Icon name="chevron-right" />
                      </button>
                    ))}
                </>
              )}
              {(error || offline) && (
                <p role="alert">
                  {offline
                    ? tr(
                        "Demo changes might not be saved.",
                        "Puede que no se guarden los cambios de la demo.",
                      )
                    : t("quotaError")}
                </p>
              )}
            </div>
            <div className="setupActions">
              <button
                disabled={busy}
                onClick={() =>
                  outgoing
                    ? setupOutgoing("")
                    : go(
                        step === 2 && live ? 2 : step - 1,
                        step === 2 ? false : live,
                      )
                }
              >
                <ArrowLeft />
                {t("back")}
              </button>
              {outgoing ? (
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => go(4)}
                >
                  {tr("Set up later", "Configurar más tarde")}
                </button>
              ) : (
                !(step === 2 && !live) && (
                  <button
                    className="primary"
                    disabled={busy || checking}
                    onClick={() => {
                      if (lost || (step === 2 && !connected)) go(3, false);
                      else if (step === 6) finish(destination);
                      else go(step + 1);
                    }}
                  >
                    {lost || (step === 2 && !connected)
                      ? tr("Use demo accounts", "Usar cuentas de prueba")
                      : step === 6
                        ? inbox
                        : next}
                    <ArrowRight />
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>
      <div className="welcomeFoot">
        {step === 0 ? (
          <>
            <Icon name="shield-check" />
            {tr(
              "Connect later or start with fictional mail.",
              "Puedes conectar tu correo después o probar con datos ficticios.",
            )}
          </>
        ) : (
          <button
            disabled={busy}
            onClick={() => {
              if (canLeave()) finish("home");
            }}
          >
            {tr("Skip setup", "Omitir configuración")}
          </button>
        )}
      </div>
      {edit && (
        <Modal
          title={t(edit === "identity" ? "customize" : "accounts")}
          exit={t("close")}
          close={() => customize(undefined)}
        >
          <AccountsPanel
            data={data}
            t={t}
            customize={edit === "identity"}
            select={(id) => {
              if (apply({ ...data, active: id })) customize(undefined);
            }}
            save={(a) => {
              const ok = apply({ ...addIdentity(data, a), active: a.id });
              if (ok) customize(undefined);
              return ok;
            }}
          />
        </Modal>
      )}
    </div>
  );
}
