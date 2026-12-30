// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { previewMessage } from "../server/mail/eml.mjs";
import { messageContent, webContent } from "../server/mail/content.mjs";

const original = [
  "Subject: =?utf-8?B?UmV1bmnDs24=?=",
  "From: Sara <sara@example.test>",
  "To: Alex <alex@example.test>",
  "Date: Tue, 10 Dec 2024 12:00:00 +0000",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="sep"',
  "",
  "--sep",
  "Content-Type: text/html; charset=UTF-8",
  "",
  '<p>¡Hola!</p><script>alert("unsafe")</script><img src="https://tracker.example.test/a"><a href="javascript:bad()">Text</a>',
  "--sep",
  "Content-Type: text/plain",
  "Content-Disposition: attachment; filename=secret.txt",
  "",
  "sensitive inside",
  "--sep--",
  "",
].join("\r\n");
const data = Buffer.from(original).toString("base64");
test("A forwarded message projects only inert content and excludes inner files and images", async () => {
  const view = await previewMessage({ name: "original.EML", data });
  assert.equal(view.subject, "Reunión");
  assert.equal(view.from, "Sara · sara@example.test");
  assert.deepEqual(view.to, ["alex@example.test"]);
  assert.equal(view.date, Date.UTC(2024, 11, 10, 12));
  assert.equal(view.attachments, 1);
  assert.equal(view.blocked, true);
  assert.match(JSON.stringify(view.tree), /¡Hola!/);
  assert.doesNotMatch(
    JSON.stringify(view),
    /javascript:|tracker|sensitive inside|unsafe|secret.txt/,
  );
});
test("Reject malformed, non-message and oversized files", async () => {
  await assert.rejects(previewMessage({ name: "a.txt", data }), /invalid/);
  await assert.rejects(
    previewMessage({
      name: "x.eml",
      data: Buffer.from("none").toString("base64"),
    }),
    /eml/,
  );
  await assert.rejects(
    previewMessage({
      name: "x.eml",
      data: Buffer.alloc(8388609).toString("base64"),
    }),
    /size/,
  );
});
test("IMAP never uses the attached message as the outer body and fetches it only by part", async () => {
  const calls = [];
  const client = {
    download: async (_, part) => {
      calls.push(part);
      return { content: [Buffer.from(part === "1" ? "outer" : original)] };
    },
  };
  const m = {
    uid: 3,
    bodyStructure: {
      type: "multipart/mixed",
      childNodes: [
        { type: "text/plain", part: "1" },
        {
          type: "message/rfc822",
          part: "2",
          childNodes: [{ type: "text/html", part: "2.1" }],
        },
      ],
    },
  };
  const view = await messageContent(client, m);
  assert.deepEqual(calls, ["1"]);
  assert.equal(view.runs[0].text, "outer");
  assert.equal(view.files[0].name, "message.eml");
  const file = await messageContent(client, m, "2");
  assert.equal(file.data, data);
  assert.equal((await previewMessage(file)).subject, "Reunión");
  assert.deepEqual(calls, ["1", "2"]);
});
test("Gmail RFC822 file with no name stays separate from the parent", async () => {
  const send = async () =>
    Response.json({
      id: "a",
      payload: {
        parts: [
          {
            mimeType: "message/rfc822",
            body: { data },
            parts: [{ mimeType: "text/plain", body: { data } }],
          },
        ],
      },
    });
  const args = [{ kind: "gmail", full: true }, { message: "a" }, send];
  const outer = await webContent(...args);
  assert.equal(outer.runs[0].text, "");
  assert.equal(outer.files[0].eml, true);
  args[1].part = "0";
  assert.equal(
    (await previewMessage(await webContent(...args))).subject,
    "Reunión",
  );
});
