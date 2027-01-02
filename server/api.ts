import { runTask, structured } from "./tasks.ts";
import {
  defaults,
  providers,
  voices,
  audioTypes,
  isProvider,
  maxAudio,
  type Preferences,
  type Profile,
  type ProviderId,
} from "../src/ai-contract.ts";
import {
  jobs,
  structuredTasks,
  tongues,
  type Brief,
} from "../src/assistant.ts";
import type { Phase } from "./ai-stream.ts";
import {
  ServiceError,
  installedOllama,
  modelCatalog,
  transcribe,
  writeText,
  type Transport,
} from "./providers.ts";

export interface Database {
  prepare(sql: string): {
    bind(...values: (string | number)[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<{ meta: { changes: number } }>;
    };
  };
}
export type Env = {
  DB: Database;
  ICLARE_VAULT_KEY: string;
  localRuntime?: boolean;
  protectedAi?: boolean;
  /** Set by the desktop: whether this provider may receive mail right now. */
  allowed?: (provider: ProviderId, automatic: boolean) => boolean;
  automatic?: boolean;
  dictate?: (
    pcm: Uint8Array,
    lang: string,
    signal: AbortSignal,
  ) => Promise<string>;
};
type Row = { revision: string; ciphertext: string; used: number; day: string };
type Vault = {
  prefs: Preferences;
  secrets: Partial<Record<ProviderId, string>>;
};
const encoder = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (v: string) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
const today = () => new Date().toISOString().slice(0, 10);
function insist(ok: unknown, error = "invalid"): asserts ok {
  if (!ok) throw new ServiceError(error);
}
const respond = (obj: object, status = 200) =>
  Response.json(obj, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
async function cipher(secret: string, viewer: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    decode(secret),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const additionalData = encoder.encode("iclare:ai:1:" + viewer);
  return {
    async seal(v: Vault) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        encoder.encode(JSON.stringify(v)),
      );
      return b64(iv) + "." + b64(new Uint8Array(sealed));
    },
    async open(value: string) {
      const [nonce, data] = value.split(".");
      const clear = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: decode(nonce), additionalData },
        key,
        decode(data),
      );
      return JSON.parse(new TextDecoder().decode(clear)) as Vault;
    },
  };
}
function checkedModel(id: (typeof providers)[number], v: unknown): string {
  insist(
    typeof v === "string" &&
      /^[a-zA-Z0-9][\w.:/-]{0,119}$/.test(v) &&
      !v.includes("..") &&
      !/^sk-/i.test(v) &&
      (!v.includes("/") ||
        ["openrouter", "nebius", "ollama", "ollamaLocal"].includes(id)) &&
      (id !== "ollamaLocal" || !/(?:-|:)cloud$/i.test(v)),
  );
  return v;
}
function checkedKey(key: unknown): string {
  insist(typeof key === "string" && /^[!-~]{12,2048}$/.test(key), "credential");
  return key;
}
function validatePrefs(
  p: Preferences,
  keys: Vault["secrets"],
  localRuntime = false,
): Preferences {
  insist(
    p &&
      p.models &&
      typeof p.style === "string" &&
      p.style.length <= 600 &&
      Number.isInteger(p.daily) &&
      p.daily >= 1 &&
      p.daily <= 200,
  );
  insist(
    p.writer === "demo" ||
      p.writer === "device" ||
      (p.writer === "ollamaLocal" && localRuntime) ||
      (isProvider(p.writer) && keys[p.writer]),
    "missing",
  );
  insist(
    voices.includes(p.voice) && (p.voice === "local" || keys.openai),
    "missing",
  );
  const models = { ...defaults.models };
  for (const id of providers) {
    const v = p.models[id] ?? defaults.models[id];
    checkedModel(id, v);
    models[id] = v;
  }
  const routes: Preferences["routes"] = {};
  for (const fn of ["reading", "automation"] as const) {
    const target = p.routes?.[fn];
    if (target === undefined) continue;
    insist(
      isProvider(target) &&
        (target === "ollamaLocal" ? localRuntime : keys[target]),
      "missing",
    );
    routes[fn] = target;
  }
  return {
    ...(Object.keys(routes).length ? { routes } : {}),
    writer: p.writer,
    models,
    voice: p.voice,
    style: p.style.trim(),
    daily: p.daily,
  };
}
async function bytes(req: Request, max: number) {
  insist(req.body && Number(req.headers.get("content-length") ?? 0) <= max);
  const reader = req.body.getReader();
  let size = 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new ServiceError("large");
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  insist(size > 0);
  return chunks;
}
async function handle(req: Request, env: Env, uid: string, send: Transport) {
  const url = new URL(req.url);
  if (!uid) return respond({ error: "auth" }, 401);
  if (!env.DB || !env.ICLARE_VAULT_KEY)
    return respond({ error: "unavailable" }, 503);
  if (
    req.headers.get("x-iclare") !== "1" ||
    (req.headers.has("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return respond({ error: "origin" }, 403);
  const viewer = b64(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode("iclare:" + uid)),
    ),
  );
  const box = await cipher(env.ICLARE_VAULT_KEY, viewer);
  const sql = (s: string, ...params: (string | number)[]) =>
    env.DB.prepare(s).bind(...params);
  const row = await sql(
    "SELECT * FROM ai_profiles WHERE viewer=?",
    viewer,
  ).first<Row>();
  const vault: Vault = row
    ? await box.open(row.ciphertext)
    : { prefs: defaults, secrets: {} };
  // Upgrade pre-provider profiles without rewriting the encrypted record.
  vault.prefs = {
    ...vault.prefs,
    models: { ...defaults.models, ...vault.prefs.models },
  };
  const revision = row?.revision ?? "new";
  const used = row?.day === today() ? row.used : 0;
  const profile = (rev: string): Profile => ({
    ...vault.prefs,
    viewer,
    revision: rev,
    localRuntime: env.localRuntime === true,
    nativeVoice: !!(env.localRuntime && env.dictate),
    protectedAi: env.protectedAi === true,
    keys: providers.filter((p) => vault.secrets[p]),
    used,
  });
  if (req.method === "GET" && url.pathname === "/api/ai/profile")
    return respond(profile(revision));
  if (req.method === "GET" && url.pathname === "/api/ai/models")
    return env.localRuntime === true
      ? respond(await installedOllama(send))
      : respond({ error: "scope" }, 403);
  if (req.method !== "POST") return respond({ error: "invalid" }, 405);
  if (
    req.headers.get("x-iclare-viewer") !== viewer ||
    req.headers.get("x-iclare-revision") !== revision
  )
    return respond({ error: "stale" }, 409);
  const audio = url.pathname === "/api/ai/transcribe";
  const mime = req.headers.get("content-type")?.split(";")[0] ?? "";
  insist(
    audio
      ? mime === "audio/pcm" || Object.hasOwn(audioTypes, mime)
      : mime === "application/json",
  );
  const chunks = await bytes(req, audio ? maxAudio : 220000);
  const body = audio ? {} : JSON.parse(await new Blob(chunks).text());
  if (url.pathname === "/api/ai/save") {
    const { id, key, remove, prefs } = body;
    if (id !== undefined) {
      insist(
        isProvider(id) &&
          (id !== "ollamaLocal" || (env.localRuntime && key === undefined)),
      );
      if (remove === true) delete vault.secrets[id];
      else if (key !== undefined) {
        vault.secrets[id] = checkedKey(key);
      }
    }
    vault.prefs = validatePrefs(prefs, vault.secrets, env.localRuntime);
    const rev = crypto.randomUUID();
    const encrypted = await box.seal(vault);
    const saved = row
      ? await sql(
          "UPDATE ai_profiles SET ciphertext=?,revision=? WHERE viewer=? AND revision=?",
          encrypted,
          rev,
          viewer,
          revision,
        ).run()
      : await sql(
          "INSERT OR IGNORE INTO ai_profiles (viewer,revision,ciphertext) VALUES (?,?,?)",
          viewer,
          rev,
          encrypted,
        ).run();
    insist(saved.meta.changes === 1, "stale");
    return respond(profile(rev));
  }
  const { prefs, secrets } = vault;
  const reserve = async () => {
    const date = today();
    const receipt = await sql(
      "UPDATE ai_profiles SET used=CASE WHEN day=? THEN used+1 ELSE 1 END, day=? WHERE viewer=? AND revision=? AND (day<>? OR used<?) RETURNING used",
      date,
      date,
      viewer,
      revision,
      date,
      prefs.daily,
    ).first<{ used: number }>();
    insist(receipt, "limit");
    return receipt.used;
  };
  insist(req.headers.get("x-iclare-approve") === "once", "consent");
  if (url.pathname === "/api/ai/catalog") {
    const vendor = body.provider;
    insist(vendor === "openai" || vendor === "nebius");
    const key =
      body.key === undefined
        ? secrets[vendor as "openai" | "nebius"]
        : checkedKey(body.key);
    insist(key, "missing");
    return respond(await modelCatalog(vendor, key, send));
  }
  if (audio) {
    const lang = req.headers.get("x-iclare-language");
    insist(lang === "en" || lang === "es");
    if (mime === "audio/pcm") {
      insist(
        env.localRuntime && env.dictate && prefs.voice === "local",
        "speech",
      );
      const pcm = new Uint8Array(await new Blob(chunks).arrayBuffer());
      insist(
        pcm.length >= 4800 && pcm.length <= 3840000 && pcm.length % 2 === 0,
      );
      return respond({ used, text: await env.dictate(pcm, lang, req.signal) });
    }
    insist(prefs.voice !== "local" && secrets.openai, "missing");
    const count = await reserve();
    return respond({
      used: count,
      text: await transcribe(
        secrets.openai,
        prefs.voice,
        new Blob(chunks, { type: mime }),
        lang,
        send,
        req.signal,
      ),
    });
  }
  const test = url.pathname === "/api/ai/test";
  insist(test || url.pathname === "/api/ai/write");
  const rule = structuredTasks.includes(body.task);
  const reading = ["summary", "reply", "ask"].includes(body.task);
  // A model for a list is written by whoever writes the mail.
  const automatic = rule && body.task !== "letter";
  const target = automatic
    ? prefs.routes?.automation
    : reading
      ? prefs.routes?.reading
      : undefined;
  const id = test
    ? body.provider
    : !automatic && body.provider !== undefined
      ? body.provider
      : (target ?? prefs.writer);
  insist(isProvider(id), "missing");
  insist(test || (body.key === undefined && body.model === undefined));
  insist(
    id !== "ollamaLocal" || (env.localRuntime && body.key === undefined),
    "missing",
  );
  const credential =
    test && body.key !== undefined ? checkedKey(body.key) : secrets[id];
  insist(id === "ollamaLocal" || credential, "missing");
  const model =
    test && body.model !== undefined
      ? checkedModel(id, body.model)
      : prefs.models[id];
  const {
    text,
    task,
    language,
    first,
    context,
    background,
    subject,
    me,
    to,
    talk,
  } = body as Brief;
  // Whole messages are read. Notes and drafts keep the shorter limit.
  const long = ["summary", "reply", "ask", "agent"].includes(task);
  const short = (v: unknown, max: number) =>
    v === undefined || (typeof v === "string" && v.length <= max);
  if (!test) {
    insist(
      typeof task === "string" &&
        Object.hasOwn(jobs, task) &&
        ["en", "es"].includes(language),
    );
    insist(
      typeof text === "string" &&
        text.trim() &&
        text.length <= (long ? 24000 : 6000) &&
        (context === undefined ||
          ([
            "write",
            "letter",
            "ask",
            "revise",
            "agent",
            "digest",
            "chat",
          ].includes(task) &&
            typeof context === "string" &&
            context.length <= 24000)) &&
        (background === undefined ||
          (task === "revise" && short(background, 24000))) &&
        short(first || undefined, 120) &&
        short(subject, 300) &&
        short(me, 120) &&
        short(body.today, 60) &&
        (talk === undefined ||
          (["ask", "chat"].includes(task) && short(talk, 8000))) &&
        (to === undefined || Object.hasOwn(tongues, to)),
    );
  }
  // Nothing leaves without the permission, and it is checked again each time.
  const permitted = () => {
    if (!test && env.allowed && !env.allowed(id, env.automatic === true))
      throw new ServiceError("consent", { provider: id });
  };
  permitted();
  // At the edge, so a retry inside a provider is stopped as well.
  const guarded: Transport = (...request) => {
    permitted();
    return send(...request);
  };
  // A first paid check counts toward the quota. Only seal the unchanged defaults.
  if (test && !row && id !== "ollamaLocal") {
    await sql(
      "INSERT OR IGNORE INTO ai_profiles (viewer,revision,ciphertext) VALUES (?,?,?)",
      viewer,
      revision,
      await box.seal(vault),
    ).run();
  }
  let count = id === "ollamaLocal" ? used : await reserve();
  const generate = (delta?: (s: string) => void, phase?: (p: Phase) => void) =>
    runTask({
      task,
      input: text,
      schema: rule && !test ? structured(task) : undefined,
      budget: async () => {
        permitted();
        if (id !== "ollamaLocal") count = await reserve();
      },
      generate: async (text, attempt) => {
        permitted();
        return writeText(
          id,
          credential ?? "",
          model,
          test
            ? null
            : {
                task,
                text,
                language,
                first,
                context,
                background,
                subject,
                me,
                today: body.today,
                to,
                talk,
              },
          rule
            ? ["workflow", "agent"].includes(task) &&
              typeof body.guide === "string"
              ? body.guide.slice(0, task === "agent" ? 3500 : 1600)
              : ""
            : [
                prefs.style,
                typeof body.guide === "string" ? body.guide.slice(0, 3500) : "",
              ]
                .filter(Boolean)
                .join("\n"),
          guarded,
          req.signal,
          delta,
          phase,
          attempt,
        );
      },
    });
  if (!test && !rule && req.headers.get("accept") === "application/x-ndjson") {
    return new Response(
      new ReadableStream({
        async start(controller) {
          function push(data: object) {
            if (!req.signal.aborted)
              controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
          }
          try {
            let last: Phase | undefined;
            const text = await generate(
              (part) => push({ part }),
              (phase) => {
                if (phase === last) return;
                last = phase;
                push({ phase });
              },
            );
            push({ text, used: count });
          } catch (err) {
            if (err instanceof ServiceError && err.partial)
              push({ text: err.partial, cut: true, used: count });
            else
              push({
                error:
                  err instanceof ServiceError ? err.message : "unavailable",
              });
          } finally {
            controller.close();
          }
        },
      }),
      {
        headers: {
          "content-type": "application/x-ndjson",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      },
    );
  }
  const answer = await generate();
  return respond({ used: count, text: test ? "OK" : answer });
}
/** Lets the local mail service use the provider chosen for automation. */
export function automationAi(env: Env, uid: string, send: Transport = fetch) {
  const call = (path: string, init: RequestInit = {}, older = false) =>
    aiRequest(
      new Request("http://127.0.0.1/api/ai/" + path, {
        ...init,
        headers: { "x-iclare": "1", ...init.headers },
      }),
      { ...env, automatic: older },
      uid,
      send,
    );
  const profile = async () =>
    (await (await call("profile")).json()) as Profile & { error?: string };
  return {
    async current() {
      const p = await profile();
      const provider = p.routes?.automation ?? p.writer;
      return isProvider(provider)
        ? { provider, model: p.models[provider], revision: p.revision }
        : undefined;
    },
    /** `older`: approved on its own, before the single permission existed. */
    async write(
      brief: object,
      signal?: AbortSignal,
      expected?: string,
      older = false,
    ) {
      const p = await profile();
      if (expected && p.revision !== expected) throw new ServiceError("stale");
      const response = await call(
        "write",
        {
          method: "POST",
          signal,
          headers: {
            "content-type": "application/json",
            "x-iclare-viewer": p.viewer,
            "x-iclare-revision": p.revision,
            "x-iclare-approve": "once",
          },
          body: JSON.stringify(brief),
        },
        older,
      );
      const value = (await response.json()) as {
        text?: string;
        error?: string;
      };
      if (!response.ok || typeof value.text !== "string")
        throw new ServiceError(value.error ?? "unavailable");
      return value.text;
    },
  };
}
// Only the hosting boundary supplies the authenticated principal.
export async function aiRequest(
  req: Request,
  env: Env,
  uid: string,
  send: Transport = fetch,
) {
  try {
    return await handle(req, env, uid, send);
  } catch (e) {
    const error = e instanceof ServiceError ? e.message : "unavailable";
    return respond(
      e instanceof ServiceError && e.provider
        ? { error, provider: e.provider }
        : { error },
      error === "consent"
        ? 403
        : error === "stale"
          ? 409
          : error === "limit"
            ? 429
            : error === "unavailable"
              ? 503
              : 400,
    );
  }
}
