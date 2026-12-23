import { test } from "node:test";
import assert from "node:assert/strict";
import { upgrade, view, addIdentity, identities } from "../src/accounts.ts";
import { initial, seed } from "../src/provider.ts";
import { execute, propose, undo } from "../src/core.ts";
import { matches } from "../src/rules.ts";

test("migration preserves original drafts, notes and undo without duplicating demo accounts", () => {
  const box = seed();
  const state = execute(box, propose("archive", [box.mail[0]], "you"), ["0"]);
  const old = JSON.parse(
    JSON.stringify(
      { box: state, notes: { 0: ["keep"] }, mode: 0, days: 30, quota: 5 },
      (key, value) => (key === "account" ? undefined : value),
    ),
  );
  const migrated = upgrade(old);
  assert.equal(upgrade(migrated), migrated);
  assert.equal(migrated.notes[0][0], "keep");
  assert.equal(view(migrated.box, "personal").mail.length, 13);
  assert.equal(
    view(migrated.box, "personal").mail.filter((m) => m.folder === "drafts")
      .length,
    1,
  );
  assert.equal(
    undo(migrated.box, state.log[0].id, "personal").mail.find(
      (m) => m.id === "0",
    ).folder,
    "inbox",
  );
});
test("account binding, mixed previews and history isolation", () => {
  const { box } = initial();
  const a = box.mail.find((m) => m.account === "sales"),
    b = box.mail.find((m) => m.account === "studio");
  const plan = propose("archive", [a, b], "assistant");
  assert.throws(() => execute(box, plan, [b.id], "sales"));
  assert.throws(() =>
    execute(
      box,
      { ...plan, targets: [{ ...plan.targets[0], account: "studio" }] },
      [a.id],
    ),
  );
  const changed = execute(box, plan, [a.id, b.id]);
  assert.equal(view(changed, "sales").log.length, 0);
  assert.throws(() => undo(changed, plan.id, "sales"));
  assert.equal(
    undo(changed, plan.id, "all").mail.find((m) => m.id === a.id).folder,
    "inbox",
  );
  const single = execute(box, plan, [b.id], "studio");
  assert.deepEqual(view(single, "sales"), view(box, "sales"));
  assert.equal(view(single, "studio").log.length, 1);
});
test("unique identities, isolated branding and sender rules", () => {
  const local = initial();
  const newId = { ...identities[1], id: "new", address: "new@example.test" };
  const extra = addIdentity(local, newId);
  assert.equal(extra.active, "new");
  assert.equal(view(extra.box, "new").mail.length, 1);
  assert.throws(() =>
    addIdentity(extra, { ...newId, id: "dup", address: "NEW@example.test" }),
  );
  const recolored = addIdentity(extra, { ...newId, color: "#121212" });
  assert.equal(recolored.accounts[1].color, local.accounts[1].color);
  assert.equal(recolored.accounts.at(-1).color, "#121212");
  const rule = {
    id: "rule",
    sender: "CLARA",
    label: "work",
    account: "studio",
    action: "archive",
    enabled: true,
  };
  assert.equal(matches(rule, extra.box.mail).length, 1);
  assert.equal(
    matches({ ...rule, account: "personal" }, extra.box.mail).length,
    0,
  );
});
import { parseRule } from "../src/rules.ts";
test("natural language rules stay in the chosen account and reject extra instructions", () => {
  const draft = parseRule("Destacar seguimientos", "studio");
  assert.equal(draft.action, "star");
  assert.deepEqual(
    matches(draft, initial().box.mail).map((m) => m.from),
    ["Noah Kim"],
  );
  assert.equal(
    parseRule("Archive newsletters and forward copies", "studio"),
    null,
  );
});
