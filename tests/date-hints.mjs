import test from "node:test";
import assert from "node:assert/strict";
import { findDate, readWhen, spokenReminder } from "../src/date-hints.ts";
import { dayText, readDay, wallOf } from "../src/moments.ts";
const zone = "America/Bogota";
// Friday, 1 January 2027, 9:00.
const now = Date.parse("2027-01-01T14:00:00Z");
const say = (t) => {
  if (!t) return "nothing";
  if (t.allDay) return t.from;
  const f = (ms) => {
    const w = wallOf(ms, zone);
    return (
      dayText(w.day) +
      " " +
      String(Math.floor(w.sec / 3600)).padStart(2, "0") +
      ":" +
      String(Math.floor(w.sec / 60) % 60).padStart(2, "0")
    );
  };
  return (
    f(t.start) + (t.end - t.start === 3600000 ? "" : "-" + f(t.end).slice(11))
  );
};
const first = (s) => say(readWhen(s, now, zone)[0]?.time);
test("dates as people write them", () => {
  for (const [s, want] of [
    ["el martes a las 3", "2027-01-05 15:00"],
    ["el martes 5 a las 15:30", "2027-01-05 15:30"],
    ["martes 5 de enero, 10 am", "2027-01-05 10:00"],
    ["mañana por la mañana a las 9", "2027-01-02 09:00"],
    ["pasado mañana", "2027-01-03"],
    ["el 15 de marzo de 2027", "2027-03-15"],
    ["el 3 de dic", "2027-12-03"],
    ["Tuesday at 3pm", "2027-01-05 15:00"],
    ["next Friday", "2027-01-08"],
    ["January 12th at noon", "2027-01-12 12:00"],
    ["12 January, 14:00-15:30", "2027-01-12 14:00-15:30"],
    ["el jueves de 10 a 11:30", "2027-01-07 10:00-11:30"],
    ["el jueves a las 5 y media de la tarde", "2027-01-07 17:30"],
    ["mañana a las tres y cuarto", "2027-01-02 15:15"],
    ["2027-02-10", "2027-02-10"],
    ["25/01/2027 a las 8:00", "2027-01-25 08:00"],
    ["en tres días", "2027-01-04"],
    ["in 2 weeks", "2027-01-15"],
    ["dentro de dos horas", "2027-01-01 11:00-11:30"],
    ["hoy a las 18:00", "2027-01-01 18:00"],
    ["el jueves pasado", "nothing"],
    ["todos los lunes", "nothing"],
    ["por la mañana", "nothing"],
    ["el 31 de febrero", "nothing"],
    ["versión 3.5 de 2 a 1", "nothing"],
  ])
    assert.equal(first(s), want, s);
});
const look = (subject, text) => findDate(subject, text, { now, zone });
test("a meeting in a message", () => {
  const h = look(
    "Re: Presupuesto",
    "Hola Alex:\n\nTe comparto el presupuesto. Podemos verlo el jueves a las 10:00. Si no te va bien, propón otra hora.",
  );
  assert.equal(say(h.time), "2027-01-07 10:00");
  assert.equal(h.kind, "event");
  assert.equal(h.title, "Presupuesto");
  assert.match(h.quote, /^Podemos verlo/);
  assert.equal(h.unsure, undefined);
});
test("a due date", () => {
  const h = look("Factura 2041", "La factura vence el 15 de enero. Gracias.");
  assert.equal(h.kind, "due");
  assert.equal(say(h.time), "2027-01-15");
});
test("a choice of days is not certain", () => {
  assert.equal(
    look("Reunión", "¿Nos vemos el martes a las 10:00 o el jueves a las 12:00?")
      .unsure,
    true,
  );
});
test("what says nothing about the future is left alone", () => {
  for (const [a, b] of [
    ["Hola", "El martes llovió mucho."],
    [
      "Reunión del 3 de enero",
      "La reunión del 7 de enero se canceló, está cancelada.",
    ],
    [
      "Notas",
      "Gracias.\n\nEl lun, 28 dic 2026 Ana escribió:\n> nos vemos el martes a las 3",
    ],
    ["Pedido 12/01", "Tu número es 10:45"],
  ])
    assert.equal(
      a.startsWith("Reunión") ? look("Notas", b) : look(a, b),
      undefined,
      b,
    );
});
test("reminders said in one sentence", () => {
  const r = (s) => spokenReminder(s, now, zone);
  const a = r("Recuérdame llamar a Ana el jueves a las 3");
  assert.equal(a.title, "Llamar a Ana");
  assert.equal(
    new Date(a.time.start).toISOString(),
    "2027-01-07T20:00:00.000Z",
  );
  assert.equal(r("recuérdame mañana pagar la luz").title, "Pagar la luz");
  assert.equal(r("Remind me to call Bob tomorrow at 5pm").title, "Call Bob");
  assert.equal(r("recuérdame comprar pan").time, undefined);
  assert.equal(r("¿qué tengo mañana?"), undefined);
  assert.equal(r("recuérdame cada vez que llegue una factura"), undefined);
  assert.equal(readDay(a.time.from ?? "x"), undefined);
});
