// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acts,
  blocks,
  checked,
  drawn,
  everyone,
  insert,
  readProposal,
  remove,
  shift,
  troubles,
  upgrade,
} from "../src/flow.ts";
import { guess, ideas, sentence } from "../src/flow-ideas.ts";
import { workflows } from "../server/mail/workflows.mjs";
import { ToolError } from "../server/mail/tools.mjs";
const es = (_, s) => s,
  en = (s) => s;
const id = "abcdefabcdef",
  a = { kind: "imap", address: "alex@example.test" };
const arrival = { on: "arrival" };
const ask = (key, words, yes, no = [], look = "either", more = {}) => ({
  id: key,
  ask: { look, words, ...more },
  yes,
  no,
});
const day = 86400000;
/** An engine over one fictional inbox. The model answers from a list. */
function engine(rows, { said = [], body = "", files = [], call, state } = {}) {
  let saved = state,
    arrived = false;
  const log = [],
    asked = [];
  const run = workflows(
    {
      feature: (name) =>
        name === "workflows" ? structuredClone(saved) : undefined,
      writeFeature: (_, __, v) => (saved = structuredClone(v)),
    },
    new Map([[id, a]]),
    { load: () => ({ epoch: "1", rows: arrived || state ? rows : [] }) },
    async (_, __, op) =>
      op.kind === "folders"
        ? [{ path: "Clientes", role: "custom" }]
        : { runs: [{ text: body }], files },
    { get: () => ({ current: { levels: {}, profiles: [], rules: {} } }) },
    { pauseAll() {} },
    () => assert.fail("unexpected write"),
    {
      current: async () => ({ provider: "p", model: "m" }),
      write: async (brief) => {
        asked.push(brief);
        return JSON.stringify({
          type: "general",
          summary: "Resumen",
          request: "",
          due: "",
          draft: "",
          folder: "",
          yes: [],
          ...said.shift(),
        });
      },
    },
    {
      restored: () => false,
      page: async (_, epoch, low, high) => ({
        epoch,
        rows: rows.filter((r) => +r.id > low && +r.id <= high),
      }),
      call: async (name, args) => {
        log.push([name, args.as ?? args.folder, args.ids[0].split(":")[2]]);
        if (call) await call(log.length);
        return {
          actions: [
            {
              action: "undo-" + log.length,
              count: 1,
              status: "done",
              can_undo: true,
              ...(name === "move_mail"
                ? { new_id: [id, "9", "77", args.folder].join(":") }
                : {}),
            },
          ],
        };
      },
    },
  );
  const start = { epoch: "1", rows: [] };
  return {
    log,
    asked,
    read: () => saved,
    create: (plan, more) =>
      run.run({ id, op: "create", plan, confirm: true, ...more }),
    go: () => {
      arrived = true;
      return run.receive(id, a, start, { epoch: "1", rows });
    },
    run: (op, more) => {
      arrived = true;
      return run.run({ id, op, ...more });
    },
  };
}
const row = (n, subject, more) => ({
  id: String(n),
  from: "Ana",
  sender: "ana@example.test",
  subject,
  ...more,
});
const ai = { provider: "p", model: "m", daily: 20 };

test("Each message follows its own way, and both ways can do something", async () => {
  const t = engine([row(1, "Factura 7"), row(2, "Hola"), row(3, "Factura no")]);
  await t.create({
    es: true,
    when: arrival,
    auto: true,
    flow: [
      ask(
        "q",
        ["factura"],
        [
          { id: "m", do: "move", to: "Facturas" },
          { id: "l", do: "label", to: "Pagar" },
          { id: "s", do: "star" },
        ],
        [{ id: "r", do: "read" }],
        "subject",
        { not: ["no"] },
      ),
    ],
  });
  await t.go();
  const e = (n) => t.read().events.find((x) => x.message === String(n));
  assert.deepEqual(
    e(1).trail.map((x) => x.went ?? x.do),
    ["yes", "move", "label", "star"],
  );
  assert.deepEqual(
    e(3).trail.map((x) => x.went ?? x.do),
    ["no", "read"],
  );
  assert.deepEqual(e(1).labels, ["Pagar"]);
  // A moved message changes its number, so it leaves the inbox last.
  assert.deepEqual(
    t.log.filter((x) => x[2] === "1").map((x) => x[1]),
    ["star", "Facturas"],
  );
  assert.deepEqual(e(1).place, {
    epoch: "9",
    message: "77",
    folder: "Facturas",
  });
  assert.equal(e(1).actions.length, 2);
  assert.ok(t.read().events.every((x) => x.status === "done"));
});

test("One reading answers every question, and mail with nothing to do is kept apart", async () => {
  const t = engine([row(1, "Uno"), row(2, "Dos")], {
    said: [{ yes: ["1", "2"], folder: "Clientes" }, { yes: ["2"] }],
  });
  await t.create({
    es: true,
    when: arrival,
    ai,
    flow: [
      ask(
        "q1",
        [],
        [
          ask("q2", [], [{ id: "s", do: "sort" }], [], "ai", {
            question: "¿Es urgente?",
          }),
        ],
        [],
        "ai",
        { question: "¿Pide precio?" },
      ),
    ],
  });
  await t.go();
  assert.equal(t.asked.length, 2);
  assert.match(t.asked[0].text, /1\. ¿Pide precio\? 2\. ¿Es urgente\?/);
  const [two, one] = t.read().events;
  assert.deepEqual(one.changes, [{ id: "s", do: "move", to: "Clientes" }]);
  assert.equal(one.status, "pending");
  assert.equal(two.status, "done");
  assert.ok(two.idle);
  assert.equal(t.log.length, 0);
});

test("A reply is written once, with what the person wants to say", async () => {
  const t = engine([row(1, "Hola")], { said: [{ draft: "Claro" }] });
  await t.create({
    es: true,
    when: arrival,
    ai,
    flow: [
      { id: "s", do: "summary" },
      { id: "r", do: "reply", note: "di que sí" },
    ],
  });
  await t.go();
  assert.equal(t.asked.length, 1);
  assert.match(t.asked[0].text, /di que sí/);
  assert.equal(t.read().events[0].draft, "Claro");
  // After a question nobody knows the way yet: it needs a second reading.
  const u = engine([row(1, "Hola")], {
    said: [{ yes: ["1"] }, { draft: "Voy" }],
  });
  await u.create({
    es: true,
    when: arrival,
    ai,
    flow: [
      ask("q", [], [{ id: "r", do: "reply" }], [], "ai", { question: "¿Sí?" }),
    ],
  });
  await u.go();
  assert.equal(u.asked.length, 2);
  assert.equal(u.read().events[0].draft, "Voy");
});

test("Reminders count from the due date, or ask tomorrow when there is none", async () => {
  const due = new Date(Date.now() + 20 * day).toISOString().slice(0, 10);
  const flow = [{ id: "r", do: "remind", when: "due", days: 3 }];
  const t = engine([row(1, "Vence: " + due)]);
  await t.create({ es: true, when: arrival, flow });
  await t.go();
  const [e] = t.read().events;
  assert.equal(e.at, new Date(due + "T09:00:00").getTime() - 3 * day);
  const u = engine([row(1, "Sin fecha")]);
  await u.create({ es: true, when: arrival, flow });
  await u.go();
  assert.ok(Math.abs(u.read().events[0].at - Date.now() - day) < 60000);
  assert.ok(u.read().events[0].trail[0].none);
});

test("Approval covers exactly the listed changes, and stops at the first doubt", async () => {
  const plan = {
    es: true,
    when: arrival,
    flow: [
      { id: "s", do: "star" },
      { id: "r", do: "read" },
      { id: "m", do: "archive" },
    ],
  };
  const list = [{ do: "star" }, { do: "read" }, { do: "archive" }];
  const t = engine([row(1, "Hola")]);
  await t.create(plan);
  await t.go();
  const { key } = t.read().events[0];
  const approve = (changes) =>
    t.run("approve", { key, changes, confirm: true });
  await assert.rejects(approve(list.slice(0, 2)));
  await assert.rejects(approve([list[1], list[0], list[2]]));
  assert.equal(t.log.length, 0);
  await approve(list);
  assert.deepEqual(
    t.log.map((x) => x[1]),
    ["star", "read", "archive"],
  );
  await assert.rejects(approve(list));
  // A refused change waits. An unclear one is never repeated.
  for (const [error, status] of [
    [new ToolError("no"), "pending"],
    [Error("socket"), "uncertain"],
  ]) {
    const u = engine([row(1, "Hola")], {
      call: (n) => {
        if (n === 2) throw error;
      },
    });
    await u.create(plan);
    await u.go();
    const e = u.read().events[0];
    await assert.rejects(
      u.run("approve", { key: e.key, changes: list, confirm: true }),
    );
    assert.equal(u.log.length, 2);
    assert.equal(u.read().events[0].status, status);
    assert.equal(u.read().events[0].changes.length, 2);
  }
});

test("A test run draws the way without changing or saving anything", async () => {
  const t = engine([row(1, "Factura"), row(2, "Hola")]);
  const plan = {
    es: true,
    when: arrival,
    flow: [ask("q", ["factura"], [{ id: "m", do: "move", to: "Facturas" }])],
  };
  const look = (message) => t.run("preview", { plan, message, epoch: "1" });
  assert.deepEqual(
    (await look("1")).trail.map((x) => x.id),
    ["q", "m"],
  );
  const no = await look("2");
  assert.equal(no.matches, false);
  assert.deepEqual(
    no.trail.map((x) => x.went),
    ["no"],
  );
  assert.equal(t.read(), undefined);
  assert.equal(t.log.length, 0);
});

test("It can be saved switched off, and a schedule covers the days since the last one", async (x) => {
  // A Monday at nine, local time.
  x.mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 11, 9, 30) });
  const rows = [1, 2, 4].map((n) =>
    row(n, "Día " + n, { date: Date.now() - n * day + 3600000 }),
  );
  const t = engine(rows);
  const when = { on: "schedule", weekdays: [1, 5], time: "09:00" };
  await t.create(
    { es: true, when, flow: [{ id: "r", do: "report" }] },
    { paused: true },
  );
  assert.equal(t.read().jobs[0].paused, true);
  await t.go();
  assert.equal(t.read().events.length, 0);
  await t.run("enable", { job: t.read().jobs[0].id });
  await t.go();
  await t.go();
  // Friday to Monday is three days: the older message was in the last one.
  const [e, ...others] = t.read().events;
  assert.equal(others.length, 0);
  assert.deepEqual(
    e.sources.map((x) => x.subject),
    ["Día 1", "Día 2"],
  );
});

test("What earlier versions saved keeps doing the same", async () => {
  const old = {
    trigger: "arrival",
    match: "Factura | invoice",
    target: "Pagar",
    steps: ["move", "star", "summary"],
    field: "subject",
    exclude: "prueba",
    branch: "urgente",
    catchUp: true,
    es: true,
    auto: true,
    ai,
    id: "j",
    paused: true,
  };
  const now = upgrade(old);
  assert.equal(now.id, "j");
  assert.ok(now.paused && now.auto && now.when.catchUp);
  assert.deepEqual(now.flow[0].ask, {
    look: "subject",
    words: ["Factura", "invoice"],
    not: ["prueba"],
  });
  assert.deepEqual(
    blocks(now.flow).map((s) => s.do ?? s.ask.words[0]),
    ["Factura", "summary", "star", "urgente", "remind", "move", "move"],
  );
  assert.equal(upgrade(now), now);
  const { id: _, paused, ...plan } = now;
  assert.deepEqual(checked(plan), plan);
  // Tasks waiting for a yes can still be approved.
  const t = engine([row(1, "Factura")], {
    state: {
      paused: false,
      jobs: [old],
      events: [
        {
          key: "k",
          status: "pending",
          epoch: "1",
          message: "1",
          created: Date.now(),
          subject: "Factura",
          steps: ["label", "star", "move"],
          target: "Pagar",
          changes: ["star", "move"],
        },
      ],
    },
  });
  const [e] = (await t.run("list")).events;
  assert.deepEqual(e.labels, ["Pagar"]);
  await t.run("approve", {
    key: "k",
    changes: [{ do: "star" }, { do: "move", to: "Pagar" }],
    confirm: true,
  });
  assert.equal(t.read().events[0].status, "done");
  const weekly = upgrade({
    trigger: "friday",
    match: "",
    target: "",
    steps: ["summary", "report"],
    es: true,
  });
  assert.deepEqual(
    acts(weekly.flow).map((s) => s.do),
    ["report"],
  );
  assert.deepEqual(weekly.when.weekdays, [5]);
});

test("Only drawings with a clear meaning are accepted", () => {
  const plan = (flow, more) => ({ es: true, when: arrival, flow, ...more });
  const star = { id: "s", do: "star" };
  assert.ok(checked(plan([star])));
  for (const bad of [
    plan([]),
    plan([{ id: "s", do: "send", to: "x@example.test" }]),
    plan([star, star]),
    plan([{ id: "m", do: "move" }]),
    plan([{ id: "m", do: "move", to: "a\nb" }]),
    plan([
      { id: "m", do: "move", to: "A" },
      { id: "n", do: "archive" },
    ]),
    plan([ask("q", [], [star])]),
    plan([ask("q", ["a"], [star]), { id: "z", do: "read" }]),
    plan([ask("q", ["a"], [])]),
    plan([{ id: "o", do: "sort" }]),
    plan([{ id: "r", do: "report" }]),
    plan([star], { when: { on: "schedule", weekdays: [], time: "09:00" } }),
    plan([star], { when: { on: "schedule", weekdays: [9], time: "09:00" } }),
    plan([star], { when: { on: "delay", days: 0 } }),
    plan([{ id: "r", do: "remind", when: "soon", days: 1 }]),
    plan([star], { ai: { ...ai, daily: 5000 } }),
  ])
    assert.throws(() => checked(bad), JSON.stringify(bad));
  // Fields that nobody knows never reach the saved copy.
  const odd = checked(
    plan([{ ...star, forward: "x@example.test" }], { to: 1 }),
  );
  assert.doesNotMatch(JSON.stringify(odd), /forward|"to"/);
});

test("Editing keeps the drawing whole", () => {
  const list = [
    { id: "a", do: "star" },
    { id: "b", do: "read" },
  ];
  const forked = insert(list, { at: 1 }, ask("q", ["x"], []));
  assert.deepEqual(
    forked.map((s) => s.id),
    ["a", "q"],
  );
  assert.equal(forked[1].yes[0].id, "b");
  const more = insert(
    forked,
    { of: "q", side: "no", at: 0 },
    {
      id: "c",
      do: "archive",
    },
  );
  assert.equal(more[1].no[0].id, "c");
  assert.deepEqual(remove(more, "q"), list);
  assert.deepEqual(
    shift(list, "b", -1).map((s) => s.id),
    ["b", "a"],
  );
  assert.equal(shift(forked, "a", 1), forked);
  assert.ok(everyone({ es: true, when: arrival, flow: list }));
  assert.ok(
    !everyone({ es: true, when: arrival, flow: [ask("q", ["x"], list)] }),
  );
});

test("Every idea is ready, or says exactly what is missing", () => {
  for (const t of [es, en])
    for (const idea of ideas(t)) {
      const flow = idea.make();
      const missing = troubles(flow, true);
      assert.deepEqual(
        missing.map((x) => x.code),
        { people: ["words"], supportCase: ["to"] }[idea.key] ?? [],
        idea.key,
      );
      if (!missing.length) checked({ ...flow, ai });
      assert.equal(
        troubles(flow, false).some((x) => x.code === "ai"),
        !!idea.ai,
      );
      // Only the one that sorts everything is meant for every message.
      assert.equal(everyone(flow), idea.key === "sort");
      assert.match(sentence(flow, t), /^[A-ZÁÉÍÓÚ].*\.$/);
    }
});

test("Without AI, a sentence keeps its day and hour, and never means every message", () => {
  const monday = guess("Cada lunes a las 8 hazme un resumen", es);
  assert.deepEqual(monday.flow.when, {
    on: "schedule",
    weekdays: [1],
    time: "08:00",
  });
  assert.equal(monday.flow.flow[0].do, "report");
  const bill = guess(
    "Cuando llegue una factura muévela a la carpeta Pagos y avísame 3 días antes",
    es,
  ).flow;
  assert.deepEqual(bill.flow[0].ask.words, ["factura", "invoice"]);
  assert.deepEqual(
    bill.flow[0].yes.map((s) => [s.do, s.to ?? s.days]),
    [
      ["extract", undefined],
      ["remind", 3],
      ["move", "Pagos"],
    ],
  );
  const boss = guess("Si escribe jefa@example.test, destácalo", es).flow;
  assert.deepEqual(boss.flow[0].ask, {
    look: "sender",
    words: ["jefa@example.test"],
  });
  assert.deepEqual(
    guess("Avísame si llevo 4 días sin responder", es).flow.when,
    { on: "delay", days: 4 },
  );
  for (const vague of ["Cuando lleguen mis clientes destácalos", "haz algo"]) {
    const { flow, missing } = guess(vague, es);
    assert.ok(missing);
    assert.ok(!everyone(flow));
    assert.deepEqual(
      troubles(flow, true).map((x) => x.code),
      ["words"],
    );
  }
});

test("A proposal is read with care and drawn with its schedule", () => {
  const base = {
    when: "schedule",
    weekdays: [1, "3", 12],
    time: "8:30",
    look: "either",
    steps: ["summary"],
  };
  const p = readProposal(base);
  assert.deepEqual([p.weekdays, p.time], [[1, 3], "08:30"]);
  assert.deepEqual(
    drawn(p, true).flow.map((s) => s.do),
    ["report"],
  );
  assert.equal(readProposal({ ...base, steps: [{ do: "delete" }] }), undefined);
  assert.equal(readProposal({ ...base, when: "always" }), undefined);
  assert.equal(readProposal({ ...base, steps: [] }), undefined);
  const both = drawn(
    readProposal({
      when: "arrival",
      look: "ai",
      question: "¿Es una queja?",
      steps: [{ do: "star" }, { do: "move", to: "Quejas" }, { do: "archive" }],
      otherwise: [{ do: "read" }],
    }),
    true,
  );
  assert.ok(checked({ ...both, ai }));
  assert.deepEqual(
    both.flow[0].yes.map((s) => s.do),
    ["star", "move"],
  );
  assert.equal(both.flow[0].no[0].do, "read");
});
test("A PDF that cannot be read does not stop the automation: the message is used and it is said", async () => {
  const e = engine([{ id: "5", subject: "Factura", from: "pagos" }], {
    body: "Total: 100 EUR. Vence: 2030-02-01",
    files: [{ id: "f", name: "factura.pdf" }],
  });
  const seen = await e.run("preview", {
    plan: {
      es: true,
      when: arrival,
      flow: [ask("q", ["factura"], [{ id: "x", do: "extract" }])],
    },
    message: "5",
    epoch: "1",
  });
  assert.equal(seen.unread, true, String(seen));
  assert.equal(seen.pdf, false);
  assert.deepEqual(
    seen.trail.map((m) => m.id),
    ["q", "x"],
  );
});
test("Turning on a drawing that already exists switched off wakes it, without a copy", async () => {
  const t = engine([row(1, "Hola")]);
  const plan = () => ({
    es: true,
    when: arrival,
    flow: [ask("q", ["factura"], [{ id: "s", do: "star" }])],
  });
  await t.create(plan(), { paused: true });
  assert.equal(t.read().jobs[0].paused, true);
  await t.create(plan());
  assert.equal(t.read().jobs.length, 1);
  assert.equal(!!t.read().jobs[0].paused, false);
});
test("An English sentence states the condition instead of asking it", () => {
  const told = (id, words, look) =>
    sentence(
      {
        es: false,
        when: arrival,
        flow: [ask(id, words, [{ id: "s", do: "star" }], [], look)],
      },
      en,
    );
  assert.match(told("a", ["invoice"], "either"), /, if it says invoice, star/);
  assert.match(told("b", ["ana"], "sender"), /, if it is from ana, star/);
  assert.match(told("d", ["hi"], "subject"), /, if the subject says hi, star/);
  assert.match(told("c", [], "pdf"), /, if it has a PDF, star/i);
});
