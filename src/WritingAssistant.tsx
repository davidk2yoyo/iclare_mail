import { request as mailRequest } from "./MailConnections";
import { useReplies } from "./MyReplies";
import { useEffect, useState, useRef } from "react";
import {
  Sparkles,
  X,
  ArrowUp,
  Check,
  RefreshCw,
  TextQuote,
  Reply,
  LoaderCircle,
} from "lucide-react";
import { IconButton } from "./ui";
import { useAi, errorText } from "./AiSession";
import { isProvider, names } from "./ai-contract";
import { SymbolIcon } from "./Icons";
import { Dictation } from "./Dictation";
import {
  demoWriting,
  deviceWriting,
  options,
  type Availability,
  type Task,
  type Brief,
  type DeviceModel,
} from "./assistant";
import type { Mail } from "./core";
type Tr = (a: string, b: string) => string;
const language = (tr: Tr) => tr("en", "es") as Brief["language"];
function useAssistant(
  tr: Tr,
  reading = false,
  inbox?: string,
  guide?: string,
  source = "message",
) {
  const lang = language(tr);
  const api = (window as Window & { LanguageModel?: DeviceModel })
    .LanguageModel;
  const [status, report] = useState<Availability>("unavailable");
  const { profile, invoke } = useAi();
  const [override, select] = useState<string>();
  const mode =
    override ??
    (reading ? profile?.routes?.reading : undefined) ??
    profile?.writer ??
    "demo";
  const [partial, stream] = useState("");
  const engines = profile
    ? [
        ...profile.keys,
        ...(profile.localRuntime ? ["ollamaLocal" as const] : []),
      ]
    : [];
  const local = mode === "device";
  const remote = isProvider(mode);
  const [remember, rememberGrant] = useState(false);
  const optionsForMail = useReplies(reading ? inbox : undefined);
  const [review, ask] = useState<Brief>();
  const [problem, setProblem] = useState("");
  const [result, show] = useState<{ task: Task; text: string }>();
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    let live = true;
    if (api?.availability)
      api
        .availability(options(lang))
        .then((s) => {
          if (live) report(s);
        })
        .catch(() => {
          if (live) report("unavailable");
        });
    return () => {
      live = false;
      request.current?.abort();
    };
  }, [lang, api]);
  function clear() {
    request.current?.abort();
    request.current = null;
    ask(undefined);
    setProblem("");
    stream("");
    show(undefined);
    fail(false);
    wait(false);
  }
  async function run(
    task: Task,
    text: string,
    first?: string,
    confirmed = false,
    context?: string,
  ) {
    clear();
    if (!text.trim()) return;
    if (local && (!api || status === "unavailable")) {
      setProblem(
        tr(
          "On-device AI is unavailable. Select another engine.",
          "La IA del dispositivo no está disponible. Elige otro motor.",
        ),
      );
      return;
    }
    if ((remote || local) && text.length > 6000) {
      fail(true);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const brief = {
      guide: guide ?? optionsForMail?.current.rules[task],
      task,
      context,
      provider: isProvider(mode) ? mode : undefined,
      language: lang,
      text,
      first:
        task === "reply" || task === "write" ? first?.slice(0, 120) : undefined,
    };
    if (remote) {
      const key = JSON.stringify([
        mode,
        profile?.models[mode],
        profile?.revision,
        task,
        reading,
        ...(source === "message" ? [] : [source]),
      ]);
      let allowed = false;
      if (inbox && (!confirmed || remember)) {
        wait(true);
        try {
          allowed = (
            await mailRequest<{ allowed: boolean }>("permissions", {
              id: inbox,
              key,
              op: confirmed ? "allow" : "check",
            })
          ).allowed;
        } catch {
          /* default to a single confirmation */
        }
        if (controller.signal.aborted) return;
        wait(false);
      }
      if (!confirmed && !allowed) {
        rememberGrant(false);
        ask(brief);
        return;
      }
    }
    wait(true);
    try {
      const value = remote
        ? await invoke("write", brief, controller.signal, undefined, (part) => {
            if (!controller.signal.aborted) stream((s) => s + part);
          })
        : local && api
          ? await deviceWriting(api, brief, controller.signal)
          : demoWriting(brief);
      if (!controller.signal.aborted) {
        if (local) report("available");
        show({ task, text: value });
      }
    } catch (e) {
      if (!controller.signal.aborted) setProblem(errorText(e, tr));
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const engine =
    !engines.length && !remote && !local && status === "unavailable" ? (
      <small
        title={tr(
          "On-device AI unavailable. Local templates only.",
          "IA del dispositivo no disponible. Solo plantillas locales.",
        )}
      >
        {tr("Local templates", "Plantillas locales")}
      </small>
    ) : (
      <select
        aria-label={tr("Writing engine", "Motor de escritura")}
        value={mode}
        onChange={(e) => {
          clear();
          select(e.target.value);
        }}
      >
        <option value="demo">
          {tr("Local templates", "Plantillas locales")}
        </option>
        {profile &&
          engines.map((id) => (
            <option value={id} key={id}>
              {names[id]} · {profile.models[id]}
            </option>
          ))}
        <option value="device" disabled={status === "unavailable"}>
          {tr("On-device AI", "IA del dispositivo")}
        </option>
      </select>
    );
  const notice =
    review && isProvider(mode) && profile ? (
      <div className="transferReview">
        <strong>
          <SymbolIcon name="cloud-upload" />
          {names[mode]} · {profile.models[mode]}
        </strong>
        <p>
          {mode === "ollamaLocal"
            ? tr(
                "Send this text to the Ollama server on this computer?",
                "¿Enviar este texto a Ollama en este equipo?",
              )
            : tr(
                "Send this text for one paid API request? Private notes and files stay here.",
                "¿Enviar este texto en una solicitud con coste? Las notas privadas y los archivos se quedan aquí.",
              )}
        </p>
        <div className="reviewText">
          {review.first && <b>{review.first} · </b>}
          {review.text}
          {review.guide && (
            <details>
              <summary>{tr("Profile details", "Datos del perfil")}</summary>
              {review.guide}
            </details>
          )}
          {review.context && (
            <details>
              <summary>
                {tr("Original email included", "Correo original incluido")} ·{" "}
                {review.context.length}
              </summary>
              {review.context}
            </details>
          )}
          {profile.style && (
            <p>
              {tr("Style", "Estilo")} · {profile.style}
            </p>
          )}
        </div>
        {inbox && (
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => rememberGrant(e.target.checked)}
            />
            {tr(
              "Remember for this account, model and task. Revoke in My replies.",
              "Recordar para esta cuenta, modelo y función. Revoca en Mis respuestas.",
            )}
          </label>
        )}
        <div className="aiActions">
          <button onClick={clear}>
            <SymbolIcon name="x" />
            {tr("Cancel", "Cancelar")}
          </button>
          <button
            className="primary"
            onClick={() =>
              run(review.task, review.text, review.first, true, review.context)
            }
          >
            <SymbolIcon name="check" />
            {remember
              ? tr("Allow", "Autorizar")
              : tr("Authorize once", "Autorizar una vez")}
          </button>
        </div>
      </div>
    ) : problem ? (
      <p role="alert">{problem}</p>
    ) : busy ? (
      <div className="writingProgress">
        <p role="status">
          <LoaderCircle className="spin" />
          {partial
            ? tr("Writing…", "Redactando…")
            : tr("Preparing suggestion…", "Preparando sugerencia…")}{" "}
          <button type="button" onClick={clear}>
            {tr("Stop", "Detener")}
          </button>
        </p>
        {partial && (
          <div className="readerText" dir="auto">
            {partial}
          </div>
        )}
      </div>
    ) : failed ? (
      <p role="alert">
        {tr(
          "Try a shorter text (up to 6,000 characters) or select Local templates.",
          "Prueba un texto más corto (hasta 6000 caracteres) o elige Plantillas locales.",
        )}
      </p>
    ) : local && status !== "available" ? (
      <p>
        {tr(
          "The next action downloads the browser's local AI model. It may require several GB.",
          "La siguiente acción descarga el modelo local del navegador. Puede ocupar varios GB.",
        )}
      </p>
    ) : null;
  return { local, remote, review, engine, notice, result, run, busy, clear };
}
export function WritingAssistant({
  inbox,
  guide,
  body,
  selected = false,
  first,
  reply,
  tr,
  close,
  apply,
}: {
  body: string;
  inbox?: string;
  guide?: string;
  selected?: boolean;
  first: string;
  reply?: string;
  tr: Tr;
  close: () => void;
  apply: (text: string, subject: boolean) => void;
}) {
  const a = useAssistant(tr, false, inbox, guide);
  useEffect(() => a.clear(), [body, first, reply]);
  const [idea, type] = useState("");
  const [include, includeReply] = useState(true);
  const [change, edit] = useState<string>();
  const suggestion = change ?? a.result?.text ?? "";
  const hasBody = !!body.trim();
  const actions: [Task, string][] = [
    ...(reply
      ? [["reply", tr("Suggest reply", "Sugerir respuesta")] as [Task, string]]
      : []),
    ["polish", tr("Polish", "Mejorar")],
    ["shorten", tr("Shorten", "Acortar")],
    ["formal", tr("Formal", "Formal")],
    ["friendly", tr("Friendly", "Cercano")],
    ["subject", tr("Subject", "Asunto")],
  ];
  if (a.local || a.remote)
    actions.push([
      "translate",
      tr("Translate to English", "Traducir al español"),
    ]);
  // Keep the current draft and suggestion separate until the user applies it.
  const run = (task: Task) => {
    edit(undefined);
    return a.run(
      task,
      task === "reply"
        ? reply!.slice(0, 6000)
        : task === "write"
          ? idea
          : body.trim()
            ? body
            : idea,
      first,
      false,
      task === "write" && include && reply ? reply.slice(0, 4000) : undefined,
    );
  };
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <section
      className="aiCard"
      aria-label={tr("Writing assistant", "Asistente de escritura")}
    >
      <div className="aiHeading">
        <Sparkles />
        <b>{tr("Writing assistant", "Asistente de escritura")}</b>
        {a.engine}
        <IconButton
          label={tr("Close assistant", "Cerrar asistente")}
          onClick={close}
        >
          <X />
        </IconButton>
      </div>
      {!a.result && !a.busy && !a.review && (
        <>
          {selected && (
            <p className="contextToggle">
              {tr(
                "Editing selected text only",
                "Editando solo el texto seleccionado",
              )}
            </p>
          )}
          {reply && (
            <label className="contextToggle">
              <input
                type="checkbox"
                checked={include}
                onChange={(e) => includeReply(e.target.checked)}
              />
              {tr(
                "Use original message for this draft",
                "Usar el mensaje original al redactar",
              )}
              {reply.length > 4000
                ? tr(" (first 4,000 characters)", " (primeros 4000 caracteres)")
                : ""}
            </label>
          )}
          <div className="ideaRow">
            <textarea
              ref={input}
              rows={2}
              maxLength={2000}
              value={idea}
              aria-label={tr("Instructions", "Instrucciones")}
              placeholder={tr("What should I write?", "¿Qué quieres decir?")}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  run("write");
                }
              }}
            />
            <Dictation
              tr={tr}
              label={tr("Dictate instructions", "Dictar instrucciones")}
              insert={(text) => {
                const el = input.current;
                if (!el) return;
                const prefix =
                  el.selectionStart &&
                  !/\s$/.test(el.value.slice(0, el.selectionStart))
                    ? " "
                    : "";
                el.setRangeText(
                  prefix + text,
                  el.selectionStart,
                  el.selectionEnd,
                  "end",
                );
                type(el.value.slice(0, 2000));
                el.focus();
              }}
            />
            <IconButton
              className="icon primary"
              label={tr("Generate draft", "Generar borrador")}
              disabled={!idea.trim()}
              onClick={() => run("write")}
            >
              <ArrowUp />
            </IconButton>
          </div>
          <div className="aiChips">
            {actions.map(([key, label]) => (
              <button
                key={key}
                disabled={key !== "reply" && !hasBody && !idea.trim()}
                onClick={() => run(key)}
              >
                <SymbolIcon
                  size={15}
                  name={
                    (
                      {
                        reply: "mail-forward",
                        plan: "brain-ai",
                        rule: "automation",
                        workflow: "automation",
                        polish: "wand",
                        shorten: "text-size",
                        formal: "writing",
                        friendly: "user-circle",
                        subject: "file-text",
                        translate: "language",
                        summary: "notes",
                        write: "writing",
                      } as const
                    )[key]
                  }
                />
                {label}
              </button>
            ))}
          </div>
          {!a.local && !a.remote && (
            <p>
              {tr(
                "Uses templates and text rules. Choose on-device AI when supported.",
                "Usa plantillas y reglas. La IA local requiere un navegador compatible.",
              )}
            </p>
          )}
        </>
      )}
      {a.notice}
      {a.result && (
        <>
          <textarea
            className="aiPreview"
            rows={a.result.task === "subject" ? 1 : 5}
            aria-label={tr("Suggested text", "Texto sugerido")}
            value={suggestion}
            onChange={(e) => edit(e.target.value)}
          />
          <div className="aiActions">
            <button onClick={() => a.clear()}>
              <RefreshCw />
              {tr("Revise", "Revisar")}
            </button>
            <button
              className="primary"
              disabled={!suggestion.trim()}
              onClick={() => {
                apply(suggestion.trim(), a.result?.task === "subject");
                close();
              }}
            >
              <Check />
              {a.result.task === "subject"
                ? tr("Use subject", "Usar asunto")
                : selected
                  ? tr("Replace selection", "Reemplazar selección")
                  : hasBody
                    ? tr("Replace text", "Reemplazar texto")
                    : tr("Insert draft", "Insertar borrador")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export function ReadingAssistant({
  source,
  inbox,
  message,
  tr,
  reply,
}: {
  inbox?: string;
  source?: "message" | "document" | "thread";
  message: Pick<Mail, "from" | "body">;
  tr: Tr;
  reply: (text: string) => void;
}) {
  const a = useAssistant(tr, true, inbox, undefined, source);
  const first = message.from.split(/[ ,@]/)[0];
  return (
    <section
      className="readAssist"
      aria-label={tr("Reading assistant", "Asistente de lectura")}
    >
      <div className="aiChips">
        <button
          disabled={a.busy}
          onClick={() => a.run("summary", message.body)}
        >
          <TextQuote />
          {tr("Summarize", "Resumir")}
        </button>
        <button
          disabled={a.busy}
          onClick={() => a.run("reply", message.body, first)}
        >
          <Sparkles />
          {tr("Suggest reply", "Sugerir respuesta")}
        </button>
        {a.engine}
      </div>
      {(a.result || a.notice) && (
        <div className="aiCard">
          <div className="aiHeading">
            <Sparkles />
            <b>
              {a.result?.task === "summary"
                ? tr("Summary", "Resumen")
                : a.result
                  ? tr("Suggested reply", "Respuesta sugerida")
                  : tr("Assistant", "Asistente")}
            </b>
            <IconButton
              label={tr("Dismiss", "Cerrar sugerencia")}
              onClick={a.clear}
            >
              <X />
            </IconButton>
          </div>
          {a.notice}
          {a.result && (
            <>
              <p className="readerText">{a.result.text}</p>
              {a.result.task === "reply" && (
                <button className="link" onClick={() => reply(a.result!.text)}>
                  <Reply />
                  {tr("Edit reply", "Editar respuesta")}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
