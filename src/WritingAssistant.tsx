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
function useAssistant(tr: Tr) {
  const lang = language(tr);
  const api = (window as Window & { LanguageModel?: DeviceModel })
    .LanguageModel;
  const [status, report] = useState<Availability>("unavailable");
  const [local, select] = useState(false);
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
    show(undefined);
    fail(false);
    wait(false);
  }
  async function run(task: Task, text: string, first?: string) {
    clear();
    if (!text.trim()) return;
    if (local && text.length > 6000) {
      fail(true);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const brief = { task, language: lang, text, first };
    wait(true);
    try {
      const value =
        local && api
          ? await deviceWriting(api, brief, controller.signal)
          : demoWriting(brief);
      if (!controller.signal.aborted) {
        if (local) report("available");
        show({ task, text: value });
      }
    } catch {
      if (!controller.signal.aborted) fail(true);
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const engine =
    status === "unavailable" ? (
      <small
        title={tr(
          "On-device AI unavailable. Local templates only.",
          "IA del dispositivo no disponible. Solo plantillas locales.",
        )}
      >
        {tr("Local demo", "Demo local")}
      </small>
    ) : (
      <select
        aria-label={tr("Writing engine", "Motor de escritura")}
        value={local ? "device" : "demo"}
        onChange={(e) => {
          clear();
          select(e.target.value === "device");
        }}
      >
        <option value="demo">{tr("Local demo", "Demo local")}</option>
        <option value="device">
          {tr("On-device AI", "IA del dispositivo")}
        </option>
      </select>
    );
  const notice = busy ? (
    <p role="status">
      <LoaderCircle className="spin" />
      {tr("Preparing suggestion…", "Preparando sugerencia…")}
    </p>
  ) : failed ? (
    <p role="alert">
      {tr(
        "Try a shorter text (up to 6,000 characters) or select Local demo.",
        "Prueba un texto más corto (hasta 6000 caracteres) o elige Demo local.",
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
  return { local, engine, notice, result, run, busy, clear };
}
export function WritingAssistant({
  body,
  first,
  reply,
  tr,
  close,
  apply,
}: {
  body: string;
  first: string;
  reply?: string;
  tr: Tr;
  close: () => void;
  apply: (text: string, subject: boolean) => void;
}) {
  const a = useAssistant(tr);
  useEffect(() => a.clear(), [body, first, reply]);
  const [idea, type] = useState("");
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
  if (a.local)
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
        ? reply!
        : task === "write"
          ? idea
          : body.trim()
            ? body
            : idea,
      first,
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
      {!a.result && !a.busy && (
        <>
          <div className="ideaRow">
            <textarea
              ref={input}
              rows={2}
              maxLength={2000}
              value={idea}
              aria-label={tr("Instructions", "Instrucciones")}
              placeholder={tr(
                "Describe what you want to say…",
                "Describe lo que quieres decir…",
              )}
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
              insert={(text) =>
                type([idea, text].filter(Boolean).join(" ").slice(0, 2000))
              }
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
                {label}
              </button>
            ))}
          </div>
          {!a.local && (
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
  message,
  tr,
  reply,
}: {
  message: Mail;
  tr: Tr;
  reply: (text: string) => void;
}) {
  const a = useAssistant(tr);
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
