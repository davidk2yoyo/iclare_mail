// SPDX-License-Identifier: Apache-2.0
// Personalised messages: reading a list without guessing, filling each
// message, and one approval for all. People and addresses are fictional.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import {
  fieldsIn,
  fill,
  fillLines,
  gaps,
  readFile,
  readPeople,
  withoutPeople,
} from "../src/people.ts";
import { letters } from "../server/mail/letters.mjs";
import { outgoing } from "../server/mail/outgoing.mjs";

const brief = (list) => list.map((p) => [p.to, p.name, p.company].join("|"));
test("A pasted list is read in the usual ways and nothing is invented", () => {
  assert.deepEqual(
    brief(
      readPeople(
        "Nombre\tEmpresa\tCorreo\tCiudad\nAna Ruiz\tNorte SL\tana@example.test\tCali\nLuis\t\tluis@example.test\t",
      ),
    ),
    ["ana@example.test|Ana Ruiz|Norte SL", "luis@example.test|Luis|"],
  );
  const [ana] = readPeople("correo;ciudad\nana@example.test;Cali");
  assert.deepEqual([ana.name, ana.more], ["", { ciudad: "Cali" }]);
  assert.deepEqual(
    brief(
      readPeople(
        "- Ana Ruiz <ana@example.test>, Norte SL\nluis@example.test, Luis, Sur\n\nsolo@example.test\nsin correo",
      ),
    ),
    [
      "ana@example.test|Ana Ruiz|Norte SL",
      "luis@example.test|Luis|Sur",
      "solo@example.test||",
    ],
  );
  assert.deepEqual(
    brief(
      readPeople(
        "Ana <ana@example.test>, luis@example.test; Eva <eva@example.test>",
      ),
    ),
    ["ana@example.test|Ana|", "luis@example.test||", "eva@example.test|Eva|"],
  );
  assert.deepEqual(
    brief(
      readPeople('nombre,apellido,email\n"Ruiz, Ana",Paz,ana@example.test'),
    ),
    ["ana@example.test|Ruiz, Ana Paz|"],
  );
  assert.equal(
    withoutPeople(
      "Felicita la Navidad\nAna, ana@example.test\nluis@example.test",
    ),
    "Felicita la Navidad",
  );
});

function zip(files) {
  const parts = [],
    index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name),
      data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, n, data);
    index.push(entry, n);
    at += 30 + n.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}
test("Excel and CSV files give the same people", async () => {
  const sheet = zip({
    "xl/sharedStrings.xml":
      "<sst><si><t>Nombre</t></si><si><t>Correo</t></si><si><r><t>Ana </t></r><r><t>Ruiz &amp; Co</t></r></si></sst>",
    "xl/worksheets/sheet1.xml":
      '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row><c r="A2" t="s"><v>2</v></c><c r="C2" t="inlineStr"><is><t>ana@example.test</t></is></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(brief(await readFile(new Blob([sheet]))), [
    "ana@example.test|Ana Ruiz & Co|",
  ]);
  const old = Buffer.from("Nombre;Correo\r\nIñigo;i@example.test", "latin1");
  assert.deepEqual(brief(await readFile(new Blob([old]))), [
    "i@example.test|Iñigo|",
  ]);
  await assert.rejects(readFile(new Blob([Buffer.from("PK\x03\x04basura")])));
  await assert.rejects(readFile(new Blob([Buffer.from([0, 1, 2, 0])])));
});

const ana = {
  to: "a@example.test",
  name: "Ana Ruiz",
  company: "",
  more: { ciudad: "Cali" },
};
test("Each gap is filled from the list, from the alternative, or stays visible", () => {
  const text = "Hola {{primer nombre}} de {{Empresa}} en {{ Ciudad }}";
  assert.deepEqual(fieldsIn(text), ["first", "company", "ciudad"]);
  assert.deepEqual(gaps(ana, fieldsIn(text), {}), ["company"]);
  assert.equal(
    fill(text, ana, { company: "tu equipo" }),
    "Hola Ana de tu equipo en Cali",
  );
  assert.match(fill(text, ana), /\{\{Empresa\}\}/);
  // What a list says is text. It cannot add fields or design.
  const odd = { ...ana, name: "{{empresa}} <b>" };
  assert.deepEqual(fillLines([[{ text: "{{nombre}}", bold: true }]], odd, {}), [
    [{ text: "{{empresa}} <b>", bold: true }],
  ]);
});

const id = "fedcbafedcba",
  batch = "a".repeat(32);
function stage(
  deliver = async (d) => ({ accepted: d.to, rejected: [] }),
  remember = true,
) {
  const kept = new Map(),
    sent = [];
  const store = {
    feature: (n, k) => structuredClone(kept.get(n + k)),
    writeFeature: (n, k, v) => kept.set(n + k, structuredClone(v)),
  };
  const accounts = new Map([
    [
      id,
      {
        kind: "smtp",
        remember,
        address: "alex@example.test",
        host: "smtp.example.test",
      },
    ],
  ]);
  const queue = outgoing(
    store,
    accounts,
    async (_, __, { draft }) => {
      sent.push(draft);
      return deliver(draft);
    },
    async () => {},
  );
  const book = letters(store, accounts, () => queue);
  const people = (n) =>
    Array.from({ length: n }, (_, i) => ({
      to: "p" + i + "@example.test",
      name: "P" + i,
      subject: "Feliz año",
      text: "Hola P" + i,
    }));
  const send = (messages, more) =>
    book.run({
      id,
      op: "send",
      batch,
      name: "Navidad",
      confirm: true,
      count: messages.length,
      at: 0,
      messages,
      ...more,
    });
  return {
    sent,
    kept,
    queue,
    people,
    send,
    run: (op, more) => book.run({ id, op, ...more }),
  };
}
test("Fifty people get one message each, apart and never twice", async () => {
  const t = stage();
  t.send(t.people(50));
  // The same approval again, as after a lost answer.
  t.send(t.people(50));
  const times = t.queue
    .peek(id)
    .items.map((i) => i.at)
    .sort((a, b) => a - b);
  assert.equal(times.length, 50);
  assert.ok(times.every((v, i) => !i || v - times[i - 1] === 20000));
  const start = Date.now();
  for (let now = start; now < start + 1100000; now += 5000)
    await t.queue.tick(now);
  assert.equal(t.sent.length, 50);
  assert.ok(
    t.sent.every((m) => m.to.length === 1 && !m.cc.length && !m.bcc.length),
  );
  assert.equal(new Set(t.sent.map((m) => m.to[0])).size, 50);
  const [b] = t.run("list").batches;
  assert.ok(b.people.every((p) => p.state === "sent"));
});
test("Nothing leaves when one message is not ready or the approval differs", () => {
  const t = stage();
  const two = t.people(2);
  for (const [messages, more] of [
    [[two[0], { ...two[1], text: "Hola {{nombre}}" }]],
    [[two[0], { ...two[1], to: "P0@example.test" }]],
    [[two[0], { ...two[1], to: "x@example.test, y@example.test" }]],
    [two, { confirm: false }],
    [two, { count: 3 }],
    [two, { at: Date.now() - 1000 }],
    [t.people(51)],
    [[]],
  ])
    assert.throws(() => t.send(messages, more));
  assert.equal(t.queue.peek(id).items.length, 0);
  assert.equal(t.run("list").batches.length, 0);
});
test("The rest can be stopped, and continues only after another approval", async () => {
  const t = stage();
  t.send(t.people(4));
  await t.queue.tick(Date.now() + 13000);
  assert.equal(t.sent.length, 1);
  const states = (s) => s.batches[0].people.map((p) => p.state);
  assert.deepEqual(states(t.run("stop", { batch })), [
    "sent",
    "stopped",
    "stopped",
    "stopped",
  ]);
  for (let i = 0; i < 10; i++) await t.queue.tick(Date.now() + 20000 * i);
  assert.equal(t.sent.length, 1);
  assert.deepEqual(states(t.run("list"))[1], "stopped");
  assert.throws(() => t.run("again", { batch, count: 3 }));
  assert.throws(() => t.run("again", { batch, count: 2, confirm: true }));
  t.run("again", { batch, count: 3, confirm: true });
  const start = Date.now();
  for (let now = start; now < start + 90000; now += 5000)
    await t.queue.tick(now);
  assert.equal(t.sent.length, 4);
  // The computer slept: what is late returns to Drafts instead of leaving.
  const late = stage();
  late.send(late.people(2));
  await late.queue.tick(Date.now() + 3600000);
  await late.queue.tick(Date.now() + 3600000);
  assert.equal(late.sent.length, 0);
  assert.deepEqual(states(late.run("list")), ["draft", "draft"]);
});
test("A message is saved to use again, with its list", () => {
  const t = stage();
  const today = stage(undefined, false);
  const model = {
    id: "b".repeat(32),
    name: "Navidad",
    subject: "Feliz año",
    text: "Hola {{nombre}}",
    people: [ana],
    instead: { company: "tu equipo" },
  };
  t.run("save", { model });
  assert.equal(
    t.run("save", { model: { ...model, name: "Año nuevo" } }).models.length,
    1,
  );
  assert.equal(t.run("list").models[0].people[0].more.ciudad, "Cali");
  assert.throws(() => t.run("save", { model: { ...model, name: " " } }));
  // An account used only for today keeps nothing on the computer.
  assert.equal(t.kept.has("letters" + id), true);
  today.run("save", { model });
  assert.equal(today.run("list").models.length, 1);
  assert.equal(today.kept.has("letters" + id), false);
  assert.equal(t.run("forget", { model: model.id }).models.length, 0);
});
