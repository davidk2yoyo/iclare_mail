// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
const origin = "http://127.0.0.1:43581";
const google = {
  kind: "gmail",
  clientId: "123456-demo.apps.googleusercontent.com",
  clientSecret: "test-only-secret",
};
const microsoft = {
  kind: "microsoft",
  clientId: "4a5629ba-6290-4841-8349-cfeb1a603236",
};
const factory = "factory.apps.googleusercontent.com";
function setup(t, config = {}, vault = true) {
  const store = checkpoints();
  t.after(() => store.close());
  let opened,
    sends = 0,
    gate;
  const open = () => {
    const app = mailGateway(
      { ICLARE_DESKTOP: "1", ...config },
      async () => {
        sends++;
        throw Error("offline");
      },
      undefined,
      vault ? { ...store, close() {} } : undefined,
      undefined,
      (url) => {
        opened = new URL(url);
      },
      43581,
    );
    gate = app;
    t.after(() => app.close());
    return async (route = "status", data) => {
      const body = JSON.stringify(data);
      const response = await app.request(
        new Request(origin + "/api/mail/" + route, {
          method: body ? "POST" : "GET",
          headers: {
            origin,
            "x-iclare": "1",
            "x-iclare-approve": "once",
            "content-type": "application/json",
            "content-length": String(body?.length ?? 0),
          },
          body,
        }),
      );
      const value = await response.json();
      for (const secret of [
        google.clientId,
        google.clientSecret,
        microsoft.clientId,
        factory,
      ])
        assert.ok(
          !JSON.stringify(value).includes(secret),
          "registration in response",
        );
      return value;
    };
  };
  return {
    open,
    request: open(),
    target: () => opened,
    callback: async (nonce) => {
      const result = await gate.request(
        new Request(origin + "/api/mail/callback?code=test&state=" + nonce),
      );
      assert.equal(result.status, 400);
      assert.equal(sends, 0);
    },
  };
}
test("local registrations override factory defaults immediately, survive reopening and can be cleared", async (t) => {
  const { request, open, target } = setup(t, {
    ICLARE_GOOGLE_ID: factory,
    ICLARE_GOOGLE_SECRET: "test",
  });
  assert.deepEqual((await request()).oauthOwn, []);
  for (const item of [google, microsoft]) {
    assert.deepEqual(await request("oauth-app", item), { ok: true });
    await request("authorize", { kind: item.kind });
    assert.equal(target().searchParams.get("client_id"), item.clientId);
    assert.equal(
      target().searchParams.get("redirect_uri"),
      origin + "/api/mail/callback",
    );
  }
  const again = open();
  assert.deepEqual((await again()).oauthOwn, ["gmail", "microsoft"]);
  for (const { kind } of [google, microsoft])
    assert.deepEqual(await again("oauth-app", { kind, clear: true }), {
      ok: true,
    });
  const state = await again();
  assert.deepEqual(state.oauthOwn, []);
  assert.deepEqual(state.oauth, ["gmail"]);
  await again("authorize", { kind: "gmail" });
  assert.equal(target().searchParams.get("client_id"), factory);
  assert.deepEqual((await open()()).oauthOwn, []);
});
test("registration rejects malformed input, expired flows and storage outside desktop", async (t) => {
  const { request, target, callback } = setup(t);
  for (const bad of [
    { ...google, clientId: "x.apps.googleusercontent.com.invalid" },
    { ...google, clientId: "https://x.apps.googleusercontent.com" },
    { ...google, clientSecret: " " },
    { ...microsoft, clientId: "deadbeef" },
    { kind: "__proto__", clear: true },
  ])
    assert.equal((await request("oauth-app", bad)).error, "invalid");
  assert.deepEqual((await request()).oauth, []);
  assert.ok((await request("oauth-app", google)).ok);
  await request("authorize", { kind: "gmail" });
  const nonce = target().searchParams.get("state");
  await request("oauth-app", { kind: "gmail", clear: true });
  assert.deepEqual((await request()).oauth, []);
  assert.ok((await setup(t, {}, false).request("oauth-app", google)).error);
  assert.ok(
    (await setup(t, { ICLARE_DESKTOP: "0" }).request("oauth-app", google))
      .error,
  );
  await callback(nonce);
});
