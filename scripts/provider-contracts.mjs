// Optional public documentation check. No local provider configuration, mailbox
// connection, OAuth tokens, API keys, authentication or message traffic.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { oauth } from "../server/mail/oauth.mjs";
import { parseDocument } from "htmlparser2";
function get(url) {
  return execFileSync(
    "curl",
    [
      "--disable",
      "--fail",
      "--silent",
      "--show-error",
      "--max-time",
      "25",
      "--proto",
      "=https",
      url,
    ],
    { encoding: "utf8", maxBuffer: 24 * 1024 * 1024 },
  );
}
const auth = oauth({
  ICLARE_GOOGLE_ID: "fixture",
  ICLARE_GOOGLE_SECRET: "fictional",
  ICLARE_MICROSOFT_ID: "fixture",
});
for (const [kind, url, token] of [
  [
    "gmail",
    "https://accounts.google.com/.well-known/openid-configuration",
    "https://oauth2.googleapis.com/token",
  ],
  [
    "microsoft",
    "https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration",
    "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  ],
]) {
  const doc = JSON.parse(get(url));
  assert.equal(
    new URL(auth.start(kind)).origin + new URL(auth.start(kind)).pathname,
    doc.authorization_endpoint,
  );
  assert.equal(token, doc.token_endpoint);
  console.log(kind, "OIDC metadata verified");
}
const gmail = JSON.parse(
  get("https://gmail.googleapis.com/$discovery/rest?version=v1"),
);
const messages = gmail.resources.users.resources.messages;
for (const full of [false, true]) {
  const scope = new URL(auth.start("gmail", full)).searchParams.get("scope");
  assert.ok(messages.methods.get.scopes.includes(scope));
  assert.ok(
    messages.methods.get.parameters.format.enum.includes(
      full ? "full" : "metadata",
    ),
  );
}
assert.equal(
  messages.resources.attachments.methods.get.path,
  "gmail/v1/users/{userId}/messages/{messageId}/attachments/{id}",
);
console.log("Gmail formats, scopes and attachment path verified");
const graph = parseDocument(get("https://graph.microsoft.com/v1.0/$metadata"), {
  xmlMode: true,
});
function entity(node, name) {
  if (node.name === "EntityType" && node.attribs.Name === name) return node;
  for (const child of node.children ?? []) {
    const match = entity(child, name);
    if (match) return match;
  }
}
for (const [name, fields] of [
  ["message", ["body", "from", "replyTo", "attachments", "hasAttachments"]],
  ["fileAttachment", ["contentBytes"]],
]) {
  const properties = entity(graph, name).children.map(
    (field) => field.attribs?.Name,
  );
  for (const field of fields) assert.ok(properties.includes(field), field);
}
console.log("Graph message and attachment fields verified");
