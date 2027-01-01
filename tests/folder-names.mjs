// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { folderLabel } from "../src/mail-tools.ts";
import { actText } from "../src/flow-ideas.ts";
import { neededWidth, tidy } from "../src/signature-pictures.ts";

const es = (_, s) => s;
test("Folders show the name people gave them, whatever the server adds", () => {
  for (const [path, seen] of [
    ["INBOX.Clientes", "Clientes"],
    ["INBOX.Clientes.Norte", "Clientes › Norte"],
    ["INBOX/Facturas", "Facturas"],
    ["Clientes/Estudio Norte", "Clientes › Estudio Norte"],
    ["Plan v1.2", "Plan v1.2"],
    ["INBOX", "INBOX"],
    ["Inboxes", "Inboxes"],
  ])
    assert.equal(folderLabel(path), seen);
  assert.equal(
    actText({ id: "a", do: "move", to: "INBOX.Pagos" }, es),
    "Mover a Pagos",
  );
});
test("A small icon takes little space and unused pictures leave", () => {
  assert.equal(neededWidth('<img src="a" width="22">'), 66);
  assert.equal(neededWidth('<img src="a" style="width:150px">'), 450);
  assert.equal(neededWidth('<img src="a" width="100%">'), 480);
  assert.equal(neededWidth('<img src="a">'), 480);
  const kept = tidy('<img src="picture:2"> x', ["AA", "BB", "CC"]);
  assert.deepEqual(kept, { html: '<img src="picture:0"> x', pictures: ["CC"] });
});
