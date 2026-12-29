import { useEffect, useRef, useState } from "react";
import type { Tr } from "./AiSession";
import type { Status } from "./MailConnections";
import { SymbolIcon as Icon } from "./Icons";

export function knownServers(domain: string) {
  if (["gmail.com", "googlemail.com"].includes(domain))
    return ["imap.gmail.com", "smtp.gmail.com"];
  if (["icloud.com", "me.com", "mac.com"].includes(domain))
    return ["imap.mail.me.com", "smtp.mail.me.com"];
  if (["yahoo.com", "ymail.com"].includes(domain))
    return ["imap.mail.yahoo.com", "smtp.mail.yahoo.com"];
  if (["outlook.com", "hotmail.com", "live.com", "outlook.es"].includes(domain))
    return ["outlook.office365.com", "smtp-mail.outlook.com"];
}
type Protocol = "imap" | "pop" | "smtp";
export type Endpoint = {
  host: string;
  login: string;
  port: string;
  remember?: boolean;
  update?: boolean;
};
type Fields = Endpoint & { password: string; approved: boolean };
export type Connection = {
  kind: Protocol;
  address: string;
  host: string;
  port?: number;
  login?: string;
  approvedHost?: string;
  password: string;
  enable: boolean;
  remember: boolean;
};
const ports = { imap: "993", pop: "995", smtp: "465" };
const protocols = { imap: "IMAP", pop: "POP3", smtp: "SMTP" };

export function MailAccountForm({
  tr,
  state,
  kind,
  address,
  onAddress,
  detect,
  locked,
  seed,
  busy: saving,
  onProbe,
  onSave,
}: {
  tr: Tr;
  state: Status;
  kind: Protocol;
  address: string;
  onAddress: (address: string) => void;
  detect: (address: string) => void;
  locked: boolean;
  seed?: Endpoint;
  busy: boolean;
  onProbe: (connection: Connection) => Promise<{ verified: Protocol }>;
  onSave: (first: Connection, second?: Connection) => Promise<void>;
}) {
  const [testing, test] = useState(false);
  const [report, result] = useState<{ ok: boolean; text: string }>();
  const current = useRef(0);
  useEffect(
    () => () => {
      current.current++;
    },
    [],
  );
  const busy = saving || testing;
  async function verify(first: Connection, second?: Connection) {
    const token = ++current.current;
    test(true);
    const done: string[] = [];
    for (const conn of second ? [first, second] : [first]) {
      const label = protocols[conn.kind];
      result({ ok: true, text: tr("Checking ", "Verificando ") + label + "…" });
      try {
        const reply = await onProbe({
          ...conn,
          enable: false,
          remember: false,
        });
        if (current.current !== token) return;
        if (reply.verified !== conn.kind) throw Error("connection");
        done.push(label);
      } catch (e) {
        if (current.current !== token) return;
        const code = e instanceof Error ? e.message : "";
        const reason =
          code === "auth"
            ? tr(
                "Check your username and app password.",
                "Revisa tu usuario y la contraseña de aplicación.",
              )
            : code === "dns" || code === "endpoint"
              ? tr(
                  "Check the server name and port.",
                  "Revisa el servidor y el puerto.",
                )
              : code === "timeout" || code === "busy"
                ? tr(
                    "Try again in a moment.",
                    "Vuelve a intentarlo en unos instantes.",
                  )
                : tr(
                    "Check server, TLS and credentials.",
                    "Revisa el servidor, TLS y las credenciales.",
                  );
        result({
          ok: false,
          text: (done.length ? done[0] + " ✓ · " : "") + label + " · " + reason,
        });
        test(false);
        return;
      }
    }
    result({
      ok: true,
      text:
        done.join(" ✓ · ") +
        " ✓ · " +
        tr(
          "Verified. Nothing saved or sent.",
          "Conexión verificada. No se guardó ni se envió nada.",
        ),
    });
    test(false);
  }
  const manual = !!state.desktop && !state.hosts.length;
  const smtpOnly = kind === "smtp";
  const initial = (protocol: Protocol): Fields => ({
    host: state.hosts.length === 1 ? state.hosts[0] : "",
    port: ports[protocol],
    login: "",
    password: "",
    approved: false,
  });
  const [incoming, receive] = useState<Fields>(() => ({
    ...initial(kind),
    ...seed,
  }));
  const known = knownServers(address.split("@")[1]?.toLowerCase() ?? "");
  const [outgoing, send] = useState<Fields>(() => ({
    ...initial("smtp"),
    ...(manual && known && seed?.host === known[0]
      ? {
          host: known[1],
          port:
            known[0] === "imap.mail.me.com" ||
            known[0] === "outlook.office365.com"
              ? "587"
              : "465",
        }
      : {}),
  }));
  const [paired, pair] = useState(false);
  const [same, reuse] = useState(false);
  const canSave = !!state.canSave;
  const [remember, persist] = useState(
    seed?.remember ?? (canSave && !!state.desktop),
  );
  const server = (fields: Fields) => fields.host.trim().toLowerCase();
  function payload(
    protocol: Protocol,
    fields: Fields,
    credentials = fields,
  ): Connection {
    const host = server(fields);
    return {
      kind: protocol,
      host,
      address: address.trim(),
      remember,
      enable: protocol === "smtp",
      // Google's app passwords are displayed as four groups of four.
      password:
        ["imap.gmail.com", "pop.gmail.com", "smtp.gmail.com"].includes(host) &&
        /^([a-zA-Z0-9]{4}\s+){3}[a-zA-Z0-9]{4}$/.test(
          credentials.password.trim(),
        )
          ? credentials.password.replace(/\s/g, "")
          : credentials.password,
      ...(manual && {
        port: Number(fields.port),
        login: credentials.login.trim() || address.trim(),
        approvedHost: fields.approved ? host + ":" + Number(fields.port) : "",
      }),
    };
  }
  function section(
    protocol: Protocol,
    fields: Fields,
    update: (next: Fields) => void,
    optional = false,
  ) {
    const sending = protocol === "smtp";
    const shared = optional && same;
    function change(patch: Partial<Endpoint>) {
      update({ ...fields, ...patch, approved: false, password: "" });
      reuse(false);
    }
    return (
      <fieldset disabled={busy} className="mailServer">
        <legend>
          {sending
            ? tr("Outgoing mail", "Correo de salida")
            : tr("Incoming mail", "Correo de entrada")}{" "}
          · {protocols[protocol]}
        </legend>
        {optional && (
          <label className="mailOpt">
            <input
              type="checkbox"
              checked={paired}
              onChange={(e) => {
                pair(e.target.checked);
                reuse(false);
                send({ ...outgoing, approved: false, password: "" });
              }}
            />
            {tr("Set up sending (optional)", "Configurar envío (opcional)")}
          </label>
        )}
        <div className="serverInputs">
          <label>
            {tr("Server", "Servidor")}
            {manual ? (
              <input
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={
                  (protocol === "pop" ? "pop" : protocol) + ".example.com"
                }
                value={fields.host}
                disabled={!!seed?.update || (optional && !paired)}
                required
                maxLength={253}
                onChange={(e) => change({ host: e.target.value })}
              />
            ) : (
              <select
                value={fields.host}
                required
                disabled={!!seed?.update || (optional && !paired)}
                onChange={(e) => change({ host: e.target.value })}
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
                value={fields.port}
                disabled={!!seed?.update || (optional && !paired)}
                onChange={(e) => change({ port: e.target.value })}
              />
            </label>
          )}
        </div>
        <small className="manualGuide">
          {sending && manual ? "465 · TLS  /  587 · STARTTLS" : "TLS"}
        </small>
        {optional && paired && (
          <label className="mailOpt">
            <input
              type="checkbox"
              checked={same}
              onChange={(e) => {
                reuse(e.target.checked);
                send({ ...outgoing, password: "", approved: false });
              }}
            />
            {tr(
              "Use incoming username and password",
              "Usar usuario y contraseña de entrada",
            )}
          </label>
        )}
        {(!optional || paired) && !shared && (
          <>
            {manual && (
              <label>
                {tr("Username (optional)", "Usuario (opcional)")}
                <input
                  autoComplete="off"
                  placeholder={
                    address || tr("Same as email", "Igual al correo")
                  }
                  maxLength={254}
                  value={fields.login}
                  readOnly={!!seed?.update}
                  onChange={(e) => change({ login: e.target.value })}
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
                value={fields.password}
                required
                maxLength={512}
                onChange={(e) =>
                  update({ ...fields, password: e.target.value })
                }
              />
            </label>
          </>
        )}
        {manual && (!optional || paired) && (
          <label className="mailOpt">
            <input
              type="checkbox"
              required
              checked={fields.approved}
              disabled={!server(fields) || !fields.port}
              onChange={(e) =>
                update({ ...fields, approved: e.target.checked })
              }
            />
            {tr("I authorize the connection to ", "Autorizo la conexión a ")}
            {server(fields) || tr("my server", "mi servidor")} · {fields.port}
          </label>
        )}
        {sending && (
          <p>
            {optional && !paired
              ? tr(
                  "You can receive mail now and set up sending later.",
                  "Puedes recibir correo y configurar el envío más tarde.",
                )
              : tr(
                  "Review each message before sending. Setup sends no mail.",
                  "Revisarás cada mensaje antes de enviarlo. Esta configuración no envía correos.",
                )}
          </p>
        )}
      </fieldset>
    );
  }
  return (
    <form
      className="accountSetup"
      onChange={() => result(undefined)}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          busy ||
          (manual && (!incoming.approved || (paired && !outgoing.approved)))
        )
          return;
        const first = payload(kind, incoming);
        const second = paired
          ? payload("smtp", outgoing, same ? incoming : outgoing)
          : undefined;
        if (
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
          "probe"
        ) {
          void verify(first, second);
          return;
        }
        result(undefined);
        receive({ ...incoming, password: "", approved: false });
        send({ ...outgoing, password: "", approved: false });
        void onSave(first, second);
      }}
    >
      <div className="mailFields">
        <div className="mailWizard">
          <label>
            {tr("Email", "Correo")}
            <input
              type="email"
              placeholder="alex@example.com"
              value={address}
              readOnly={locked}
              required
              disabled={busy}
              onChange={(e) => {
                onAddress(e.target.value);
                receive({ ...incoming, password: "", approved: false });
                send({ ...outgoing, password: "", approved: false });
                reuse(false);
              }}
            />
          </label>
          {!smtpOnly && !seed?.update && (
            <button
              type="button"
              className="outline"
              disabled={busy || !address.trim()}
              onClick={() => detect(address)}
            >
              <Icon name="search" />
              {tr("Detect provider", "Detectar proveedor")}
            </button>
          )}
        </div>
        {manual && !smtpOnly && (
          <details className="mailProof" open={!!known}>
            <summary>{tr("How to sign in", "Cómo iniciar sesión")}</summary>
            <p>
              {known?.[0] === "imap.gmail.com"
                ? tr(
                    "Google Account → Security → 2-Step Verification → App passwords. Create one for iClare Mail and paste it below.",
                    "Cuenta de Google → Seguridad → Verificación en dos pasos → Contraseñas de aplicaciones. Crea una para iClare Mail y pégala abajo.",
                  )
                : known?.[0] === "imap.mail.me.com"
                  ? tr(
                      "Apple Account → Sign-In and Security → App-Specific Passwords → Generate.",
                      "Cuenta de Apple → Inicio de sesión y seguridad → Contraseñas específicas de apps → Generar.",
                    )
                  : known?.[0] === "imap.mail.yahoo.com"
                    ? tr(
                        "Yahoo Account Security → Generate app password. Choose iClare Mail.",
                        "Seguridad de la cuenta de Yahoo → Generar contraseña de aplicación. Elige iClare Mail.",
                      )
                    : known?.[0] === "outlook.office365.com"
                      ? tr(
                          "Outlook requires modern sign-in. Use Microsoft if available. Basic password login may be blocked.",
                          "Outlook requiere autenticación moderna. Usa Microsoft si está disponible. Puede bloquear el acceso con contraseña.",
                        )
                      : tr(
                          "Enter the IMAP and SMTP settings from your provider. If it requires an app password, create one under Security.",
                          "Introduce los servidores IMAP y SMTP de tu proveedor. Si necesitas contraseña de aplicación, créala en Seguridad.",
                        )}
            </p>
          </details>
        )}
        <div className="serverPair">
          {section(kind, incoming, receive)}
          {!smtpOnly && !seed?.update && section("smtp", outgoing, send, true)}
        </div>
      </div>
      <div>
        {canSave && (
          <label className="mailOpt">
            <input
              type="checkbox"
              disabled={busy}
              checked={remember}
              onChange={(e) => persist(e.target.checked)}
            />
            {tr(
              "Keep this account on this device until I disconnect it",
              "Guardar la cuenta en este equipo hasta que la desconecte",
            )}
          </label>
        )}
        <p role={state.desktop && !canSave ? "alert" : undefined}>
          {remember
            ? tr(
                "Credentials are encrypted. The inbox will refresh when you reopen the app.",
                "Las credenciales se guardan cifradas. La bandeja se actualizará al abrir la aplicación.",
              )
            : state.desktop && !canSave
              ? tr(
                  "Secure storage is unavailable. This connection ends when you close the app.",
                  "El almacenamiento seguro no está disponible. La conexión se cerrará al salir de la aplicación.",
                )
              : tr(
                  "Use this account until the local service closes.",
                  "La cuenta permanecerá conectada hasta cerrar el servicio local.",
                )}
        </p>
      </div>
      {manual && (
        <div className="connectionProbe">
          <button
            type="submit"
            value="probe"
            className="outline"
            disabled={
              busy || !incoming.approved || (paired && !outgoing.approved)
            }
          >
            <Icon name="shield-check" />
            {tr("Test connection", "Probar conexión")}
          </button>
          <small role={report && !report.ok ? "alert" : "status"}>
            {report?.text ??
              tr(
                "Test sign-in without downloading messages or saving credentials.",
                "Verifica el acceso sin descargar mensajes ni guardar credenciales.",
              )}
          </small>
        </div>
      )}
      <button
        className="primary"
        disabled={
          busy ||
          (manual && (!incoming.approved || (paired && !outgoing.approved)))
        }
      >
        <Icon name="shield-check" />
        {seed?.update
          ? tr("Update password", "Actualizar contraseña")
          : smtpOnly
            ? tr("Save and enable SMTP", "Guardar y habilitar SMTP")
            : paired
              ? tr(
                  "Save incoming and outgoing mail",
                  "Guardar recepción y envío",
                )
              : tr("Save incoming mail", "Guardar recepción")}
      </button>
    </form>
  );
}
