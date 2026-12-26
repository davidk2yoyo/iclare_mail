import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:tls";
import { createInterface } from "node:readline";
import { once } from "node:events";
import Pop3 from "node-pop3";
import { imapWindow, popWindow, readWeb } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { oauth, redirect } from "../server/mail/oauth.mjs";
import { checkpoints, identity } from "../server/mail/cache.mjs";

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "iclare-mail-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("IMAP uses a bounded EXAMINE, repeated sync skips known envelopes, changed UIDVALIDITY refreshes them", async () => {
  let epoch = 10;
  const fetches = [];
  const client = {
    mailboxOpen: async (folder, options) => {
      assert.equal(folder, "INBOX");
      assert.ok(options.readOnly);
      return { readOnly: true, exists: 100, uidValidity: epoch };
    },
    fetchAll: async (range, options) => {
      fetches.push(range);
      if (options.flags)
        return [
          { uid: 123, flags: new Set(["\\Seen"]) },
          { uid: 125, flags: new Set() },
        ];
      return [123, 125].map((uid) => ({
        uid,
        envelope: { subject: "test" + uid, from: [{ name: "Example" }] },
      }));
    },
  };
  const first = await imapWindow(client);
  assert.equal(first.rows[0].unread, true);
  assert.equal(first.rows[1].unread, false);
  await imapWindow(client, first);
  epoch++;
  await imapWindow(client, first);
  assert.deepEqual(fetches, [
    "81:100",
    "123,125",
    "81:100",
    "81:100",
    "123,125",
  ]);
});
test(
  "POP3 over trusted TLS uses STAT, UIDL and TOP 0 only",
  { timeout: 15000 },
  async (t) => {
    const dir = temp(t);
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-keyout",
        "key.pem",
        "-out",
        "cert.pem",
        "-days",
        "1",
        "-nodes",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
      ],
      { cwd: dir, stdio: "ignore" },
    );
    const cert = readFileSync(join(dir, "cert.pem"));
    const commands = [];
    const server = createServer(
      { key: readFileSync(join(dir, "key.pem")), cert },
      (socket) => {
        socket.on("error", () => socket.destroy());
        socket.setTimeout(5000, () => socket.destroy());
        socket.write("+OK test\r\n");
        createInterface({ input: socket, crlfDelay: Infinity }).on(
          "line",
          (line) => {
            commands.push(line);
            const [op, n] = line.split(" ");
            const reply = {
              USER: "+OK",
              PASS: "+OK",
              STAT: "+OK 2 1000",
              UIDL: "+OK " + n + " id" + n,
              TOP: "+OK\r\nFrom: Alex\r\nSubject: =?UTF-8?B?SG9sYQ==?=\r\n\r\n.",
              QUIT: "+OK bye",
            };
            socket.write((reply[op] ?? "-ERR") + "\r\n");
            if (op === "QUIT") socket.end();
          },
        );
      },
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const client = new Pop3({
      user: "fictional",
      password: "demo",
      host: "127.0.0.1",
      port: server.address().port,
      servername: "localhost",
      tls: true,
      tlsOptions: { ca: cert, rejectUnauthorized: true },
      timeout: 3000,
    });
    try {
      const rows = await popWindow(client, {
        rows: [{ id: "id1", subject: "existing" }],
      });
      assert.equal(rows.rows[0].subject, "Hola");
      assert.equal(rows.rows[1].subject, "existing");
    } finally {
      await client.QUIT();
    }
    assert.deepEqual(commands.slice(2), [
      "STAT",
      "UIDL 2",
      "TOP 2 0",
      "UIDL 1",
      "QUIT",
    ]);
  },
);
test("SQLite checkpoints survive restart, expire, forget and isolate accounts", (t) => {
  // Node runs after hooks in registration order. Windows locks the open file.
  let reopened;
  t.after(() => reopened?.close());
  const dir = temp(t),
    file = join(dir, "test.sqlite"),
    key = randomBytes(32).toString("base64");
  const id = identity({ kind: "gmail", address: "first@example.test" });
  const cache = checkpoints(file, key);
  const snapshot = cache.commit(id, null, {
    epoch: "1",
    rows: [{ id: "a", subject: "private test content" }],
  });
  assert.equal(snapshot.delta, 1);
  cache.close();
  assert.ok(!readFileSync(file).includes("private test content"));
  reopened = checkpoints(file, key);
  assert.equal(reopened.load(id).rows[0].subject, "private test content");
  assert.equal(
    reopened.load(identity({ kind: "gmail", address: "second@example.test" })),
    undefined,
  );
  assert.equal(reopened.commit(id, snapshot, snapshot).delta, 0);
  assert.throws(() =>
    reopened.commit(id, snapshot, {
      epoch: "1",
      rows: [...snapshot.rows, ...snapshot.rows],
    }),
  );
  assert.equal(reopened.load(id).delta, 0);
  reopened.drop(id);
  assert.equal(reopened.load(id), undefined);
  reopened.commit(id, null, snapshot);
  t.mock.method(Date, "now", () => snapshot.at + 2 * 86400000);
  assert.equal(reopened.load(id), undefined);
});
for (const kind of ["gmail", "microsoft"])
  test(
    kind + " PKCE, single-use state, read-only scopes and minimal metadata",
    async () => {
      const calls = [];
      const response = (body) => Response.json(body);
      const send = async (url, init) => {
        calls.push({ url, init });
        assert.equal(init.redirect, "error");
        if (init.method === "POST")
          return response({ access_token: "fake-session", expires_in: 1000 });
        assert.equal(init.headers.Authorization, "Bearer fake-session");
        if (url.includes("/profile") || url.includes("/me?"))
          return response({
            emailAddress: "me@example.test",
            mail: "me@example.test",
          });
        if (url.includes("/messages/abc"))
          return response({
            id: "abc",
            payload: { headers: [{ name: "Subject", value: "Test" }] },
          });
        if (kind === "gmail") return response({ messages: [{ id: "abc" }] });
        return response({
          value: [{ id: "abc", subject: "Test", body: { content: "private" } }],
        });
      };
      const auth = oauth(
        {
          ICLARE_GOOGLE_ID: "demo",
          ICLARE_GOOGLE_SECRET: "dummy",
          ICLARE_MICROSOFT_ID: "demo",
        },
        send,
      );
      const start = new URL(auth.start(kind)).searchParams;
      assert.equal(start.get("redirect_uri"), redirect);
      assert.equal(start.get("code_challenge_method"), "S256");
      assert.match(
        start.get("scope"),
        kind === "gmail" ? /gmail\.metadata/ : /Mail\.ReadBasic/,
      );
      assert.doesNotMatch(
        start.get("scope"),
        /Mail\.ReadWrite|send|offline_access/,
      );
      await assert.rejects(
        auth.finish(new URLSearchParams("state=no&code=fake")),
      );
      const query = new URLSearchParams({
        state: start.get("state"),
        code: "fake",
      });
      const account = await auth.finish(query);
      await assert.rejects(auth.finish(query));
      assert.equal(
        createHash("sha256")
          .update(calls[0].init.body.get("code_verifier"))
          .digest("base64url"),
        start.get("code_challenge"),
      );
      const old = await readWeb(account, null, send);
      assert.equal(old.rows[0].subject, "Test");
      assert.ok(!JSON.stringify(old).includes("private"));
      await readWeb(account, old, send);
      assert.equal(
        calls.filter((c) => c.url.includes("/messages/abc")).length,
        kind === "gmail" ? 1 : 0,
      );
      assert.ok(
        calls
          .slice(2)
          .every((c) => !c.init.method && !/body|attachment/i.test(c.url)),
      );
    },
  );
test("Loopback API rejects unknown hosts, requires approval, isolates sync and allows disconnect", async (t) => {
  const calls = [];
  const g = mailGateway(
    { ICLARE_MAIL_HOSTS: "mail.example.test" },
    undefined,
    async (account) => {
      calls.push(account);
      return { epoch: "11", rows: [{ id: "1", subject: "Test" }] };
    },
  );
  t.after(() => g.close());
  const origin = "http://127.0.0.1:4198";
  const post = (payload, action = "sync", approval = "once") => {
    const body = JSON.stringify(payload);
    return g.request(
      new Request(origin + "/api/mail/" + action, {
        body,
        method: "POST",
        headers: {
          origin,
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
          "x-iclare": "1",
          "x-iclare-approve": approval,
        },
      }),
    );
  };
  const credentials = {
    kind: "imap",
    address: "demo@example.test",
    password: "dummy-key",
    host: "mail.example.test",
  };
  assert.equal(
    (await post({ ...credentials, host: "other.example.test" })).ok,
    false,
  );
  assert.equal((await post(credentials, "sync", "none")).ok, false);
  assert.equal(calls.length, 0);
  const first = await (await post(credentials)).json();
  assert.equal(first.delta, 1);
  assert.ok(!JSON.stringify(first).includes(credentials.password));
  const id = first.selected;
  const second = await (await post({ id })).json();
  assert.equal(second.delta, 0);
  const other = await (
    await post({ ...credentials, address: "other@example.test" })
  ).json();
  assert.equal(other.accounts.length, 2);
  assert.equal(other.delta, 1);
  assert.equal(
    (await (await post({ id }, "disconnect")).json()).accounts.length,
    1,
  );
  assert.equal((await post({ id })).ok, false);
});

test("IMAP pages anchor on a validated UID and never use an unbounded range", async () => {
  const client = {
    mailboxOpen: async () => ({ readOnly: true, exists: 500, uidValidity: 7 }),
    fetchOne: async (id, q, options) => {
      assert.ok(options.uid);
      return { uid: Number(id), seq: 401 };
    },
    fetchAll: async (range, q) => {
      if (q.flags) {
        assert.equal(range, "301:400");
        return [{ uid: 504 }, { uid: 512 }];
      }
      assert.equal(range, "504,512");
      return [
        { uid: 504, envelope: { subject: "Earlier" } },
        { uid: 512, envelope: { subject: "Later" } },
      ];
    },
  };
  const data = await imapWindow(client, null, 100, {
    epoch: "7",
    before: "513",
  });
  assert.deepEqual(
    data.rows.map((r) => r.id),
    ["512", "504"],
  );
  assert.equal(data.hasMore, true);
  await assert.rejects(
    imapWindow(client, null, 100, { epoch: "8", before: "513" }),
    /changed/,
  );
  await assert.rejects(
    imapWindow(client, null, 100, { epoch: "7", before: "1:*" }),
    /changed/,
  );
});
