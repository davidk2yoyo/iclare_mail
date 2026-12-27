import { audioTypes, type ProviderId } from "../src/ai-contract.ts";
import { finalWriting, writingPrompt, type Brief } from "../src/assistant.ts";

import { streamText, type Delta } from "./ai-stream.ts";
export class ServiceError extends Error {}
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
) {
  const form = body instanceof FormData;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const local = url === "http://127.0.0.1:11434/api/chat";
  let timer = setTimeout(cancel, local ? 330000 : 55000);
  const progress = () => {
    if (!local) return;
    clearTimeout(timer);
    timer = setTimeout(cancel, 90000);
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
    } catch {
      throw new ServiceError(
        controller.signal.aborted ? "timeout" : "unreachable",
      );
    }
    if (!res.ok)
      throw new ServiceError(
        [401, 403].includes(res.status)
          ? "credential"
          : res.status === 429
            ? "limited"
            : [400, 404, 422].includes(res.status)
              ? "model"
              : "upstream",
      );
    try {
      if (
        delta &&
        !res.headers.get("content-type")?.includes("application/json")
      ) {
        const text = await streamText(res, delta, progress);
        return {
          message: { content: text },
          choices: [{ message: { content: text } }],
          output: [{ content: [{ type: "output_text", text }] }],
        };
      }
      const payload = await res.json();
      if (
        payload.status === "incomplete" ||
        payload.done_reason === "length" ||
        payload.stop_reason === "max_tokens" ||
        payload.choices?.[0]?.finish_reason === "length" ||
        payload.candidates?.[0]?.finishReason === "MAX_TOKENS"
      )
        throw new ServiceError("unusable");
      return payload as {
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
    signal?.removeEventListener("abort", cancel);
  }
}
function result(v: unknown) {
  if (typeof v !== "string" || !v.trim()) throw new ServiceError("empty");
  if (v.trim().length > 12000) throw new ServiceError("unusable");
  return v.trim();
}
export async function writeText(
  provider: ProviderId,
  key: string,
  model: string,
  brief: Brief | null,
  style: string,
  send: Transport,
  signal: AbortSignal,
  delta?: Delta,
) {
  const prose = brief && !["rule", "plan", "workflow"].includes(brief.task);
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const raw = await requestText(
        provider,
        key,
        model,
        brief,
        style,
        send,
        signal,
        delta ? () => {} : undefined,
        attempt,
      );
      signal.throwIfAborted();
      if (!prose) return raw;
      const safe = finalWriting(raw, brief);
      delta?.(safe);
      return safe;
    } catch (e) {
      if (
        !(e instanceof Error) ||
        !["unusable", "unchanged", "empty"].includes(e.message)
      )
        throw e;
      if (
        provider === "ollamaLocal" &&
        brief?.task === "polish" &&
        !attempt &&
        e.message !== "unchanged"
      )
        continue;
      throw new ServiceError(e.message);
    }
  }
}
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
) {
  const prompt = brief
    ? (attempt
        ? brief.language === "es"
          ? 'Solo JSON válido con un campo "texto". No incluyas razonamiento.\n'
          : 'Only valid JSON with one field "texto". No reasoning.\n'
        : "") +
      (style && brief.task !== "polish"
        ? (brief.language === "es"
            ? "Preferencias del autor: "
            : "User writing preferences: ") +
          style +
          "\n"
        : "") +
      writingPrompt(brief)
    : "Reply with only OK.";
  const max = !brief
    ? 512
    : brief.task === "subject"
      ? 128
      : ["summary", "plan", "rule", "workflow"].includes(brief.task)
        ? 1800
        : ["write", "reply"].includes(brief.task)
          ? 2048
          : 2400;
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
      );
      return result(
        r.output
          ?.flatMap((x) => x.content ?? [])
          .filter((c) => c.type === "output_text")
          .map((c) => c.text)
          .join("\n"),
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
            : brief && ["rule", "plan", "workflow"].includes(brief.task)
              ? { format: "json" }
              : {}),
          messages: [{ role: "user", content: prompt }],
          options: local
            ? { num_ctx: 4096, num_predict: !brief ? 16 : max }
            : { num_predict: max },
        },
        send,
        signal,
        delta,
      );
      return result(r.message?.content);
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
        },
        send,
        signal,
        delta,
      );
      return result(r.choices?.[0]?.message?.content);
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
