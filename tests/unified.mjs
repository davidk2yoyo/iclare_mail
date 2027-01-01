import test from "node:test";
import nodemailer from "nodemailer";
import PostalMime from "postal-mime";
import { publicServer } from "../server/mail/endpoint.mjs";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints, identity } from "../server/mail/cache.mjs";
import {
  imapContent,
  popContent,
  safeBody,
  webContent,
} from "../server/mail/content.mjs";
import { oauth } from "../server/mail/oauth.mjs";

const host = "mail.example.test",
  address = "user@example.test",
  password = "fictional-mail-password",
  origin = "http://127.0.0.1:4198";
const imap = { kind: "imap", host, address, password };
const smtp = { ...imap, kind: "smtp", enable: true };
const draft = {
  to: "one@example.test",
  cc: "two@example.test",
  bcc: "three@example.test",
  subject: "Fiction",
  text: "Test only",
};
function client(t, settings = {}, transport, vault) {
  const calls = [];
  const gateway = mailGateway(
    { ICLARE_MAIL_HOSTS: host, ...settings },
    undefined,
    async (a, prev, op) => {
      calls.push({ kind: a.kind, op });
      if (op?.draft)
        return transport
          ? transport(op)
          : { accepted: op.draft.to, rejected: [] };
      if (op?.before)
        return {
          epoch: "12",
          rows: [{ id: "9", subject: "Old" }],
          hasMore: false,
        };
      if (op) return { runs: [{ text: "Hello" }], files: [] };
      return {
        epoch: "12",
        hasMore: true,
        rows: [
          {
            id: a.address === address ? "20" : "10",
            subject: "Subject",
            from: "Fictitious",
          },
        ],
      };
    },
    vault,
  );
  let closed = false;
  const close = () => {
    if (!closed) gateway.close();
    closed = true;
  };
  t.after(close);
  async function run(route, data) {
    const text = JSON.stringify(data);
    const req = new Request(origin + "/api/mail/" + route, {
      method: text ? "POST" : "GET",
      body: text,
      headers: {
        "x-iclare": "1",
        "sec-fetch-site": "same-origin",
        origin,
        "x-iclare-approve": "once",
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(text || "")),
      },
    });
    return (await gateway.request(req)).json();
  }
  return { calls, run, close };
}
test("Combined inbox separates account windows, validates epoch and blocks implicit POP retrieval", async (t) => {
  const { calls, run } = client(t);
  const { selected: id } = await run("sync", imap);
  const { selected: other } = await run("sync", {
    ...imap,
    address: "else@example.test",
  });
  const { windows } = await run("inbox");
  assert.equal(windows[id].rows[0].id, "20");
  assert.equal(windows[other].rows[0].id, "10");
  const args = { id, epoch: "12", message: "20" };
  assert.equal((await run("open", { ...args, id: other })).error, "changed");
  assert.equal(
    (await run("file", { ...args, epoch: "11", part: "1" })).error,
    "changed",
  );
  assert.equal(calls.length, 2);
  assert.equal((await run("open", args)).runs[0].text, "Hello");
  const pop = await run("sync", { ...imap, kind: "pop" });
  assert.equal(
    (await run("open", { ...args, id: pop.selected })).error,
    "changed",
  );
  assert.ok(
    (await run("open", { ...args, id: pop.selected, retrieve: true })).runs,
  );
});
test("Verification is distinct from SMTP opt-in. Ticket binds an exact session and immutable envelope, once", async (t) => {
  const { run, calls } = client(t);
  assert.equal(
    (await run("sync", { ...smtp, enable: false })).accounts.length,
    0,
  );
  const { selected: id } = await run("sync", smtp);
  const { selected: other } = await run("sync", {
    ...smtp,
    address: "other@example.test",
  });
  for (const change of [
    { cc: draft.bcc },
    { subject: "Hello\r\nBcc: more@example.test" },
    { to: "a@example.test\n" },
    { bcc: "*" },
  ]) {
    assert.equal(
      (await run("prepare", { id, ...draft, ...change })).error,
      "invalid",
    );
  }
  const firstWindow = await run("prepare", {
    id,
    ...draft,
    composeId: "a".repeat(32),
  });
  const secondWindow = await run("prepare", {
    id,
    ...draft,
    composeId: "b".repeat(32),
  });
  assert.notEqual(firstWindow.ticket, secondWindow.ticket);
  const preview = await run("prepare", { id, ...draft });
  assert.equal(preview.from, address);
  assert.deepEqual(preview.draft.bcc, [draft.bcc]);
  const { ticket } = preview;
  assert.equal((await run("deliver", { id: other, ticket })).error, "expired");
  assert.equal(
    (await run("deliver", { id, ticket, to: "changed@example.test" })).error,
    "expired",
  );
  assert.equal(calls.length, 3);
  assert.deepEqual((await run("deliver", { id, ticket })).accepted, [draft.to]);
  assert.equal((await run("deliver", { id, ticket })).error, "expired");
  assert.deepEqual(calls[3].op.draft, preview.draft);
  assert.equal(calls.length, 4);
  for (const window of [secondWindow, firstWindow]) {
    assert.deepEqual(
      (await run("deliver", { id, ticket: window.ticket })).accepted,
      [draft.to],
    );
  }
  const old = await run("prepare", { id, ...draft });
  await run("sync", smtp);
  assert.equal(
    (await run("deliver", { id, ticket: old.ticket })).error,
    "expired",
  );
});
test("No retry after uncertain delivery, expiry or replacement of review", async (t) => {
  const { run, calls } = client(t, {}, () => {
    throw Error("connection");
  });
  const { selected: id } = await run("sync", smtp);
  const p = () => run("prepare", { id, ...draft });
  const attempt = async ({ ticket }) =>
    (await run("deliver", { id, ticket })).error;
  const old = await p(),
    live = await p();
  assert.equal(await attempt(old), "expired");
  assert.equal(await attempt(live), "uncertain");
  assert.equal(await attempt(live), "expired");
  const expired = await p();
  t.mock.method(Date, "now", () => expired.until + 1);
  assert.equal(await attempt(expired), "expired");
  assert.equal(calls.length, 2);
});
test("Only explicit encrypted sessions recover after restart. Disconnect forgets both records", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "v8-test-"));
  const path = join(dir, "mail.sqlite"),
    config = {
      ICLARE_CACHE_PATH: path,
      ICLARE_CACHE_KEY: randomBytes(32).toString("base64"),
    };
  try {
    assert.equal(
      (await client(t).run("sync", { ...imap, remember: true })).error,
      "config",
    );
    const first = client(t, config);
    const { selected: id } = await first.run("sync", {
      ...imap,
      remember: true,
    });
    await first.run("sync", smtp);
    first.close();
    assert.ok(!readFileSync(path).includes(password));
    const next = client(t, config);
    const restored = await next.run("inbox");
    assert.equal(restored.accounts.length, 1);
    assert.equal(restored.windows[id].epoch, "12");
    assert.ok(!JSON.stringify(restored).includes(password));
    await next.run("disconnect", { id });
    next.close();
    const last = client(t, config);
    assert.equal((await last.run("status")).accounts.length, 0);
    last.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("Inert message renderer preserves emphasis and ignores trackers and executable content", () => {
  const runs = safeBody(
    '<style>bad</style><p onclick="bad">Hello <b>A &amp; B</b><img src="https://bad.test"></p><svg>bad</svg><script>bad</script><form>bad</form>',
    true,
  );
  assert.equal(runs.map((r) => r.text).join(""), "Hello A & B\n");
  assert.ok(runs.find((r) => r.bold && r.text === "A & B"));
  assert.equal(safeBody("a".repeat(1048577))[0].text.length, 1048577);
  assert.throws(() => safeBody("a".repeat(8388609)));
});
test("IMAP opens read-only, fetches an individual MIME part, rejects a stale mailbox", async () => {
  const fetches = [];
  const conn = {
    mailboxOpen: async () => ({ readOnly: true, uidValidity: 7 }),
    fetchOne: async () => ({
      uid: 3,
      envelope: { from: [{ address }] },
      bodyStructure: {
        childNodes: [
          { type: "text/html", part: "1" },
          {
            type: "image/png",
            part: "2",
            disposition: "attachment",
            dispositionParameters: { filename: "../file.png" },
          },
        ],
      },
    }),
    download: async (id, part, options) => {
      assert.ok(options.uid);
      fetches.push(part);
      return {
        content: Readable.from([
          Buffer.from(part === "1" ? "<b>Hi</b>" : "blob"),
        ]),
      };
    },
  };
  const op = { message: "3", epoch: "7" };
  assert.equal((await imapContent(conn, op)).runs[0].text, "Hi");
  assert.deepEqual(fetches, ["1"]);
  await assert.rejects(imapContent(conn, { ...op, epoch: "8" }));
  await assert.rejects(imapContent(conn, { ...op, part: "3" }));
  const result = await imapContent(conn, { ...op, part: "2" });
  assert.ok(!result.name.includes("/"));
  assert.equal(Buffer.from(result.data, "base64").toString(), "blob");
  assert.deepEqual(fetches, ["1", "2"]);
});
test("Forward from POP3 reuses a single approved retrieval without copying Bcc", async () => {
  const raw = await nodemailer
    .createTransport({ streamTransport: true, buffer: true })
    .sendMail({
      from: address,
      ...draft,
      attachments: [{ filename: "test.pdf", content: "PDF" }],
    });
  let gets = 0;
  const pop = {
    STAT: async () => "1 500",
    UIDL: async () => ["1", "one"],
    LIST: async () => ["1", raw.message.length],
    RETR: async () => {
      gets++;
      return Readable.from([raw.message]);
    },
  };
  assert.deepEqual(await popContent(pop, { message: "one", kind: "forward" }), {
    attachments: [{ name: "test.pdf", data: "UERG" }],
  });
  assert.equal(gets, 1);
});

test("Forward refuses oversized or incomplete attachment sets", async () => {
  const op = { message: "1", epoch: "3", kind: "forward" };
  const parts = Array.from({ length: 16 }, (_, i) => ({
    type: "application/pdf",
    part: String(i + 1),
  }));
  let reads = 0;
  const client = {
    mailboxOpen: async () => ({ readOnly: true, uidValidity: 3 }),
    fetchOne: async () => ({ uid: 1, bodyStructure: { childNodes: parts } }),
    download: async () => {
      reads++;
      return { content: Readable.from([Buffer.alloc(7 * 1024 * 1024)]) };
    },
  };
  await assert.rejects(imapContent(client, op), /size/);
  assert.equal(reads, 0);
  parts.length = 2;
  await assert.rejects(imapContent(client, op), /size/);
  client.download = async () => {
    throw Error("offline");
  };
  await assert.rejects(imapContent(client, op), /offline/);
});
test("POP verifies UIDL and LIST size before RETR and parses MIME", async () => {
  let gets = 0;
  const pop = {
    STAT: async () => "1 130",
    UIDL: async () => ["1", "one"],
    LIST: async () => ["1", "130"],
    RETR: async () => {
      gets++;
      return Readable.from([
        Buffer.from(
          "From: Test <" + address + ">\r\nContent-Type: text/plain\r\n\r\nHi",
        ),
      ]);
    },
  };
  const m = await popContent(pop, { message: "one" });
  assert.equal(m.reply, address);
  assert.equal(m.runs[0].text.trim(), "Hi");
  pop.LIST = async () => ["1", "9000000"];
  await assert.rejects(popContent(pop, { message: "one" }));
  assert.equal(gets, 1);
});
for (const kind of ["gmail", "microsoft"])
  test(
    kind +
      " requires explicit body scope and retrieves external bytes only on request",
    async () => {
      const google = kind === "gmail";
      const auth = oauth({
        ICLARE_GOOGLE_ID: "test",
        ICLARE_GOOGLE_SECRET: "test",
        ICLARE_MICROSOFT_ID: "test",
      });
      assert.match(
        new URL(auth.start(kind, true)).searchParams.get("scope"),
        google ? /gmail.readonly/ : /Mail.Read$/,
      );
      let downloads = 0;
      const mock = async (url) => {
        if (url.includes("/attachments/")) {
          downloads++;
          return google
            ? Response.json({ data: "dGVzdA" })
            : new Response("test");
        }
        if (url.includes("/attachments?"))
          return Response.json({
            value: [
              {
                "@odata.type": "#microsoft.graph.fileAttachment",
                name: "Doc",
                id: "file",
                size: 4,
              },
            ],
          });
        if (google)
          return Response.json({
            id: "a",
            payload: {
              headers: [
                {
                  name: "From",
                  value: '"else@example.test" <' + address + ">",
                },
              ],
              parts: [
                { mimeType: "text/plain", body: { data: "SGk" } },
                { filename: "Doc", body: { attachmentId: "file", size: 4 } },
              ],
            },
          });
        return Response.json({
          id: "a",
          hasAttachments: true,
          from: { emailAddress: { address } },
          body: { content: "Hi", contentType: "Text" },
        });
      };
      const op = { message: "a" },
        account = { kind, token: "test", full: true };
      await assert.rejects(webContent({ ...account, full: false }, op, mock));
      const m = await webContent(account, op, mock);
      assert.equal(m.reply, address);
      assert.equal(m.runs[0].text, "Hi");
      assert.equal(downloads, 0);
      const f = await webContent(account, { ...op, part: m.files[0].id }, mock);
      assert.equal(Buffer.from(f.data, "base64").toString(), "test");
      assert.equal(downloads, 1);
      assert.deepEqual(
        await webContent(account, { ...op, kind: "forward" }, mock),
        { attachments: [{ name: "Doc", data: "dGVzdA==" }] },
      );
      assert.equal(downloads, 2);
    },
  );

test("Agent route uses cached headers only, enforces account-bound single-use approvals and disconnect cleanup", async (t) => {
  const { calls, run } = client(t);
  const account = async (args) => (await run("sync", args)).selected;
  const id = await account(imap),
    other = await account({ ...imap, address: "b@example.test" }),
    sender = await account(smtp);
  const act = (id, op, data = {}) =>
    run("agent", { id, action: { op, ...data } });
  assert.equal(
    (await act(sender, "grant", { level: "read" })).error,
    "expired",
  );
  await act(id, "grant", { level: "copilot" });
  await act(other, "grant", { level: "copilot" });
  const plan = (await act(id, "plan", { command: "Dar seguimiento a todos" }))
    .plan;
  assert.equal(plan.items[0].id, "20");
  const confirm = { ticket: plan.ticket, ids: ["20"] };
  assert.equal((await act(other, "approve", confirm)).error, "stale");
  assert.equal((await act(id, "approve", confirm)).tasks.length, 1);
  assert.equal((await act(id, "approve", confirm)).error, "stale");
  assert.equal((await act(other, "state")).tasks.length, 0);
  assert.equal(calls.length, 3);
  await run("disconnect", { id });
  assert.equal((await act(id, "state")).error, "expired");
  await account(imap);
  const state = await act(id, "state");
  assert.equal(state.tasks.length, 0);
  assert.equal(state.level, undefined);
});
test("Agent data survives encrypted local restart without reviving permissions, pending tickets or rules", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-test-"));
  const config = {
    ICLARE_CACHE_PATH: join(dir, "demo.sqlite"),
    ICLARE_CACHE_KEY: randomBytes(32).toString("base64"),
  };
  try {
    const first = client(t, config);
    const id = (await first.run("sync", { ...imap, remember: true })).selected;
    const act = (action) => first.run("agent", { id, action });
    await act({ op: "grant", level: "copilot" });
    const { plan } = await act({ op: "plan", command: "Follow up on all" });
    const { tasks } = await act({
      op: "approve",
      ticket: plan.ticket,
      ids: ["20"],
    });
    const w = await act({ op: "plan", command: "Watch subject PrivateTerm" });
    await act({ op: "approve", ticket: w.plan.ticket, ids: [] });
    first.close();
    const raw = readFileSync(config.ICLARE_CACHE_PATH);
    for (const value of [
      "PrivateTerm",
      "Fictitious",
      tasks[0].event,
      plan.ticket,
    ])
      assert.ok(!raw.includes(value));
    const restarted = client(t, config);
    const state = await restarted.run("agent", { id, action: { op: "state" } });
    assert.deepEqual(state.tasks, tasks);
    assert.equal(state.level, undefined);
    assert.equal(state.rule, undefined);
    assert.equal(state.plan, undefined);
    restarted.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Manual servers require desktop consent, secure ports and no administrator restrictions", async (t) => {
  const manual = { ICLARE_DESKTOP: "1", ICLARE_MAIL_HOSTS: "" };
  const data = {
    ...imap,
    login: "pilot",
    port: 993,
    approvedHost: host + ":993",
  };
  const { run, calls } = client(t, manual);
  for (const bad of [
    { approvedHost: "" },
    { host: "bad-.example.test" },
    { login: "abc\r\nQUIT" },
    { host: "127.0.0.1" },
    { host: "https://bad.test" },
    { host: "localhost" },
    { host: "a.local" },
    { host: "foo..test" },
    { host: "x.test/path" },
    { port: 143 },
    { port: 70000 },
    { port: "993" },
    { port: 993.1 },
  ]) {
    const input = { ...data, ...bad };
    if (!Object.hasOwn(bad, "approvedHost"))
      input.approvedHost = input.host + ":" + input.port;
    assert.equal((await run("sync", input)).error, "endpoint");
  }
  assert.equal(calls.length, 0);
  const first = await run("sync", data);
  assert.equal(first.accounts[0].port, 993);
  assert.ok(!JSON.stringify(first).includes(password));
  const second = await run("sync", {
    ...data,
    port: 1993,
    approvedHost: host + ":1993",
  });
  assert.notEqual(first.selected, second.selected);
  const verified = await run("sync", {
    ...data,
    kind: "smtp",
    port: 587,
    approvedHost: host + ":587",
  });
  assert.equal(verified.accounts.length, 2);
  assert.equal(calls.length, 3);
  for (const cfg of [
    { ICLARE_MAIL_HOSTS: "" },
    { ICLARE_DESKTOP: "1", ICLARE_MAIL_HOSTS: "approved.example.test" },
  ]) {
    const other = client(t, cfg);
    assert.equal((await other.run("sync", data)).error, "invalid");
    assert.equal(other.calls.length, 0);
  }
});
test("Windows sessions restore both protocols only after opt-in, without retaining headers", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "desktop-session-"));
  const path = join(dir, "session.sqlite");
  const key = randomBytes(32).toString("base64");
  const config = { ICLARE_DESKTOP: "1", ICLARE_MAIL_HOSTS: "" };
  const start = () => client(t, config, undefined, checkpoints(path, key));
  const inbox = { ...imap, approvedHost: host + ":993", remember: true };
  const outgoing = { ...smtp, approvedHost: host + ":465", remember: true };
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal((await client(t, config).run("sync", inbox)).error, "config");
  const first = start();
  assert.equal((await first.run("status")).rememberManual, true);
  const { selected: receive } = await first.run("sync", inbox);
  const { selected: send } = await first.run("sync", outgoing);
  await first.run("sync", { ...inbox, login: "temporary", remember: false });
  first.close();
  const raw = readFileSync(path);
  for (const value of [password, address, host, "Fictitious"])
    assert.ok(!raw.includes(value));
  const future = Date.now() + 400 * 86400000;
  t.mock.method(Date, "now", () => future);
  const second = start();
  const restored = await second.run("inbox");
  assert.deepEqual(restored.windows, {});
  assert.deepEqual(
    new Set(restored.accounts.map((a) => a.id)),
    new Set([receive, send]),
  );
  assert.equal(second.calls.length, 0);
  assert.ok(restored.accounts.every((a) => a.remember && !a.until));
  const review = await second.run("prepare", { id: send, ...draft });
  assert.equal(review.until, future + 120000);
  await second.run("sync", { id: receive });
  const grant = await second.run("agent", {
    id: receive,
    action: { op: "grant", level: "read" },
  });
  assert.equal(grant.until, future + 900000);
  assert.ok(!JSON.stringify(restored).includes(password));
  await second.run("disconnect", { id: send });
  second.close();
  const third = start();
  assert.deepEqual(
    (await third.run("status")).accounts.map((a) => a.kind),
    ["imap"],
  );
  third.close();
});
test("Temporary credentials last until exit. A legacy session can be kept without entering its password again", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "keep-mail-"));
  const path = join(dir, "session.sqlite");
  const key = randomBytes(32).toString("base64");
  const config = { ICLARE_DESKTOP: "1", ICLARE_MAIL_HOSTS: "" };
  const start = () => client(t, config, undefined, checkpoints(path, key));
  const now = Date.now();
  const legacy = {
    ...imap,
    manual: true,
    port: 993,
    login: address,
    remember: true,
    until: now + 86400000,
  };
  const old = checkpoints(path, key);
  const id = identity(legacy);
  old.remember(id, legacy);
  old.close();
  try {
    const first = start();
    assert.equal((await first.run("status")).accounts[0].until, legacy.until);
    assert.equal((await first.run("keep", { id })).error, "config");
    const saved = await first.run("keep", { id, keep: true });
    assert.equal(saved.accounts[0].until, undefined);
    assert.equal(first.calls.length, 0);
    const temp = await first.run("sync", {
      ...smtp,
      approvedHost: host + ":465",
    });
    t.mock.method(Date, "now", () => now + 30 * 86400000);
    assert.equal((await first.run("status")).accounts.length, 2);
    assert.equal(
      (await first.run("prepare", { id: temp.selected, ...draft })).from,
      address,
    );
    first.close();
    const reopened = start();
    assert.deepEqual(
      (await reopened.run("status")).accounts.map((a) => a.id),
      [id],
    );
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("A public name cannot resolve to a local or mixed destination", async () => {
  const resolve =
    (...addresses) =>
    async () =>
      addresses.map((address) => ({ address, family: 4 }));
  for (const ip of [
    "127.0.0.1",
    "10.0.0.2",
    "169.254.169.254",
    "172.31.0.1",
    "192.168.0.1",
    "100.64.1.2",
    "0.0.0.0",
    "224.0.0.1",
  ]) {
    await assert.rejects(
      publicServer(host, resolve("93.184.216.34", ip)),
      /endpoint/,
    );
  }
  assert.equal(
    await publicServer(host, resolve("93.184.216.34")),
    "93.184.216.34",
  );
});

test("Signature belongs to the sender and HTML and text are bound to one review", async (t) => {
  const { run, calls } = client(t);
  const { selected: id } = await run("sync", smtp);
  const { selected: other } = await run("sync", {
    ...smtp,
    address: "other@example.test",
  });
  const signature = "Alex & Pat\nDesign <Studio>";
  await run("signature", { id, signature });
  const formatted = {
    ...draft,
    id,
    lines: [
      [
        {
          text: draft.text,
          bold: true,
          font: "Georgia",
          color: "#185adb",
          size: "18",
        },
      ],
    ],
    includeSignature: true,
    expectedSignature: signature,
  };
  for (const change of [
    { id: other },
    { html: "<b>bad</b>" },
    { lines: [[{ text: "different" }]] },
    { lines: [[{ text: draft.text, font: "url(x)" }]] },
    { lines: [[{ text: draft.text, onclick: "bad" }]] },
  ])
    assert.equal(
      (await run("prepare", { ...formatted, ...change })).error,
      "invalid",
    );
  const old = await run("prepare", formatted);
  await run("signature", { id, signature: "New" });
  assert.equal(
    (await run("deliver", { id, ticket: old.ticket })).error,
    "expired",
  );
  await run("signature", { id, signature });
  const preview = await run("prepare", formatted);
  assert.equal(preview.draft.text, draft.text + "\n\n" + signature);
  assert.match(preview.draft.html, /Alex &amp; Pat/);
  assert.match(preview.draft.html, /&lt;Studio&gt;/);
  assert.match(preview.draft.html, /<strong>Test only<\/strong>/);
  assert.equal(calls.length, 2);
  await run("deliver", { id, ticket: preview.ticket });
  assert.deepEqual(calls.at(-1).op.draft, preview.draft);
  assert.equal(
    (await run("deliver", { id, ticket: preview.ticket })).error,
    "expired",
  );
});

test("Nodemailer produces matching alternatives, Unicode, threading and no visible Bcc", async (t) => {
  const { run } = client(t);
  const { selected: id } = await run("sync", smtp);
  const text = "Confirmación <diseño>";
  const preview = await run("prepare", {
    ...draft,
    id,
    text,
    lines: [[{ text, italic: true, underline: true, font: "Verdana" }]],
    inReplyTo: "<original@example.test>",
  });
  const transport = nodemailer.createTransport({
    // Capture the MIME message before network I/O. StreamTransport explicitly retains Bcc.
    name: "capture",
    version: "1.0",
    send(mail, done) {
      const envelope = mail.message.getEnvelope();
      mail.message.build((error, message) =>
        done(error, { envelope, message }),
      );
    },
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const message = await transport.sendMail({
    ...preview.draft,
    from: preview.from,
  });
  const decoded = await PostalMime.parse(message.message);
  assert.equal(decoded.text.trim(), text);
  assert.match(decoded.html, /<u><em>Confirmación &lt;diseño&gt;<\/em><\/u>/);
  assert.equal(decoded.inReplyTo, "<original@example.test>");
  assert.ok(!decoded.bcc);
  assert.ok(message.envelope.to.includes(draft.bcc));
  assert.equal(
    (
      await run("prepare", {
        ...draft,
        id,
        inReplyTo: "<a@test>\r\nBcc: blind@example.test",
      })
    ).error,
    "invalid",
  );
  assert.doesNotMatch(
    safeBody('<p style="display:none">hidden</p><p>Visible</p>', true)
      .map((x) => x.text)
      .join(""),
    /hidden/,
  );
});

test("Older IMAP headers are account-scoped and never overwrite the recent window", async (t) => {
  const { run } = client(t);
  const { selected: id } = await run("sync", imap);
  const cursor = { id, epoch: "12", before: "20" };
  const open = { id, epoch: "12", message: "9" };
  assert.equal((await run("open", open)).error, "changed");
  assert.equal(
    (await run("older", { ...cursor, before: "12" })).error,
    "changed",
  );
  assert.equal((await run("older", cursor)).rows[0].id, "9");
  assert.equal((await run("open", open)).runs[0].text, "Hello");
  assert.equal((await run("inbox")).windows[id].rows[0].id, "20");
  await run("disconnect", { id });
  await run("sync", imap);
  assert.equal((await run("open", open)).error, "changed");
});
test("Unreadable and empty HTML fall back to plain IMAP text without fetching attachments", async () => {
  for (const missing of [false, true]) {
    const reads = [];
    const client = {
      mailboxOpen: async () => ({ readOnly: true, uidValidity: 1 }),
      fetchOne: async () => ({
        uid: 5,
        bodyStructure: {
          childNodes: [
            { part: "1", type: "TEXT/PLAIN" },
            { part: "2", type: "text/html" },
            { part: "3", type: "application/pdf", disposition: "attachment" },
          ],
        },
      }),
      download: async (_, id) => {
        reads.push(id);
        if (id === "2" && missing) throw Error("size");
        return {
          content: Readable.from([
            Buffer.from(id === "1" ? "Body" : "<span></span>"),
          ]),
        };
      },
    };
    const body = await imapContent(client, { epoch: "1", message: "5" });
    assert.equal(body.runs[0].text, "Body");
    assert.deepEqual(reads, ["2", "1"]);
  }
});
