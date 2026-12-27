import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Profile, Preferences, ProviderId } from "./ai-contract";
import type { Brief } from "./assistant";
import { nativeHeaders } from "./launch";
export type Tr = (en: string, es: string) => string;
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
        "Check model access, input format and language.",
        "Revisa el acceso al modelo, el formato y el idioma.",
      );
    case "limited":
      return tr(
        "Provider limit reached. Check your rate limit and billing.",
        "Límite del proveedor. Revisa tu saldo y frecuencia de uso.",
      );
    case "limit":
      return tr(
        "Daily request limit reached.",
        "Alcanzaste el límite diario de solicitudes.",
      );
    case "unchanged":
      return tr(
        "No clear correction was found. Add context or select another sentence.",
        "No encontré una corrección clara. El texto sigue intacto. Añade contexto o selecciona otra frase.",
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
  request<{ models: string[] }>("models", undefined, undefined, signal);
async function request<T>(
  path: string,
  p?: Profile,
  value?: unknown,
  signal?: AbortSignal,
  lang?: string,
  delta?: (s: string) => void,
) {
  if (location.protocol === "file:") throw Error("unavailable");
  const headers: Record<string, string> = { ...nativeHeaders, "x-iclare": "1" };
  if (delta) headers.accept = "application/x-ndjson";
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
    signal,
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
    delta &&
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
        if (typeof item.text === "string") return item as T;
        if (typeof item.part === "string") delta(item.part);
      }
    }
  }
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("unavailable");
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result as T;
}
type Change = {
  id?: ProviderId;
  prefs: Preferences;
  remove?: boolean;
  key?: string;
};
function useSession() {
  const [profile, set] = useState<Profile>();
  const [pending, wait] = useState(true);
  const refresh = () => {
    wait(true);
    return request<Profile>("profile")
      .then(set)
      .catch(() => set(undefined))
      .finally(() => wait(false));
  };
  useEffect(() => {
    void refresh();
  }, []);
  async function save(change: Change) {
    if (!profile) throw Error("auth");
    const value = await request<Profile>("save", profile, change);
    set(value);
    return value;
  }
  async function invoke(
    path: "test" | "write" | "transcribe",
    body: Brief | Blob | { provider: ProviderId; key?: string; model?: string },
    signal?: AbortSignal,
    lang?: string,
    delta?: (s: string) => void,
  ) {
    if (!profile) throw Error("auth");
    try {
      const value = await request<{ text: string; used: number }>(
        path,
        profile,
        body,
        signal,
        lang,
        delta,
      );
      set((p) =>
        p && p.revision === profile.revision ? { ...p, used: value.used } : p,
      );
      return value.text;
    } catch (e) {
      if (!signal?.aborted) void refresh();
      throw e;
    }
  }
  return { profile, pending, refresh, save, invoke };
}
const context = createContext<ReturnType<typeof useSession> | null>(null);
export function AiSession({ children }: { children: ReactNode }) {
  const value = useSession();
  return <context.Provider value={value}>{children}</context.Provider>;
}
export const useAi = () => useContext(context)!;
