// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { oauth, mailPair } from "../server/mail/oauth.mjs";
import { identity } from "../server/mail/cache.mjs";
const config = {
  ICLARE_DESKTOP: "1",
  ICLARE_GOOGLE_ID: "example",
  ICLARE_GOOGLE_SECRET: "example",
  ICLARE_MICROSOFT_ID: "example",
};
const address = "demo@example.test";
function start(auth, kind, calendar = false) {
  const params = new URL(auth.start(kind, false, calendar)).searchParams;
  params.set("code", "fiction");
  return params;
}
function fixture() {
  const calls = [];
  const send = async (url, { body }) => {
    if (!body) return Response.json({ mail: address, emailAddress: address });
    calls.push(body);
    return Response.json({
      access_token: "pass" + calls.length,
      expires_in: 3600,
      refresh_token: "rotate" + calls.length,
    });
  };
  return { auth: oauth(config, send, true), calls };
}
for (const kind of ["gmail", "microsoft"])
  test(
    kind + " desktop grants mail separately, binds one identity and rotates",
    async () => {
      const { auth, calls } = fixture();
      const params = start(auth, kind);
      const scopes = params.get("scope");
      assert.doesNotMatch(scopes, /calendar/i);
      assert.match(
        scopes,
        kind === "gmail"
          ? /mail\.google\.com/
          : /IMAP\.AccessAsUser\.All.*SMTP\.Send.*offline_access/,
      );
      const account = await auth.finish(params);
      const pair = mailPair(account);
      assert.deepEqual(
        pair.map((a) => a.kind),
        ["imap", "smtp"],
      );
      assert.ok(
        pair.every(
          (a) =>
            a.accessToken && !a.password && !a.token && a.login === address,
        ),
      );
      await assert.rejects(auth.renew(pair[0], true), /scope/);
      const more = start(auth, kind, true);
      assert.match(more.get("scope"), /calendar/i);
      const added = mailPair(await auth.finish(more));
      assert.deepEqual(added.map(identity), pair.map(identity));
      const last = calls.length;
      const cal = await auth.renew(added[0], true);
      assert.equal(calls.at(-1).get("refresh_token"), "rotate" + last);
      assert.equal(cal.refresh, "rotate" + (last + 1));
      if (kind === "microsoft") {
        assert.match(
          calls.at(-1).get("scope"),
          /graph.microsoft.com\/Calendars.ReadWrite/,
        );
        assert.match(
          calls.at(-2).get("scope"),
          /outlook.office.com\/SMTP.Send/,
        );
      }
      const denied = start(auth, kind);
      denied.set("error", "access_denied");
      await assert.rejects(auth.finish(denied), /expired/);
      denied.delete("error");
      await assert.rejects(auth.finish(denied), /expired/);
    },
  );

import { cloudAccess } from "../server/mail/oauth.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
test("expiry, simultaneous connections, rotation, Graph audience and revoked grant", async (t) => {
  const { auth, calls } = fixture();
  const pair = mailPair(await auth.finish(start(auth, "microsoft", true)));
  const accounts = new Map(pair.map((a) => [identity(a), a]));
  const db = checkpoints(":memory:", Buffer.alloc(32, 2).toString("base64"));
  t.after(() => db.close());
  const { ensure } = cloudAccess(auth, accounts, db, identity);
  pair.forEach((a) => (a.renewAt = 0));
  const [imap, smtp] = pair;
  const count = calls.length;
  const results = await Promise.all(pair.map((a) => ensure(a)));
  assert.equal(calls.length, count + 1);
  assert.equal(results[0], results[1]);
  assert.notEqual(await ensure(imap, true), results[0]);
  assert.equal(await ensure(smtp), results[1]);
  assert.equal(imap.refresh, smtp.refresh);
  assert.ok(db.sessions().every(([, a]) => a.refresh === imap.refresh));
  const denied = oauth(
    config,
    async () => Response.json({ error: "invalid_grant" }, { status: 400 }),
    true,
  );
  await assert.rejects(
    cloudAccess(denied, accounts, db, identity).ensure(smtp, false, true),
    /expired/,
  );
  assert.ok(pair.every((a) => a.reauth));
  await assert.rejects(ensure(imap), /expired/);
});
