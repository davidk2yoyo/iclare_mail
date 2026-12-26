import { audioTypes, type ProviderId } from "../src/ai-contract.ts";
import { writingPrompt, type Brief } from "../src/assistant.ts";

export class ServiceError extends Error {}
export type Transport = typeof fetch;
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
) {
  const form = body instanceof FormData;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(
    cancel,
    url === "http://127.0.0.1:11434/api/chat" ? 180000 : 55000,
  );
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
      throw new ServiceError("unreachable");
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
      return (await res.json()) as {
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
    } catch {
      throw new ServiceError("upstream");
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
function result(v: unknown) {
  if (typeof v !== "string" || !v.trim()) throw new ServiceError("empty");
  return v.trim().slice(0, 12000);
}
export async function writeText(
  provider: ProviderId,
  key: string,
  model: string,
  brief: Brief | null,
  style: string,
  send: Transport,
  signal: AbortSignal,
) {
  const prompt = brief
    ? (style ? "User writing preferences: " + style + "\n" : "") +
      writingPrompt(brief)
    : "Reply with only OK.";
  const max = brief ? 2400 : 512;
  const auth = { Authorization: "Bearer " + key };
  switch (provider) {
    case "openai": {
      const r = await call(
        "https://api.openai.com/v1/responses",
        auth,
        { model, input: prompt, store: false, max_output_tokens: max },
        send,
        signal,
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
      }
      const r = await call(
        base + "/chat",
        local ? {} : auth,
        {
          model,
          stream: false,
          messages: [{ role: "user", content: prompt }],
          options: { num_predict: max },
        },
        send,
        signal,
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
          ...(provider === "openrouter"
            ? { provider: { data_collection: "deny", allow_fallbacks: false } }
            : {}),
        },
        send,
        signal,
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
