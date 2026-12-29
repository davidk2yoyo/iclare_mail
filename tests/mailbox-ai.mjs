// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopAi, localAi } from "../server/ai-store.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { defaults } from "../src/ai-contract.ts";
import { fake, gateway } from "./helpers/gateway.mjs";

const origin = "http://127.0.0.1:4198";
function req(path, data, profile, id, approved = true) {
  const body = data && JSON.stringify(data);
  return new Request(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      origin,
      "x-iclare": "1",
      ...(approved ? { "x-iclare-approve": "once" } : {}),
      ...(body
        ? {
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(body)),
          }
        : {}),
      ...(profile
        ? {
            "x-iclare-viewer": profile.viewer,
            "x-iclare-revision": profile.revision,
          }
        : {}),
      ...(id ? { "x-iclare-mailbox": id } : {}),
    },
    body,
  });
}
async function ok(r) {
  const res = await r,
    data = await res.json();
  assert.ok(res.ok, JSON.stringify(data));
  return data;
}
test("Desktop profiles isolate secrets, usage and grants across account changes and restarts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ai-scope-"));
  const file = join(dir, "ai.sqlite"),
    root = randomBytes(32);
  const { send, calls } = gateway();
  let mail, ai, vault;
  function open() {
    vault = localAi(file, root);
    ai = desktopAi(vault.env, "device", send);
    mail = mailGateway(
      { ICLARE_DESKTOP: "1" },
      undefined,
      async () => ({ epoch: "1", rows: [] }),
      checkpoints(join(dir, "sessions.sqlite"), root.toString("base64")),
      ai,
    );
  }
  function close() {
    mail.close();
    vault.close();
  }
  open();
  t.after(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function connect(address, remember = true, kind = "imap") {
    const host = kind + ".example.test";
    return (
      await ok(
        mail.request(
          req("mail/sync", {
            kind,
            host,
            address,
            approvedHost: host + ":" + (kind === "smtp" ? 465 : 993),
            password: "fictional",
            remember,
            enable: true,
          }),
        ),
      )
    ).selected;
  }
  const get = (id) =>
    ok(mail.requestAi(req("ai/profile", undefined, undefined, id)));
  const save = (id, p, key) =>
    ok(
      mail.requestAi(
        req(
          "ai/save",
          { id: "openai", key, prefs: { ...defaults, writer: "openai" } },
          p,
          id,
        ),
      ),
    );
  const scope = (id, p, mode = "independent", approve = true) =>
    mail.requestAi(req("ai/scope", { mode }, p, id, approve));
  const check = (id, p) =>
    mail.requestAi(req("ai/test", { provider: "openai" }, p, id));
  const a = await connect("alex@example.test"),
    b = await connect("team@example.test");
  const smtp = await connect("alex@example.test", true, "smtp");
  for (const bad of [smtp, "missing"])
    assert.equal(
      (await mail.requestAi(req("ai/profile", undefined, undefined, bad)))
        .status,
      403,
    );
  const shared = await save(undefined, await get(), fake);
  assert.equal((await get(a)).viewer, shared.viewer);
  assert.equal((await scope(a, shared, "independent", false)).status, 409);
  await ok(scope(a, shared));
  assert.equal((await scope(a, shared)).status, 409);
  const fresh = await get(a);
  assert.ok(fresh.independent && fresh.protectedAi);
  assert.deepEqual(fresh.keys, []);
  assert.equal(fresh.writer, "demo");
  assert.notEqual(fresh.viewer, shared.viewer);
  const own = await save(a, fresh, fake + "-account");
  assert.ok(!JSON.stringify(own).includes(fake));
  assert.equal((await check(b, own)).status, 409);
  assert.equal((await check(a, shared)).status, 409);
  assert.equal(calls.length, 0);
  await ok(check(a, own));
  assert.equal((await get(a)).used, 1);
  assert.equal((await get(b)).used, 0);
  await ok(check(b, shared));
  assert.deepEqual(
    calls.map((c) => new Headers(c.headers).get("authorization")),
    ["Bearer " + fake + "-account", "Bearer " + fake],
  );
  const client = ai.forAccount(a, true);
  const grant = await client.current();
  assert.equal(grant.revision, own.revision);
  const updated = await save(a, own, fake + "-rotated");
  await assert.rejects(client.write({}, undefined, grant.revision), /stale/);
  assert.equal(calls.length, 2);
  const savedLater = await connect("saved-later@example.test", false);
  await ok(scope(savedLater, shared));
  await save(savedLater, await get(savedLater), fake + "-memory");
  await ok(mail.request(req("mail/keep", { id: savedLater, keep: true })));
  assert.deepEqual((await get(savedLater)).keys, []);
  const c = await connect("temp@example.test", false);
  await ok(scope(c, shared));
  assert.equal((await get(c)).protectedAi, false);
  const transient = await save(c, await get(c), fake + "-temporary");
  close();
  assert.ok(!readFileSync(file).includes(fake));
  assert.ok(!readFileSync(file).includes(transient.viewer));
  open();
  assert.equal((await get(savedLater)).independent, true);
  assert.deepEqual((await get(savedLater)).keys, []);
  assert.equal((await get(a)).revision, updated.revision);
  assert.equal((await get(b)).viewer, shared.viewer);
  await ok(scope(a, updated, "device"));
  assert.equal((await get(a)).viewer, shared.viewer);
  await ok(scope(a, shared));
  assert.deepEqual((await get(a)).keys, []);
  await save(a, await get(a), fake + "-disconnect");
  await ok(mail.request(req("mail/disconnect", { id: a })));
  assert.equal(
    (await mail.requestAi(req("ai/profile", undefined, undefined, a))).status,
    403,
  );
  assert.equal(
    (await get(await connect("alex@example.test"))).viewer,
    shared.viewer,
  );
});
