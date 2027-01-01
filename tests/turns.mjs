// Background work never takes every connection of the window.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inTurn, urgency } from "../src/turns.ts";

test("what someone is waiting for goes at once", () => {
  assert.equal(urgency("open", { id: "a", message: "1" }), "now");
  assert.equal(urgency("folder", { id: "a", kind: "body" }), "now");
  assert.equal(urgency("folder", { id: "a", kind: "edit" }), "now");
  assert.equal(
    urgency("folder", { id: "a", kind: "view", local: true }),
    "now",
  );
  assert.equal(urgency("sync", { address: "a", password: "x" }), "now");
  assert.equal(urgency("folder", { id: "a", kind: "view" }), "next");
  assert.equal(urgency("folder", { id: "a", kind: "counts" }), "later");
  assert.equal(urgency("sync", { id: "a" }), "later");
});
test("the rest shares three places, and a failure frees its own", async () => {
  const order = [],
    ends = [];
  const work = (name) => () =>
    new Promise((done, fail) => {
      order.push(name);
      ends.push({ done, fail });
    });
  const all = ["a", "b", "c", "d", "e"].map((n) => inTurn("later", work(n)));
  const folder = inTurn("next", work("folder"));
  const turn = () => new Promise((r) => setImmediate(r));
  await turn();
  assert.deepEqual(order, ["a", "b", "c"]);
  void inTurn("now", work("click"));
  assert.equal(order.at(-1), "click");
  ends[0].fail(Error("offline"));
  await assert.rejects(all[0], /offline/);
  await turn();
  assert.equal(order.at(-1), "folder", "an opened folder goes first");
  ends[1].done();
  ends[2].done();
  await turn();
  assert.deepEqual(order.slice(-2), ["d", "e"]);
  ends.slice(4).forEach((e) => e.done());
  await Promise.all([folder, ...all.slice(1)]);
  // Every place is free again.
  const later = ["x", "y", "z"].map((n) => inTurn("later", work(n)));
  await turn();
  assert.deepEqual(order.slice(-3), ["x", "y", "z"]);
  ends.slice(-3).forEach((e) => e.done());
  await Promise.all(later);
});
