// SPDX-License-Identifier: Apache-2.0
// The sender's design survives. What loads, runs or asks does not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { mailCss, mailHtml } from "../server/mail/html.mjs";
import { media } from "../server/mail/media.mjs";
import { mailStore } from "../server/mail/store.mjs";
import { openLink } from "../server/mail/gateway.mjs";
import { signatureCss, signatureMarkup } from "../src/signature.ts";

const read = (name) =>
  readFileSync(new URL("mails/" + name + ".html", import.meta.url), "utf8");

test("the design stays and pictures become numbers", () => {
  const { html, blocked, pictures, [media]: urls } = mailHtml(read("tienda"));
  assert.equal(blocked, true);
  assert.equal(pictures, 1);
  // The dot that counts readers is not even offered.
  assert.deepEqual(urls, ["https://img.example.test/portada.png"]);
  assert.match(html, /colspan="2"/);
  assert.match(html, /linear-gradient/);
  assert.match(
    html,
    /class="btn" href="https:\/\/norte\.example\.test\/perfil\?id=1&amp;a=2"/,
  );
  assert.match(html, /data-m="0"/);
  assert.doesNotMatch(
    html,
    /@import|@font-face|fonts\.example|img\.example|OfficeDocument|prefers-color/,
  );
});
test("nothing of a hostile message can run, load or ask", () => {
  const { html } = mailHtml(read("ataque"));
  assert.match(html, /Aviso importante/);
  assert.doesNotMatch(
    html,
    /<(?:script|iframe|svg|math|form|input|button|object|embed|video|meta|link|base|noscript)/i,
  );
  assert.doesNotMatch(
    html,
    /\son\w+=|javascript:|data:text|srcset|target=|fixed/i,
  );
  // The only address left is the one of a link, which opens only if asked.
  assert.deepEqual(html.match(/https:\/\/evil[^"')]*/g), [
    "https://evil.example.test/top",
  ]);
  assert.doesNotMatch(
    mailCss("a{b:u\\72l(https://x.test/a)}", () => "none"),
    /x\.test/,
  );
  assert.doesNotMatch(mailCss("@\\69mport 'https://x.test/a';"), /x\.test/);
  assert.match(mailCss('a:before{content:"\\2014"}'), /\\2014/);
});
test("a message without design, or too large, is read as plain text", () => {
  assert.equal(mailHtml("<p> </p>").html, undefined);
  assert.equal(mailHtml("<p>" + "a".repeat(3_100_000)).html, undefined);
  assert.equal(mailHtml("<b>".repeat(60_100) + "x").html, undefined);
});
test("links open only web pages, and never this computer", () => {
  const seen = [];
  openLink("https://example.test/a?b=1", (u) => seen.push(u));
  assert.deepEqual(seen, ["https://example.test/a?b=1"]);
  for (const bad of [
    "file:///C:/Windows/System32/calc.exe",
    "javascript:alert(1)",
    "ms-settings:",
    "http://127.0.0.1:4198/",
    "http://localhost/",
    "http://[::1]/",
    "http://2130706433/",
    "https://user:pass@example.test/",
    "",
    undefined,
  ])
    assert.throws(
      () => openLink(bad, () => seen.push(bad)),
      undefined,
      String(bad),
    );
  assert.equal(seen.length, 1);
});
test("a signature keeps its look and loses what loads or covers", () => {
  const source =
    '<table cellpadding="0" style="font-size:13px"><tr><td style="border-left:2px solid #2563eb;padding-left:18px;position:fixed;background:url(https://x.test/a)"><span style="letter-spacing:3px;color:rgb(1, 2, 3)" onclick="bad()">Ana</span><img src="https://x.test/b"></td></tr></table>';
  const { html, text } = signatureMarkup(source);
  assert.equal(text, "Ana");
  assert.match(html, /cellpadding="0"/);
  assert.match(html, /border-left:2px solid #2563eb;padding-left:18px"/);
  assert.match(html, /letter-spacing:3px;color:rgb\(1, 2, 3\)/);
  assert.doesNotMatch(html, /x\.test|fixed|onclick|img/);
  // Saving it again changes nothing.
  assert.equal(signatureMarkup(html).html, html);
  assert.equal(
    signatureCss("width:expression(alert(1));color:red"),
    "color:red",
  );
});
test("texts saved without their design are replaced, not lost", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iclare-html-"));
  const path = join(dir, "copy.db"),
    secret = Buffer.alloc(32, 7);
  let store = mailStore(path, secret);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = store.saveBox("a", "INBOX", { epoch: "1" });
  for (const uid of [1, 2, 3])
    store.insert(id, { uid, flags: 0, want: 1, head: { subject: "x" } });
  store.setBody(id, 1, { runs: [], tree: [{}] }, "uno");
  store.setBody(id, 2, { runs: [] }, "dos");
  store.close();
  // As the version before left it: without the mark.
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE body DROP COLUMN shape");
  db.close();
  store = mailStore(path, secret);
  assert.deepEqual(store.pending(id, 10), [3]);
  assert.deepEqual(store.outdated(id, 10), [1]);
  assert.equal(store.words(id, 1), "uno");
  store.setBody(id, 1, { runs: [], html: "<p>x</p>" }, "uno");
  assert.deepEqual(store.outdated(id, 10), []);
});
