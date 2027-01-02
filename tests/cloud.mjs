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

import { cloudCalendars } from "../server/mail/cloud-calendar.mjs";
function calendarMock(provider, handle) {
  const account = { id: "box", provider, address, calendar: true };
  const requests = [];
  const service = cloudCalendars({
    token: async (a, force) => {
      assert.equal(a.id, "box");
      return force ? "new" : "old";
    },
    send: async (url, init) => {
      const call = {
        url: new URL(url),
        method: init.method,
        headers: init.headers,
        body: init.body && JSON.parse(init.body),
      };
      requests.push(call);
      return handle(call, requests.length);
    },
  });
  return { service, requests, account };
}
const rawGoogle = {
  id: "instance",
  recurringEventId: "series",
  summary: "Demo",
  start: { date: "2027-03-27" },
  end: { date: "2027-03-29" },
  attendees: [{ email: address, self: true, responseStatus: "needsAction" }],
};
const rawGraph = {
  id: "instance",
  seriesMasterId: "series",
  subject: "Demo",
  type: "occurrence",
  start: { dateTime: "2027-03-27T03:30:00.0000000", timeZone: "UTC" },
  end: { dateTime: "2027-03-27T04:30:00", timeZone: "UTC" },
  responseStatus: { response: "tentativelyAccepted" },
};
for (const provider of ["google", "microsoft"])
  test(
    provider + " lists and expands occurrences with a bounded window",
    async () => {
      const google = provider === "google";
      const { service, account, requests } = calendarMock(
        provider,
        (call, n) => {
          if (n === 1) return new Response(null, { status: 401 });
          if (n === 2)
            return Response.json(
              google
                ? {
                    items: [
                      {
                        id: "a+b@example.test",
                        summary: "Demo",
                        accessRole: "owner",
                      },
                    ],
                  }
                : {
                    value: [
                      { id: "a+b@example.test", name: "Demo", canEdit: true },
                    ],
                  },
            );
          return Response.json(
            google ? { items: [rawGoogle] } : { value: [rawGraph] },
          );
        },
      );
      const [calendar] = await service.list(account);
      assert.equal(requests[1].headers.Authorization, "Bearer new");
      assert.equal(calendar.readOnly, false);
      const [entry] = await service.events(
        account,
        calendar,
        Date.UTC(2027, 2, 25),
        Date.UTC(2027, 3, 1),
      );
      assert.equal(entry.id, "series");
      assert.equal(entry.key, "instance");
      assert.ok(entry.fixed);
      assert.equal(entry.answer, google ? "waiting" : "maybe");
      const url = requests[2].url;
      assert.match(url.pathname, /a%2Bb%40example.test/);
      if (google) {
        assert.equal(url.searchParams.get("singleEvents"), "true");
        assert.equal(entry.time.to, "2027-03-28");
      } else {
        assert.match(url.pathname, /calendarView$/);
        assert.equal(entry.time.start, Date.UTC(2027, 2, 27, 3, 30));
      }
      await assert.rejects(
        service.events(account, { ...calendar, account: "other" }, 0, 1000),
        /scope/,
      );
    },
  );
test("Graph pagination cannot send a grant elsewhere and throttling is bounded", async () => {
  const { service, account, requests } = calendarMock("microsoft", () =>
    Response.json({
      value: [],
      "@odata.nextLink": "https://example.test/elsewhere",
    }),
  );
  await assert.rejects(service.list(account), /provider/);
  assert.equal(requests.length, 1);
  const fail = calendarMock(
    "google",
    () => new Response(null, { status: 429 }),
  );
  await assert.rejects(fail.service.list(fail.account), /limited/);
  assert.equal(fail.requests.length, 3);
});
