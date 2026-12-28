import { test } from "node:test";
import assert from "node:assert/strict";
import { gateway, fake } from "./helpers/gateway.mjs";
import { defaults } from "../src/ai-contract.ts";
import { streamText } from "../server/ai-stream.ts";

test("Local speech is native only, checks consent and never spends API quota", async () => {
  const { api, env, calls } = gateway();
  const sound = new Blob([new Uint8Array(6400)], { type: "audio/pcm" });
  const p = await (await api("profile")).json();
  assert.equal((await api("transcribe", p, sound)).ok, false);
  env.localRuntime = true;
  let heard = 0;
  env.dictate = async (pcm, lang) => {
    heard++;
    assert.equal(pcm.length, 6400);
    assert.equal(lang, "es");
    return "hola";
  };
  assert.equal(
    (
      await api("transcribe", p, sound, "alice", undefined, {
        "x-iclare-approve": "no",
      })
    ).ok,
    false,
  );
  assert.equal(
    (await api("transcribe", p, new Blob(["bad"], { type: "audio/pcm" }))).ok,
    false,
  );
  assert.deepEqual(await (await api("transcribe", p, sound)).json(), {
    text: "hola",
    used: 0,
  });
  assert.equal(heard, 1);
  assert.equal(calls.length, 0);
});
test("Assignments are validated and persisted, rule provider cannot be overridden", async () => {
  const { api, env } = gateway();
  env.localRuntime = true;
  const p = await (await api("profile")).json();
  const prefs = {
    ...defaults,
    writer: "openai",
    routes: { automation: "ollamaLocal", reading: "openai" },
  };
  assert.equal(
    (
      await api("save", p, {
        id: "openai",
        key: fake,
        prefs: { ...prefs, routes: { reading: "nebius" } },
      })
    ).ok,
    false,
  );
  const q = await (
    await api("save", p, { id: "openai", key: fake, prefs })
  ).json();
  assert.deepEqual(q.routes, prefs.routes);
  const urls = [];
  const mock = async (url, options) => {
    urls.push(url);
    if (url.endsWith("show"))
      return Response.json({ details: { family: "test" } });
    if (!JSON.parse(options.body).messages)
      return Response.json({ done: true });
    assert.equal(JSON.parse(options.body).format, "json");
    return Response.json({ message: { content: "{}" } });
  };
  const response = await api(
    "write",
    q,
    {
      provider: "openai",
      task: "rule",
      language: "es",
      text: "etiqueta facturas",
    },
    "alice",
    mock,
  );
  assert.equal((await response.json()).text, "{}");
  assert.deepEqual(urls, [
    "http://127.0.0.1:11434/api/show",
    "http://127.0.0.1:11434/api/chat",
    "http://127.0.0.1:11434/api/chat",
  ]);
});
test("Stream forwards only display text, handles incomplete and split UTF-8 responses", async () => {
  const data = new TextEncoder().encode(
    '{"message":{"thinking":"private","content":"Día"}}\n{"message":{"content":" uno"},"done":true}\n',
  );
  const res = new Response(
    new ReadableStream({
      start(c) {
        for (const b of data) c.enqueue(new Uint8Array([b]));
        c.close();
      },
    }),
  );
  const got = [];
  assert.equal(await streamText(res, (s) => got.push(s)), "Día uno");
  assert.deepEqual(got, ["Día", " uno"]);
  await assert.rejects(
    streamText(
      new Response('{"message":{"content":"unfinished"}}\n'),
      () => {},
    ),
  );
  const sse = new Response(
    'data: {"choices":[{"delta":{"content":"sí"}}]}\n\ndata: [DONE]\n',
  );
  assert.equal(await streamText(sse, () => {}), "sí");
});
test("Nebius catalog uses the saved credential, returns names only and consumes no generation", async () => {
  const { api } = gateway();
  const p = await (await api("profile")).json();
  const q = await (
    await api("save", p, { id: "nebius", key: fake, prefs: defaults })
  ).json();
  const r = await api(
    "catalog",
    q,
    { provider: "nebius" },
    "alice",
    async (url, opts) => {
      assert.equal(url, "https://api.tokenfactory.nebius.com/v1/models");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.headers.Authorization, "Bearer " + fake);
      return Response.json({
        data: [{ id: "org/name", other: "secret" }, { id: "../bad" }],
      });
    },
  );
  assert.deepEqual(await r.json(), { models: ["org/name"] });
  assert.equal((await (await api("profile")).json()).used, 0);
});
test("Context is limited to drafts. OpenAI streamed response includes one final quota receipt", async () => {
  const { api } = gateway();
  const p = await (await api("profile")).json();
  const q = await (
    await api("save", p, {
      id: "openai",
      key: fake,
      prefs: { ...defaults, writer: "openai" },
    })
  ).json();
  const brief = {
    task: "write",
    text: "Notes",
    language: "es",
    context: "Original",
  };
  assert.equal((await api("write", q, { ...brief, task: "rule" })).ok, false);
  const r = await api(
    "write",
    q,
    brief,
    "alice",
    async (_, opts) => {
      const body = JSON.parse(opts.body);
      assert.match(body.input, /Original/);
      assert.equal(body.stream, true);
      return new Response(
        'data: {"type":"response.output_text.delta","delta":"Hola"}\n\ndata: {"type":"response.completed"}\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    },
    { accept: "application/x-ndjson" },
  );
  assert.deepEqual((await r.text()).trim().split("\n").map(JSON.parse), [
    { phase: "writing" },
    { part: "Hola" },
    { text: "Hola", used: 1 },
  ]);
});
