// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults } from "../src/ai-contract.ts";
import { gateway, fake } from "./helpers/gateway.mjs";
import {
  deviceWriting,
  finalWriting,
  writingPrompt,
} from "../src/assistant.ts";
const brief = { task: "polish", language: "es", text: "hola ana como estas" };
const safe = "Hola, Ana. ¿Cómo estás?";
const bad =
  "Here's a thinking process:\n1. **Analyze User Input:**\nThe user wants a correction.";
test("Mejorar isolates the original and asks for a Spanish correction even without a profile", () => {
  const q = writingPrompt(brief);
  assert.match(q, /Corrige ortografía/);
  assert.match(q, /en español/);
  assert.doesNotMatch(q, /You are|Correct spelling/);
  assert.equal(JSON.parse(q.split("\n").at(-1)).content, brief.text);
  assert.equal(
    finalWriting('<think>private</think>{"texto":"' + safe + '"}', brief),
    safe,
  );
  // Wrapped or plain, a good correction is used and nothing else is shown.
  for (const output of [
    safe,
    JSON.stringify({ text: safe }),
    "Aquí tienes:\n" + JSON.stringify({ texto: safe }),
    "Aquí tienes el texto corregido:\n\n" + safe,
    JSON.stringify({ texto: safe, analysis: "secret" }),
  ])
    assert.equal(finalWriting(output, brief), safe);
  for (const output of [
    bad,
    "Análisis interno: el usuario pide una corrección",
    JSON.stringify({ texto: bad }),
    JSON.stringify({ texto: "Hello Ana, how are you?" }),
    JSON.stringify({ texto: brief.text }),
    "<think>unfinished",
    '{"texto":"cortado',
    brief.text,
  ])
    assert.throws(() => finalWriting(output, brief));
});
test("Ordinary mail about users is kept while model reasoning is still refused", () => {
  const summary = { task: "summary", language: "es", text: "Necesito acceso" };
  for (const text of [
    "El usuario pide acceso al portal antes del lunes.",
    "El usuario quiere que le reenvíen la factura.",
    "The user asks for access to the portal.",
  ])
    assert.equal(finalWriting(text, summary), text);
  for (const text of [
    "El usuario pide corregir este texto. Empiezo.",
    "The user wants a correction of the draft.",
    bad,
  ])
    assert.throws(() => finalWriting(text, summary), /unusable/);
  const own = "I need to respond by friday";
  assert.equal(
    finalWriting('{"texto":"I need to respond by Friday."}', {
      task: "polish",
      language: "en",
      text: own,
    }),
    "I need to respond by Friday.",
  );
});
test("Device editor never shows analysis and releases its session", async () => {
  let closed = false;
  await assert.rejects(
    deviceWriting(
      {
        create: async () => ({
          prompt: async () => bad,
          destroy() {
            closed = true;
          },
        }),
      },
      brief,
      new AbortController().signal,
    ),
    /unusable/,
  );
  assert.ok(closed);
});
test("Reasoning never reaches the client, one retry at most, and a cut answer is marked", async () => {
  const { api } = gateway();
  const p = await (await api("profile")).json();
  const q = await (
    await api("save", p, {
      id: "nebius",
      key: fake,
      prefs: { ...defaults, writer: "nebius" },
    })
  ).json();
  for (const [output, reason, last] of [
    [bad, "stop", { error: "unusable" }],
    [safe, "length", { text: safe, cut: true }],
  ]) {
    let calls = 0;
    const r = await api(
      "write",
      q,
      brief,
      "alice",
      async () => {
        calls++;
        return new Response(
          [output.slice(0, 5), output.slice(5)]
            .map(
              (content, i) =>
                "data: " +
                JSON.stringify({
                  choices: [
                    { delta: { content }, finish_reason: i ? reason : null },
                  ],
                }) +
                "\n\n",
            )
            .join("") + "data: [DONE]\n\n",
          { headers: { "content-type": "text/event-stream" } },
        );
      },
      { accept: "application/x-ndjson" },
    );
    const raw = await r.text();
    assert.equal(calls, 2);
    assert.doesNotMatch(raw, /thinking process|Analyze/);
    const { used, ...end } = JSON.parse(raw.trim().split("\n").at(-1));
    assert.deepEqual(end, last);
    if (used) assert.equal(used, 4);
  }
});
test("Local Ollama corrects one malformed answer, never resends analysis, and publishes only final text", async () => {
  const { api, env } = gateway();
  env.localRuntime = true;
  const p = await (await api("profile")).json();
  let attempts = 0;
  const r = await api(
    "write",
    p,
    { ...brief, provider: "ollamaLocal" },
    "alice",
    async (url, options) => {
      const b = JSON.parse(options.body);
      if (url.endsWith("/show"))
        return Response.json({
          details: { family: "qwen3" },
          capabilities: ["thinking"],
        });
      if (!b.messages) return Response.json({});
      assert.equal(b.think, false);
      assert.deepEqual(b.format.required, ["texto"]);
      assert.doesNotMatch(b.messages[0].content, /thinking process/);
      return Response.json({
        message: {
          thinking: "hidden",
          content: ++attempts === 1 ? bad : JSON.stringify({ texto: safe }),
        },
      });
    },
    { accept: "application/x-ndjson" },
  );
  assert.deepEqual((await r.text()).trim().split("\n").map(JSON.parse), [
    { part: safe },
    { text: safe, used: 0 },
  ]);
  assert.equal(attempts, 2);
});
