import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, providers } from "../src/ai-contract.ts";
import { gateway, fake } from "./helpers/gateway.mjs";
const prefs = {
  ...defaults,
  writer: "openai",
  style: "personal test instruction",
  voice: "whisper-1",
};
const change = { prefs, id: "openai", key: fake };
const brief = { text: "Project update", language: "es", task: "write" };
async function setup() {
  const g = gateway();
  const initial = await (await g.api("profile")).json();
  const profile = await (await g.api("save", initial, change)).json();
  assert.deepEqual(profile.keys, ["openai"]);
  return { ...g, initial, profile };
}
test("Only the authenticated principal can use a saved provider. No secrets in profile or plaintext DB", async () => {
  const { api, db, initial, profile, calls } = await setup();
  assert.equal((await api("profile", undefined, undefined, "")).status, 401);
  const other = await (
    await api("profile", undefined, undefined, "bob")
  ).json();
  assert.deepEqual(other.keys, []);
  assert.equal((await api("write", profile, brief, "bob")).status, 409);
  assert.equal((await api("save", initial, change)).status, 409);
  const stored = JSON.stringify(db.prepare("select * from ai_profiles").all());
  for (const text of [fake, prefs.style, "alice"])
    assert.ok(!stored.includes(text));
  const res = await api("profile");
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.ok(!(await res.text()).includes(fake));
  db.prepare("UPDATE ai_profiles SET viewer=?").run(other.viewer);
  assert.equal((await api("profile", undefined, undefined, "bob")).status, 503);
  assert.equal(calls.length, 0);
});
test("Origin, authorization, operation and model validation before billing", async () => {
  const { api, profile, calls } = await setup();
  for (const headers of [
    { "sec-fetch-site": "cross-site" },
    { "x-iclare": "0" },
    { "x-iclare-approve": "no" },
  ])
    assert.equal(
      (await api("write", profile, brief, "alice", undefined, headers)).ok,
      false,
    );
  for (const body of [
    { ...brief, task: "send" },
    { ...brief, text: "x".repeat(6001) },
  ])
    assert.equal((await api("write", profile, body)).ok, false);
  assert.equal(
    (
      await api("save", profile, {
        prefs: {
          ...prefs,
          models: { ...prefs.models, openai: "https://example.test" },
        },
      })
    ).ok,
    false,
  );
  assert.equal(
    (
      await api(
        "transcribe",
        profile,
        new Blob(["bad"], { type: "text/plain" }),
      )
    ).ok,
    false,
  );
  assert.equal(calls.length, 0);
});
test("API errors are redacted and count against the daily cap, removal disables use", async () => {
  const { api, profile, calls } = await setup();
  const current = await (
    await api("save", profile, { prefs: { ...prefs, daily: 1 } })
  ).json();
  const response = await api(
    "test",
    current,
    { provider: "openai" },
    "alice",
    async () => new Response(fake, { status: 401 }),
  );
  assert.deepEqual(await response.json(), { error: "credential" });
  assert.equal((await api("write", current, brief)).status, 429);
  const next = await (
    await api("save", current, { id: "openai", remove: true, prefs: defaults })
  ).json();
  assert.deepEqual(next.keys, []);
  assert.equal((await api("write", current, brief)).status, 409);
  assert.equal((await api("test", next, { provider: "openai" })).ok, false);
  assert.equal(calls.length, 0);
});
test("Concurrent requests cannot exceed the per-user cap", async () => {
  const { api, profile, calls } = await setup();
  const current = await (
    await api("save", profile, { prefs: { ...prefs, daily: 1 } })
  ).json();
  const responses = await Promise.all([
    api("write", current, brief),
    api("write", current, brief),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 429]);
  assert.equal(calls.length, 1);
});
for (const voice of ["whisper-1", "gpt-transcribe"])
  test(
    voice + " transcription sends only approved audio, language and model",
    async () => {
      const { api, profile, calls } = await setup();
      const next = await (
        await api("save", profile, { prefs: { ...prefs, voice } })
      ).json();
      const r = await api(
        "transcribe",
        next,
        new Blob(["audio"], { type: "audio/webm" }),
      );
      assert.equal((await r.json()).text, "Texto dictado");
      const [{ url, headers, body }] = calls;
      assert.equal(url, "https://api.openai.com/v1/audio/transcriptions");
      assert.equal(headers.Authorization, "Bearer " + fake);
      assert.deepEqual([...body.keys()], ["file", "model", "language"]);
      assert.equal(body.get("file").name, "dictation.webm");
      assert.equal(await body.get("file").text(), "audio");
      assert.equal(body.get("model"), voice);
      assert.equal(body.get("language"), "es");
    },
  );
for (const id of providers.filter((id) => id !== "ollamaLocal"))
  test(
    id + " writes with a personal key and only approved fields",
    async () => {
      const { api, profile } = await setup();
      const next = await (
        await api("save", profile, {
          prefs: { ...prefs, writer: id },
          id,
          key: fake + id,
        })
      ).json();
      const hosts = {
        nebius: "api.tokenfactory.nebius.com",
        ollama: "ollama.com",
        openai: "api.openai.com",
        anthropic: "api.anthropic.com",
        gemini: "generativelanguage.googleapis.com",
        openrouter: "openrouter.ai",
      };
      let request;
      const r = await api(
        "write",
        next,
        { ...brief, privateNote: "hidden" },
        "alice",
        async (url, options) => {
          request = { url, ...options };
          return Response.json({
            output: [{ content: [{ type: "output_text", text: "openai" }] }],
            content: [{ type: "text", text: "anthropic" }],
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: "private" },
                    { text: "gemini" },
                  ],
                },
              },
            ],
            message: { content: "ollama" },
            choices: [
              {
                message: { content: id === "nebius" ? "nebius" : "openrouter" },
              },
            ],
          });
        },
      );
      assert.equal((await r.json()).text, id);
      assert.equal(new URL(request.url).hostname, hosts[id]);
      assert.equal(request.redirect, "error");
      assert.ok(
        Object.values(request.headers).some((v) => v.endsWith(fake + id)),
      );
      assert.ok(
        request.body.includes(prefs.style) && request.body.includes(brief.text),
      );
      assert.doesNotMatch(request.body, /hidden|fictional-key/);
      if (id === "openai") assert.equal(JSON.parse(request.body).store, false);
    },
  );
test("Local Ollama is keyless and never routed from a hosted session", async () => {
  const { api, profile, env } = await setup();
  assert.equal((await api("models")).status, 403);
  const setting = {
    id: "ollamaLocal",
    prefs: { ...prefs, writer: "ollamaLocal" },
  };
  assert.equal((await api("save", profile, setting)).ok, false);
  env.localRuntime = true;
  const result = await api(
    "models",
    undefined,
    undefined,
    "alice",
    async (url, opts) => {
      assert.equal(url, "http://127.0.0.1:11434/api/tags");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.body, undefined);
      return Response.json({
        models: [
          { name: "org/model:4b", size: 500 },
          { name: "org/model:4b" },
          { name: "other:cloud" },
          { name: "remote", remote_host: "cloud" },
          { name: "../invalid" },
        ],
      });
    },
  );
  assert.deepEqual(await result.json(), { models: ["org/model:4b"] });
  setting.prefs.models = { ...prefs.models, ollamaLocal: "org/model:4b" };
  const next = await (await api("save", profile, setting)).json();
  assert.equal(next.writer, "ollamaLocal");
  const calls = [];
  const mock = async (url, options) => {
    calls.push({ url, options });
    return Response.json({
      details: { family: "llama" },
      message: { content: "Draft" },
    });
  };
  const answer = await api("write", next, brief, "alice", mock);
  assert.deepEqual(await answer.json(), { text: "Draft", used: next.used });
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      "http://127.0.0.1:11434/api/show",
      "http://127.0.0.1:11434/api/chat",
      "http://127.0.0.1:11434/api/chat",
    ],
  );
  assert.ok(calls.every((c) => !c.options.headers.Authorization));
  assert.ok(!calls[0].options.body.includes(brief.text));
  assert.equal(JSON.parse(calls[1].options.body).messages, undefined);
  assert.ok(calls[2].options.body.includes(brief.text));
  const reject = await api("write", next, brief, "alice", async (url, opts) => {
    assert.ok(!opts.body.includes(brief.text));
    return Response.json({
      details: { family: "test" },
      remote_host: "https://ollama.com",
    });
  });
  assert.equal((await reject.json()).error, "model");
});

test("Check an unsaved connection without saving the key, model or assignment", async () => {
  const { api, calls } = gateway();
  const p = await (await api("profile")).json();
  const check = { provider: "openai", model: "candidate-1", key: fake };
  const testResult = await api("test", p, check);
  assert.equal(testResult.ok, true);
  assert.equal(calls[0].headers.Authorization, "Bearer " + fake);
  assert.equal(JSON.parse(calls[0].body).model, check.model);
  const after = await (await api("profile")).json();
  assert.deepEqual(after, { ...p, used: 1 });
  assert.equal((await api("test", after, { provider: "openai" })).ok, false);
  assert.equal((await api("test", after, { ...check, key: "bad" })).ok, false);
  assert.equal(
    (await api("test", after, { ...check, model: "../bad" })).ok,
    false,
  );
  assert.equal((await api("write", after, { ...brief, ...check })).ok, false);
  assert.equal(calls.length, 1);
  assert.equal((await api("save", after, change)).ok, true);
});
test("Ollama checks load before the prompt, disables Qwen thinking and separates load errors", async () => {
  const { api, env } = gateway();
  env.localRuntime = true;
  const p = await (await api("profile")).json();
  const input = { provider: "ollamaLocal", model: "qwen3.5:4b" };
  for (const fail of [false, true]) {
    const requests = [];
    const res = await api("test", p, input, "alice", async (url, options) => {
      const body = JSON.parse(options.body);
      requests.push(body);
      if (url.endsWith("/show"))
        return Response.json({
          details: { family: "qwen35" },
          capabilities: ["thinking"],
        });
      if (!body.messages)
        return fail
          ? new Response(null, { status: 500 })
          : Response.json({ done: true });
      return Response.json({ message: { content: "OK" } });
    });
    assert.equal(requests[1].messages, undefined);
    if (fail) {
      assert.equal(requests.length, 2);
      assert.equal((await res.json()).error, "load");
    } else {
      assert.equal(res.ok, true);
      assert.equal(requests[2].think, false);
      assert.equal(requests[2].options.num_predict, 16);
    }
  }
});

test("Nebius catalog, denied access and a new model can be checked before saving", async () => {
  const { api } = gateway();
  const profile = await (await api("profile")).json();
  const input = { provider: "nebius", key: fake };
  const model = "fiction/model-v1";
  let count = 0;
  const send = async (url, options) => {
    count++;
    assert.equal(options.headers.Authorization, "Bearer " + fake);
    assert.equal(options.redirect, "error");
    if (url === "https://api.tokenfactory.nebius.com/v1/models") {
      assert.equal(options.method, "GET");
      return Response.json({ data: [{ id: model }] });
    }
    assert.equal(
      url,
      "https://api.tokenfactory.nebius.com/v1/chat/completions",
    );
    const body = JSON.parse(options.body);
    assert.equal(body.model, model);
    assert.deepEqual(body.messages, [
      { role: "user", content: "Reply with only OK." },
    ]);
    if (count === 2)
      return new Response("sensitive upstream details", { status: 401 });
    return Response.json({ choices: [{ message: { content: "OK" } }] });
  };
  const catalog = await api("catalog", profile, input, "alice", send);
  assert.deepEqual(await catalog.json(), { models: [model] });
  const check = () =>
    api(
      "test",
      profile,
      { ...input, model, text: "must stay local" },
      "alice",
      send,
    );
  assert.deepEqual(await (await check()).json(), { error: "credential" });
  assert.equal((await check()).ok, true);
  assert.equal(count, 3);
  assert.deepEqual(await (await api("profile")).json(), {
    ...profile,
    used: 2,
  });
});
