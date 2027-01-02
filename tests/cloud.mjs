// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { oauth, mailPair, cloudAccess } from "../server/mail/oauth.mjs";
import { identity, checkpoints } from "../server/mail/cache.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { cloudCalendars } from "../server/mail/cloud-calendar.mjs";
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
    /reauth/,
  );
  assert.ok(pair.every((a) => a.reauth));
  await assert.rejects(ensure(imap), /reauth/);
});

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

const opts = { notify: false, requestId: "planned-event-001" };
for (const provider of ["google", "microsoft"]) {
  const google = provider === "google";
  const calendar = {
    id: "box:work",
    from: provider,
    account: "box",
    readOnly: false,
  };
  const draft = {
    calendar: calendar.id,
    kind: "event",
    title: "Demo",
    time: { allDay: true, from: "2027-03-25", to: "2027-03-26" },
    alerts: [20],
    repeat: { every: "week", step: 2, days: [1, 4], until: "2027-05-01" },
  };
  const event = {
    calendar: calendar.id,
    id: "series",
    key: "instance",
    etag: "v1",
  };
  test(
    provider +
      " creates once after timeouts and keeps recurrence, exclusive end and explicit notification policy",
    async () => {
      const { service, requests, account } = calendarMock(
        provider,
        ({ body }, n) => {
          if (n === 1) throw Error("timeout");
          return Response.json({ ...body, id: body.id ?? "one" });
        },
      );
      await assert.rejects(
        service.create(account, calendar, draft, {}),
        /invalid/,
      );
      assert.equal(requests.length, 0);
      const result = await service.create(account, calendar, draft, opts);
      assert.equal(result.time.to, draft.time.to);
      assert.deepEqual(requests[0].body, requests[1].body);
      const { body, url } = requests[0];
      assert.equal(
        body.end.date ?? body.end.dateTime.slice(0, 10),
        "2027-03-27",
      );
      if (google) {
        assert.equal(url.searchParams.get("sendUpdates"), "none");
        assert.match(body.id, /^[a-v0-9]{5,1024}$/);
        assert.match(
          body.recurrence[0],
          /WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270501/,
        );
      } else {
        assert.ok(body.transactionId);
        assert.deepEqual(body.recurrence.pattern.daysOfWeek, [
          "monday",
          "thursday",
        ]);
        assert.equal(body.recurrence.range.endDate, "2027-05-01");
        await assert.rejects(
          service.create(
            account,
            calendar,
            { ...draft, people: [{ address }] },
            opts,
          ),
          /notify/,
        );
      }
    },
  );
  test(
    provider +
      " prevents silent Graph invites and only acts on the selected occurrence",
    async () => {
      const raw = google
        ? { ...rawGoogle, etag: "v1" }
        : {
            ...rawGraph,
            "@odata.etag": "v1",
            attendees: [{ emailAddress: { address } }],
          };
      const { service, requests, account } = calendarMock(
        provider,
        ({ method }) =>
          method === "DELETE" || method === "POST"
            ? new Response(null, { status: 204 })
            : Response.json(raw),
      );
      const edit = { ...draft, repeat: undefined };
      await assert.rejects(service.remove(account, calendar, event), /invalid/);
      await assert.rejects(
        service.answer(account, calendar, event, "yes"),
        /invalid/,
      );
      await assert.rejects(
        service.change(account, calendar, event, edit, {}),
        /invalid/,
      );
      assert.equal(requests.length, 0);
      if (!google) {
        await assert.rejects(
          service.change(account, calendar, event, edit, opts),
          /notify/,
        );
        await assert.rejects(
          service.remove(account, calendar, event, opts),
          /notify/,
        );
        assert.ok(requests.every((x) => x.method === "GET"));
      }
      await service.answer(account, calendar, event, "maybe", opts);
      const response = requests.at(-1);
      if (google) {
        assert.equal(response.body.attendees[0].responseStatus, "tentative");
        assert.equal(response.url.searchParams.get("sendUpdates"), "none");
      } else {
        assert.equal(response.body.sendResponse, false);
        assert.match(response.url.pathname, /tentativelyAccept$/);
      }
      await service.change(account, calendar, event, edit, { notify: true });
      await service.remove(account, calendar, event, { notify: true });
      assert.ok(
        requests.every((x) => x.url.pathname.includes("/events/instance")),
      );
      assert.equal(requests.at(-1).headers["If-Match"], "v1");
      assert.equal(requests.at(-1).method, "DELETE");
    },
  );
}

test("gateway keeps the same IMAP and SMTP identities, hides credentials and requests reauthorization", async (t) => {
  const db = checkpoints(":memory:", Buffer.alloc(32, 3).toString("base64"));
  let opened,
    denied = false,
    grants = 0,
    sockets = 0;
  const send = async (url, { body }) => {
    if (url.includes("/calendar/")) return Response.json({ items: [] });
    if (!body) return Response.json({ emailAddress: address });
    if (denied)
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    return Response.json({
      access_token: "opaque" + ++grants,
      refresh_token: "sensitive" + grants,
      expires_in: 3600,
    });
  };
  const gate = mailGateway(
    config,
    send,
    async (a) => {
      assert.equal(a.kind, "imap");
      assert.equal(a.accessToken, "opaque" + grants);
      assert.equal(a.password, undefined);
      if (++sockets === 1)
        throw Object.assign(Error("unauthorized"), {
          authenticationFailed: true,
        });
      return { epoch: "1", rows: [], hasMore: false };
    },
    db,
    undefined,
    (url) => {
      opened = new URL(url);
    },
  );
  t.after(() => gate.close());
  const origin = "http://127.0.0.1:4198";
  const req = async (name, body) => {
    const data = JSON.stringify(body);
    const response = await gate.request(
      new Request(origin + "/api/mail/" + name, {
        method: body ? "POST" : "GET",
        headers: {
          "x-iclare": "1",
          "x-iclare-approve": "once",
          origin,
          "content-type": "application/json",
          "content-length": String(data?.length ?? 0),
        },
        body: data,
      }),
    );
    const value = await response.json();
    assert.doesNotMatch(
      JSON.stringify(value),
      /opaque|sensitive|accessToken|refresh_token/,
    );
    return value;
  };
  const sign = async (extra) => {
    assert.deepEqual(await req("authorize", { kind: "gmail", ...extra }), {
      opened: true,
    });
    const cb = new URL(opened.searchParams.get("redirect_uri"));
    cb.searchParams.set("state", opened.searchParams.get("state"));
    cb.searchParams.set("code", "fiction");
    assert.equal((await gate.request(new Request(cb))).status, 200);
    return (await req("status")).accounts;
  };
  const before = await sign();
  assert.deepEqual(
    before.map((a) => a.kind),
    ["imap", "smtp"],
  );
  const id = before[0].id;
  assert.equal((await req("sync", { id })).selected, id);
  assert.equal(sockets, 2);
  const after = await sign({ calendar: true, id });
  assert.deepEqual(
    after.map((a) => a.id),
    before.map((a) => a.id),
  );
  assert.ok(after[0].calendar);
  assert.deepEqual(await gate.cloud.list(after[0]), []);
  denied = true;
  sockets = 0;
  assert.equal((await req("sync", { id })).error, "reauth");
  assert.ok((await req("status")).accounts.every((a) => a.reauth));
  await assert.rejects(gate.cloud.list(after[0]), /reauth/);
});
test("repeated 401 asks for sign-in after only one renewal", async () => {
  const { service, account, requests } = calendarMock(
    "microsoft",
    () => new Response(null, { status: 401 }),
  );
  await assert.rejects(service.list(account), /reauth/);
  assert.equal(requests.length, 2);
});

for (const provider of ["google", "microsoft"])
  test(
    provider +
      " keeps the invitation UID and completes a private deadline without guests",
    async () => {
      const google = provider === "google";
      const cal = {
        id: "box:default",
        account: "box",
        from: provider,
        readOnly: false,
      };
      const draft = {
        title: "Example",
        calendar: cal.id,
        kind: "due",
        alerts: [],
        time: { allDay: true, from: "2027-02-01", to: "2027-02-01" },
      };
      let row;
      const { service, account, requests } = calendarMock(
        provider,
        ({ method, body, url }) => {
          if (method === "POST")
            row = {
              ...body,
              id: "demo",
              iCalUID: "same",
              iCalUId: "same",
              etag: "one",
            };
          if (method === "PATCH") row = { ...row, ...body, etag: "two" };
          if (method === "GET" && !url.pathname.endsWith("/demo")) {
            if (!google)
              assert.match(
                url.searchParams.get("$expand"),
                /singleValueExtendedProperties/,
              );
            return Response.json(google ? { items: [row] } : { value: [row] });
          }
          return Response.json(row);
        },
      );
      const e = await service.create(account, cal, draft, {
        requestId: "once",
        notify: false,
      });
      assert.equal(e.uid, "same");
      assert.equal(e.kind, "due");
      await service.done(account, cal, e, true, { notify: false });
      const [updated] = await service.events(account, cal, 0, 10000);
      assert.equal(updated.kind, "due");
      assert.equal(updated.done, true);
      const patch = requests.find((x) => x.method === "PATCH");
      assert.equal(patch.headers["If-Match"], "one");
      assert.deepEqual(Object.keys(patch.body), [
        google ? "extendedProperties" : "singleValueExtendedProperties",
      ]);
      row.attendees = [{ email: address }];
      await assert.rejects(
        service.done(account, cal, updated, false, { notify: false }),
        /scope|notify/,
      );
      assert.equal(requests.filter((x) => x.method === "PATCH").length, 1);
    },
  );
