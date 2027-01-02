import { request as mailRequest } from "./MailConnections";
import { useReplies } from "./MyReplies";
import { useEffect, useState, useRef, type ReactNode } from "react";
import {
  Sparkles,
  X,
  Check,
  ArrowLeft,
  RefreshCw,
  TextQuote,
  Reply,
  MessageCircleQuestion,
  LoaderCircle,
  CalendarClock,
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
  tongues,
  type Availability,
  type Task,
  type Brief,
  type DeviceModel,
} from "./assistant";
import type { Mail } from "./core";
type Tr = (a: string, b: string) => string;
const language = (tr: Tr) => tr("en", "es") as Brief["language"];
const whole: Task[] = ["summary", "reply", "ask"];
const today = (lang: string) =>
  new Date().toLocaleDateString(lang, { dateStyle: "full" });
type Ask = Omit<Brief, "language" | "provider">;
/** Mark the words of `next` that are not in `old`, in order. */
export function changedWords(old: string, next: string) {
  const a = old.split(/\s+/).filter(Boolean),
    b = next.split(/(\s+)/).filter(Boolean);
  if (a.length > 500 || b.length > 1000) return;
  const words = b.filter((w) => w.trim());
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(words.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = words.length - 1; j >= 0; j--)
      table[i][j] =
        a[i] === words[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
  const kept = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < words.length;)
    if (a[i] === words[j]) {
      kept.add(j++);
      i++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  let at = 0;
  return b.map((text) => ({
    text,
    changed: !!text.trim() && !kept.has(at++),
  }));
}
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
  const [phase, step] = useState<"thinking" | "writing">();
  const [seconds, tick] = useState(0);
  const engines = profile
    ? [
        ...profile.keys,
        ...(profile.localRuntime ? ["ollamaLocal" as const] : []),
      ]
    : [];
  const local = mode === "device";
  const remote = isProvider(mode);
  const optionsForMail = useReplies(reading ? inbox : undefined);
  const [review, ask] = useState<Brief>();
  const [problem, setProblem] = useState("");
  const [result, show] = useState<{
    task: Task;
    text: string;
    source: string;
    cut?: boolean;
  }>();
  const [info, inform] = useState("");
  const last = useRef<Ask>(undefined);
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
  useEffect(() => {
    if (!busy) return;
    tick(0);
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  function clear() {
    request.current?.abort();
    request.current = null;
    ask(undefined);
    setProblem("");
    inform("");
    step(undefined);
    show(undefined);
    fail(false);
    wait(false);
  }
  /**
   * `follow` is a change to a suggestion this provider already wrote, covered
   * by the permission given for that suggestion.
   */
  async function run(input: Ask, confirmed = false, follow = false) {
    clear();
    last.current = input;
    const { task } = input;
    const small = local || mode === "ollamaLocal";
    const text = input.text.slice(
      0,
      whole.includes(task) ? (small ? 6000 : 24000) : undefined,
    );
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
    // A draft is never cut: what is missing would be lost when replacing it.
    const draft = task === "revise" ? (input.context?.length ?? 0) : 0;
    if (
      (remote || local) &&
      ((!whole.includes(task) && text.length > 6000) ||
        draft > (follow && !small ? 12000 : 6000))
    ) {
      fail(true);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const brief: Brief = {
      ...input,
      text,
      guide: input.guide ?? guide ?? optionsForMail?.current.rules[task],
      provider: isProvider(mode) ? mode : undefined,
      language: lang,
      context:
        task === "revise"
          ? input.context
          : input.context?.slice(0, small ? 4000 : 24000),
      background: input.background?.slice(0, small ? 4000 : 24000),
      subject: input.subject?.slice(0, 300) || undefined,
      first: input.first?.slice(0, 120) || undefined,
      today: ["reply", "write", "ask", "revise"].includes(task)
        ? today(lang)
        : undefined,
    };
    // In the installed app the service asks once for each provider.
    if (remote && !follow && !inbox && !confirmed) {
      ask(brief);
      return;
    }
    wait(true);
    try {
      let cut = false;
      const value = remote
        ? await invoke("write", brief, controller.signal, undefined, {
            phase: (p) => {
              if (!controller.signal.aborted) step(p);
            },
            cut: () => {
              cut = true;
            },
          })
        : local && api
          ? await deviceWriting(api, brief, controller.signal)
          : demoWriting(brief);
      if (!controller.signal.aborted) {
        if (local) report("available");
        show({ task, text: value, source: text, cut });
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof Error && e.message === "unchanged")
        inform(errorText(e, tr));
      else setProblem(errorText(e, tr));
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  // The connected app has one place to choose the model: Settings → AI.
  const engine = inbox ? (
    <small>
      {remote
        ? names[mode] + " · " + profile?.models[mode]
        : local
          ? tr("On-device AI", "IA del dispositivo")
          : tr("Without AI", "Sin IA")}
    </small>
  ) : !engines.length && !remote && !local && status === "unavailable" ? (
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
                "Send this text to the provider? It uses one paid request, or two if the answer arrives incomplete. It also covers changes you ask for on the result. Private notes and files stay here.",
                "¿Enviar este texto al proveedor? Usa una solicitud con coste, o dos si la respuesta llega incompleta. También cubre los cambios que pidas sobre el resultado. Las notas privadas y los archivos se quedan aquí.",
              )}
        </p>
        <div className="reviewText">
          {review.first && <b>{review.first} · </b>}
          {review.subject && <b>{review.subject} · </b>}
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
                {review.task === "revise"
                  ? tr("Your text", "Tu texto")
                  : tr(
                      "Original email included",
                      "Correo original incluido",
                    )}{" "}
                · {review.context.length}
              </summary>
              {review.context}
            </details>
          )}
          {review.background && (
            <details>
              <summary>
                {tr("Original email included", "Correo original incluido")} ·{" "}
                {review.background.length}
              </summary>
              {review.background}
            </details>
          )}
          {profile.style && (
            <p>
              {tr("Style", "Estilo")} · {profile.style}
            </p>
          )}
        </div>
        <div className="aiActions">
          <button onClick={clear}>
            <SymbolIcon name="x" />
            {tr("Cancel", "Cancelar")}
          </button>
          <button className="primary" onClick={() => run(review, true)}>
            <SymbolIcon name="check" />
            {tr("Authorize once", "Autorizar una vez")}
          </button>
        </div>
      </div>
    ) : problem ? (
      <div className="aiProblem">
        <p role="alert">{problem}</p>
        {last.current && (
          <button type="button" onClick={() => void run(last.current!)}>
            <RefreshCw />
            {tr("Try again", "Reintentar")}
          </button>
        )}
      </div>
    ) : info ? (
      <p role="status">
        <Check />
        {info}
      </p>
    ) : busy ? (
      <div className="writingProgress">
        <p role="status">
          <LoaderCircle className="spin" />
          {phase === "thinking"
            ? tr("Thinking…", "Pensando…")
            : phase === "writing"
              ? tr("Writing…", "Redactando…")
              : tr("Preparing suggestion…", "Preparando sugerencia…")}{" "}
          {seconds > 1 && <span aria-hidden="true">{seconds} s</span>}
          <button type="button" onClick={clear}>
            {tr("Stop", "Detener")}
          </button>
        </p>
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
  return {
    local,
    remote,
    small: local || mode === "ollamaLocal",
    review,
    engine,
    notice,
    result,
    run,
    busy,
    clear,
  };
}
export function WritingAssistant({
  inbox,
  guide,
  body,
  selected = false,
  first,
  subject,
  to = "",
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
  subject?: string;
  to?: string;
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
  const [wish, want] = useState("");
  const suggestion = change ?? a.result?.text ?? "";
  const hasBody = !!body.trim();
  const smart = a.local || a.remote;
  const actions: [Task, string][] = [
    ["polish", tr("Polish", "Mejorar")],
    ["shorten", tr("Shorten", "Acortar")],
    ["formal", tr("Formal", "Formal")],
    ["friendly", tr("Friendly", "Cercano")],
    ["subject", tr("Subject", "Asunto")],
  ];
  // With text already written, a request changes that text.
  const editing = hasBody && smart;
  const context = include && reply ? reply : undefined;
  // What the first request already sent, so later changes keep it in mind.
  const sent = useRef<Partial<Ask>>({});
  // Keep the current draft and suggestion separate until the user applies it.
  function run(task: Task, extra: Partial<Ask> = {}) {
    edit(undefined);
    want("");
    sent.current = { subject: extra.subject, background: extra.background };
    return a.run({ task, text: body, ...extra });
  }
  /** One button: from the notes, or straight from the message being answered. */
  function compose() {
    if (idea.trim()) void run("write", { text: idea, first, subject, context });
    else if (reply) void run("reply", { text: reply, first, subject });
  }
  function rework() {
    if (idea.trim())
      void run("revise", {
        text: idea,
        context: body,
        background: context,
        subject,
      });
  }
  function adjust(task: Task, note?: string) {
    const current = suggestion;
    edit(undefined);
    want("");
    void a.run(
      note
        ? { ...sent.current, task: "revise", text: note, context: current }
        : { task, text: current },
      false,
      true,
    );
  }
  const input = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  // Keep the main button in sight when the panel opens or changes height.
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, [a.busy, a.review, a.result]);
  const marks =
    a.result?.task === "polish" && change === undefined
      ? changedWords(a.result.source, a.result.text)
      : undefined;
  const whole = a.result?.task === "subject" ? false : smart;
  const robot =
    /^(?:no-?_?reply|do-?not-?reply|notifications?|mailer-daemon)\b/i;
  return (
    <section
      ref={card}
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
          {(!selected || editing) && (
            <>
              {!selected && robot.test(to.trim()) && (
                <p role="note">
                  {tr(
                    "This address usually does not read replies.",
                    "Esta dirección normalmente no lee las respuestas.",
                  )}
                </p>
              )}
              <div className="ideaRow">
                <textarea
                  ref={input}
                  rows={2}
                  maxLength={2000}
                  value={idea}
                  aria-label={tr("Instructions", "Instrucciones")}
                  placeholder={
                    editing
                      ? tr(
                          "What should change in your text? For example: make it warmer",
                          "¿Qué cambio en tu texto? Por ejemplo: hazlo más cordial",
                        )
                      : reply
                        ? tr(
                            "What do you want to say? Optional",
                            "¿Qué quieres decir? Opcional",
                          )
                        : tr(
                            "What do you want to say? For example: ask Ana for the contract",
                            "¿Qué quieres decir? Por ejemplo: pídele el contrato a Ana",
                          )
                  }
                  onChange={(e) => type(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      if (editing) rework();
                      else compose();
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
              </div>
              <div className="aiActions aiCompose">
                {reply && !!idea.trim() && (
                  <label className="contextToggle">
                    <input
                      type="checkbox"
                      checked={include}
                      onChange={(e) => includeReply(e.target.checked)}
                    />
                    {tr("Use the original email", "Usar el correo original")}
                  </label>
                )}
                {editing ? (
                  <>
                    {!selected && (
                      <button
                        className="outline"
                        disabled={!idea.trim() && !reply}
                        onClick={compose}
                      >
                        {tr("Write from scratch", "Escribir de cero")}
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={!idea.trim()}
                      onClick={rework}
                    >
                      <Sparkles />
                      {tr("Change my text", "Cambiar mi texto")}
                    </button>
                  </>
                ) : (
                  <button
                    className="primary"
                    disabled={!idea.trim() && !reply}
                    onClick={compose}
                  >
                    <Sparkles />
                    {reply
                      ? tr("Write the reply", "Escribir la respuesta")
                      : tr("Write the email", "Escribir el correo")}
                  </button>
                )}
              </div>
            </>
          )}
          {hasBody && (
            <div
              className="aiChips"
              role="group"
              aria-label={tr("Improve my text", "Mejorar mi texto")}
            >
              <small>{tr("My text:", "Mi texto:")}</small>
              {actions.map(([key, label]) => (
                <button key={key} onClick={() => run(key)}>
                  <SymbolIcon
                    size={15}
                    name={
                      key === "polish"
                        ? "wand"
                        : key === "shorten"
                          ? "text-size"
                          : key === "friendly"
                            ? "user-circle"
                            : key === "subject"
                              ? "file-text"
                              : "writing"
                    }
                  />
                  {label}
                </button>
              ))}
              {smart && (
                <select
                  aria-label={tr("Translate my text", "Traducir mi texto")}
                  value=""
                  onChange={(e) =>
                    run("translate", { to: e.target.value as Brief["to"] })
                  }
                >
                  <option value="" disabled>
                    {tr("Translate to…", "Traducir a…")}
                  </option>
                  {Object.entries(tongues).map(([k, [en, es]]) => (
                    <option key={k} value={k}>
                      {tr(en, es)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {!smart && (
            <p>
              {tr(
                "Without AI: only templates and text rules. Connect a provider in Settings → AI.",
                "Sin IA: solo plantillas y reglas. Conecta un proveedor en Ajustes → IA.",
              )}
            </p>
          )}
        </>
      )}
      {a.notice}
      {a.result && (
        <>
          {a.result.cut && (
            <p role="alert">
              {tr(
                "The answer was cut. Check the ending before using it.",
                "La respuesta llegó cortada. Revisa el final antes de usarla.",
              )}
            </p>
          )}
          {marks?.some((w) => w.changed) && (
            <p className="aiMarks" dir="auto">
              <small>{tr("Changes", "Cambios")}: </small>
              {marks.map((w, i) =>
                w.changed ? <mark key={i}>{w.text}</mark> : w.text,
              )}
            </p>
          )}
          <textarea
            className="aiPreview"
            rows={a.result.task === "subject" ? 1 : 6}
            aria-label={tr("Suggested text", "Texto sugerido")}
            value={suggestion}
            onChange={(e) => edit(e.target.value)}
          />
          {whole && (
            <>
              <div
                className="aiChips"
                role="group"
                aria-label={tr(
                  "Adjust the suggestion",
                  "Ajustar la sugerencia",
                )}
              >
                <button
                  onClick={() =>
                    adjust(
                      "revise",
                      tr(
                        "Write a different version with the same facts.",
                        "Escribe una versión distinta con los mismos datos.",
                      ),
                    )
                  }
                >
                  <RefreshCw />
                  {tr("Another version", "Otra versión")}
                </button>
                <button onClick={() => adjust("shorten")}>
                  {tr("Shorter", "Más corto")}
                </button>
                <button onClick={() => adjust("formal")}>
                  {tr("More formal", "Más formal")}
                </button>
                <button onClick={() => adjust("friendly")}>
                  {tr("Warmer", "Más cercano")}
                </button>
              </div>
              <form
                className="ideaRow"
                onSubmit={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (wish.trim()) adjust("revise", wish.trim());
                }}
              >
                <input
                  value={wish}
                  maxLength={500}
                  aria-label={tr("Ask for a change", "Pedir un cambio")}
                  placeholder={tr(
                    "Ask for a change: mention Monday…",
                    "Pide un cambio: menciona el lunes…",
                  )}
                  onChange={(e) => want(e.target.value)}
                />
                <button disabled={!wish.trim()}>
                  {tr("Apply", "Aplicar")}
                </button>
              </form>
            </>
          )}
          <div className="aiActions">
            <button onClick={() => a.clear()}>
              <ArrowLeft />
              {tr("Back", "Volver")}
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
                    : tr("Use this text", "Usar este texto")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
export function ReadingAssistant({
  live,
  source,
  inbox,
  message,
  tr,
  reply,
  mode = "full",
  due,
  contextBadge,
  children,
}: {
  inbox?: string;
  source?: "message" | "document" | "thread";
  message: Pick<Mail, "from" | "body"> & { subject?: string };
  tr: Tr;
  live?: boolean;
  reply: (text: string) => void;
  mode?: "full" | "top" | "bottom";
  due?: string;
  contextBadge?: ReactNode;
  children?: ReactNode;
}) {
  const a = useAssistant(tr, true, inbox, undefined, source);
  const [question, type] = useState("");
  const [askOpen, setAskOpen] = useState(false);
  const askInput = useRef<HTMLInputElement>(null);
  const first = message.from.split(/[ ,@]/)[0];
  const limit = a.small ? 6000 : 24000;
  const resultCard = (a.result || a.notice) && (
    <div className="aiCard">
      <div className="aiHeading">
        <Sparkles />
        <b>
          {a.result?.task === "summary"
            ? tr("Summary", "Resumen")
            : a.result?.task === "ask"
              ? tr("Answer", "Respuesta")
              : a.result
                ? tr("Suggested reply", "Respuesta sugerida")
                : tr("Assistant", "Asistente")}
        </b>
        {a.result && !a.remote && !a.local && (
          <small>{tr("Without AI", "Sin IA")}</small>
        )}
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
          {a.result.cut && (
            <p role="alert">
              {tr("The answer was cut.", "La respuesta llegó cortada.")}
            </p>
          )}
          <p className="readerText" dir="auto">
            {a.result.text}
          </p>
          {a.result.task === "reply" && (
            <button className="link" onClick={() => reply(a.result!.text)}>
              <Reply />
              {tr("Edit reply", "Editar respuesta")}
            </button>
          )}
        </>
      )}
    </div>
  );
  if (mode === "top") {
    return (
      <section
        className="readAssist claraTop"
        aria-label={tr("Clara for this email", "Clara para este correo")}
      >
        <div className="aiChips claraBar">
          <span className="claraTag">
            <Sparkles size={15} aria-hidden />
            Clara
          </span>
          {contextBadge}
          <button
            disabled={a.busy}
            onClick={() => a.run({ task: "summary", text: message.body })}
          >
            <TextQuote size={15} />
            {tr("Summarize", "Resumir")}
          </button>
          <button
            type="button"
            className="askToggle"
            aria-expanded={askOpen}
            disabled={a.busy}
            onClick={() => {
              const next = !askOpen;
              setAskOpen(next);
              if (next)
                requestAnimationFrame(() =>
                  askInput.current?.focus({ preventScroll: true }),
                );
            }}
          >
            <MessageCircleQuestion size={15} />
            {tr("Ask", "Preguntar")}
          </button>
          {due && (
            <span className="dueBadge">
              <CalendarClock size={14} aria-hidden />
              {due}
            </span>
          )}
        </div>
        {askOpen &&
          (a.remote || a.local ? (
            <form
              className="ideaRow askMail"
              onSubmit={(e) => {
                e.preventDefault();
                if (question.trim())
                  void a.run({
                    task: "ask",
                    text: question.trim(),
                    context: message.body,
                  });
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setAskOpen(false);
                }
              }}
            >
              <MessageCircleQuestion size={17} />
              <input
                ref={askInput}
                value={question}
                maxLength={500}
                aria-label={tr(
                  "Ask about this email",
                  "Preguntar sobre este correo",
                )}
                placeholder={
                  source === "document"
                    ? tr(
                        "Ask about this document",
                        "Pregunta sobre este documento",
                      )
                    : source === "thread"
                      ? tr(
                          "Ask about this conversation",
                          "Pregunta sobre esta conversación",
                        )
                      : tr("Ask about this email", "Pregunta sobre este correo")
                }
                onChange={(e) => type(e.target.value)}
              />
              <button type="submit" disabled={a.busy || !question.trim()}>
                {tr("Send", "Enviar")}
              </button>
              <IconButton
                label={tr("Close question", "Cerrar pregunta")}
                onClick={() => setAskOpen(false)}
              >
                <X />
              </IconButton>
            </form>
          ) : (
            <p className="askHint" role="status">
              {tr(
                "Connect an AI provider in Settings → AI to ask Clara.",
                "Conecta un proveedor en Ajustes → IA para preguntar a Clara.",
              )}
            </p>
          ))}
        {(a.remote || a.local) &&
          message.body.length > limit &&
          (askOpen || !!a.result || !!a.notice) && (
            <small className="limitNote">
              {tr("Only the first ", "Solo se leen los primeros ") +
                limit.toLocaleString(tr("en", "es")) +
                tr(" characters are read.", " caracteres.")}
            </small>
          )}
        {resultCard}
      </section>
    );
  }
  if (mode === "bottom") {
    return (
      <section
        className="readAssist claraBottom"
        aria-label={tr("Reply with Clara", "Responder con Clara")}
      >
        <div className="aiChips claraBar claraReplyBar">
          <button
            disabled={a.busy}
            className="claraReply"
            onClick={() =>
              a.run({
                task: "reply",
                text: message.body,
                first,
                subject: message.subject,
              })
            }
          >
            <Sparkles size={15} />
            {tr("Reply with Clara", "Responder con Clara")}
          </button>
          {children}
        </div>
        {resultCard}
      </section>
    );
  }
  return (
    <section
      className="readAssist"
      aria-label={tr("Reading assistant", "Asistente de lectura")}
    >
      <div className="aiChips">
        <button
          disabled={a.busy}
          onClick={() => a.run({ task: "summary", text: message.body })}
        >
          <TextQuote />
          {tr("Summarize", "Resumir")}
        </button>
        <button
          disabled={a.busy}
          className={live || inbox ? "claraReply" : undefined}
          onClick={() =>
            a.run({
              task: "reply",
              text: message.body,
              first,
              subject: message.subject,
            })
          }
        >
          <Sparkles />
          {live || inbox
            ? tr("Reply with Clara", "Responder con Clara")
            : tr("Suggest reply", "Sugerir respuesta")}
        </button>
        {a.engine}
      </div>
      {(a.remote || a.local) && (
        <form
          className="ideaRow askMail"
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim())
              void a.run({
                task: "ask",
                text: question.trim(),
                context: message.body,
              });
          }}
        >
          <MessageCircleQuestion size={17} />
          <input
            value={question}
            maxLength={500}
            aria-label={tr(
              "Ask about this email",
              "Preguntar sobre este correo",
            )}
            placeholder={
              source === "document"
                ? tr("Ask about this document", "Pregunta sobre este documento")
                : source === "thread"
                  ? tr(
                      "Ask about this conversation",
                      "Pregunta sobre esta conversación",
                    )
                  : tr("Ask about this email", "Pregunta sobre este correo")
            }
            onChange={(e) => type(e.target.value)}
          />
          <button disabled={a.busy || !question.trim()}>
            {tr("Ask", "Preguntar")}
          </button>
        </form>
      )}
      {(a.remote || a.local) && message.body.length > limit && (
        <small>
          {tr("Only the first ", "Solo se leen los primeros ") +
            limit.toLocaleString(tr("en", "es")) +
            tr(" characters are read.", " caracteres.")}
        </small>
      )}
      {resultCard}
    </section>
  );
}
