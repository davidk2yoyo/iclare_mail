// SPDX-License-Identifier: Apache-2.0
// Services the person connects so that Clara can use them.
import { useEffect, useState, type FormEvent } from "react";
import { Globe, LogIn, Plus, RefreshCw, Terminal, Trash2 } from "lucide-react";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import { linkTrouble } from "./MailChat";
import type { Link } from "./mail-chat";
type View = { items: Link[]; persistent: boolean; added?: string };
// Checked on 31 December 2026: each one lets an application sign in by itself.
const known: [string, string][] = [
  ["Notion", "https://mcp.notion.com/mcp"],
  ["Todoist", "https://ai.todoist.net/mcp"],
  ["Linear", "https://mcp.linear.app/mcp"],
  ["Jira y Confluence", "https://mcp.atlassian.com/v1/mcp/authv2"],
  ["ClickUp", "https://mcp.clickup.com/mcp"],
  ["monday", "https://mcp.monday.com/mcp"],
  ["Airtable", "https://mcp.airtable.com/mcp"],
  ["Canva", "https://mcp.canva.com/mcp"],
  ["Cal.com", "https://mcp.cal.com/mcp"],
  ["Zapier", "https://mcp.zapier.com/api/mcp/mcp"],
];
const back = "http://127.0.0.1:4198/api/mail/connected";
/** "npx -y paquete 'mi carpeta'" as a program and its words. */
export function words(value: string) {
  return [...value.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3],
  );
}
export function ClaraTools({ tr: t }: { tr: Tr }) {
  const [view, show] = useState<View>();
  const [work, doing] = useState("");
  const [problem, fail] = useState("");
  const [form, open] = useState<"web" | "program">();
  async function run(label: string, body: object) {
    if (work) return false;
    doing(label);
    fail("");
    try {
      show(await request<View>("links", body));
      return true;
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      fail(
        m.startsWith("link:")
          ? linkTrouble(m, t)
          : t(
              "It could not be done. Try again.",
              "No se pudo. Inténtalo de nuevo.",
            ),
      );
      return false;
    } finally {
      doing("");
    }
  }
  useEffect(() => {
    void run("list", { op: "list" });
  }, []);
  // The sign-in happens in the browser. Notice when it ends.
  const signing = !!view?.items.some((i) => i.needs === "sign");
  useEffect(() => {
    if (!signing) return;
    const timer = setInterval(() => {
      void request<View>("links", { op: "list" })
        .then(show)
        .catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [signing]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const target = e.currentTarget;
    const v = Object.fromEntries(
      [...new FormData(target)].map(([k, x]) => [k, String(x).trim()]),
    );
    const [command, ...args] = words(v.command ?? "");
    const env = Object.fromEntries(
      (v.env ?? "")
        .split("\n")
        .filter((l) => l.includes("="))
        .map((l) => [
          l.slice(0, l.indexOf("=")).trim(),
          l.slice(l.indexOf("=") + 1).trim(),
        ]),
    );
    const done = await run("add", {
      op: "add",
      name: v.name,
      ...(form === "web"
        ? {
            url: v.url,
            ...(v.key ? { key: v.key } : {}),
            ...(v.header ? { header: v.header } : {}),
          }
        : { command, args, env }),
    });
    if (done) open(undefined);
  }
  if (!view) return <p role="status">{problem}</p>;
  const free = known.filter(
    ([, url]) =>
      !view.items.some(
        (i) => i.kind === "web" && i.where === new URL(url).host,
      ),
  );
  return (
    <section className="claraConnect claraTools">
      <div>
        <h3>{t("Tools for Clara", "Herramientas para Clara")}</h3>
        <p>
          {t(
            "Connect other services and ask Clara in the chat: “check in Notion what we agreed with Ana and write to her”. Before using one, Clara shows you what she will send.",
            "Conecta otros servicios y pídeselo a Clara en el chat: «mira en Notion qué acordamos con Ana y escríbele». Antes de usar una, Clara te enseña lo que va a enviar.",
          )}
        </p>
      </div>
      {view.items.map((i) => (
        <article key={i.id} data-off={!i.on}>
          <header>
            {i.kind === "web" ? <Globe size={18} /> : <Terminal size={18} />}
            <span>
              <b>{i.name}</b>
              <small>{i.where}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label={t("Use ", "Usar ") + i.name}
              checked={i.on}
              disabled={!!work}
              onChange={(e) =>
                void run("set", { op: "set", id: i.id, on: e.target.checked })
              }
            />
          </header>
          {i.needs === "sign" && (
            <div className="deskLine">
              <span role="status">
                {t(
                  "Finish signing in on the page that opened in your browser.",
                  "Termina de entrar en la página que se abrió en tu navegador.",
                )}
              </span>
              <button
                disabled={!!work}
                onClick={() => void run("sign", { op: "sign", id: i.id })}
              >
                <LogIn size={16} />
                {t("Open it again", "Abrirla otra vez")}
              </button>
            </div>
          )}
          {i.needs === "client" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const v = new FormData(e.currentTarget);
                void run("sign", {
                  op: "sign",
                  id: i.id,
                  client_id: String(v.get("client") ?? "").trim(),
                  client_secret: String(v.get("secret") ?? "").trim(),
                });
              }}
            >
              <p>
                {t(
                  "This service asks you to register an application on its website first. Use this return address there:",
                  "Este servicio pide registrar antes una aplicación en su web. Usa allí esta dirección de retorno:",
                )}{" "}
                <code>{back}</code>
              </p>
              <label>
                Client ID
                <input name="client" required maxLength={500} />
              </label>
              <label>
                Client secret
                <input
                  name="secret"
                  type="password"
                  autoComplete="off"
                  maxLength={2000}
                />
              </label>
              <button className="primary" disabled={!!work}>
                {t("Continue", "Continuar")}
              </button>
            </form>
          )}
          {!i.needs && (
            <details>
              <summary>
                {i.tools.filter((x) => x.use !== "off").length}{" "}
                {t("tools in use", "herramientas en uso")}
              </summary>
              <div className="deskLine">
                <button
                  disabled={!!work}
                  onClick={() =>
                    void run("set", {
                      op: "set",
                      id: i.id,
                      tool: "*",
                      use: "ask",
                    })
                  }
                >
                  {t("Ask for all", "Preguntar en todas")}
                </button>
                <button
                  disabled={!!work}
                  onClick={() =>
                    void run("set", {
                      op: "set",
                      id: i.id,
                      tool: "*",
                      use: "off",
                    })
                  }
                >
                  {t("Use none", "No usar ninguna")}
                </button>
              </div>
              <ul>
                {i.tools.map((x) => (
                  <li key={x.name}>
                    <span>
                      <b>{x.title}</b>
                      <small>{x.description}</small>
                    </span>
                    <select
                      aria-label={x.title}
                      value={x.use}
                      disabled={!!work}
                      onChange={(e) =>
                        void run("set", {
                          op: "set",
                          id: i.id,
                          tool: x.name,
                          use: e.target.value,
                        })
                      }
                    >
                      <option value="ask">
                        {t("Ask me first", "Preguntarme antes")}
                      </option>
                      {x.reads && (
                        <option value="auto">
                          {t("Without asking", "Sin preguntar")}
                        </option>
                      )}
                      <option value="off">{t("Do not use", "No usar")}</option>
                    </select>
                  </li>
                ))}
              </ul>
              <small>
                {t(
                  "Only tools that say they just read can be used without asking.",
                  "Solo las que dicen que únicamente consultan pueden usarse sin preguntar.",
                )}
              </small>
            </details>
          )}
          {!!i.uses.length && (
            <details>
              <summary>{t("Last uses", "Últimos usos")}</summary>
              <ul>
                {i.uses.map((u, n) => (
                  <li key={n}>
                    <span>
                      {u.title}
                      {!u.ok && t(" · failed", " · falló")}
                    </span>
                    <time>
                      {new Date(u.at).toLocaleString(t("en", "es"), {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </time>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="deskLine">
            {!i.needs && (
              <button
                disabled={!!work}
                onClick={() => void run("refresh", { op: "refresh", id: i.id })}
              >
                <RefreshCw size={16} />
                {t("Check again", "Volver a comprobar")}
              </button>
            )}
            <button
              disabled={!!work}
              onClick={() => {
                if (
                  confirm(
                    t("Disconnect ", "¿Desconectar ") +
                      i.name +
                      t(
                        "? Its key is erased from this computer.",
                        "? Su clave se borra de este equipo.",
                      ),
                  )
                )
                  void run("remove", { op: "remove", id: i.id });
              }}
            >
              <Trash2 size={16} />
              {t("Disconnect", "Desconectar")}
            </button>
          </div>
        </article>
      ))}
      <div>
        <h4>{t("Connect a service", "Conectar un servicio")}</h4>
        <p>
          {t(
            "It opens its page in your browser to sign in. iClare Mail never sees that password.",
            "Se abre su página en tu navegador para que entres. iClare Mail nunca ve esa contraseña.",
          )}
        </p>
      </div>
      <div className="deskLine">
        {free.map(([name, url]) => (
          <button
            key={name}
            disabled={!!work}
            onClick={() => void run("add", { op: "add", name, url })}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="deskLine">
        <button
          aria-expanded={form === "web"}
          onClick={() => open(form === "web" ? undefined : "web")}
        >
          <Plus size={16} />
          {t("Another service", "Otro servicio")}
        </button>
        <button
          aria-expanded={form === "program"}
          onClick={() => open(form === "program" ? undefined : "program")}
        >
          <Terminal size={16} />
          {t("A program on this computer", "Un programa de este equipo")}
        </button>
      </div>
      {form && (
        <form key={form} onSubmit={(e) => void submit(e)}>
          <label>
            {t("Name", "Nombre")}
            <input name="name" required maxLength={40} />
          </label>
          {form === "web" ? (
            <>
              <label>
                {t("MCP address", "Dirección MCP")}
                <input
                  name="url"
                  type="url"
                  required
                  placeholder="https://…/mcp"
                />
              </label>
              <label>
                {t("Key, if it gave you one", "Clave, si te dio una")}
                <input name="key" type="password" autoComplete="off" />
              </label>
              <details>
                <summary>{t("Advanced", "Avanzado")}</summary>
                <label>
                  {t(
                    "Header for the key. Empty: Authorization",
                    "Cabecera de la clave. Vacío: Authorization",
                  )}
                  <input name="header" placeholder="x-api-key" maxLength={60} />
                </label>
              </details>
            </>
          ) : (
            <>
              <label>
                {t("Command", "Comando")}
                <input
                  name="command"
                  required
                  placeholder="npx -y @modelcontextprotocol/server-memory"
                />
              </label>
              <label>
                {t(
                  "Its settings, one per line: NAME=value",
                  "Sus datos, uno por línea: NOMBRE=valor",
                )}
                <textarea name="env" rows={2} />
              </label>
              <p>
                {t(
                  "A program can do anything your user can. Connect only one you trust.",
                  "Un programa puede hacer lo mismo que tu usuario. Conecta solo uno de confianza.",
                )}
              </p>
            </>
          )}
          <button className="primary" disabled={!!work}>
            {work === "add"
              ? t("Connecting…", "Conectando…")
              : t("Connect", "Conectar")}
          </button>
        </form>
      )}
      {work === "add" && !form && (
        <p role="status">{t("Connecting…", "Conectando…")}</p>
      )}
      {problem && <p role="alert">{problem}</p>}
      <small>
        {t(
          "Keys are kept encrypted on this computer. What Clara sends to a service follows that service's terms.",
          "Las claves se guardan cifradas en este equipo. Lo que Clara envía a un servicio sigue las condiciones de ese servicio.",
        )}
        {!view.persistent &&
          t(
            " This session is not saved: you will have to connect them again.",
            " Esta sesión no se guarda: tendrás que conectarlos otra vez.",
          )}
      </small>
    </section>
  );
}
