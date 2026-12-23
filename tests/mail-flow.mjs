import { test } from "node:test";
import assert from "node:assert/strict";
import { initial } from "../src/provider.ts";
import {
  prepare,
  storeMessage,
  conversation,
  contactsFor,
  validRecipients,
} from "../src/outbox.ts";
import { demoDelta, applyDelta, syncDemo } from "../src/delta.ts";
import { execute, propose, undo } from "../src/core.ts";
import { addFiles } from "../src/localFiles.ts";
const draft = {
  id: "",
  account: "studio",
  from: "Clara Stone",
  subject: "Review",
  body: "Hi",
  replyTo: "studio-0",
  notes: ["not for delivery"],
  files: [
    {
      name: "file.txt",
      id: "a",
      url: "data:text/plain;base64,SGk=",
      size: 2,
      inline: false,
    },
  ],
};
test("scoped cursor survives reload, replay, conflicts and invalidation", () => {
  const data = { ...initial(), active: "studio" };
  const next = syncDemo(data);
  assert.deepEqual(next.cursors, { studio: 1 });
  assert.equal(next.box.mail.length, data.box.mail.length + 1);
  const first = next.box.mail[0];
  const changed = {
    ...next,
    box: execute(
      next.box,
      propose("archive", [first], "you"),
      [first.id],
      "studio",
    ),
  };
  assert.equal(applyDelta(changed, demoDelta("studio", 0)), changed);
  assert.throws(() => applyDelta(changed, demoDelta("sales", 0)));
  assert.throws(() => applyDelta(data, demoDelta("studio", 1)));
  const reset = syncDemo({ ...changed, cursors: { studio: 800 } });
  assert.equal(reset.box.mail[0].folder, "archive");
  assert.equal(reset.box.mail.length, changed.box.mail.length);
  const more = syncDemo(JSON.parse(JSON.stringify(reset)));
  assert.equal(more.cursors.studio, 2);
  const end = syncDemo(more);
  assert.equal(syncDemo(end), end);
  assert.deepEqual(syncDemo(initial()).cursors, {
    personal: 1,
    sales: 1,
    studio: 1,
  });
});
test("approval binds a draft to a single account and version, private context is excluded", () => {
  const { box } = initial();
  const saved = prepare(draft, false);
  assert.ok(!("notes" in saved));
  const next = storeMessage(box, saved, ["studio"]);
  const reviewed = prepare(saved, true);
  assert.throws(() => storeMessage(next, reviewed, ["sales"]));
  assert.throws(() =>
    storeMessage(next, { ...reviewed, replyTo: "0" }, ["studio"]),
  );
  const sent = storeMessage(next, reviewed, ["studio"]);
  assert.equal(sent.log[0].action, "sent");
  assert.equal(sent.log[0].targets[0].id, saved.id);
  assert.throws(() => storeMessage(sent, reviewed, ["studio"]));
  assert.equal(conversation(sent.mail, reviewed)[0].id, "studio-0");
  assert.equal(
    conversation(
      sent.mail,
      box.mail.find((m) => m.id === "studio-0"),
    )[0].id,
    reviewed.id,
  );
  assert.ok(!JSON.stringify(sent.log).includes("base64"));
  const moved = execute(sent, propose("trash", [reviewed], "you"), [
    reviewed.id,
  ]);
  assert.ok(!JSON.stringify(moved.log).includes("base64"));
  assert.deepEqual(undo(moved, moved.log[0].id).mail[0].files, draft.files);
});
test("autocomplete uses the selected mailbox and demo recipients are checked", () => {
  const list = contactsFor(initial().box.mail, "studio");
  assert.ok(list.some((m) => m.name === "Clara Stone"));
  assert.ok(!list.some((m) => m.name === "Maya Chen"));
  assert.ok(validRecipients({ ...draft, cc: "Ava Miller, eve@example.test" }));
  assert.throws(() => prepare({ ...draft, bcc: "bad@" }, true));
});
test("local file limits reject scripts, oversized files and documents in images", async () => {
  const pdf = new File(["test"], "demo.pdf", { type: "application/pdf" });
  await assert.rejects(addFiles([], [pdf], true));
  await assert.rejects(addFiles([], Array(7).fill(pdf), false));
  await assert.rejects(
    addFiles(
      [],
      [new File(["test"], "file.html", { type: "text/html" })],
      false,
    ),
  );
  await assert.rejects(
    addFiles(
      [],
      [
        new File([new Uint8Array(1048577)], "demo.pdf", {
          type: "application/pdf",
        }),
      ],
      false,
    ),
  );
});
import { collection, organize } from "../src/collections.ts";
test("folders and labels reject cross-account moves, undo restores only metadata", () => {
  const data = initial();
  const folder = collection(data, "studio", "folder", "Proposals");
  const tag = collection(data, "studio", "tag", "June");
  const local = { ...data, collections: [folder, tag] };
  assert.throws(() => collection(local, "studio", "folder", " proposals "));
  const message = local.box.mail.find((m) => m.account === "studio");
  const other = local.box.mail.find((m) => m.account === "personal");
  assert.throws(() => organize(local, other, folder.id, []));
  assert.throws(() => organize(local, other, "archive", [tag.id]));
  const changed = organize(local, message, folder.id, [tag.id]);
  assert.throws(() => organize(changed, message, "archive", []));
  assert.equal(
    changed.box.mail.find((m) => m.id === message.id).folder,
    folder.id,
  );
  assert.ok(!JSON.stringify(changed.box.log).includes(message.body));
  const restored = undo(changed.box, changed.box.log[0].id);
  const item = restored.mail.find((m) => m.id === message.id);
  assert.equal(item.folder, "inbox");
  assert.equal(item.tags, undefined);
  assert.equal(item.body, message.body);
});
