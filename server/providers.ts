import { audioTypes, type ProviderId } from "../src/ai-contract.ts";
import {
  finalWriting,
  writingPrompt,
  type Brief,
  structuredTasks,
} from "../src/assistant.ts";

import { CutError, streamText, type Delta, type Phase } from "./ai-stream.ts";
import { schemas } from "./tasks.ts";
export class ServiceError extends Error {
  /** Text written before the output limit, when there is any. */
  partial?: string;
  status?: number;
  /** Who would have received the request, when it needs permission. */
  provider?: string;
  constructor(
    message: string,
    extra: { partial?: string; status?: number; provider?: string } = {},
  ) {
    super(message);
    this.partial = extra.partial;
    this.status = extra.status;
    this.provider = extra.provider;
  }
}
export type Transport = typeof fetch;
export async function modelCatalog(
  id: "openai" | "nebius",
  key: string,
  send: Transport,
) {
  const endpoint =
    id === "openai"
      ? "https://api.openai.com/v1/models"
      : "https://api.tokenfactory.nebius.com/v1/models";
  const signal = AbortSignal.timeout(15000);
  try {
    const response = await send(endpoint, {
      headers: { Authorization: "Bearer " + key },
      signal,
      redirect: "error",
      method: "GET",
    });
    if (!response.ok)
      throw new ServiceError(
        [401, 403].includes(response.status) ? "credential" : "upstream",
      );
    const { data } = (await response.json()) as { data: { id?: string }[] };
    const ids = data
      .map((item) => item.id)
      .filter(
        (name): name is string =>
          typeof name === "string" &&
          /^[a-zA-Z0-9][\w.:/-]{0,119}$/.test(name) &&
          !/^sk-/i.test(name) &&
          !name.includes("..") &&
          !(id === "openai" && name.includes("/")),
      );
    return { models: [...new Set(ids)].sort().slice(0, 1000) };
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(signal.aborted ? "timeout" : "unreachable");
  }
}
export async function installedOllama(send: Transport) {
  try {
    const result = await send("http://127.0.0.1:11434/api/tags", {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw Error();
    const data = (await result.json()) as { models?: unknown[] };
    if (!Array.isArray(data.models)) throw Error();
    const names = new Set<string>();
    for (const item of data.models) {
      if (
        !item ||
        typeof item !== "object" ||
        "remote_host" in item ||
        "remote_model" in item
      )
        continue;
      const name = "name" in item ? item.name : undefined;
      if (
        typeof name === "string" &&
        /^[a-zA-Z0-9][\w.:/-]{0,119}$/.test(name) &&
        !name.includes("..") &&
        !/^sk-|(?:-|:)cloud$/i.test(name)
      )
        names.add(name);
    }
    return { models: [...names] };
  } catch {
    throw new ServiceError("unreachable");
  }
}
async function call(
  url: string,
  headers: Record<string, string>,
  body: object,
  send: Transport,
  signal: AbortSignal,
  delta?: Delta,
  phase?: (p: Phase) => void,
) {
  const form = body instanceof FormData;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const local = url === "http://127.0.0.1:11434/api/chat";
  // A silent provider is stopped sooner than one that is still answering.
  let timer = setTimeout(cancel, local ? 330000 : delta ? 75000 : 120000);
  const limit = setTimeout(cancel, local ? 1200000 : 240000);
  const progress = (now?: Phase) => {
    clearTimeout(timer);
    timer = setTimeout(cancel, local ? 90000 : 60000);
    if (now) phase?.(now);
  };
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    let res: Response;
    try {
      res = await send(url, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: form
          ? headers
          : { ...headers, "content-type": "application/json" },
        body: form ? body : JSON.stringify(body),
      });
    } catch (error) {
      // Stopped here for lack of permission, before reaching anyone.
      if (error instanceof ServiceError) throw error;
      throw new ServiceError(
        controller.signal.aborted ? "timeout" : "unreachable",
      );
    }
    if (!res.ok)
      throw new ServiceError(
        [401, 403].includes(res.status)
          ? "credential"
          : [402, 429].includes(res.status)
            ? "limited"
            : [400, 404, 422].includes(res.status)
              ? "model"
              : "upstream",
        { status: res.status },
      );
    try {
      if (
        delta &&
        !res.headers.get("content-type")?.includes("application/json")
      ) {
        let cut = false;
        const text = await streamText(res, delta, progress).catch((e) => {
          if (!(e instanceof CutError)) throw e;
          cut = true;
          return e.partial;
        });
        return {
          cut,
          message: { content: text },
          choices: [{ message: { content: text } }],
          output: [{ content: [{ type: "output_text", text }] }],
        };
      }
      const payload = await res.json();
      payload.cut =
        payload.status === "incomplete" ||
        payload.done_reason === "length" ||
        payload.stop_reason === "max_tokens" ||
        payload.choices?.[0]?.finish_reason === "length" ||
        payload.candidates?.[0]?.finishReason === "MAX_TOKENS";
      return payload as {
        cut?: boolean;
        capabilities?: string[];
        remote_host?: string;
        remote_model?: string;
        details?: { family?: string };
        message?: { content?: string };
        output?: { content?: { text?: string; type: string }[] }[];
        content?: { text?: string; type: string }[];
        choices?: { message?: { content?: string } }[];
        candidates?: {
          content?: { parts?: { text?: string; thought?: boolean }[] };
        }[];
        text?: string;
      };
    } catch (error) {
      if (error instanceof Error && error.message === "unusable")
        throw new ServiceError("unusable");
      throw new ServiceError(
        controller.signal.aborted ? "timeout" : "upstream",
      );
    }
  } finally {
    clearTimeout(timer);
    clearTimeout(limit);
    signal?.removeEventListener("abort", cancel);
  }
}
function result(v: unknown, cut = false) {
  if (cut)
    throw new ServiceError("space", {
      partial: typeof v === "string" ? v.trim().slice(0, 12000) : "",
    });
  if (typeof v !== "string" || !v.trim()) throw new ServiceError("empty");
  if (v.trim().length > 12000) throw new ServiceError("unusable");
  return v.trim();
}
// Optional parameters a model refused during this session.
const refused = new Map<string, Set<string>>();
export async function writeText(
  provider: ProviderId,
  key: string,
  model: string,
  brief: Brief | null,
  style: string,
  send: Transport,
  signal: AbortSignal,
  delta?: Delta,
  phase?: (p: Phase) => void,
  attempt = 0,
) {
  const prose = brief && !structuredTasks.includes(brief.task);
  signal.throwIfAborted();
  const known = provider + "|" + model;
  const ask = () =>
    requestText(
      provider,
      key,
      model,
      brief,
      style,
      send,
      signal,
      delta ? () => {} : undefined,
      attempt,
      phase,
      refused.get(known),
    );
  try {
    const raw = await ask().catch((e) => {
      // The model may not know an optional parameter. Ask once without them.
      if (
        provider !== "nebius" ||
        refused.has(known) ||
        !(e instanceof ServiceError) ||
        ![400, 422].includes(e.status ?? 0)
      )
        throw e;
      if (refused.size > 200) refused.clear();
      refused.set(known, new Set(["reasoning_effort", "response_format"]));
      return ask().catch((again) => {
        // The parameters were not the reason. Try them again next time.
        refused.delete(known);
        throw again;
      });
    });
    signal.throwIfAborted();
    if (!prose) return raw;
    const safe = finalWriting(raw, brief);
    delta?.(safe);
    return safe;
  } catch (e) {
    if (e instanceof ServiceError && e.partial && prose) {
      // A cut answer is offered only after the same checks as a full one.
      try {
        e.partial = finalWriting(e.partial, brief);
      } catch {
        e.partial = undefined;
      }
    }
    if (e instanceof Error && ["unusable", "unchanged"].includes(e.message))
      throw new ServiceError(e.message);
    throw e;
  }
}
/** Room for the answer, plus room for models that think before writing. */
function room(brief: Brief | null, local: boolean, attempt: number) {
  const visible = !brief
    ? 512
    : brief.task === "subject"
      ? 128
      : ["summary", "plan", "rule", "workflow", "block"].includes(brief.task)
        ? 1800
        : ["write", "reply", "letter"].includes(brief.task)
          ? 2048
          : brief.task === "digest"
            ? 3600
            : 2400;
  if (local) return !brief ? 16 : visible;
  const thinking = !brief ? 1500 : deep(brief.task) ? 8000 : 4000;
  return (visible + thinking) * (attempt ? 2 : 1);
}
const deep = (task: string) =>
  [
    "write",
    "reply",
    "ask",
    "workflow",
    "block",
    "letter",
    "agent",
    "digest",
    "chat",
  ].includes(task);
async function requestText(
  provider: ProviderId,
  key: string,
  model: string,
  brief: Brief | null,
  style: string,
  send: Transport,
  signal: AbortSignal,
  delta?: Delta,
  attempt = 0,
  phase?: (p: Phase) => void,
  skip?: Set<string>,
) {
  const json = provider === "ollamaLocal" && brief?.task === "polish";
  const prompt = brief
    ? (attempt
        ? brief.language === "es"
          ? "Da solo el resultado final. No incluyas razonamiento.\n"
          : "Give only the final result. No reasoning.\n"
        : "") +
      (json
        ? brief.language === "es"
          ? 'Devuelve únicamente un objeto JSON con la clave "texto".\n'
          : 'Return only a JSON object with the field "texto".\n'
        : "") +
      (style && brief.task !== "polish"
        ? (brief.language === "es"
            ? "Preferencias del autor: "
            : "User writing preferences: ") +
          style +
          "\n"
        : "") +
      writingPrompt(brief, provider === "ollamaLocal" ? 6000 : 24000)
    : "Reply with only OK.";
  const max = room(brief, provider === "ollamaLocal", attempt);
  const schema = brief && schemas[brief.task];
  const auth = { Authorization: "Bearer " + key };
  switch (provider) {
    case "openai": {
      const r = await call(
        "https://api.openai.com/v1/responses",
        auth,
        {
          model,
          input: prompt,
          store: false,
          max_output_tokens: max,
          ...(delta ? { stream: true } : {}),
        },
        send,
        signal,
        delta,
        phase,
      );
      return result(
        r.output
          ?.flatMap((x) => x.content ?? [])
          .filter((c) => c.type === "output_text")
          .map((c) => c.text)
          .join("\n"),
        r.cut,
      );
    }
    case "anthropic": {
      const r = await call(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": key, "anthropic-version": "2023-06-01" },
        {
          model,
          max_tokens: max,
          messages: [{ role: "user", content: prompt }],
        },
        send,
        signal,
      );
      return result(
        r.content
          ?.filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n"),
        r.cut,
      );
    }
    case "gemini": {
      const r = await call(
        "https://generativelanguage.googleapis.com/v1beta/models/" +
          encodeURIComponent(model) +
          ":generateContent",
        { "x-goog-api-key": key },
        {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: max },
        },
        send,
        signal,
      );
      return result(
        r.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((p) => p.text)
          .join("\n"),
        r.cut,
      );
    }
    case "ollama":
    case "ollamaLocal": {
      const local = provider === "ollamaLocal";
      const base = local
        ? "http://127.0.0.1:11434/api"
        : "https://ollama.com/api";
      let fast = false;
      if (local) {
        // Check the installed model before passing it any text. Reject cloud aliases.
        const info = await call(base + "/show", {}, { model }, send, signal);
        if (
          !info.details?.family ||
          info.remote_host ||
          info.remote_model ||
          /(?:-|:)cloud$/i.test(model)
        )
          throw new ServiceError("model");
        fast =
          info.capabilities?.includes("thinking") === true &&
          [model, info.details.family].some((name) =>
            /^(qwen3|gemma4)/i.test(name),
          );
        // Warm up separately. Never fall back to another model or service.
        try {
          await call(
            base + "/chat",
            {},
            {
              model,
              stream: false,
              keep_alive: "10m",
              options: { num_ctx: 4096 },
            },
            send,
            signal,
          );
        } catch (error) {
          if (
            signal.aborted ||
            (error instanceof ServiceError &&
              ["unreachable", "model"].includes(error.message))
          )
            throw error;
          throw new ServiceError("load");
        }
      }
      const r = await call(
        base + "/chat",
        local ? {} : auth,
        {
          model,
          stream: !!delta,
          ...(fast || (!local && /^(qwen3|gemma4)/i.test(model))
            ? { think: false }
            : {}),
          ...(local ? { keep_alive: "10m" } : {}),
          ...(local && brief?.task === "polish"
            ? {
                format: {
                  type: "object",
                  properties: { texto: { type: "string" } },
                  required: ["texto"],
                  additionalProperties: false,
                },
              }
            : brief && structuredTasks.includes(brief.task)
              ? { format: "json" }
              : {}),
          messages: [{ role: "user", content: prompt }],
          options: local
            ? { num_ctx: 4096, num_predict: max }
            : { num_predict: max },
        },
        send,
        signal,
        delta,
        phase,
      );
      return result(r.message?.content, r.cut);
    }
    case "nebius":
    case "openrouter": {
      const r = await call(
        provider === "nebius"
          ? "https://api.tokenfactory.nebius.com/v1/chat/completions"
          : "https://openrouter.ai/api/v1/chat/completions",
        auth,
        {
          model,
          max_tokens: max,
          messages: [{ role: "user", content: prompt }],
          ...(delta ? { stream: true } : {}),
          ...(provider === "openrouter"
            ? { provider: { data_collection: "deny", allow_fallbacks: false } }
            : {}),
          ...(provider === "nebius" && !skip?.has("reasoning_effort")
            ? {
                reasoning_effort:
                  brief && deep(brief.task) && !attempt ? "low" : "none",
              }
            : {}),
          ...(provider === "nebius" && schema && !skip?.has("response_format")
            ? {
                response_format: {
                  type: "json_schema",
                  json_schema: { name: brief.task, schema },
                },
              }
            : {}),
        },
        send,
        signal,
        delta,
        phase,
      );
      return result(r.choices?.[0]?.message?.content, r.cut);
    }
  }
}
export async function transcribe(
  key: string,
  model: "whisper-1" | "gpt-transcribe",
  file: Blob,
  lang: string,
  send: Transport,
  signal: AbortSignal,
) {
  const form = new FormData();
  form.set("file", file, "dictation." + audioTypes[file.type]);
  form.set("model", model);
  form.set("language", lang);
  const r = await call(
    "https://api.openai.com/v1/audio/transcriptions",
    { Authorization: "Bearer " + key },
    form,
    send,
    signal,
  );
  return result(r.text);
}
