// One wait for every account, and pictures of messages opened earlier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { watchAny } from "../server/mail/watch.mjs";
import { imageAccess, media } from "../server/mail/media.mjs";
const quiet = (signals) => (id, signal) =>
  new Promise((resolve) => {
    signals[id] = signal;
    const done = () => resolve({ available: true, changed: false });
    if (signal.aborted) done();
    else signal.addEventListener("abort", done, { once: true });
  });

test("the first account with news ends the wait and releases the others", async () => {
  const signals = {};
  const listen = (id, signal) =>
    id === "b"
      ? Promise.resolve({ available: true, changed: true })
      : quiet(signals)(id, signal);
  assert.deepEqual(await watchAny(["a", "b", "c"], listen), {
    available: true,
    changed: "b",
  });
  assert.ok(signals.a.aborted && signals.c.aborted);
});
test("one account without connection does not stop the rest", async () => {
  let news;
  const listen = (id) =>
    id === "bad"
      ? Promise.reject(Error("auth"))
      : new Promise((r) => (news = r));
  const wait = watchAny(["bad", "good"], listen);
  await new Promise((r) => setTimeout(r, 10));
  news({ available: true, changed: true });
  assert.equal((await wait).changed, "good");
  await assert.rejects(watchAny(["bad"], listen), /connection/);
  assert.deepEqual(await watchAny(["x"], async () => ({ available: false })), {
    available: false,
  });
});
test("closing the window ends every wait", async () => {
  const signals = {},
    window = new AbortController();
  const wait = watchAny(["a", "b"], quiet(signals), window.signal);
  window.abort();
  assert.deepEqual(await wait, { available: true });
  assert.ok(signals.a.aborted && signals.b.aborted);
});
test("a message opened earlier keeps its pictures, only for its account", async () => {
  const images = imageAccess({ feature: () => [], writeFeature() {} });
  const letter = () => ({ fromAddress: "ana@example.test", [media]: ["no"] });
  const first = images.bind("one", letter());
  images.bind("one", letter());
  // An address that cannot be loaded is an empty picture, not an old key.
  assert.deepEqual(await images.read({ id: "one", key: first.imageKey }), [""]);
  await assert.rejects(
    images.read({ id: "two", key: first.imageKey }),
    /expired/,
  );
  images.drop("one");
  await assert.rejects(
    images.read({ id: "one", key: first.imageKey }),
    /expired/,
  );
});
