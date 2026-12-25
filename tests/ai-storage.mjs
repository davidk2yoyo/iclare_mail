import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localAi } from "../server/ai-store.mjs";
import { defaults } from "../src/ai-contract.ts";
import { gateway, fake } from "./helpers/gateway.mjs";

test("Windows AI keys and preferences survive reopening, remain private and can be removed", (t) =>
  run(t));
async function run(t) {
  const folder = mkdtempSync(join(tmpdir(), "ai-store-"));
  const file = join(folder, "ai-profiles.sqlite");
  const key = randomBytes(32);
  const { api, env, calls, db } = gateway();
  let store;
  function open(root) {
    store?.close();
    store = localAi(file, root);
    assert.equal(store.env.protectedAi, true);
    assert.notEqual(store.env.ICLARE_VAULT_KEY, key.toString("base64"));
    Object.assign(env, store.env);
  }
  t.after(() => {
    store?.close();
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  open(key);
  const prefs = {
    ...defaults,
    writer: "openai",
    voice: "gpt-transcribe",
    style: "private writing style",
  };
  const initial = await (await api("profile")).json();
  assert.equal(initial.protectedAi, true);
  const saved = await (
    await api("save", initial, { id: "openai", key: fake, prefs })
  ).json();
  assert.equal(calls.length, 0);
  open(randomBytes(32));
  assert.equal((await api("profile")).status, 503);
  assert.equal((await api("save", saved, { prefs: defaults })).status, 503);
  for (const value of [fake, prefs.style, key])
    assert.equal(readFileSync(file).includes(value), false);
  open(key);
  const restored = await (await api("profile")).json();
  assert.deepEqual(restored, saved);
  assert.deepEqual(restored.keys, ["openai"]);
  assert.equal(restored.voice, prefs.voice);
  assert.equal(JSON.stringify(restored).includes(fake), false);
  assert.equal(
    (await api("test", restored, { provider: "openai" })).status,
    200,
  );
  assert.equal(calls.length, 1);
  assert.equal(
    (
      await api("save", restored, {
        id: "openai",
        remove: true,
        prefs: defaults,
      })
    ).status,
    200,
  );
  open(key);
  const removed = await (await api("profile")).json();
  assert.deepEqual(removed.keys, []);
  assert.equal(removed.used, 1);
  assert.equal((await api("test", removed, { provider: "openai" })).ok, false);
  assert.equal(calls.length, 1);
}
test("Local sessions without a Windows vault never advertise durable credentials", () => {
  const store = localAi();
  assert.equal(store.env.protectedAi, false);
  store.close();
  assert.throws(() => localAi("unprotected.sqlite"));
  assert.throws(() => localAi("unprotected.sqlite", Buffer.alloc(1)));
});
