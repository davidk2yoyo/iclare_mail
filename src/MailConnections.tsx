import { useState, useEffect } from "react";
import { Brand, SymbolIcon as Icon } from "./Icons";
import { useAi, type Tr } from "./AiSession";
import "./mail-connections.css";

const kinds = ["gmail", "microsoft", "imap", "pop", "smtp"] as const;
type Kind = (typeof kinds)[number];
const titles = {
  gmail: "Gmail",
  microsoft: "Microsoft 365",
  imap: "IMAP",
  pop: "POP3",
  smtp: "SMTP",
};
const methods = {
  gmail: "OAuth 2.0",
  microsoft: "OAuth 2.0",
  imap: "TLS · 993",
  pop: "TLS · 995",
  smtp: "TLS · 465",
};
export type Account = {
  full?: boolean;
  remember?: boolean;
  until?: number;
  kind: Kind;
  address: string;
  host?: string;
  port?: number;
  id: string;
  at?: number;
  delta?: number;
};
export type Header = {
  id: string;
  subject: string;
  from: string;
  unread?: boolean;
  date: number | null;
};
export type Status = {
  desktop?: boolean;
  hosts: string[];
  oauth: Kind[];
  accounts: Account[];
  persistent: boolean;
};
type Sync = Status & {
  selected: string;
  rows: Header[];
  at: number;
  delta: number;
};
export async function request<T>(route: string, body?: unknown): Promise<T> {
  const response = await fetch("/api/mail/" + route, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    method: body ? "POST" : "GET",
    headers: {
      "x-iclare": "1",
      ...(body
        ? { "content-type": "application/json", "x-iclare-approve": "once" }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error);
  return value;
}
export function MailConnections({
  tr,
  manage,
  onStatus,
  outgoingFor,
  openInbox,
}: {
  tr: Tr;
  outgoingFor?: string;
  onStatus?: (state: Status | undefined, busy: boolean) => void;
  manage?: () => void;
  openInbox?: () => void;
}) {
  const { profile } = useAi();
  const local = !!profile?.localRuntime;
  const [state, set] = useState<Status>();
  const [kind, choose] = useState<Kind>(outgoingFor ? "smtp" : "imap");
  const [active, pick] = useState("");
  const [port, changePort] = useState(outgoingFor ? "465" : "993");
  const [login, changeLogin] = useState("");
  const [approved, approve] = useState(false);
  const [host, select] = useState("");
  const [address, user] = useState(outgoingFor ?? "");
  const [password, secret] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [note, notify] = useState("");
  const [list, display] = useState<Header[]>();
  const [example, demo] = useState(false);
  const [remember, save] = useState(false),
    [full, read] = useState(false),
    [enable, allow] = useState(false),
    [hint, suggest] = useState("");
  useEffect(() => onStatus?.(state, busy), [onStatus, state, busy]);
  const account = state?.accounts.find((a) => a.id === active);
  const sender =
    account &&
    state?.accounts.find(
      (a) =>
        a.kind === "smtp" &&
        a.address === account.address &&
        (!a.until || a.until > Date.now()),
    );
  const web = kind === "gmail" || kind === "microsoft";
  const smtp = kind === "smtp";
  const manual = state?.desktop && !web && state.hosts.length === 0;
  const ready =
    state &&
    (web ? state.oauth.includes(kind) : manual || state.hosts.length > 0);
  const server = manual
    ? host.trim().toLowerCase()
    : host || (state?.hosts.length === 1 ? state.hosts[0] : "");
  const datetime = (at: number) =>
    new Date(at).toLocaleString(tr("en-US", "es-ES"), {
      dateStyle: "short",
      timeStyle: "short",
    });
  useEffect(() => {
    if (!local) return;
    let live = true;
    const refresh = () =>
      request<Status>("status")
        .then((status) => {
          if (live) {
            set(status);
            if (active && !status.accounts.some((a) => a.id === active)) {
              display(undefined);
              pick("");
            }
          }
        })
        .catch(() => {
          if (live)
            warn(
              tr(
                "Local connection unavailable.",
                "Conexión local no disponible.",
              ),
            );
        });
    void refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [local, active]);
  function reset(next: Kind, id = "") {
    choose(next);
    changePort(next === "pop" ? "995" : next === "smtp" ? "465" : "993");
    changeLogin("");
    approve(false);
    save(false);
    read(false);
    allow(false);
    pick(id);
    notify("");
    warn("");
    secret("");
    user("");
    select("");
    display(undefined);
    demo(false);
  }
  async function action(type: "authorize" | "sync" | "disconnect") {
    if (busy || !local) return;
    if (type === "sync" && !account && manual && !approved) return;
    if (
      type === "disconnect" &&
      !confirm(
        tr(
          "Forget this session and delete its local header cache?",
          "¿Cerrar esta sesión y borrar su caché de encabezados?",
        ),
      )
    )
      return;
    warn("");
    notify("");
    wait(true);
    const popup =
      type === "authorize" && !state?.desktop
        ? window.open("about:blank", "_blank")
        : null;
    try {
      if (type === "authorize") {
        if (!popup && !state?.desktop) throw Error("popup");
        if (popup) {
          popup.opener = null;
          const { url } = await request<{ url: string }>("authorize", {
            kind,
            full,
          });
          if (
            ![
              "https://accounts.google.com",
              "https://login.microsoftonline.com",
            ].includes(new URL(url).origin)
          )
            throw Error();
          popup.location.replace(url);
        } else await request("authorize", { kind, full });
        notify(
          tr(
            "Complete sign-in, then return here and select the account.",
            "Termina de iniciar sesión, vuelve aquí y elige la cuenta.",
          ),
        );
      } else if (type === "disconnect") {
        set(await request<Status>("disconnect", { id: active }));
        reset(kind);
      } else {
        const payload = account
          ? { id: account.id }
          : {
              kind,
              host: server,
              ...(manual && {
                port: Number(port),
                login: login.trim() || address.trim(),
                approvedHost: approved ? server + ":" + Number(port) : "",
              }),
              address: address.trim(),
              password,
              remember,
              enable: smtp && enable,
            };
        secret("");
        const res = await request<Sync>("sync", payload);
        set({
          desktop: res.desktop,
          oauth: res.oauth,
          hosts: res.hosts,
          accounts: res.accounts,
          persistent: res.persistent,
        });
        if (smtp) {
          if (enable) pick(res.selected);
          notify(
            tr(
              enable
                ? "SMTP connected. Sending requires review."
                : "SMTP verified. No message sent.",
              enable
                ? "SMTP conectado. Cada envío requiere revisión."
                : "SMTP verificado. No se envió ningún mensaje.",
            ),
          );
          return;
        }
        pick(res.selected);
        display(res.rows);
        notify(
          tr("Headers", "Encabezados") +
            " · " +
            res.rows.length +
            "  /  " +
            tr("New in this window", "Nuevos en esta vista") +
            " · " +
            res.delta,
        );
      }
    } catch (e) {
      popup?.close();
      const code = e instanceof Error ? e.message : "";
      warn(
        code === "endpoint"
          ? tr(
              "Check the public server name and secure port. Use the name provided by your mail service.",
              "Revisa el servidor público y el puerto seguro. Usa el nombre que te dio tu proveedor de correo.",
            )
          : code === "limited"
            ? tr(
                "Rate limit reached. Try again later.",
                "Límite alcanzado. Inténtalo más tarde.",
              )
            : code === "popup"
              ? tr(
                  "Allow the sign-in window and try again.",
                  "Permite la ventana de inicio de sesión.",
                )
              : code === "expired"
                ? tr(
                    "Session expired. Reconnect the account.",
                    "La sesión caducó. Vuelve a conectar la cuenta.",
                  )
                : tr(
                    "Could not connect. Check permissions, server and credentials.",
                    "No se pudo conectar. Revisa permisos, servidor y credenciales.",
                  ),
      );
      if (code === "expired") resetConnection();
    } finally {
      wait(false);
    }
  }
  function resetConnection() {
    pick("");
    display(undefined);
    set(undefined);
    void request<Status>("status")
      .then(set)
      .catch(() => {});
  }
  const description = {
    gmail: tr(
      "Google grants access to message metadata only.",
      "Google permite leer únicamente los metadatos de los mensajes.",
    ),
    microsoft: tr(
      "Microsoft Graph reads basic message information and your profile.",
      "Microsoft Graph lee datos básicos de mensajes y tu perfil.",
    ),
    imap: tr(
      "IMAP opens the inbox in read-only mode and checks message flags.",
      "IMAP abre la bandeja en modo de solo lectura y consulta las marcas.",
    ),
    pop: tr(
      "POP3 checks identifiers and reads headers. Your server must support UIDL and TOP.",
      "POP3 consulta identificadores y encabezados. El servidor debe admitir UIDL y TOP.",
    ),
    smtp: tr(
      "Check TLS and authentication without sending mail.",
      "Verifica TLS y la autenticación sin enviar correos.",
    ),
  };
  return (
    <section id="mailSetup" className="glass card mailConnect">
      <div className="line">
        <h2>
          <Icon name="mail-cog" />
          {tr("Email connections", "Conexiones de correo")}
        </h2>
        {manage && (
          <button className="link" onClick={manage}>
            <Icon name="settings" />
            {tr("Manage demo accounts", "Administrar cuentas de prueba")}
          </button>
        )}
      </div>
      {local && !outgoingFor && !account && (
        <form
          className="mailWizard"
          onSubmit={(e) => {
            e.preventDefault();
            const address = hint.trim(),
              domain = address.split("@")[1]?.toLowerCase();
            const suggested = ["gmail.com", "googlemail.com"].includes(domain)
              ? "gmail"
              : [
                    "outlook.com",
                    "live.com",
                    "hotmail.com",
                    "outlook.es",
                  ].includes(domain)
                ? "microsoft"
                : "imap";
            reset(suggested);
            user(address);
            select(
              state?.hosts.find(
                (h) => h === "imap." + domain || h === "mail." + domain,
              ) || "",
            );
            notify(
              tr(
                "Suggested provider. Check the server or choose another option.",
                "Proveedor sugerido. Revisa el servidor o elige otra opción.",
              ),
            );
          }}
        >
          <label>
            {tr("Add an account", "Añadir cuenta")}
            <input
              type="email"
              value={hint}
              required
              disabled={busy}
              placeholder="alex@example.com"
              onChange={(e) => suggest(e.target.value)}
            />
          </label>
          <button className="outline" disabled={busy}>
            <Icon name="search" />
            {tr("Detect provider", "Detectar proveedor")}
          </button>
        </form>
      )}
      {!outgoingFor && state?.accounts.length ? (
        <div className="linkedMail">
          {state.accounts.map((a) => (
            <button
              key={a.id}
              disabled={busy}
              aria-pressed={active === a.id}
              onClick={() => reset(a.kind, a.id)}
            >
              <Brand id={a.kind} />
              <span>
                <b>{a.address}</b>
                <small>
                  {titles[a.kind]} ·{" "}
                  {a.at ? datetime(a.at) : tr("Authorized", "Autorizada")}
                </small>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {!outgoingFor && (
        <div className="mailTabs">
          {kinds.map((id) => (
            <button
              key={id}
              aria-pressed={kind === id && !account}
              disabled={busy}
              onClick={() => {
                if (kind === id && !account) return;
                reset(id);
                user(address || hint.trim());
              }}
            >
              <Brand id={id} />
              <span>
                <b>{titles[id]}</b>
                <small>
                  {id === "smtp" && state?.desktop && !state.hosts.length
                    ? "TLS · 465 / 587"
                    : methods[id]}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="mailDetail">
        <div className="mailIntro">
          <div>
            <strong>
              <Icon name={smtp ? "shield-check" : "mail-check"} />
              {account
                ? account.address
                : smtp
                  ? outgoingFor
                    ? "SMTP · " + outgoingFor
                    : tr("Connection test", "Prueba de conexión")
                  : tr("Read-only inbox", "Bandeja de solo lectura")}
            </strong>
            <p>
              {web && (account ? account.full : full)
                ? tr(
                    "Read-only access to messages and attachments.",
                    "Acceso de lectura a mensajes y adjuntos.",
                  )
                : account && smtp
                  ? tr(
                      "Every message requires confirmation.",
                      "Cada mensaje requiere confirmación.",
                    )
                  : description[kind]}{" "}
              {!smtp &&
                tr(
                  "Up to 20 recent headers, without bodies or attachments.",
                  "Hasta 20 encabezados recientes, sin cuerpos ni adjuntos.",
                )}
            </p>
          </div>
          <span className="badgeState">
            <Icon name={local ? "device-desktop" : "cloud-lock"} size={15} />
            {local
              ? tr("Local app", "App local")
              : tr("Preview", "Vista previa")}
          </span>
        </div>
        {account ? (
          <>
            <p>
              {account.host && (
                <>
                  {account.host}
                  {account.port && " · " + account.port} ·{" "}
                </>
              )}
              {smtp
                ? tr("Sending enabled", "Envío habilitado")
                : tr("Last sync", "Última sincronización")}{" "}
              · {account.at ? datetime(account.at) : tr("Never", "Nunca")} ·{" "}
              {account.until &&
                tr("Expires ", "Caduca ") + datetime(account.until) + " · "}
              {account.remember
                ? tr("Encrypted session", "Sesión cifrada")
                : tr("In-memory session", "Sesión en memoria")}
              {!smtp &&
                state?.persistent &&
                tr(" · Encrypted cache · 24 h", " · Caché cifrada · 24 h")}
            </p>
            <div className="mailControls">
              {manage &&
                (account.kind === "imap" || account.kind === "pop") && (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => {
                      reset("smtp", sender?.id);
                      user(account.address);
                    }}
                  >
                    <Icon name="send" />
                    {sender
                      ? tr("Manage sending (SMTP)", "Administrar envío (SMTP)")
                      : tr("Set up sending (SMTP)", "Configurar envío (SMTP)")}
                  </button>
                )}
              {!smtp && openInbox && (
                <button className="primary" disabled={busy} onClick={openInbox}>
                  <Icon name="inbox" />
                  {tr("Open unified inbox", "Abrir bandeja unificada")}
                </button>
              )}
              {!smtp && (
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => action("sync")}
                >
                  <Icon name="refresh" />
                  {tr("Sync headers", "Sincronizar encabezados")}
                </button>
              )}
              <button disabled={busy} onClick={() => action("disconnect")}>
                <Icon name="trash" />
                {tr("Disconnect", "Desconectar")}
              </button>
            </div>
          </>
        ) : local && ready ? (
          web ? (
            <>
              <label className="mailOpt">
                <input
                  type="checkbox"
                  checked={full}
                  onChange={(e) => read(e.target.checked)}
                  disabled={busy}
                />
                {tr(
                  "Allow opening messages and attachments on demand",
                  "Permitir abrir mensajes y adjuntos bajo demanda",
                )}
              </label>
              <button
                className="primary"
                disabled={busy}
                onClick={() => action("authorize")}
              >
                <Icon name="login" />
                {tr("Sign in with ", "Continuar con ") + titles[kind]}
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action("sync");
              }}
            >
              {manual && (
                <p className="manualGuide">
                  <Icon name="shield-check" size={17} />
                  <b>
                    {tr("Manual setup", "Configuración manual")} ·{" "}
                    {smtp && port === "587" ? "STARTTLS" : "TLS"}
                  </b>
                  <span>
                    {tr(
                      "Use the server and port supplied by your mail provider.",
                      "Usa el servidor y el puerto que te indicó tu proveedor de correo.",
                    )}
                  </span>
                </p>
              )}
              <div
                className={manual ? "mailFields manualFields" : "mailFields"}
              >
                <label>
                  {manual ? (
                    <>
                      {tr("Mail server", "Servidor de correo")}
                      <input
                        type="text"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={
                          smtp
                            ? "smtp.example.com"
                            : kind === "pop"
                              ? "pop.example.com"
                              : "imap.example.com"
                        }
                        value={host}
                        required
                        maxLength={253}
                        disabled={busy}
                        onChange={(e) => {
                          select(e.target.value);
                          approve(false);
                          secret("");
                        }}
                      />
                    </>
                  ) : (
                    <>
                      {tr("Approved server", "Servidor autorizado")}
                      <select
                        value={server}
                        required
                        disabled={busy}
                        onChange={(e) => {
                          select(e.target.value);
                          secret("");
                        }}
                      >
                        {state.hosts.length > 1 && (
                          <option value="">
                            {tr("Choose server", "Elige servidor")}
                          </option>
                        )}
                        {state.hosts.map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                    </>
                  )}
                </label>
                {manual && (
                  <label>
                    {tr("Port", "Puerto")}
                    <input
                      type="number"
                      required
                      min={1}
                      max={65535}
                      value={port}
                      disabled={busy}
                      onChange={(e) => {
                        changePort(e.target.value);
                        approve(false);
                        secret("");
                      }}
                    />
                  </label>
                )}
                <label>
                  {tr("Email", "Correo")}
                  <input
                    type="email"
                    value={address}
                    readOnly={!!outgoingFor}
                    required
                    disabled={busy}
                    onChange={(e) => {
                      user(e.target.value);
                      secret("");
                    }}
                  />
                </label>
                {manual && (
                  <label>
                    {tr("Username (optional)", "Usuario (opcional)")}
                    <input
                      autoComplete="off"
                      placeholder={
                        address || tr("Same as email", "Igual al correo")
                      }
                      maxLength={254}
                      value={login}
                      disabled={busy}
                      onChange={(e) => {
                        changeLogin(e.target.value);
                        secret("");
                      }}
                    />
                  </label>
                )}
                <label>
                  {manual
                    ? tr("Password", "Contraseña")
                    : tr("App password", "Contraseña de aplicación")}
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    required
                    maxLength={512}
                    disabled={busy}
                    onChange={(e) => secret(e.target.value)}
                  />
                </label>
              </div>
              <div>
                {manual && (
                  <label className="mailOpt">
                    <input
                      type="checkbox"
                      required
                      checked={approved}
                      disabled={busy || !server || !port}
                      onChange={(e) => approve(e.target.checked)}
                    />
                    {tr(
                      "I authorize this connection to ",
                      "Autorizo la conexión a ",
                    )}
                    {server || tr("my server", "mi servidor")} · {port}
                  </label>
                )}
                {smtp && (
                  <label className="mailOpt">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={enable}
                      onChange={(e) => {
                        allow(e.target.checked);
                        save(false);
                      }}
                    />
                    {tr(
                      "Enable sending after review",
                      "Habilitar envío con revisión",
                    )}
                  </label>
                )}
                {!manual && state.persistent && (!smtp || enable) && (
                  <label className="mailOpt">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={remember}
                      onChange={(e) => save(e.target.checked)}
                    />
                    {tr(
                      "Remember encrypted credentials on this device for 7 days",
                      "Recordar credenciales cifradas en este equipo durante 7 días",
                    )}
                  </label>
                )}
                {!remember && (
                  <p>
                    {smtp && !enable
                      ? tr("One-time verification.", "Verificación única.")
                      : tr(
                          "Credentials stay in the local process for 15 minutes.",
                          "Las credenciales quedan en el proceso local durante 15 minutos.",
                        )}
                  </p>
                )}
              </div>
              <button
                className="primary"
                disabled={busy || (!!manual && !approved)}
              >
                <Icon name={smtp ? "shield-check" : "refresh"} />
                {smtp
                  ? enable
                    ? tr("Connect SMTP", "Conectar SMTP")
                    : tr("Verify SMTP", "Verificar SMTP")
                  : tr(
                      "Connect and read headers",
                      "Conectar y leer encabezados",
                    )}
              </button>
            </form>
          )
        ) : (
          <div className="mailSetup">
            <p>
              {local
                ? web
                  ? tr(
                      "Sign-in is unavailable. Choose IMAP or POP3 if your provider supports app passwords.",
                      "El inicio de sesión no está disponible. Elige IMAP o POP3 si tu proveedor admite contraseñas de aplicación.",
                    )
                  : tr(
                      "Manual setup is available in the desktop app.",
                      "La configuración manual está disponible en la aplicación de escritorio.",
                    )
                : tr(
                    "This preview uses fictional data. Open the desktop app to connect your account.",
                    "Esta vista usa datos ficticios. Abre la aplicación de escritorio para conectar tu cuenta.",
                  )}
            </p>
            <div className="mailControls">
              {local && web && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    reset("imap");
                    user(address || hint.trim());
                  }}
                >
                  <Icon name="settings" />
                  {tr("Set up manually", "Configurar manualmente")}
                </button>
              )}
              {!smtp && (
                <button onClick={() => demo(!example)}>
                  <Icon name="eye" />
                  {example
                    ? tr("Hide example", "Ocultar ejemplo")
                    : tr("View example", "Ver ejemplo")}
                </button>
              )}
            </div>
          </div>
        )}
        {busy && <p role="status">{tr("Connecting…", "Conectando…")}</p>}
        {error && <p role="alert">{error}</p>}
        {note && <p role="status">{note}</p>}
        {(list || example) && (
          <div className="mailHeaders">
            {example && (
              <b>
                {tr("Fictional data", "Datos ficticios")} · {titles[kind]}
              </b>
            )}
            {(
              list ?? [
                {
                  id: "example1",
                  from: "Maya Chen",
                  subject: tr("Design review", "Revisión de diseño"),
                  date: null,
                  unread: true,
                },
                {
                  id: "example2",
                  from: "Oliver Reed",
                  subject: tr(
                    "Partnership proposal",
                    "Propuesta de colaboración",
                  ),
                  date: null,
                  unread: false,
                },
              ]
            ).map((r) => (
              <div key={r.id}>
                <b>
                  {r.unread && <i />}
                  {r.from || "—"}
                </b>
                <span>{r.subject || tr("No subject", "Sin asunto")}</span>
                <small>{r.date ? datetime(r.date) : "—"}</small>
              </div>
            ))}
            {list?.length === 0 && <p>{tr("Inbox empty", "Bandeja vacía")}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
