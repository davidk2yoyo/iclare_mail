import { memory, preferred } from "./desktop-memory";
import { SignaturePreview } from "./SignaturePreview";
import {
  logoLimit,
  plainSignatureHTML,
  signatureLimit,
  signatureMarkup,
  type SignatureStyle,
} from "./signature";
import { clearChats } from "./MailChat";
import { MailboxLogo, MailboxMark } from "./MailboxLogo";
import { useState, useEffect, useRef } from "react";
import { forgetAccount } from "./memory";
import { inTurn, urgency } from "./turns";
import { Brand, SymbolIcon as Icon } from "./Icons";
import { names, isProvider } from "./ai-contract";
import {
  Sparkles,
  ChevronRight,
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  HardDrive,
  Palette,
} from "lucide-react";
import { MailboxAi, errorText, useAi, type Tr } from "./AiSession";
import {
  MailAccountForm,
  type Connection,
  type Endpoint,
  knownServers,
} from "./MailAccountForm";
import "./mail-connections.css";
import { nativeHeaders } from "./launch";
import {
  AppearancePicker,
  MailboxColor,
  useMailboxColors,
} from "./MailboxColor";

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
  aiInbox?: string;
  signature?: string;
  signatureStyle?: SignatureStyle;
  backgroundSync?: boolean;
  syncErrorAt?: number;
  full?: boolean;
  remember?: boolean;
  until?: number;
  kind: Kind;
  address: string;
  host?: string;
  port?: number;
  login?: string;
  id: string;
  at?: number;
  delta?: number;
};
export type Header = {
  to?: string;
  sender?: string;
  messageId?: string;
  refs?: string[];
  robot?: boolean;
  flagged?: boolean;
  follow?: boolean;
  automationLabels?: string[];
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
  rememberManual?: boolean;
  canSave?: boolean;
};
type Sync = Status & {
  selected: string;
  rows: Header[];
  at: number;
  delta: number;
};
let sequence = 0;
let readingStatus: { generation: number; result: Promise<unknown> } | undefined;
/** Work nobody waits for takes turns, so a click always finds a free connection. */
export const request = <T,>(
  route: string,
  body?: unknown,
  signal?: AbortSignal,
) => inTurn(urgency(route, body), () => send<T>(route, body, signal));
function send<T>(
  route: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (route !== "status" || body || signal)
    return fetchMail<T>(route, body, signal);
  const generation = memory.generation;
  if (readingStatus?.generation === generation)
    return readingStatus.result as Promise<T>;
  const result = fetchMail<T>(route).finally(() => {
    if (readingStatus?.result === result) readingStatus = undefined;
  });
  readingStatus = { generation, result };
  return result;
}
async function fetchMail<T>(
  route: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const order = ++sequence,
    before = memory.generation;
  const read = route === "status" || route === "inbox";
  const response = await fetch("/api/mail/" + route, {
    credentials: "same-origin",
    signal: signal ?? (read ? AbortSignal.timeout(10000) : undefined),
    cache: "no-store",
    redirect: "error",
    method: body ? "POST" : "GET",
    headers: {
      ...nativeHeaders,
      "x-iclare": "1",
      ...(body
        ? { "content-type": "application/json", "x-iclare-approve": "once" }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error);
  if (route === "disconnect") forgetAccount((body as { id: string }).id);
  if (
    read ||
    ["disconnect", "keep", "signature", "sync-preference"].includes(route) ||
    (route === "sync" && !(body as { id?: string })?.id)
  )
    return memory.accept(value, order, before, !read) as T;
  if (route === "copy") {
    // A plain check may answer after a change. useMailCopy keeps what it shows.
    const op = (body as { op?: string })?.op;
    if (op === "clear") memory.clearCopy();
    else if (op) memory.saveCopy(value, before);
  }
  if (route === "contacts" || route === "replies" || route === "filters") {
    const { id, op } = body as { id: string; op?: string };
    if (route !== "filters" || op !== "preview")
      return memory.saveSettings(id, route, value, before, order) as T;
  }
  if (route === "folder") {
    const { id, kind } = body as { id: string; kind: string };
    if (
      [
        "edit",
        "create",
        "rename",
        "remove",
        "rescue",
        "empty",
        "seen",
        "undo",
      ].includes(kind)
    )
      memory.invalidateFolders(
        id,
        ["create", "rename", "remove", "rescue"].includes(kind),
      );
  }
  return value;
}
export function MailConnections({
  tr,
  manage,
  onStatus,
  outgoingFor,
  native = false,
  startNew = false,
  openInbox,
}: {
  tr: Tr;
  outgoingFor?: string;
  native?: boolean;
  startNew?: boolean;
  onStatus?: (state: Status | undefined, busy: boolean) => void;
  manage?: () => void;
  openInbox?: () => void;
}) {
  const { profile } = useAi();
  const local = native || !!profile?.localRuntime;
  const [state, set] = useState<Status | undefined>(() =>
    native ? memory.current() : undefined,
  );
  const first =
    native && !startNew && state
      ? (preferred(state.accounts.filter((a) => a.kind !== "smtp")) ??
        state.accounts[0])
      : undefined;
  const [kind, choose] = useState<Kind>(
    outgoingFor ? "smtp" : (first?.kind ?? "imap"),
  );
  const initialSelection = useRef(native && !startNew && !first);
  const [active, pick] = useState(first?.id ?? "");
  const [refreshing, setRefreshing] = useState("");
  const selection = useRef(active);
  selection.current = active;
  const [seed, preset] = useState<Endpoint>();
  const [version, restart] = useState(0);
  const [address, user] = useState(outgoingFor ?? "");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [note, notify] = useState("");
  const [list, display] = useState<Header[]>();
  const [example, demo] = useState(false);
  const [full, read] = useState(false);
  useEffect(() => onStatus?.(state, busy), [onStatus, state, busy]);
  const account = state?.accounts.find((a) => a.id === active);
  const { color, change } = useMailboxColors();
  const connected = state?.accounts ?? [];
  const incoming = connected.filter((a) => a.kind !== "smtp");
  const visible = native
    ? connected.filter(
        (a) =>
          a.kind !== "smtp" ||
          !incoming.some(
            (i) =>
              (i.kind === "imap" || i.kind === "pop") &&
              i.address === a.address,
          ) ||
          connected.filter((s) => s.kind === "smtp" && s.address === a.address)
            .length > 1,
      )
    : connected;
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
  const datetime = (at: number) =>
    new Date(at).toLocaleString(tr("en-US", "es-ES"), {
      dateStyle: "short",
      timeStyle: "short",
    });
  useEffect(() => {
    if (!local || busy) return;
    let live = true;
    const refresh = () =>
      request<Status>("status")
        .then((status) => {
          if (live) {
            set(status);
            if (initialSelection.current) {
              initialSelection.current = false;
              const first =
                preferred(status.accounts.filter((a) => a.kind !== "smtp")) ??
                status.accounts[0];
              if (first) reset(first.kind, first.id);
            }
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
  }, [local, active, busy]);
  function reset(next: Kind, id = "") {
    initialSelection.current = false;
    choose(next);
    preset(undefined);
    restart((v) => v + 1);
    read(false);
    pick(id);
    notify("");
    warn("");
    user("");
    display(undefined);
    demo(false);
  }
  async function syncExisting() {
    if (!account || refreshing || busy) return;
    const id = account.id,
      before = memory.generation;
    setRefreshing(id);
    warn("");
    notify("");
    try {
      await request<Sync>("sync", { id });
      const latest = await request<Status>("status");
      if (before === memory.generation && selection.current === id) {
        set(latest);
        notify(tr("Up to date", "Al día"));
      }
    } catch {
      if (before === memory.generation && selection.current === id)
        warn(
          tr(
            "Could not sync. Your saved mail is still available.",
            "No se pudo sincronizar. Puedes seguir viendo el correo guardado.",
          ),
        );
    } finally {
      setRefreshing("");
    }
  }
  async function action(
    type: "authorize" | "sync" | "disconnect" | "keep",
    first?: Connection,
    second?: Connection,
  ) {
    if (busy || !local) return;
    if (type === "sync" && !account && !first) return;
    if (
      type === "disconnect" &&
      !confirm(
        tr(
          "Remove this connection and its saved credentials from this device? Other connections will stay active.",
          "¿Eliminar esta conexión y sus credenciales guardadas de este equipo? Las demás conexiones seguirán activas.",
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
      } else if (type === "keep") {
        set(await request<Status>("keep", { id: active, keep: true }));
        notify(
          tr(
            "Connection saved on this device.",
            "Conexión guardada en este equipo.",
          ),
        );
      } else if (type === "disconnect") {
        const res = await request<Status & { revoked?: boolean }>(
          "disconnect",
          { id: active },
        );
        try {
          clearChats(active);
          localStorage.removeItem("mail.logo." + active);
        } catch {
          /* Local storage may be disabled. */
        }
        set(res);
        reset(native && smtp ? "imap" : kind);
        if (res.revoked === false)
          notify(
            tr(
              "Removed locally. Revoke access in your provider’s account permissions.",
              "Cuenta eliminada de este equipo. Revoca el acceso en los permisos de tu proveedor.",
            ),
          );
      } else {
        const res = await request<Sync>(
          "sync",
          account ? { id: account.id } : first,
        );
        let latest = res;
        if (second) {
          try {
            latest = await request<Sync>("sync", second);
            if (
              !latest.accounts.some(
                (a) => a.id === latest.selected && a.kind === "smtp",
              )
            )
              throw Error("connection");
          } catch {
            set(res);
            reset("smtp");
            user(second.address);
            preset({
              host: second.host,
              port: String(second.port ?? 465),
              login: second.login ?? "",
              remember: second.remember,
            });
            warn(
              tr(
                "Incoming mail is connected. SMTP could not be saved. Check the outgoing settings and retry, or continue with incoming mail only.",
                "Recepción conectada. No se pudo guardar SMTP. Revisa la salida y vuelve a intentarlo o continúa solo con recepción.",
              ),
            );
            return;
          }
        }
        if (
          smtp &&
          !res.accounts.some((a) => a.id === res.selected && a.kind === "smtp")
        )
          throw Error("connection");
        const {
          desktop,
          oauth,
          hosts,
          accounts,
          persistent,
          rememberManual,
          canSave,
        } = latest;
        set({
          desktop,
          oauth,
          hosts,
          accounts,
          persistent,
          rememberManual,
          canSave,
        });
        if (smtp) {
          pick(res.selected);
          notify(
            tr(
              "SMTP saved. Review each message before sending.",
              "SMTP guardado. Revisarás cada mensaje antes de enviarlo.",
            ),
          );
          return;
        }
        pick(res.selected);
        display(res.rows);
        if (second) {
          notify(
            tr(
              "Incoming and outgoing mail saved. No message sent.",
              "Recepción y envío guardados. No se envió ningún mensaje.",
            ),
          );
          return;
        }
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
  function detect(value: string) {
    const address = value.trim(),
      domain = address.split("@")[1]?.toLowerCase();
    const suggested = ["gmail.com", "googlemail.com"].includes(domain)
      ? "gmail"
      : ["outlook.com", "live.com", "hotmail.com", "outlook.es"].includes(
            domain,
          )
        ? "microsoft"
        : "imap";
    reset(native && !state?.oauth.includes(suggested) ? "imap" : suggested);
    user(address);
    const host = state?.hosts.find(
      (h) => h === "imap." + domain || h === "mail." + domain,
    );
    if (host) preset({ host, port: "993", login: "" });
    else if (native && !state?.hosts.length && domain) {
      const known = knownServers(domain);
      if (known) preset({ host: known[0], port: "993", login: "" });
    }
    notify(
      tr(
        "Suggested provider. Check the server or choose another option.",
        "Proveedor sugerido. Revisa el servidor o elige otra opción.",
      ),
    );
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
      "IMAP sync is read-only. Mailbox changes require separate authorization.",
      "IMAP sincroniza en modo de lectura. Los cambios requieren autorización aparte.",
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
    <section
      id="mailSetup"
      className={
        "glass card mailConnect" +
        (native && account && !outgoingFor ? " manageAccounts" : "")
      }
    >
      <div className="line">
        <h2>
          <Icon name="mail-cog" />
          {native
            ? tr("Mail accounts", "Cuentas de correo")
            : tr("Email connections", "Conexiones de correo")}
        </h2>
        {native && !!connected.length && (
          <button
            className="primary addMailbox"
            disabled={busy}
            onClick={() => {
              reset("imap");
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLInputElement>(
                    ".nativeAccounts input[type=email]",
                  )
                  ?.focus(),
              );
            }}
          >
            <Icon name="circle-plus" />
            {tr("Add account", "Añadir cuenta")}
          </button>
        )}
        {manage && (
          <button className="link" onClick={manage}>
            <Icon name="settings" />
            {tr("Manage demo accounts", "Administrar cuentas de prueba")}
          </button>
        )}
      </div>
      {local && !outgoingFor && !account && (web || !ready) && (
        <form
          className="mailWizard"
          onSubmit={(e) => {
            e.preventDefault();
            detect(address);
          }}
        >
          <label>
            {tr("Add an account", "Añadir cuenta")}
            <input
              type="email"
              value={address}
              required
              disabled={busy}
              placeholder="alex@example.com"
              onChange={(e) => user(e.target.value)}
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
          {visible.map((a) => (
            <button
              key={a.id}
              disabled={busy}
              aria-pressed={active === a.id}
              onClick={() => reset(a.kind, a.id)}
            >
              {native ? (
                <span className="settingsMark">
                  <MailboxMark
                    id={a.id}
                    color={color(a.id, Math.max(0, incoming.indexOf(a)))}
                  />
                </span>
              ) : (
                <Brand id={a.kind} />
              )}
              <span>
                <b>{a.address}</b>
                <small>
                  {titles[a.kind]}
                  {native &&
                  a.kind !== "smtp" &&
                  connected.some(
                    (s) => s.kind === "smtp" && s.address === a.address,
                  )
                    ? " + SMTP"
                    : ""}{" "}
                  {!native && (
                    <>
                      · {a.at ? datetime(a.at) : tr("Authorized", "Autorizada")}
                    </>
                  )}
                </small>
              </span>
              {native && <ChevronRight size={15} />}
            </button>
          ))}
        </div>
      ) : null}
      {!outgoingFor && (!native || (!account && !seed?.update && !smtp)) && (
        <div className="mailTabs">
          {kinds
            .filter(
              (id) =>
                !native ||
                (id !== "smtp" &&
                  (id === "imap" || id === "pop" || state?.oauth.includes(id))),
            )
            .map((id) => (
              <button
                key={id}
                aria-pressed={kind === id && !account}
                disabled={busy}
                onClick={() => {
                  if (kind === id && !account && !seed?.update) return;
                  reset(id);
                  user(address);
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
                    : tr("Outgoing mail", "Correo de salida")
                  : !web && !account
                    ? tr(
                        "Incoming mail and optional sending",
                        "Recepción y envío opcional",
                      )
                    : tr("Read-only inbox", "Bandeja de solo lectura")}
            </strong>
            {!(native && account && !web && !smtp) && (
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
                    : native && !web && !smtp
                      ? tr(
                          "Your mail stays on its server. This computer keeps an encrypted copy so it opens instantly.",
                          "Tu correo sigue en su servidor. Este PC guarda una copia cifrada para abrirlo al instante.",
                        )
                      : description[kind]}{" "}
                {!smtp &&
                  !native &&
                  tr(
                    "IMAP loads 100 headers per page. Messages and attachments load on demand.",
                    "IMAP carga 100 encabezados por página. Los mensajes y adjuntos se cargan a petición.",
                  )}
              </p>
            )}
          </div>
          {!native && (
            <span className="badgeState">
              <Icon name={local ? "device-desktop" : "cloud-lock"} size={15} />
              {local
                ? tr("Local app", "App local")
                : tr("Preview", "Vista previa")}
            </span>
          )}
        </div>
        {account ? (
          <>
            {native ? (
              <dl className="connectionInfo">
                <div>
                  <dt>
                    {smtp ? <ArrowUpRight /> : <ArrowDownLeft />}
                    {smtp
                      ? tr("Sending", "Envío")
                      : tr("Incoming", "Recepción")}
                  </dt>
                  <dd>
                    {titles[account.kind]}
                    {account.host && " · " + account.host}
                    {account.port && " · " + account.port}
                  </dd>
                </div>
                {!smtp && !web && (
                  <div>
                    <dt>
                      <ArrowUpRight />
                      {tr("Sending", "Envío")}
                    </dt>
                    <dd>
                      {sender
                        ? "SMTP · " + sender.host + " · " + (sender.port ?? 465)
                        : tr("Not configured", "Sin configurar")}
                    </dd>
                  </div>
                )}
                {!smtp && (
                  <div>
                    <dt>
                      <RefreshCw />
                      {tr("Last sync", "Última sincronización")}
                    </dt>
                    <dd>
                      {account.at ? datetime(account.at) : tr("Never", "Nunca")}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>
                    <HardDrive />
                    {tr("Connection", "Conexión")}
                  </dt>
                  <dd>
                    {account.remember
                      ? tr("Saved on this device", "Guardada en este equipo")
                      : tr("Session only", "Solo esta sesión")}
                    {account.until &&
                      " · " +
                        tr("Expires ", "Caduca ") +
                        datetime(account.until)}
                  </dd>
                </div>
              </dl>
            ) : (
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
                  ? tr("Saved on this device", "Guardada en este equipo")
                  : tr(
                      "Connected for this session",
                      "Conectada durante esta sesión",
                    )}
                {!smtp &&
                  state?.persistent &&
                  tr(" · Encrypted cache · 24 h", " · Caché cifrada · 24 h")}
              </p>
            )}
            {native && !smtp && (
              <div className="identityPicker">
                <strong>
                  <Palette size={16} />
                  {tr("Appearance", "Apariencia")}
                </strong>
                <MailboxColor
                  tr={tr}
                  address={account.address}
                  value={color(account.id, incoming.indexOf(account))}
                  onChange={(hex) => change(account.id, hex)}
                />
                <MailboxLogo key={account.id} id={account.id} tr={tr} />
                <AppearancePicker
                  key={account.id}
                  id={account.id}
                  color={color(account.id, incoming.indexOf(account))}
                  tr={tr}
                />
                {account.kind === "imap" && (
                  <label className="accountSyncPreference">
                    <input
                      type="checkbox"
                      checked={account.backgroundSync !== false}
                      onChange={async (e) => {
                        try {
                          set(
                            await request<Status>("sync-preference", {
                              id: account.id,
                              enabled: e.target.checked,
                            }),
                          );
                          localStorage.removeItem("manualSync:" + account.id);
                        } catch {
                          warn(
                            tr(
                              "Could not change sync settings.",
                              "No se pudo cambiar la sincronización.",
                            ),
                          );
                        }
                      }}
                    />
                    {tr("Automatic sync", "Sincronización automática")}
                  </label>
                )}
                {!!account.syncErrorAt && (
                  <p role="status">
                    {tr(
                      "The last background sync failed. Your saved mail is still available.",
                      "La última sincronización en segundo plano falló. Tus correos guardados siguen disponibles.",
                    )}
                  </p>
                )}
              </div>
            )}
            {native && (smtp || sender) && (
              <MailboxAi
                mailbox={
                  smtp
                    ? incoming.find(
                        (a) =>
                          a.address.toLowerCase() ===
                          account.address.toLowerCase(),
                      )?.id
                    : account.id
                }
              >
                <SignatureSettings
                  key={(smtp ? account : sender!).id}
                  account={smtp ? account : sender!}
                  tr={tr}
                  saved={set}
                />
              </MailboxAi>
            )}
            <div className="mailControls">
              {!web &&
                state?.canSave &&
                (!account.remember || account.until !== undefined) && (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => action("keep")}
                  >
                    <Icon name="shield-check" />
                    {tr(
                      "Keep this connection until I disconnect it",
                      "Guardar esta conexión hasta que la desconecte",
                    )}
                  </button>
                )}
              {native && !web && account.host && (
                <button
                  disabled={busy}
                  className="outline"
                  onClick={() => {
                    reset(account.kind);
                    user(account.address);
                    preset({
                      host: account.host!,
                      port: String(
                        account.port ??
                          (smtp ? 465 : kind === "pop" ? 995 : 993),
                      ),
                      login: account.login ?? "",
                      remember: account.remember,
                      update: true,
                    });
                  }}
                >
                  <Icon name="settings" />
                  {tr("Update password", "Actualizar contraseña")}
                </button>
              )}
              {(manage || native) &&
                (account.kind === "imap" || account.kind === "pop") && (
                  <button
                    className="outline"
                    disabled={busy}
                    onClick={() => {
                      reset("smtp", sender?.id);
                      user(account.address);
                      if (!sender)
                        preset({
                          host: state?.hosts.length === 1 ? state.hosts[0] : "",
                          port: "465",
                          login: "",
                        });
                    }}
                  >
                    <Icon name="send" />
                    {sender
                      ? tr("Manage sending (SMTP)", "Administrar envío (SMTP)")
                      : tr("Set up sending (SMTP)", "Configurar envío (SMTP)")}
                  </button>
                )}
              {!smtp && openInbox && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    if (native) {
                      localStorage.setItem("mail.active", account.id);
                      sessionStorage.setItem("mail.view." + account.id, "mail");
                    }
                    openInbox();
                  }}
                >
                  <Icon name="inbox" />
                  {native
                    ? tr("Open inbox", "Abrir bandeja")
                    : tr("Open unified inbox", "Abrir bandeja unificada")}
                </button>
              )}
              {!smtp && (
                <button
                  className="outline"
                  disabled={busy || !!refreshing}
                  aria-busy={refreshing === active}
                  onClick={() => (native ? syncExisting() : action("sync"))}
                >
                  <Icon name="refresh" />
                  {native
                    ? refreshing === active
                      ? tr("Syncing…", "Sincronizando…")
                      : tr("Sync now", "Sincronizar ahora")
                    : tr("Sync headers", "Sincronizar encabezados")}
                </button>
              )}
              <button
                className="disconnect"
                disabled={busy}
                onClick={() => action("disconnect")}
              >
                <Icon name="trash" />
                {native && !smtp && sender
                  ? tr("Disconnect incoming mail", "Desconectar recepción")
                  : tr("Disconnect", "Desconectar")}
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
            <MailAccountForm
              key={version}
              tr={tr}
              state={state}
              kind={kind}
              address={address}
              onAddress={user}
              detect={detect}
              locked={!!outgoingFor || !!seed?.update || (smtp && !!seed)}
              seed={seed}
              busy={busy}
              onProbe={(connection) => request("probe", connection)}
              onSave={(first, second) => action("sync", first, second)}
            />
          )
        ) : (
          <div className="mailSetup">
            <p>
              {native && !state && !error
                ? tr("Loading connections…", "Cargando conexiones…")
                : local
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
                    user(address);
                  }}
                >
                  <Icon name="settings" />
                  {tr("Set up manually", "Configurar manualmente")}
                </button>
              )}
              {!native && !smtp && (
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
        {!native && (list || example) && (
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

function SignatureSettings({
  account,
  tr,
  saved,
}: {
  account: Account;
  tr: Tr;
  saved: (s: Status) => void;
}) {
  const [html, format] = useState(!!account.signatureStyle?.html);
  const [value, edit] = useState(
    account.signatureStyle?.html || account.signature || "",
  );
  const [logo, setLogo] = useState(account.signatureStyle?.logo);
  const editor = useRef<HTMLTextAreaElement>(null);
  function insert(tag: "strong" | "em" | "br") {
    const field = editor.current;
    if (!field) return;
    const { selectionStart: start, selectionEnd: end } = field;
    const snippet =
      tag === "br"
        ? "<br>"
        : "<" + tag + ">" + value.slice(start, end) + "</" + tag + ">";
    if (value.length + snippet.length - (end - start) > signatureLimit) return;
    edit(value.slice(0, start) + snippet + value.slice(end));
    requestAnimationFrame(() => {
      field.focus();
      const point =
        tag !== "br" && start === end
          ? start + tag.length + 2
          : start + snippet.length;
      field.setSelectionRange(point, point);
    });
  }
  const plain = html ? signatureMarkup(value).text : value.trim();
  const content = html ? value : plainSignatureHTML(value.trim());
  const original = account.signatureStyle?.html || account.signature || "";
  async function chooseLogo(file?: File) {
    if (!file) return;
    report("");
    wait(true);
    let image: ImageBitmap | undefined;
    try {
      if (
        !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
        file.size > 2097152
      )
        throw Error();
      image = await createImageBitmap(file);
      const ratio = Math.min(1, 360 / image.width, 180 / image.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      canvas
        .getContext("2d")!
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL("image/png").split(",")[1];
      if (!encoded || encoded.length > logoLimit) throw Error();
      setLogo(encoded);
    } catch {
      report(
        tr(
          "Choose a smaller PNG, JPEG or WebP logo.",
          "Elige un logo PNG, JPEG o WebP más pequeño.",
        ),
      );
    } finally {
      image?.close();
      wait(false);
    }
  }
  const { profile, invoke } = useAi();
  const [idea, suggest] = useState("");
  async function improve() {
    if (!profile || !isProvider(profile.writer)) {
      report(
        tr(
          "Choose a writing model in AI settings first.",
          "Elige primero un modelo de escritura en Ajustes → IA.",
        ),
      );
      return;
    }
    const provider = profile.writer;
    if (
      !confirm(
        tr(
          "Share only this signature with ",
          "¿Compartir solo esta firma con ",
        ) +
          names[provider] +
          " · " +
          profile.models[provider] +
          "?",
      )
    )
      return;
    wait(true);
    report("");
    suggest("");
    try {
      const next = (
        await invoke("write", {
          task: "signature",
          language: tr("en", "es") as "en" | "es",
          text: plain,
        })
      ).trim();
      if (!next || next.length > 1500) throw Error("large");
      suggest(next);
    } catch (e) {
      report(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  const [status, report] = useState("");
  const [busy, wait] = useState(false);
  async function save() {
    wait(true);
    try {
      const response = await request<Status>("signature", {
        id: account.id,
        signature: plain,
        style:
          (html || logo) && (plain || logo) ? { html: content, logo } : null,
      });
      const current = response.accounts.find((a) => a.id === account.id);
      saved(response);
      format(!!current?.signatureStyle?.html);
      edit(current?.signatureStyle?.html || current?.signature || "");
      report(
        plain || logo
          ? tr("Signature saved.", "Firma guardada.")
          : tr("Signature removed.", "Firma eliminada."),
      );
    } catch {
      report(
        tr("Could not save the signature.", "No se pudo guardar la firma."),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <details className="mailSignature">
      <summary>{tr("Email signature", "Firma de correo")}</summary>
      <p>
        {account.address} · {account.host} ·{" "}
        {account.remember
          ? tr(
              "Saved with this sender on this device.",
              "Se guarda con este remitente en el equipo.",
            )
          : tr(
              "Available until you close the app.",
              "Disponible hasta cerrar la aplicación.",
            )}
      </p>
      <div className="signatureModes">
        <button
          type="button"
          className="outline"
          aria-pressed={!html}
          onClick={() => {
            if (html) {
              edit(plain);
              format(false);
            }
          }}
        >
          {tr("Text", "Texto")}
        </button>
        <button
          type="button"
          className="outline"
          aria-pressed={html}
          onClick={() => {
            if (!html) {
              edit(plainSignatureHTML(value));
              format(true);
            }
          }}
        >
          HTML
        </button>
        <label className="signatureUpload">
          {tr("Upload logo", "Subir logo")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void chooseLogo(file);
            }}
          />
        </label>
        {logo && (
          <button type="button" onClick={() => setLogo(undefined)}>
            {tr("Remove logo", "Quitar logo")}
          </button>
        )}
      </div>
      {html && (
        <div className="signatureModes">
          <button
            type="button"
            disabled={busy}
            onClick={() => insert("strong")}
          >
            <b>{tr("Bold", "Negrita")}</b>
          </button>
          <button type="button" disabled={busy} onClick={() => insert("em")}>
            <em>{tr("Italic", "Cursiva")}</em>
          </button>
          <button type="button" disabled={busy} onClick={() => insert("br")}>
            {tr("Line break", "Salto de línea")}
          </button>
        </div>
      )}
      <textarea
        ref={editor}
        spellCheck={!html}
        aria-label={tr("Signature", "Firma")}
        placeholder={tr(
          "Your name, role and contact information",
          "Tu nombre, cargo y datos de contacto",
        )}
        rows={4}
        disabled={busy}
        maxLength={html ? signatureLimit : 1500}
        value={value}
        onChange={(e) => {
          edit(e.target.value);
          suggest("");
          report("");
        }}
      />
      {(plain || logo) && (
        <div className="signatureReview">
          <small>{tr("Preview", "Vista previa")}</small>
          <SignaturePreview
            text={plain}
            style={
              html || logo ? { html: content, logo, revision: "" } : undefined
            }
            tr={tr}
          />
          {html && /<img\b/i.test(value) && (
            <small>
              {tr(
                "Pictures inside the HTML are not kept. Use Upload logo.",
                "Las imágenes dentro del HTML no se guardan. Usa Subir logo.",
              )}
            </small>
          )}
        </div>
      )}
      {idea && (
        <section className="signatureIdea">
          <b>{tr("Suggested signature", "Firma sugerida")}</b>
          <p dir="auto">{idea}</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              edit(html ? plainSignatureHTML(idea) : idea);
              suggest("");
            }}
          >
            {tr("Use suggestion", "Usar sugerencia")}
          </button>
          <button type="button" onClick={() => suggest("")}>
            {tr("Discard", "Descartar")}
          </button>
        </section>
      )}
      <button
        type="button"
        className="outline"
        disabled={busy || !plain}
        onClick={improve}
      >
        <Sparkles size={15} />
        {tr("Improve with AI", "Mejorar con IA")}
      </button>
      <button
        className="outline"
        disabled={
          busy ||
          !!idea ||
          (value.trim() === original &&
            logo === account.signatureStyle?.logo &&
            html === !!account.signatureStyle?.html)
        }
        onClick={save}
      >
        {plain || logo
          ? tr("Save signature", "Guardar firma")
          : tr("Remove signature", "Eliminar firma")}
      </button>
      <span role="status">{status}</span>
    </details>
  );
}
