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
for (const id of providers)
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
            choices: [{ message: { content: "openrouter" } }],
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
