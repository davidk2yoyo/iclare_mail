import { createPortal } from "react-dom";
import { aiReach } from "./ai-reach";
import { memory } from "./desktop-memory";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import {
  isProvider,
  names,
  type Profile,
  type Preferences,
  type ProviderId,
} from "./ai-contract";
import type { Brief } from "./assistant";
import { nativeHeaders } from "./launch";
export type Tr = (en: string, es: string) => string;
/** What a running request can report before it finishes. */
export type Watch = {
  part?: (text: string) => void;
  phase?: (phase: "thinking" | "writing") => void;
  /** The answer reached the output limit and may be incomplete. */
  cut?: () => void;
};
export function errorText(error: unknown, tr: Tr) {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "voiceBusy":
      return tr(
        "A recording is still being transcribed.",
        "Hay un dictado en curso.",
      );
    case "silence":
      return tr(
        "No speech detected. Check your microphone.",
        "No se detectó voz. Revisa el micrófono.",
      );
    case "speech":
      return tr(
        "Local transcription failed. Check your Windows installation.",
        "No se pudo transcribir en este equipo. Revisa la instalación de Windows.",
      );
    case "load":
      return tr(
        "Ollama could not load the model. Free some memory or restart Ollama and check the connection.",
        "Ollama no pudo cargar el modelo. Libera memoria o reinicia Ollama y verifica la conexión.",
      );
    case "timeout":
      return tr(
        "The model timed out. Try a smaller model or a shorter prompt.",
        "El modelo tardó demasiado. Prueba con un modelo más pequeño o menos texto.",
      );
    case "unreachable":
      return tr(
        "Provider unavailable. Check the connection before retrying.",
        "Proveedor inaccesible. Comprueba la conexión antes de reintentar.",
      );
    case "invalid":
      return tr(
        "Check the model ID and limits.",
        "Revisa el identificador del modelo y los límites.",
      );
    case "credential":
      return tr(
        "Check your API key and its permissions.",
        "Revisa tu clave API y sus permisos.",
      );
    case "missing":
      return tr(
        "Add the provider’s API key first.",
        "Añade primero la clave API del proveedor.",
      );
    case "model":
      return tr(
        "The provider rejected this model or request. Check the model name in Settings → AI.",
        "El proveedor rechazó el modelo o la solicitud. Revisa el nombre del modelo en Ajustes → IA.",
      );
    case "limited":
      return tr(
        "Provider limit reached. Check your rate limit and billing.",
        "Límite del proveedor. Revisa tu saldo y frecuencia de uso.",
      );
    case "space":
      return tr(
        "The model used all its space thinking and wrote no answer. Try again or choose a faster model in Settings → AI.",
        "El modelo gastó todo su espacio pensando y no llegó a responder. Reintenta o elige un modelo más rápido en Ajustes → IA.",
      );
    case "limit":
      return tr(
        "Daily request limit reached.",
        "Alcanzaste el límite diario de solicitudes.",
      );
    case "unchanged":
      return tr(
        "Your text already reads well. Nothing to correct.",
        "Tu texto ya está bien. No hay nada que corregir.",
      );
    case "unusable":
      return tr(
        "The model did not return usable text. Your original is intact. Try a shorter selection or another model.",
        "El modelo no entregó un texto utilizable. Se conserva el original. Selecciona una frase más corta o cambia de modelo.",
      );
    case "empty":
      return tr(
        "The provider returned no text. Check your model or recording.",
        "El proveedor no devolvió texto. Revisa el modelo o la grabación.",
      );
    case "consent":
      return tr(
        "The AI does not have permission to read your mail.",
        "La IA no tiene permiso para leer tu correo.",
      );
    case "stale":
      return tr(
        "Your session or settings changed. Reload before continuing.",
        "Tu sesión o configuración cambió. Recarga antes de continuar.",
      );
    default:
      return tr(
        "AI service unavailable. No automatic retry.",
        "Servicio de IA no disponible. No se reintentará automáticamente.",
      );
  }
}
export const cloudModels = (
  profile: Profile,
  provider: "openai" | "nebius",
  key?: string,
) => request<{ models: string[] }>("catalog", profile, { provider, key });
export const localModels = (signal: AbortSignal) =>
  request<{ models: string[] }>("models", undefined, undefined, { signal });
async function request<T>(
  path: string,
  p?: Profile,
  value?: unknown,
  {
    signal,
    lang,
    watch,
    mailbox = p?.mailbox,
  }: {
    signal?: AbortSignal;
    lang?: string;
    watch?: Watch;
    mailbox?: string;
  } = {},
) {
  if (location.protocol === "file:") throw Error("unavailable");
  const headers: Record<string, string> = { ...nativeHeaders, "x-iclare": "1" };
  if (mailbox) headers["x-iclare-mailbox"] = mailbox;
  if (watch) headers.accept = "application/x-ndjson";
  if (p) {
    headers["x-iclare-viewer"] = p.viewer;
    headers["x-iclare-revision"] = p.revision;
    headers["content-type"] =
      value instanceof Blob ? value.type : "application/json";
    if (path !== "save") headers["x-iclare-approve"] = "once";
    if (lang) headers["x-iclare-language"] = lang;
  }
  const response = await fetch("/api/ai/" + path, {
    method: p ? "POST" : "GET",
    headers,
    signal:
      signal ?? (path === "profile" ? AbortSignal.timeout(10000) : undefined),
    body: p
      ? value instanceof Blob
        ? value
        : JSON.stringify(value)
      : undefined,
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
  });
  if (
    watch &&
    response.body &&
    response.headers.get("content-type") === "application/x-ndjson"
  ) {
    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let pending = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw Error("upstream");
      pending += value;
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const item = JSON.parse(line);
        if (item.error) throw Error(item.error);
        if (item.cut) watch.cut?.();
        if (typeof item.text === "string") return item as T;
        if (typeof item.part === "string") watch.part?.(item.part);
        if (item.phase) watch.phase?.(item.phase);
      }
    }
  }
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("unavailable");
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(Error(result.error), { provider: result.provider });
  return result as T;
}
const permissions = (op: "check" | "allow", provider: ProviderId) =>
  fetch("/api/mail/permissions", {
    method: "POST",
    headers: {
      ...nativeHeaders,
      "x-iclare": "1",
      "x-iclare-approve": "once",
      "content-type": "application/json",
    },
    body: JSON.stringify({ op, provider }),
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
  }).then(async (r) => {
    if (!r.ok) throw Error("unavailable");
    return ((await r.json()) as { allowed: boolean }).allowed;
  });
type Question = { provider: ProviderId; answer: (yes: boolean) => void };
let show: ((q?: Question) => void) | undefined;
const waiting = new Map<ProviderId, Promise<boolean>>();
let last: Promise<unknown> = Promise.resolve();
/** Requests to one provider share its question. Each provider has its own. */
function askConsent(provider: ProviderId) {
  const known = waiting.get(provider);
  if (known) return known;
  const question = last
    .then(
      () =>
        new Promise<boolean>((done) => {
          if (show) show({ provider, answer: done });
          else done(false);
        }),
    )
    .then((yes) => yes && permissions("allow", provider))
    .finally(() => {
      waiting.delete(provider);
      show?.();
    });
  waiting.set(provider, question);
  last = question.catch(() => {});
  return question;
}
/** For work the service does later: settles the permission beforehand. */
export const allowAi = async (provider: ProviderId) =>
  (await permissions("check", provider)) || askConsent(provider);
/** The one question, above whatever is open. Mounted once for each window. */
export function AiConsent() {
  const tr: Tr = (en, es) => (document.documentElement.lang === "en" ? en : es);
  const [question, set] = useState<Question>();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    show = set;
    return () => {
      show = undefined;
    };
  }, []);
  useEffect(() => {
    if (question) ref.current?.showModal();
  }, [question]);
  if (!question) return null;
  const { provider, answer } = question;
  // Inside the app, so it takes its theme and its letters.
  return createPortal(
    <dialog
      ref={ref}
      className="aiConsent"
      aria-labelledby="aiConsentTitle"
      onCancel={(e) => {
        e.preventDefault();
        answer(false);
      }}
    >
      <h2 id="aiConsentTitle">
        {tr("Let ", "¿Permitir que ") +
          names[provider] +
          tr(" read your mail to help you?", " lea tu correo para ayudarte?")}
      </h2>
      <p>{aiReach(provider === "ollamaLocal", tr)}</p>
      <div>
        <button type="button" onClick={() => answer(false)}>
          {tr("Not now", "Ahora no")}
        </button>
        <button type="button" className="primary" onClick={() => answer(true)}>
          {tr("Allow", "Permitir")}
        </button>
      </div>
    </dialog>,
    document.querySelector(".app") ?? document.body,
  );
}
type Change = {
  id?: ProviderId;
  prefs: Preferences;
  remove?: boolean;
  key?: string;
};
function useSession(mailbox?: string, settings = false) {
  const [profile, set] = useState<Profile | undefined>(() =>
    settings ? memory.profile(mailbox) : undefined,
  );
  const version = useRef(0);
  const [pending, wait] = useState(true);
  const refresh = () => {
    const before = memory.generation;
    const attempt = ++version.current;
    wait(true);
    return request<Profile>("profile", undefined, undefined, { mailbox })
      .then((next) => {
        if (attempt !== version.current) return;
        const value = { ...next, mailbox };
        memory.saveProfile(value, before);
        set(value);
      })
      .catch((err) => {
        if (attempt !== version.current) return;
        if (err.message === "scope" || err.message === "auth")
          memory.clearProfiles();
        set(settings ? memory.profile(mailbox) : undefined);
      })
      .finally(() => {
        if (attempt === version.current) wait(false);
      });
  };
  useEffect(() => {
    void refresh();
    return () => {
      version.current++;
    };
  }, []);
  async function save(change: Change) {
    if (!profile) throw Error("auth");
    const value = await request<Profile>("save", profile, change);
    version.current++;
    wait(false);
    memory.clearProfiles();
    const next = { ...value, mailbox };
    memory.saveProfile(next, memory.generation);
    set(next);
    return next;
  }
  async function invoke(
    path: "test" | "write" | "transcribe",
    body: Brief | Blob | { provider: ProviderId; key?: string; model?: string },
    signal?: AbortSignal,
    lang?: string,
    watch?: Watch,
    asks = true,
  ) {
    if (!profile) throw Error("auth");
    const send = () =>
      request<{ text: string; used: number }>(path, profile, body, {
        signal,
        lang,
        watch,
      });
    try {
      // The service refuses a provider nobody allowed. One answer settles it.
      const value = await send().catch(async (e) => {
        if (!asks || e.message !== "consent" || !isProvider(e.provider))
          throw e;
        if (!(await askConsent(e.provider))) throw e;
        signal?.throwIfAborted();
        return send();
      });
      set((p) =>
        p && p.revision === profile.revision ? { ...p, used: value.used } : p,
      );
      return value.text;
    } catch (e) {
      if (!signal?.aborted) void refresh();
      throw e;
    }
  }
  async function changeScope() {
    if (!profile || !mailbox) throw Error("scope");
    await request("scope", profile, {
      mode: profile.independent ? "device" : "independent",
    });
    memory.clearProfiles();
  }
  return { profile, pending, refresh, save, invoke, mailbox, changeScope };
}
const context = createContext<ReturnType<typeof useSession> | null>(null);
export function MailboxAi({
  mailbox,
  children,
}: {
  mailbox?: string;
  children: ReactNode;
}) {
  const parent = useContext(context);
  if (!mailbox || parent?.mailbox === mailbox) return <>{children}</>;
  return (
    <AiSession key={mailbox} mailbox={mailbox}>
      {children}
    </AiSession>
  );
}
export function AiSession({
  settings,
  children,
  mailbox,
}: {
  children: ReactNode;
  mailbox?: string;
  settings?: boolean;
}) {
  const value = useSession(mailbox, settings);
  return <context.Provider value={value}>{children}</context.Provider>;
}
export const useAi = () => useContext(context)!;
