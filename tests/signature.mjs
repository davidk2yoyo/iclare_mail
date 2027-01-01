// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { addSignature, saveSignature } from "../server/mail/signature.mjs";
import {
  codeBetween,
  looksLikeCode,
  plainSignatureHTML,
  signatureMarkup,
  webPicture,
} from "../src/signature.ts";

import { tidy } from "../src/signature-pictures.ts";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lF8AAAAASUVORK5CYII=";
const jpeg = Buffer.concat([
  Buffer.from("ffd8ffe000104a464946", "hex"),
  Buffer.alloc(60, 7),
]).toString("base64");
const send = (style) => addSignature({ html: "<div>Hola</div>" }, style);

test("The photo travels beside the text and the pictures of the HTML inside it", () => {
  const style = saveSignature({
    html: '<p>Ana <img src="picture:0" width="40" alt="Mapa" onerror="bad()"></p><img src="picture:1"><img src="https://x.test/t"><img src="data:image/png;base64,AAAA">',
    logo: jpeg,
    place: "left",
    width: 96,
    pictures: [png],
  });
  const { html, attachments } = send(style);
  assert.equal(attachments.length, 2);
  assert.deepEqual(attachments.map((a) => [a.filename, a.contentType]).sort(), [
    ["imagen-0.png", "image/png"],
    ["logo.jpg", "image/jpeg"],
  ]);
  for (const { cid } of attachments)
    assert.equal(html.split("cid:" + cid).length, 2);
  assert.match(
    html,
    /<table role="presentation"[^>]*><tr><td[^>]*><img [^>]*width="96"/,
  );
  assert.match(html, /alt="Mapa" width="40"/);
  assert.doesNotMatch(html, /x\.test|picture:|data:|onerror/);
});
test("On the right the text comes first, and older signatures look the same", () => {
  const right = send(
    saveSignature({ html: "Ana", logo: png, place: "right", width: 64 }),
  ).html;
  assert.ok(right.indexOf("Ana") < right.indexOf("<img"));
  const old = send({ html: "Ana", logo: png, revision: "1" }).html;
  assert.match(
    old,
    /<div[^>]*><img src="cid:[^"]+" alt="" style="max-width:180px;max-height:90px"><\/div><div>Ana<\/div>/,
  );
});
test("Only real, small pictures are saved", () => {
  const svg = Buffer.from("<svg onload=bad()>".padEnd(60)).toString("base64");
  for (const bad of [
    { logo: svg },
    { logo: png.slice(0, 20) },
    { pictures: [svg] },
    { pictures: "x" },
    { pictures: Array(9).fill(png) },
    { logo: "/9j/" + "A".repeat(96001) },
    { pictures: ["/9j/" + "A".repeat(90000), "/9j/" + "A".repeat(90000)] },
    { logo: png, place: "fixed" },
    { logo: png, width: 5000 },
    { logo: png, width: "96" },
    { html: "a".repeat(30001) },
  ])
    assert.throws(
      () => saveSignature({ html: "Ana", ...bad }),
      /invalid/,
      JSON.stringify(bad).slice(0, 60),
    );
  assert.equal(saveSignature({ html: " " }), undefined);
  assert.ok(saveSignature({ html: '<img src="picture:0">', pictures: [png] }));
});
test("A few lines become a tidy signature that reads back the same", () => {
  const text =
    'Ana "A" <Gil>\nNorte & Sur\nana@example.test · www.example.test/a';
  const html = plainSignatureHTML(text);
  assert.match(html, /^<strong[^>]*>Ana &quot;A&quot; &lt;Gil&gt;<\/strong>/);
  assert.match(html, /href="mailto:ana@example\.test"/);
  assert.match(html, /href="https:\/\/www\.example\.test\/a"/);
  assert.equal(signatureMarkup(html).text, text);
  assert.equal(
    signatureMarkup(signatureMarkup(html).html).html,
    signatureMarkup(html).html,
  );
});
test("Pasting a link keeps the words around it, and an address is not code", () => {
  assert.ok(!looksLikeCode("Ana <ana@example.test>"));
  assert.ok(!looksLikeCode("Ana <a@example.test> 3 < 4 > 2"));
  for (const code of ["<b>Ana</b>", '<a href="x">y</a>', "a<br/>b", "<TABLE>"])
    assert.ok(looksLikeCode(code), code);
  const text = "Ana <ana@example.test>\nver web hoy";
  const from = text.indexOf("web");
  const html = codeBetween(
    text,
    from,
    from + 3,
    '<a href="https://x.test">web</a>',
  );
  assert.equal(signatureMarkup(html).text, text);
});
test("Only pictures are renumbered when unused ones are dropped", () => {
  const code =
    '<p>picture:1 <a href="https://x.test/picture:1">x</a><img alt="picture:1" src="picture:1"></p>';
  assert.deepEqual(tidy(code, ["AAA", "BBB"]), {
    html: code.replace('src="picture:1"', 'src="picture:0"'),
    pictures: ["BBB"],
  });
});
test("While editing, pictures on the web stay in the code but never in a message", () => {
  const code =
    '<p>Ana<img src="https://x.test/a.png"><img src="file:///c:/a.png"></p>';
  const kept = signatureMarkup(code, webPicture).html;
  assert.match(kept, /x\.test/);
  assert.doesNotMatch(kept, /file:/);
  assert.doesNotMatch(send(saveSignature({ html: kept })).html, /<img/);
});
