// Interoperability smoke tests only. No user input, external sockets or live mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { ImapFlow } from "imapflow";
import Pop3Command from "node-pop3";
import nodemailer from "nodemailer";
const host = "127.0.0.1";
async function fixture(t, greeting, reply) {
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy());
    socket.write(greeting + "\r\n");
    createInterface({ input: socket, crlfDelay: Infinity }).on(
      "line",
      (line) => {
        const answer = reply(line);
        if (answer !== undefined) socket.write(answer + "\r\n");
      },
    );
  });
  server.listen(0, host);
  await once(server, "listening");
  t.after(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });
  return { host, port: server.address().port };
}
test(
  "IMAP loopback · read-only INBOX, UIDVALIDITY and incremental flags",
  { timeout: 10000 },
  async (t) => {
    const commands = [];
    const address = await fixture(
      t,
      "* PREAUTH [CAPABILITY IMAP4rev1] demo",
      (line) => {
        const [tag, command] = line.split(" ");
        commands.push(line);
        const records = {
          CAPABILITY: "* CAPABILITY IMAP4rev1",
          LIST: '* LIST (\\HasNoChildren) "/" "INBOX"',
          LSUB: '* LSUB (\\HasNoChildren) "/" "INBOX"',
          EXAMINE:
            "* 2 EXISTS\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY 451] valid\r\n* OK [UIDNEXT 44] next",
          UID: "* 2 FETCH (UID 43 FLAGS (\\Seen))",
          LOGOUT: "* BYE done",
        };
        if (!Object.hasOwn(records, command)) return tag + " BAD unsupported";
        return (
          records[command] +
          "\r\n" +
          tag +
          " OK " +
          (command === "EXAMINE" ? "[READ-ONLY] " : "") +
          command +
          " done"
        );
      },
    );
    const client = new ImapFlow({
      ...address,
      secure: false,
      doSTARTTLS: false,
      disableAutoIdle: true,
      logger: false,
      connectionTimeout: 3000,
      socketTimeout: 5000,
    });
    t.after(() => client.close());
    await client.connect();
    const mailbox = await client.mailboxOpen("INBOX", { readOnly: true });
    assert.equal(mailbox.uidValidity, 451n);
    assert.equal(mailbox.readOnly, true);
    const rows = await client.fetchAll(
      "43:43",
      { uid: true, flags: true },
      { uid: true },
    );
    assert.deepEqual(
      rows.map((m) => [m.uid, ...m.flags]),
      [[43, "\\Seen"]],
    );
    await client.logout();
    assert.ok(commands.some((x) => x.includes("UID FETCH 43:43")));
    assert.ok(!commands.some((x) => /BODY|STORE|EXPUNGE/.test(x)));
  },
);
test(
  "POP3 loopback · UIDL deduplication and header-only TOP, no deletion",
  { timeout: 10000 },
  async (t) => {
    const commands = [];
    const address = await fixture(t, "+OK demo", (line) => {
      const op = line.split(" ")[0];
      commands.push(op);
      return (
        {
          USER: "+OK",
          PASS: "+OK",
          UIDL: "+OK\r\n1 previous\r\n2 new\r\n.",
          TOP: "+OK\r\nSubject: Demo\r\n\r\n.",
          QUIT: "+OK goodbye",
        }[op] ?? "-ERR"
      );
    });
    const client = new Pop3Command({
      ...address,
      user: "demo@example.test",
      password: "fictional-only",
      tls: false,
      timeout: 3000,
    });
    const seen = new Set(["previous"]);
    const messages = await client.UIDL();
    for (const [number, id] of messages) {
      if (seen.has(id)) continue;
      assert.equal(number, "2");
      assert.match(await client.TOP(Number(number), 0), /Subject: Demo/);
      seen.add(id);
    }
    await client.QUIT();
    assert.deepEqual(commands, ["USER", "PASS", "UIDL", "TOP", "QUIT"]);
  },
);
test(
  "SMTP loopback · envelope, body and blind-copy privacy",
  { timeout: 10000 },
  async (t) => {
    let reading = false;
    const data = [];
    const address = await fixture(t, "220 demo.test ESMTP", (line) => {
      if (reading) {
        if (line === ".") {
          reading = false;
          return "250 queued locally";
        }
        data.push(line);
        return;
      }
      if (line === "DATA") {
        reading = true;
        return "354 end with dot";
      }
      if (line === "QUIT") return "221 bye";
      if (/^(EHLO|HELO|MAIL FROM|RCPT TO)/.test(line)) return "250 OK";
      return "500 unsupported";
    });
    const transport = nodemailer.createTransport({
      ...address,
      secure: false,
      ignoreTLS: true,
      name: "fixture.test",
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 3000,
      socketTimeout: 5000,
    });
    t.after(() => transport.close());
    const result = await transport.sendMail({
      from: "sender@example.test",
      to: "reader@example.test",
      bcc: "hidden@example.test",
      subject: "Demo",
      text: "Local test message",
    });
    assert.deepEqual(result.accepted, [
      "reader@example.test",
      "hidden@example.test",
    ]);
    assert.match(data.join("\n"), /Local test message/);
    assert.doesNotMatch(data.join("\n"), /hidden@example.test|^Bcc:/im);
  },
);

import { changeImap } from "../server/mail/readers.mjs";
test(
  "IMAP loopback · only one approved UID is flagged and verified, never copy/delete",
  { timeout: 10000 },
  async (t) => {
    const commands = [];
    let flagged = false;
    const address = await fixture(
      t,
      "* PREAUTH [CAPABILITY IMAP4rev1] demo",
      (line) => {
        const [tag, command] = line.split(" ");
        commands.push(line);
        if (line.includes("UID STORE 43 ")) flagged = true;
        const records = {
          CAPABILITY: "* CAPABILITY IMAP4rev1",
          LIST: '* LIST (\\HasNoChildren) "/" "INBOX"',
          LSUB: '* LSUB (\\HasNoChildren) "/" "INBOX"',
          SELECT:
            "* 2 EXISTS\r\n* FLAGS (\\Seen \\Flagged)\r\n* OK [UIDVALIDITY 451] valid\r\n* OK [UIDNEXT 44] next",
          UID:
            "* 2 FETCH (UID 43 FLAGS (" + (flagged ? "\\Flagged" : "") + "))",
          LOGOUT: "* BYE done",
        };
        if (!Object.hasOwn(records, command)) return tag + " BAD unsupported";
        return (
          records[command] +
          "\r\n" +
          tag +
          " OK " +
          (command === "SELECT" ? "[READ-WRITE] " : "") +
          command +
          " done"
        );
      },
    );
    const client = new ImapFlow({
      ...address,
      secure: false,
      doSTARTTLS: false,
      disableAutoIdle: true,
      logger: false,
      connectionTimeout: 3000,
      socketTimeout: 5000,
    });
    t.after(() => client.close());
    await client.connect();
    const op = { message: "43", epoch: "451", change: "star" };
    await assert.rejects(
      changeImap(client, { ...op, message: "1:*" }),
      /invalid/,
    );
    await assert.rejects(
      changeImap(client, { ...op, epoch: "452" }),
      /changed/,
    );
    await changeImap(client, op);
    await changeImap(client, op);
    await assert.rejects(
      changeImap(client, { ...op, change: "move", target: "Finance" }),
      /scope/,
    );
    await client.logout();
    const stores = commands.filter((x) => x.includes("UID STORE"));
    assert.equal(stores.length, 1);
    assert.match(stores[0], /UID STORE 43 \+FLAGS.*\\Flagged/);
    assert.ok(!commands.some((x) => /BODY|COPY|EXPUNGE|DELETE/.test(x)));
  },
);

test("IMAP move uses the exact folder and UID and rejects trash and missing folders", async () => {
  const calls = [];
  const client = {
    capabilities: new Set(["MOVE"]),
    mailboxOpen: async () => ({ uidValidity: 451n, readOnly: false }),
    fetchOne: async () => ({ uid: 43 }),
    list: async () => [
      { path: "Finance" },
      { path: "Papelera", specialUse: "\\Trash" },
    ],
    messageMove: async (...args) => calls.push(args),
  };
  const op = { message: "43", epoch: "451", change: "move" };
  for (const target of ["Papelera", "Missing"]) {
    await assert.rejects(changeImap(client, { ...op, target }), /scope/);
  }
  await changeImap(client, { ...op, target: "Finance" });
  assert.deepEqual(calls, [["43", "Finance", { uid: true }]]);
});
