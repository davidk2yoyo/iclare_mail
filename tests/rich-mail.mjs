// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { formatMail, mailLink } from "../src/mail-format.ts";
import { pastedLines, pasteLimit } from "../src/paste.ts";

const body = (lines) =>
  lines.map((line) => line.map((run) => run.text).join("")).join("\n");
test("Lists, quotes, alignment and links leave as HTML and as readable text", () => {
  const lines = [
    [{ text: "Hola" }],
    [{ text: "Uno", list: "bullet" }],
    [{ text: "Dos", bold: true, list: "bullet" }],
    [{ text: "Primero", list: "number" }],
    [{ text: "", list: "number" }],
    [{ text: "Cita", quote: true }],
    [
      { text: "Mira ", align: "center" },
      { text: "la web", link: "https://example.test/a?b=1&c=2" },
    ],
  ];
  const { html, text } = formatMail(body(lines), lines, "");
  assert.match(
    html,
    /<ul style="[^"]+"><li>Uno<\/li><li><strong>Dos<\/strong><\/li><\/ul><ol style="[^"]+"><li>Primero<\/li><li><br><\/li><\/ol>/,
  );
  assert.match(
    html,
    /<blockquote style="[^"]+"><div>Cita<\/div><\/blockquote>/,
  );
  assert.match(
    html,
    /<div style="text-align:center">Mira <a href="https:\/\/example\.test\/a\?b=1&amp;c=2">la web<\/a><\/div>/,
  );
  assert.equal(
    text,
    "Hola\n• Uno\n• Dos\n1. Primero\n2. \n> Cita\nMira la web (https://example.test/a?b=1&c=2)",
  );
});
test("The address of a link is only left out when the words say all of it", () => {
  const text = (...runs) => formatMail(body([runs]), [runs], "").text;
  const link = "https://example.test/plan";
  assert.equal(text({ text: "plan", link }), "plan (" + link + ")");
  assert.equal(text({ text: "example.test/plan", link }), "example.test/plan");
  assert.equal(
    text({ text: "example.test/", link }, { text: "plan", bold: true, link }),
    "example.test/plan",
  );
  const mail = "mailto:ana@example.test";
  assert.equal(text({ text: "test", link: mail }), "test (ana@example.test)");
  assert.equal(
    text({ text: "ana@example.test", link: mail }),
    "ana@example.test",
  );
});
test("Copied paragraphs are never cut, however long they are", () => {
  const long = "<p>" + "palabra ".repeat(60000) + "</p><p>final</p>";
  assert.ok(long.length > pasteLimit);
  assert.equal(pastedLines(long).at(-1)[0].text, "final");
});
test("Plain messages keep the text they always had", () => {
  assert.equal(
    formatMail("Hola\n\nAdiós", undefined, "").text,
    "Hola\n\nAdiós",
  );
  assert.equal(
    formatMail("Hola", undefined, "Ana\nNorte").text,
    "Hola\n\nAna\nNorte",
  );
});
test("The transport refuses unsafe links and shapes it does not know", () => {
  for (const run of [
    { text: "x", link: "javascript:alert(1)" },
    { text: "x", link: "data:text/html,x" },
    { text: "x", link: "https://a:b@example.test/" },
    { text: "x", link: "example.test" },
    { text: "x", list: "square" },
    { text: "x", align: "left;color:red" },
    { text: "x", quote: "yes" },
    { text: "" },
  ])
    assert.throws(
      () => formatMail(run.text, [[run]], ""),
      /invalid/,
      JSON.stringify(run),
    );
  // Only the first run speaks for the line.
  assert.throws(() =>
    formatMail("ab", [[{ text: "a" }, { text: "b", list: "bullet" }]], ""),
  );
  assert.equal(mailLink("www.example.test"), "https://www.example.test/");
  assert.equal(mailLink("ana@example.test"), "mailto:ana@example.test");
  assert.equal(mailLink("hola mundo"), undefined);
  assert.equal(mailLink("hola"), undefined);
});
test("Copied text keeps its lists, links and emphasis, and nothing that runs", () => {
  const lines = pastedLines(
    `<html><head><style>p{}</style><title>No</title></head><body><!--StartFragment-->
    <h2>Plan</h2><p>Hola <b>Ana</b>,<br>mira <a href="https://example.test/">esto</a> y <a href="javascript:bad()">eso</a>.</p>
    <ul><li><p>Uno</p></li><li>Dos <i>ya</i></li></ul><ol><li>Tres</li></ol>
    <p style="text-align:center">Fin</p><img src="https://x.test/t" onerror="bad()"><script>bad()</script></body></html>`,
  );
  assert.deepEqual(lines, [
    [{ text: "Plan", bold: true, size: "18" }],
    [],
    [{ text: "Hola " }, { text: "Ana", bold: true }, { text: "," }],
    [
      { text: "mira " },
      { text: "esto", link: "https://example.test/" },
      { text: " y " },
      { text: "eso" },
      { text: "." },
    ],
    [{ text: "Uno", list: "bullet" }],
    [
      { text: "Dos ", list: "bullet" },
      { text: "ya", italic: true },
    ],
    [{ text: "Tres", list: "number" }],
    [{ text: "Fin", align: "center" }],
  ]);
  formatMail(body(lines), lines, "");
});
test("Google Docs and Word wrappers do not make everything bold", () => {
  const docs = pastedLines(
    '<b style="font-weight:normal" id="docs-internal"><p style="margin-top:0pt;margin-bottom:0pt"><span style="font-weight:700">A</span><span style="font-weight:400"> b</span></p><p style="margin-bottom:0pt"><span style="text-decoration:underline">c</span></p></b>',
  );
  assert.deepEqual(docs, [
    [{ text: "A", bold: true }, { text: " b" }],
    [{ text: "c", underline: true }],
  ]);
  assert.deepEqual(
    pastedLines("<table><tr><td>a</td><td>b</td></tr></table>"),
    [[{ text: "a" }, { text: " " }, { text: "b" }]],
  );
});
