// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import type { Tr } from "./AiSession";
import { request, type Account } from "./MailConnections";
type View = {
  on: boolean;
  organize: boolean;
  draft: boolean;
  accounts?: string[];
  token?: string;
  uses: { name: string; tool: string; at: number; times: number }[];
  persistent: boolean;
  url: string;
  command: string;
  script: string;
  tools: { name: string; title: string; level: string }[];
};
const labels: Record<string, [string, string]> = {
  list_accounts: ["Saw your accounts", "Vio tus cuentas"],
  list_folders: ["Saw your folders", "Vio tus carpetas"],
  search_mail: ["Searched mail", "Buscó correos"],
  read_mail: ["Read mail", "Leyó correos"],
  read_attachment: ["Read an attachment", "Leyó un adjunto"],
  list_filters: ["Saw your filters", "Vio tus filtros"],
  preview_filter: ["Tried a filter", "Probó un filtro"],
  recent_actions: ["Saw recent changes", "Vio los cambios recientes"],
  move_mail: ["Moved mail", "Movió correos"],
  mark_mail: ["Marked mail", "Marcó correos"],
  create_folder: ["Created a folder", "Creó una carpeta"],
  rename_folder: ["Renamed a folder", "Renombró una carpeta"],
  delete_folder: ["Deleted an empty folder", "Eliminó una carpeta vacía"],
  create_filter: ["Created a filter", "Creó un filtro"],
  pause_filter: ["Paused a filter", "Pausó un filtro"],
  delete_filter: ["Deleted a filter", "Eliminó un filtro"],
  undo_action: ["Undid a change", "Deshizo un cambio"],
  create_draft: ["Prepared a message", "Preparó un correo"],
  draft_status: ["Checked a message", "Miró si salió un correo"],
  find_people: ["Looked for a person", "Buscó a una persona"],
};
const apps = ["claude", "code", "codex", "other"] as const;
/** Lets other assistants on this computer use the mailbox. */
export function ClaraConnect({
  tr: t,
  accounts,
}: {
  tr: Tr;
  accounts: Account[];
}) {
  const [view, show] = useState<View>();
  const [problem, fail] = useState("");
  const [app, choose] = useState<(typeof apps)[number]>("claude");
  const [copied, mark] = useState(false);
  const mine = accounts.filter((a) => a.kind !== "smtp");
  async function run(op: string, extra: object = {}) {
    fail("");
    try {
      show(await request<View>("mcp", { op, ...extra }));
    } catch {
      fail(
        t(
          "This is only available in the desktop app.",
          "Esto solo está disponible en la aplicación de escritorio.",
        ),
      );
    }
  }
  useEffect(() => {
    void run("get");
  }, []);
  if (!view) return <p role="status">{problem}</p>;
  const stdio = {
    command: view.command,
    args: [view.script],
    env: { ICLARE_TOKEN: view.token },
  };
  const http = {
    url: view.url,
    headers: { Authorization: "Bearer " + view.token },
  };
  const recipe: Record<string, [string, string, string]> = {
    claude: [
      "Claude",
      t(
        "In Claude: Settings → Developer → Edit config. Paste this, save and restart Claude.",
        "En Claude: Ajustes → Desarrollador → Editar configuración. Pega esto, guarda y reinicia Claude.",
      ),
      JSON.stringify({ mcpServers: { iclare: stdio } }, null, 2),
    ],
    code: [
      "Claude Code",
      t("Run this in a terminal.", "Ejecuta esto en una terminal."),
      `claude mcp add --scope user --transport http iclare ${view.url} --header "Authorization: Bearer ${view.token}"`,
    ],
    codex: [
      "Codex",
      t(
        "Add this at the end of the file .codex/config.toml in your user folder.",
        "Añade esto al final del archivo .codex/config.toml de tu carpeta de usuario.",
      ),
      `[mcp_servers.iclare]\ncommand = ${JSON.stringify(view.command)}\nargs = [${JSON.stringify(view.script)}]\nenv = { ICLARE_TOKEN = ${JSON.stringify(view.token)} }`,
    ],
    other: [
      t("Cursor and others", "Cursor y otras"),
      t(
        "Paste this in the MCP settings of the application.",
        "Pega esto en los ajustes de MCP de la aplicación.",
      ),
      JSON.stringify({ mcpServers: { iclare: http } }, null, 2),
    ],
  };
  const [, how, code] = recipe[app];
  const allowed = view.accounts ?? mine.map((a) => a.id);
  return (
    <section className="claraConnect">
      <div>
        <h3>
          {t("Use your mail from other AIs", "Usa tu correo desde otras IA")}
        </h3>
        <p>
          {t(
            "Claude, Codex, Cursor and any app compatible with MCP can search, read and organize your mail here. They never see your password, and nothing is sent without you.",
            "Claude, Codex, Cursor y cualquier aplicación compatible con MCP pueden buscar, leer y organizar tu correo desde ahí. Nunca ven tu contraseña y nada se envía sin ti.",
          )}
        </p>
      </div>
      {!view.on ? (
        <>
          <p>
            {t(
              "The mail those apps read is processed by their own AI, under its terms.",
              "Los correos que lean esas aplicaciones los procesa la IA de cada una, según sus condiciones.",
            )}
          </p>
          <button className="primary" onClick={() => void run("on")}>
            {t("Turn on", "Activar")}
          </button>
        </>
      ) : (
        <>
          <fieldset>
            <legend>{t("They can", "Pueden")}</legend>
            <label>
              <input type="checkbox" checked disabled />
              {t("Search and read mail", "Buscar y leer correos")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={view.organize}
                onChange={(e) =>
                  void run("set", { organize: e.target.checked })
                }
              />
              {t(
                "Organize: move, mark, folders and filters",
                "Organizar: mover, marcar, carpetas y filtros",
              )}
            </label>
            <label>
              <input
                type="checkbox"
                checked={view.draft}
                onChange={(e) => void run("set", { draft: e.target.checked })}
              />
              {t(
                "Prepare mail. It appears here and you press Send",
                "Preparar correos. Aparecen aquí y tú pulsas Enviar",
              )}
            </label>
          </fieldset>
          {mine.length > 1 && (
            <fieldset>
              <legend>{t("In these accounts", "En estas cuentas")}</legend>
              {mine.map((a) => (
                <label key={a.id}>
                  <input
                    type="checkbox"
                    checked={allowed.includes(a.id)}
                    onChange={(e) =>
                      void run("set", {
                        accounts: e.target.checked
                          ? [...allowed, a.id]
                          : allowed.filter((x) => x !== a.id),
                      })
                    }
                  />
                  {a.address}
                </label>
              ))}
            </fieldset>
          )}
          <div className="deskLine" role="group">
            {apps.map((k) => (
              <button
                key={k}
                aria-pressed={app === k}
                onClick={() => {
                  choose(k);
                  mark(false);
                }}
              >
                {recipe[k][0]}
              </button>
            ))}
          </div>
          <p>{how}</p>
          <pre tabIndex={0}>{code.replaceAll(view.token!, "••••••••••••")}</pre>
          <div className="deskLine">
            <button
              className="primary"
              onClick={() =>
                void navigator.clipboard.writeText(code).then(
                  () => mark(true),
                  () => fail(t("Could not copy.", "No se pudo copiar.")),
                )
              }
            >
              {copied ? <Check /> : <Copy />}
              {copied
                ? t("Copied", "Copiado")
                : t("Copy with my key", "Copiar con mi clave")}
            </button>
            <button
              onClick={() => {
                mark(false);
                void run("renew");
              }}
            >
              <RefreshCw />
              {t("Change key", "Cambiar clave")}
            </button>
            <button onClick={() => void run("off")}>
              {t("Turn off", "Desactivar")}
            </button>
          </div>
          <small>
            {t(
              "It works while iClare Mail is open. The key is like a password: do not share it. Changing it disconnects the apps you connected.",
              "Funciona mientras iClare Mail está abierto. La clave es como una contraseña: no la compartas. Al cambiarla se desconectan las aplicaciones que conectaste.",
            )}
            {!view.persistent &&
              t(
                " This session is not saved, so the key changes when you close the app.",
                " Esta sesión no se guarda, así que la clave cambia al cerrar la aplicación.",
              )}
          </small>
          <details>
            <summary>{t("Last uses", "Últimos usos")}</summary>
            {!view.uses.length && (
              <p>
                {t("Nobody has used it yet.", "Nadie lo ha usado todavía.")}
              </p>
            )}
            <ul>
              {view.uses.map((u, i) => (
                <li key={i}>
                  <b>{u.name}</b> {t(...(labels[u.tool] ?? [u.tool, u.tool]))}
                  {u.times > 1 && " × " + u.times}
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
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
