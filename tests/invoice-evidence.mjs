import { test } from "node:test";
import assert from "node:assert/strict";
import { evidence } from "../src/evidence.ts";
import { documentText } from "../server/mail/pdf.mjs";
test("Totals use decimal minor units and conflicting amounts remain reviewable", () => {
  const p = evidence(
    "Emisor: Tienda\nSubtotal: COP 1.200,00\nIVA: 160,20\nDescuento: 10\nTotal: COP 1.350,20\nVence: 29/02/2028",
  );
  assert.equal(p.check, "balanced");
  assert.equal(p.due, "2028-02-29");
  assert.equal(p.total, "1350.20");
  assert.equal(p.currency, "COP");
  const invalid = evidence(
    "Subtotal: USD 1,230.80 Tax: 10.02 Total: USD 1,240.83",
  );
  assert.equal(invalid.check, "mismatch");
  assert.equal(invalid.computed, "1240.82");
  for (const sample of [
    "Total: 17.123,456 USD",
    "Total: 99 COP Total: 90 COP",
    "Total: EUR 1,234.56 USD",
    "Total: 1,2,3.00",
    "Subtotal 3 EUR Total 3 GBP",
  ]) {
    const p = evidence(sample);
    assert.equal(p.check, "ambiguous", sample);
    assert.equal(p.total, "");
    assert.ok(p.quote);
  }
  assert.equal(
    evidence("Subtotal: 0.10 Tax: 0.20 Total: 0.30").check,
    "balanced",
  );
});
test("Tax rates are not amounts and unlisted charges never raise a false alarm", () => {
  for (const [sample, check] of [
    ["Subtotal: 100.000 IVA 19%: 19.000 Total: 119.000 COP", "balanced"],
    ["Subtotal 100 USD IVA (19%) 19 USD Total 119 USD", "balanced"],
    ["Subtotal: 100 Tax 8.25%: 8.25 Total: 108.25", "balanced"],
    ["Subtotal: 100 IVA 19%: 19 Total: 120", "mismatch"],
    ["Subtotal 100 Retención 10 Total 90 COP", ""],
    ["Subtotal: 100 IVA 19% incluido Total: 119", ""],
  ])
    assert.equal(evidence(sample).check, check, sample);
});
test("Only bounded UTF-8 text attachments are decoded as plain data", async () => {
  const file = (v) => ({
    name: "detail.csv",
    data: Buffer.from(v).toString("base64"),
  });
  assert.equal(
    await documentText(file("Total;22 EUR\n=A1")),
    "Total;22 EUR\n=A1",
  );
  await assert.rejects(documentText(file([0xff, 0xfe])));
  await assert.rejects(documentText(file("x".repeat(270000))));
  await assert.rejects(documentText(file("x\0x")));
});
