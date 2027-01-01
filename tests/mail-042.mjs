// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { mailArrivals } from "../server/mail/arrivals.mjs";
import { contactBook } from "../server/mail/contacts.mjs";
import { saveSignature } from "../server/mail/signature.mjs";
import { delivery } from "../server/mail/delivery.mjs";
import { envelope } from "../server/mail/outgoing.mjs";
import { blankContact, readContacts, writeContacts } from "../src/contacts.ts";

test("arrival history scopes accounts, ignores older mail and survives an emptied inbox", () => {
  const arrivals = mailArrivals();
  const a = { kind: "imap", address: "a@example.test" };
  const b = { kind: "imap", address: "b@example.test" };
  const snapshot = (epoch, ...ids) => ({
    epoch,
    rows: ids.map((id) => ({ id: String(id), unread: true })),
  });
  arrivals.capture("a", a, undefined, snapshot("101", 22, 21), false);
  arrivals.capture("b", b, undefined, snapshot("202", 42), false);
  arrivals.capture("a", a, undefined, snapshot("101", 24, 23, 20), true);
  arrivals.capture("a", a, undefined, snapshot("101"), true);
  arrivals.capture("a", a, undefined, snapshot("101", 24, 22), true);
  arrivals.capture("b", b, undefined, snapshot("203", 99), true);
  assert.deepEqual(
    arrivals
      .list(
        new Map([
          ["a", a],
          ["b", b],
        ]),
      )
      .map((item) => [item.id, item.message]),
    [
      ["a", "24"],
      ["a", "23"],
    ],
  );
  arrivals.capture("b", b, undefined, snapshot("203", 100), true);
  assert.deepEqual(
    arrivals.list(new Map([["b", b]])).map((item) => item.message),
    ["100"],
  );
  arrivals.forget("b");
  assert.deepEqual(arrivals.list(new Map([["b", b]])), []);
});

test("signature HTML is inert, inline logo is attached once and changed revisions invalidate review", () => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=";
  const signatureStyle = saveSignature({
    html: '<script>bad()</script><p onclick="bad()"><strong>Example</strong><img src="https://example.test/track"><a href="javascript:bad()">Info</a></p>',
    logo: png,
  });
  const sender = {
    address: "alex@example.test",
    signature: "ExampleInfo",
    signatureStyle,
  };
  const data = {
    to: "reader@example.test",
    subject: "Entrega",
    text: "Hola",
    includeSignature: true,
    expectedSignature: sender.signature,
    expectedSignatureRevision: signatureStyle.revision,
  };
  assert.throws(
    () =>
      delivery().prepare("a", sender, {
        ...data,
        expectedSignatureRevision: "stale",
      }),
    /invalid/,
  );
  const { draft, signaturePreview } = delivery().prepare("a", sender, data);
  assert.doesNotMatch(draft.html, /script|bad\(|track|onclick/);
  assert.match(draft.html, /cid:/);
  assert.equal(draft.attachments.length, 1);
  assert.equal(draft.text, "Hola\n\nExampleInfo");
  assert.equal(signaturePreview.style.logo, png);
  const mailed = envelope("a", sender, {
    ...data,
    composeId: "0".repeat(32),
    attachments: [{ name: "example.txt", data: "SG9sYQ==" }],
  });
  assert.equal(mailed.attachments.length, 2);
  // A picture in the text travels inside, next to the logo and the files.
  const lines = [
    [{ text: "Mira " }, { text: "", image: png, width: 180 }],
    [{ text: "", image: png, link: "https://example.test/", align: "center" }],
  ];
  const shown = envelope("a", sender, {
    ...data,
    text: "Mira \n",
    lines,
    composeId: "1".repeat(32),
    attachments: [{ name: "example.txt", data: "SG9sYQ==" }],
  });
  assert.equal(shown.attachments.length, 3);
  const { cid } = shown.attachments[0];
  assert.equal(shown.html.split("cid:" + cid).length, 3);
  assert.match(shown.html, /width="180"/);
  assert.match(shown.text, /^Mira \[image\]\n\[image\]/);
  // Alone it is a message. Something that is not a picture is refused.
  const only = (image, extra) => ({
    ...data,
    includeSignature: false,
    text: "",
    lines: [[{ text: "", image, ...extra }]],
  });
  assert.ok(delivery().prepare("a", sender, only(png)).draft.html);
  for (const bad of [
    only("SG9sYQ=="),
    only('iVBORw0KGgo" onerror="x'),
    only("iVBORw0KGgoAAAA"),
    only(png, { width: 5000 }),
    {
      ...only(png),
      lines: Array(13).fill([{ text: "", image: png }]),
      text: "\n".repeat(12),
    },
    { ...data, text: "  ", lines: undefined },
  ])
    assert.throws(() => delivery().prepare("a", sender, bad));
});

test("vCards round-trip, imports preserve existing contacts and a unique sending identity shares its address book", () => {
  const store = new Map(),
    temp = new Map();
  const db = {
    feature: (k, id) => store.get(k + id),
    writeFeature: (k, id, v) => store.set(k + id, v),
  };
  const address = "alex@example.test";
  const accounts = new Map([
    ["in", { kind: "imap", address, remember: true }],
    ["out", { kind: "smtp", address }],
    ["other", { kind: "imap", address: "sales@example.test" }],
  ]);
  const contact = {
    ...blankContact("guest@example.test"),
    name: "García, Lina",
    company: "Sur; Norte",
    group: "Ventas",
    favorite: true,
  };
  assert.deepEqual(readContacts(writeContacts([contact])), [
    { ...contact, favorite: false },
  ]);
  contactBook(db, accounts, temp, { id: "in", op: "save", contact });
  assert.deepEqual(
    contactBook(db, accounts, temp, {
      id: "out",
      op: "import",
      contacts: [{ ...contact, name: "Duplicado" }],
    }),
    [contact],
  );
  contactBook(db, accounts, temp, { id: "other", op: "save", contact });
  assert.deepEqual(
    contactBook(db, accounts, new Map(), { id: "other", op: "list" }),
    [],
  );
  assert.deepEqual(
    contactBook(db, accounts, temp, {
      id: "in",
      op: "remove",
      address: contact.address,
    }),
    [],
  );
});
