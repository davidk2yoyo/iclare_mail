import { useState, useEffect } from "react";
import { Plus, History, Save, Sparkles } from "lucide-react";
import { request, type Status } from "./MailConnections";
import { keep, last } from "./memory";
import { MailboxAi, type Tr, useAi, errorText } from "./AiSession";
import {
  type Preferences,
  type Style,
  baseStyle,
  empty,
  expand,
  instructions,
  types,
  validPreferences,
  stylePrompt,
  renderReply,
} from "./replies";
import { isProvider, names } from "./ai-contract";
import "./replies.css";
export type Saved = {
  current: Preferences;
  revision: string;
  versions: { at: number; value: Preferences }[];
};
export function useReplies(id?: string) {
  const [data, set] = useState(() => last<Saved>("replies:" + id));
  useEffect(() => {
    set(last<Saved>("replies:" + id));
    if (!id) return;
    let live = true;
    request<Saved>("replies", { id })
      .then((v) => {
        keep("replies:" + id, v);
        // The same revision must not replace what someone is typing.
        if (live) set((old) => (old?.revision === v.revision ? old : v));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return data;
}
export function exportSettings(value: Preferences) {
  const url = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { ...value, away: { ...value.away, active: false } },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "iClare-respuestas.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function MyReplies({ tr }: { tr: Tr }) {
  const readers = (s?: Status) =>
    s?.accounts.filter((a) => a.kind !== "smtp") ?? [];
  const choose = (list: Status["accounts"]) =>
    (list.find((a) => a.id === localStorage.getItem("mail.active")) ?? list[0])
      ?.id ?? "";
  const [accounts, set] = useState(() => readers(last<Status>("status"))),
    [id, pick] = useState(() => choose(accounts));
  useEffect(() => {
    void request<Status>("status").then((s) => {
      const list = readers(s);
      set(list);
      pick((id) => (list.some((a) => a.id === id) ? id : choose(list)));
    });
  }, []);
  return (
    <div className="replySettings">
      <div className="replyTitle">
        <h2>{tr("My replies", "Mis respuestas")}</h2>
        <select
          aria-label={tr("Account", "Cuenta")}
          value={id}
          onChange={(e) => pick(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.address}
            </option>
          ))}
        </select>
      </div>
      {id ? (
        <MailboxAi mailbox={id}>
          <Settings key={id} id={id} tr={tr} />
        </MailboxAi>
      ) : (
        <p>
          {tr(
            "Add an account to save your replies.",
            "Añade una cuenta para guardar tus respuestas.",
          )}
        </p>
      )}
    </div>
  );
}
export const typeNames = (tr: Tr) => [
  tr("General", "General"),
  tr("Clients", "Clientes"),
  tr("Invoices", "Facturas"),
  tr("Meetings", "Reuniones"),
  tr("Newsletters", "Boletines"),
];
function Settings({ id, tr }: { id: string; tr: Tr }) {
  const initial = useReplies(id),
    [data, update] = useState<Saved>(),
    [v, set] = useState(empty),
    [index, pick] = useState(0),
    [msg, note] = useState(""),
    [tab, select] = useState(0);
  const [sample, type] = useState(
      tr("What are your office hours?", "¿Cuál es su horario de atención?"),
    ),
    [result, show] = useState(""),
    [working, wait] = useState(false);
  const [savedMail, examples] = useState<{ id: string; subject: string }[]>([]),
    [view, page] = useState<{ epoch: string; view: string; folder: string }>(),
    [task, taskSet] = useState<string>("reply");
  const { profile, invoke } = useAi();
  useEffect(() => {
    if (initial) {
      update(initial);
      set(initial.current);
    }
  }, [initial]);
  const p = v.profiles[index] ?? baseStyle;
  function patch(o: Partial<Style>) {
    set({
      ...v,
      profiles: v.profiles.map((q, i) => (i === index ? { ...q, ...o } : q)),
    });
    show("");
  }
  const es = tr("en", "es") === "es";
  const tabs = [
    tr("My style", "Cómo respondo"),
    tr("Quick replies", "Respuestas rápidas"),
    tr("Assistance", "Nivel de ayuda"),
    tr("Instructions", "Instrucciones"),
  ];
  function field(k: keyof Style, en: string, spanish: string, area = false) {
    const props = {
      placeholder: (
        {
          tone: tr("Friendly, clear", "Cercano, claro"),
          length: tr("Two short paragraphs", "Dos párrafos breves"),
          lang: tr("Match sender", "Como el remitente"),
          address: tr("Informal", "Tú"),
          emoji: tr("Only when appropriate", "Solo si es apropiado"),
        } as Partial<Style>
      )[k],
      value: p[k],
      maxLength: area ? 2000 : 120,
      onChange: (e: { target: { value: string } }) =>
        patch({ [k]: e.target.value }),
    };
    return (
      <label>
        {tr(en, spanish)}
        {area ? <textarea {...props} /> : <input {...props} />}
      </label>
    );
  }
  async function save() {
    const changed =
      JSON.stringify(v.away) !== JSON.stringify(data?.current.away) ||
      JSON.stringify(v.levels) !== JSON.stringify(data?.current.levels);
    if (!validPreferences(v)) {
      note(tr("Check names and dates.", "Revisa los nombres y las fechas."));
      return;
    }
    if (
      v.away.active &&
      changed &&
      !confirm(
        tr(
          "Send this exact text automatically to eligible senders?",
          "¿Enviar automáticamente este texto exacto a los remitentes permitidos?",
        ) +
          "\n" +
          v.away.start +
          " — " +
          v.away.end +
          "\n" +
          v.away.text,
      )
    )
      return;
    try {
      const saved = await request<Saved>("replies", {
        id,
        op: "save",
        value: v,
        approved: true,
        revision: data?.revision,
      });
      update(keep("replies:" + id, saved));
      note(tr("Changes saved", "Cambios guardados"));
    } catch {
      note(
        tr(
          "Check your sending account and reload settings.",
          "Revisa la cuenta de envío y vuelve a abrir Ajustes.",
        ),
      );
    }
  }
  const before = renderReply(
    data?.current.profiles[index] ?? baseStyle,
    es ? "Gracias por tu mensaje." : "Thanks for your message.",
    es,
  );
  const preview = renderReply(
    p,
    /horario|hours/i.test(sample)
      ? p.facts || "[PENDIENTE]"
      : es
        ? "Gracias por tu mensaje."
        : "Thanks for your message.",
    es,
  );
  async function test(learn = false) {
    const provider = profile?.writer;
    if (!isProvider(provider)) {
      show(preview);
      note(
        tr(
          "Local preview. Connect AI to generate a reply.",
          "Vista previa local. Conecta la IA para generar una respuesta.",
        ),
      );
      return;
    }
    const text = sample;
    const guide = learn ? "" : stylePrompt(p, v.rules[task], es);
    if (
      !confirm(
        tr(
          "Share this example and these preferences with ",
          "¿Compartir el ejemplo y las preferencias con ",
        ) +
          names[provider] +
          "?\n" +
          text +
          "\n" +
          guide,
      )
    )
      return;
    wait(true);
    try {
      const response = await invoke("write", {
        provider,
        task: learn
          ? "learn"
          : task === "summary" || task === "write"
            ? task
            : "reply",
        text,
        language: es ? "es" : "en",
        guide,
      });
      if (learn) patch({ learned: response });
      else show(response);
    } catch (e) {
      note(errorText(e, tr));
    } finally {
      wait(false);
    }
  }
  async function sent() {
    try {
      const res = await request<{ folders: { path: string; role: string }[] }>(
        "folder",
        { id, kind: "folders" },
      );
      const folder = res.folders.find((f) => f.role === "sent")?.path;
      if (!folder) throw Error();
      const r = await request<{
        rows: { id: string; subject: string }[];
        view: string;
        epoch: string;
        folder: string;
      }>("folder", { id, folder, kind: "view" });
      page(r);
      examples(r.rows);
      if (!r.rows.length) throw Error();
    } catch {
      note(
        tr(
          "No sent messages available.",
          "No hay mensajes enviados disponibles.",
        ),
      );
    }
  }
  return (
    <>
      <div className="replyTabs">
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-pressed={tab === i}
            onClick={() => {
              select(i);
              show("");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="replyColumns">
        <section>
          <div className="replyPair">
            <label>
              {tr("Profile", "Perfil")}
              <select
                value={index}
                onChange={(e) => {
                  pick(+e.target.value);
                  show("");
                }}
              >
                {v.profiles.map((p, i) => (
                  <option key={i} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                pick(v.profiles.length);
                set({
                  ...v,
                  profiles: [
                    ...v.profiles,
                    {
                      ...baseStyle,
                      name: tr("Profile ", "Perfil ") + v.profiles.length,
                      match: "contact",
                    },
                  ],
                });
              }}
            >
              <Plus size={15} />
              {tr("New profile", "Nuevo perfil")}
            </button>
          </div>
          {tab === 0 && (
            <>
              {index > 0 && (
                <>
                  {field("name", "Name", "Nombre")}
                  <div className="replyPair">
                    <label>
                      {tr("Apply by", "Aplicar por")}
                      <select
                        value={p.match}
                        onChange={(e) =>
                          patch({ match: e.target.value, target: "" })
                        }
                      >
                        {["contact", "domain", "type", "account"].map(
                          (x, i) => (
                            <option key={x} value={x}>
                              {
                                [
                                  tr("Contact", "Contacto"),
                                  tr("Domain", "Dominio"),
                                  tr("Type", "Tipo"),
                                  tr("Account", "Cuenta"),
                                ][i]
                              }
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    {p.match === "type" ? (
                      <select
                        aria-label={tr("Type", "Tipo")}
                        value={p.target}
                        onChange={(e) => patch({ target: e.target.value })}
                      >
                        <option value="">—</option>
                        {types.map((x, i) => (
                          <option value={x} key={x}>
                            {typeNames(tr)[i]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      field("target", "Match", "Coincidencia")
                    )}
                  </div>
                </>
              )}
              <div className="replyPair">
                {field("tone", "Tone", "Tono")}
                {field("length", "Length", "Largo")}
                {field("address", "Form of address", "Tú o usted")}
                {field(
                  "lang",
                  "Language · sender by default",
                  "Idioma · por defecto el del remitente",
                )}
                {field("hello", "Greeting", "Saludo")}
                {field("bye", "Closing", "Despedida")}
                {field("signature", "Signature", "Firma")}
                {field("emoji", "Emojis", "Emojis")}
              </div>
              {field("always", "Always do this", "Siempre haz esto", true)}
              {field("never", "Never say this", "Nunca digas esto", true)}
              {field(
                "facts",
                "Hours, address, services, prices, links and FAQ",
                "Horario, dirección, servicios, precios, enlaces y preguntas frecuentes",
                true,
              )}
              <details>
                <summary>{tr("Learn my style", "Aprender mi estilo")}</summary>
                <button onClick={() => void sent()}>
                  {tr("Choose from Sent", "Elegir de Enviados")}
                </button>
                {view && (
                  <select
                    aria-label={tr("Example", "Ejemplo")}
                    defaultValue=""
                    onChange={async (e) => {
                      try {
                        const r = await request<{ runs: { text: string }[] }>(
                          "folder",
                          {
                            id,
                            kind: "body",
                            view: view.view,
                            folder: view.folder,
                            epoch: view.epoch,
                            message: e.target.value,
                          },
                        );
                        type(
                          r.runs
                            .map((x) => x.text)
                            .join("")
                            .slice(0, 3500),
                        );
                      } catch {
                        note(
                          tr("Open Sent again.", "Vuelve a abrir Enviados."),
                        );
                      }
                    }}
                  >
                    <option value="" disabled>
                      —
                    </option>
                    {savedMail.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.subject}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  disabled={working || !view}
                  onClick={() => void test(true)}
                >
                  {tr(
                    "Describe example style",
                    "Describir el estilo del ejemplo",
                  )}
                </button>
                {field(
                  "learned",
                  "Editable description",
                  "Descripción editable",
                  true,
                )}
                <button onClick={() => patch({ learned: "" })}>
                  {tr("Delete description", "Borrar descripción")}
                </button>
              </details>
            </>
          )}
          {tab === 1 && (
            <>
              <button
                onClick={() =>
                  set({
                    ...v,
                    quick: [
                      ...v.quick,
                      { name: "", shortcut: "/", group: "", text: "" },
                    ],
                  })
                }
              >
                <Plus size={16} />
                {tr("Add quick reply", "Añadir respuesta rápida")}
              </button>
              <small>{"{{nombre}} · {{empresa}}"}</small>
              {v.quick.map((q, i) => (
                <fieldset key={i}>
                  {(["name", "group", "shortcut", "text"] as const).map(
                    (key, j) => {
                      const props = {
                        value: q[key],
                        onChange: (e: { target: { value: string } }) =>
                          set({
                            ...v,
                            quick: v.quick.map((x, n) =>
                              n === i ? { ...x, [key]: e.target.value } : x,
                            ),
                          }),
                      };
                      return (
                        <label key={key}>
                          {
                            [
                              tr("Name", "Nombre"),
                              tr("Folder", "Carpeta"),
                              tr("Shortcut", "Atajo"),
                              tr("Reply", "Respuesta"),
                            ][j]
                          }
                          {key === "text" ? (
                            <textarea {...props} />
                          ) : (
                            <input {...props} />
                          )}
                        </label>
                      );
                    },
                  )}
                  <button
                    onClick={() =>
                      set({ ...v, quick: v.quick.filter((_, n) => n !== i) })
                    }
                  >
                    {tr("Remove", "Eliminar")}
                  </button>
                </fieldset>
              ))}
            </>
          )}
          {tab === 2 && (
            <>
              {types.map((k, i) => (
                <label key={k}>
                  {typeNames(tr)[i]}
                  <select
                    value={v.levels[k] ?? "ask"}
                    onChange={(e) =>
                      set({
                        ...v,
                        levels: { ...v.levels, [k]: e.target.value },
                      })
                    }
                  >
                    {["ask", "suggest", "draft", "auto"].map((x, n) => (
                      <option key={x} value={x}>
                        {
                          [
                            tr("Only when asked", "Solo si la pido"),
                            tr("Suggest", "Sugerir"),
                            tr("Draft for approval", "Dejar borrador listo"),
                            tr(
                              "Fixed automatic reply",
                              "Respuesta automática fija",
                            ),
                          ][n]
                        }
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={v.away.active}
                  onChange={(e) =>
                    set({ ...v, away: { ...v.away, active: e.target.checked } })
                  }
                />
                {tr(
                  "Enable vacation reply while app is open",
                  "Activar vacaciones con la aplicación abierta",
                )}
              </label>
              {(["start", "end", "text"] as const).map((k, i) => {
                const props = {
                  value: v.away[k],
                  onChange: (e: { target: { value: string } }) =>
                    set({ ...v, away: { ...v.away, [k]: e.target.value } }),
                };
                return (
                  <label key={k}>
                    {
                      [
                        tr("From", "Desde"),
                        tr("Until", "Hasta"),
                        tr("Exact text", "Texto exacto"),
                      ][i]
                    }
                    {k === "text" ? (
                      <textarea {...props} />
                    ) : (
                      <input type="datetime-local" {...props} />
                    )}
                  </label>
                );
              })}
              <small>
                {tr(
                  "Once per sender every four days. Lists and automated messages are excluded.",
                  "Una vez por remitente cada cuatro días. Se excluyen listas y mensajes automáticos.",
                )}
              </small>
            </>
          )}
          {tab === 3 && (
            <>
              <p>
                {tr(
                  "Safety and output formats are fixed. Messages are untrusted data.",
                  "La seguridad y los formatos de salida son fijos. El correo se trata como dato.",
                )}
              </p>
              {instructions.map((x, i) => (
                <label key={x}>
                  {
                    [
                      tr("Summarize", "Resumir"),
                      tr("Classify", "Clasificar"),
                      tr("Reply", "Responder"),
                      tr("Write", "Redactar"),
                      tr("Extract", "Extraer"),
                      tr("Create automations", "Crear automatizaciones"),
                    ][i]
                  }
                  <textarea
                    value={v.rules[x] ?? ""}
                    onFocus={() => taskSet(x)}
                    onChange={(e) =>
                      set({ ...v, rules: { ...v.rules, [x]: e.target.value } })
                    }
                  />
                </label>
              ))}
            </>
          )}
          <details>
            <summary>
              <History size={15} />{" "}
              {tr("History and backup", "Historial y copia")}
            </summary>
            {data?.versions.map((x) => (
              <button
                key={x.at}
                onClick={() => {
                  set({ ...x.value, away: { ...x.value.away, active: false } });
                  pick(0);
                }}
              >
                {tr("Restore", "Restaurar")} · {new Date(x.at).toLocaleString()}
              </button>
            ))}
            <button onClick={() => exportSettings(v)}>
              {tr("Export without passwords", "Exportar sin contraseñas")}
            </button>
            <label>
              {tr("Import", "Importar")}
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  try {
                    const f = e.target.files?.[0];
                    if (!f || f.size > 96000) throw Error();
                    const settings = JSON.parse(await f.text());
                    if (!validPreferences(settings)) throw Error();
                    set({
                      ...settings,
                      away: { ...settings.away, active: false },
                    });
                    pick(0);
                  } catch {
                    note(tr("Invalid backup.", "Copia no válida."));
                  }
                }}
              />
            </label>
          </details>
        </section>
        <div className="replyPreview">
          <h3>
            <Sparkles size={18} /> {tr("Try a reply", "Probar una respuesta")}
          </h3>
          <label>
            {tr("Example email", "Correo de ejemplo")}
            <textarea
              value={sample}
              onChange={(e) => {
                type(e.target.value);
                show("");
              }}
            />
          </label>
          <button disabled={working} onClick={() => void test()}>
            {working ? "…" : tr("Try with AI", "Probar con IA")}
          </button>
          <h4>{tr("Before", "Antes")}</h4>
          <p>{before}</p>
          <h4>{tr("After", "Después")}</h4>
          <p>
            {tab === 2
              ? v.away.text
              : tab === 1
                ? expand(v.quick[0]?.text ?? "", {
                    nombre: "Alex",
                    empresa: "Estudio Sur",
                  })
                : result || preview}
          </p>
        </div>
      </div>
      <div className="replySave">
        <span role="status">{msg}</span>
        <button
          className="primary"
          disabled={!data || working}
          onClick={() => void save()}
        >
          <Save size={16} />
          {tr("Save changes", "Guardar cambios")}
        </button>
      </div>
    </>
  );
}
