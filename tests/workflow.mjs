import test from "node:test";
import assert from "node:assert/strict";
import { seed, provider } from "../src/provider.ts";
import { interpret, propose, execute, undo, reversible } from "../src/core.ts";
test("scope, no escalation, replay, stale versions and safe undo", () => {
  const state = seed();
  const { action, rows } = interpret("Archive all newsletters", state.mail);
  assert.equal(rows.length, 3);
  assert.equal(
    interpret("Archivar todos los boletines", state.mail).rows.length,
    3,
  );
  assert.equal(
    interpret("Archive all newsletters except Field Notes", state.mail),
    null,
  );
  const plan = propose(action, rows, "assistant"),
    ids = [rows[0].id];
  assert.throws(() => execute(state, plan, ["0"]));
  assert.throws(() => execute(state, plan, []));
  assert.throws(() => execute(state, { ...plan, action: "send" }, ids));
  const next = execute(state, plan, ids);
  assert.equal(next.mail.filter((m) => m.folder === "archive").length, 2);
  assert.equal(execute(next, plan, ids), next);
  assert.throws(() => execute(next, propose(action, rows, "assistant"), ids));
  assert.ok(reversible(next, next.log[0]));
  const final = undo(next, plan.id);
  assert.equal(final.mail.filter((m) => m.folder === "archive").length, 1);
  assert.equal(final.log.length, 2);
  assert.throws(() => undo(final, plan.id));
});
test("missing attachments rejected and invoice returned on request", async () => {
  await assert.rejects(provider.attachment("0"));
  assert.match(await (await provider.attachment("3")).text(), /1042/);
});
