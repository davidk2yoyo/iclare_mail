// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { back, dayOf, spanIn, validSpan } from "../src/periods.ts";

const now = new Date(2027, 2, 31, 9);
const at = (text) => {
  const v = spanIn(text, now);
  return v && v.since + (v.before ? ">" + v.before : "");
};
test("A period is understood without a model, and only when it is one", () => {
  for (const [text, want] of [
    ["Resume los últimos 3 meses", "2026-12-31"],
    ["resúmeme los correos de los últimos tres meses", "2026-12-31"],
    ["Resume el último mes", "2027-02-28"],
    ["Hazme un resumen del mes pasado", "2027-02-01>2027-03-01"],
    ["Resume este mes", "2027-03-01"],
    ["Resumen de diciembre", "2026-12-01>2027-01-01"],
    ["Resume el correo de enero de 2025", "2025-01-01>2025-02-01"],
    ["resume las últimas 2 semanas", "2027-03-17"],
    ["Resume este año", "2027-01-01"],
    ["Summarize the last two months", "2027-01-31"],
    ["Summarize my mail of January", "2027-01-01>2027-02-01"],
  ])
    assert.equal(at(text), want, text);
  for (const text of [
    "Resume el correo de Ana del último mes",
    "Resume las facturas de diciembre",
    "Resume este correo",
    "¿Qué me dijo Marta el mes pasado?",
    "Resume lo de ana@example.test de este mes",
    "Mueve los correos de diciembre",
    "Resume los últimos 90 meses",
    "Resume hoy",
  ])
    assert.equal(at(text), undefined, text);
});
test("Months end where they should", () => {
  assert.equal(dayOf(back(new Date(2028, 2, 31), 1)), "2028-02-29");
  assert.equal(dayOf(back(new Date(2027, 0, 15), 1)), "2026-12-15");
  assert.ok(validSpan({ since: "2027-01-01", before: "2027-02-01" }, now));
  for (const bad of [
    { since: "2027-04-01" },
    { since: "ayer" },
    { since: "2027-02-01", before: "2027-02-01" },
  ])
    assert.ok(!validSpan(bad, now));
});
