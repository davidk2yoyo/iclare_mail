import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { mailGateway } from "../server/mail/gateway.mjs";
const host = "mail.example.test",
  origin = "http://127.0.0.1:4198";
const login = {
  kind: "imap",
  host,
  address: "a@example.test",
  password: "fiction",
  remember: true,
};
const msg = (n) => ({
  id: String(n),
  from: "Atlas",
  subject: "Factura confidencial",
  unread: true,
});
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "rules-"));
  const file = join(dir, "secret.db");
  const config = {
    ICLARE_MAIL_HOSTS: host,
    ICLARE_CACHE_PATH: file,
    ICLARE_CACHE_KEY: randomBytes(32).toString("base64"),
  };
  const box = { epoch: "12", rows: [msg(1)] };
  const writes = [];
  let gateway;
  function restart() {
    gateway?.close();
    gateway = mailGateway(config, undefined, async (a, prev, op, size) => {
      if (op?.change) {
        writes.push(op);
        if (box.fail) throw Error("timeout");
        return;
      }
      return { epoch: box.epoch, rows: box.rows.slice(0, size ?? 20) };
    });
  }
  restart();
  t.after(() => {
    gateway.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function run(route, data) {
    const body = JSON.stringify(data);
    return (
      await gateway.request(
        new Request(origin + "/api/mail/" + route, {
          method: body ? "POST" : "GET",
          body,
          headers: {
            origin,
            "x-iclare": "1",
            "x-iclare-approve": "once",
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(body || "")),
          },
        }),
      )
    ).json();
  }
  const rule = (id, op = "list", extra = {}) =>
    run("automations", { id, op, ...extra });
  const preview = (id, action) =>
    rule(id, "preview", {
      input: { from: "atlas", subject: "FACTURA", action, target: "Billing" },
    });
  async function add(id, action) {
    const plan = await preview(id, action);
    assert.ok(plan.ticket);
    return rule(id, "activate", {
      ticket: plan.ticket,
      input: { action: "move" },
    });
  }
  return {
    run,
    rule,
    box,
    writes,
    restart,
    preview,
    add,
    poll: () => gateway.poll(),
    file,
  };
}
test("Encrypted rules survive restart, follow more than five new messages once and isolate mailboxes", async (t) => {
  const { run, rule, box, writes, restart, preview, add, poll, file } =
    fixture(t);
  const { selected: id } = await run("sync", login);
  const { selected: other } = await run("sync", {
    ...login,
    address: "b@example.test",
  });
  const plan = await preview(id, "follow");
  assert.equal(plan.matches, 1);
  assert.equal(
    (await rule(other, "activate", { ticket: plan.ticket })).error,
    "stale",
  );
  assert.equal(
    (await rule(id, "activate", { ticket: plan.ticket })).persistent,
    true,
  );
  assert.equal(
    (await rule(id, "activate", { ticket: plan.ticket })).error,
    "stale",
  );
  assert.deepEqual((await add(id, "label")).events, []);
  restart();
  box.rows.unshift(...Array.from({ length: 30 }, (_, i) => msg(i + 2)), {
    ...msg(32),
    from: "Else",
  });
  await poll();
  restart();
  await poll();
  const { events, rules } = await rule(id);
  assert.equal(events.length, 60);
  assert.deepEqual((await rule(other)).events, []);
  const row = (await run("inbox")).windows[id].rows[0];
  assert.deepEqual(row.automationLabels, ["Billing"]);
  assert.ok(row.follow);
  assert.ok(!readFileSync(file).includes("confidencial"));
  for (const r of rules) await rule(id, "pause", { rule: r.id });
  box.rows.unshift(msg(33));
  await rule(id, "resume", { rule: rules[0].id });
  await poll();
  assert.equal((await rule(id)).events.length, 60);
  assert.deepEqual(writes, []);
  await run("disconnect", { id });
  restart();
  await run("sync", login);
  assert.deepEqual((await rule(id)).rules, []);
});
test("IMAP flag, explicit individual approvals for batches, UID reset and uncertain writes", async (t) => {
  const { run, rule, box, writes, add, poll, restart } = fixture(t);
  const { selected: id } = await run("sync", login);
  await add(id, "star");
  box.rows.unshift(msg(2));
  await poll();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].change, "star");
  assert.equal((await run("inbox")).windows[id].rows[0].flagged, true);
  box.rows.unshift(msg(3), msg(4));
  await poll();
  const pending = (await rule(id)).events.filter((e) => e.status === "pending");
  assert.equal(pending.length, 2);
  assert.equal(writes.length, 1);
  const event = pending[0].id;
  await rule(id, "apply", { event, message: "999" });
  assert.equal(writes[1].message, pending[0].message);
  assert.equal((await rule(id, "apply", { event })).error, "stale");
  box.epoch = "13";
  await poll();
  const paused = await rule(id);
  assert.ok(paused.rules[0].paused);
  assert.equal(
    (await rule(id, "apply", { event: pending[1].id })).error,
    "stale",
  );
  await rule(id, "resume", { rule: paused.rules[0].id });
  box.fail = true;
  box.rows.unshift(msg(5));
  await poll();
  restart();
  await poll();
  assert.equal(writes.length, 3);
  assert.equal((await rule(id)).events[0].status, "uncertain");
  assert.ok((await rule(id)).rules[0].paused);
});
test("Moves always require review, POP only has local actions and session grants expire", async (t) => {
  const { run, rule, box, writes, preview, add, poll, restart } = fixture(t);
  const { selected: id } = await run("sync", login);
  const { selected: pop } = await run("sync", {
    ...login,
    kind: "pop",
    remember: false,
  });
  assert.equal((await preview(pop, "read")).error, "scope");
  assert.equal((await add(pop, "follow")).persistent, false);
  await add(id, "move");
  box.rows.unshift(msg(2));
  await poll();
  assert.equal(writes.length, 0);
  const { events } = await rule(id);
  await rule(id, "apply", { event: events[0].id });
  assert.deepEqual(writes, [
    { change: "move", target: "Billing", epoch: "12", message: "2" },
  ]);
  assert.equal((await run("inbox")).windows[id].rows.length, 1);
  restart();
  assert.equal((await rule(pop)).error, "expired");
});

test("Resuming after a mailbox replacement requires a fresh decision", async (t) => {
  const { run, rule, box, add } = fixture(t);
  const { selected: id } = await run("sync", login);
  const { rules } = await add(id, "read");
  const target = { rule: rules[0].id };
  await rule(id, "pause", target);
  box.epoch = "999";
  assert.equal((await rule(id, "resume", target)).error, "stale");
  assert.ok((await rule(id)).rules[0].paused);
});
