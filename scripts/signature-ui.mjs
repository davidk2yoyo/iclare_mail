// SPDX-License-Identifier: Apache-2.0
// Uses one signature with pictures in a second account: with the list, by
// copying its code, and several times in a row. Everything is fictional.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { ask, closeStage, openWindow, origin } from "./mail-stage.mjs";

const failures = [];
mkdirSync("screens/signature", { recursive: true });
try {
  await ask("sync", {
    kind: "smtp",
    address: "ventas@example.test",
    host: "smtp.example.test",
    approvedHost: "smtp.example.test:465",
    password: "fictional",
    enable: true,
  });
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(9000);
  await page.goto(origin);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const box = page.locator(".mailSignature");
  const code = box.locator("textarea");
  async function open(address) {
    await page.reload();
    await button("Ajustes").click();
    await page.getByRole("button", { name: address }).first().click();
    await box.locator("summary").click();
  }
  // Going from one account to another leaves one logo, not a pile of them.
  await open("alex@example.test");
  for (let i = 0; i < 3; i++)
    for (const a of ["ventas@example.test", "alex@example.test"])
      await page.getByRole("button", { name: a }).first().click();
  assert.equal(await page.locator(".logoPicker").count(), 1);
  const paste = async (text) => {
    await code.evaluate((el, text) => {
      el.focus();
      el.select();
      const data = new DataTransfer();
      data.setData("text/plain", text);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, text);
    await page.waitForTimeout(900);
  };
  const count = async () =>
    ((await code.inputValue()).match(/<img/g) ?? []).length;
  /** Pictures really drawn in the preview, once it has had time to draw. */
  async function seen(all = 6) {
    const drawn = box.frameLocator(".signatureReview iframe").locator("img");
    let n = 0;
    for (let i = 0; i < 30 && n !== all; i++) {
      await page.waitForTimeout(100);
      n = await drawn.evaluateAll(
        (list) => list.filter((x) => x.naturalWidth > 1).length,
      );
    }
    return n;
  }
  const notice = () => box.locator("span[role=status]").innerText();

  // A detailed logo and five large icons, each one different.
  const pictures = await page.evaluate(() =>
    Array.from({ length: 6 }, (_, n) => {
      const c = document.createElement("canvas");
      c.width = c.height = 400;
      const x = c.getContext("2d");
      for (let i = 0; i < 1500; i++) {
        x.fillStyle = `hsl(${(i * 37 + n * 60) % 360} 70% 50%)`;
        x.fillRect((i * 53) % 400, (i * 97) % 400, 24, 24);
      }
      return c.toDataURL("image/png");
    }),
  );
  const design =
    '<table cellpadding="0"><tr><td><img src="' +
    pictures[0] +
    '" alt="Logo" width="150"></td><td><strong>Persona Inventada</strong><br>' +
    pictures
      .slice(1)
      .map((p) => '<img src="' + p + '" width="22" height="22">')
      .join("") +
    "</td></tr></table>";

  await open("alex@example.test");
  // The same signature again and again always fits.
  for (let i = 0; i < 3; i++) {
    await paste(design);
    assert.equal(await count(), 6, await notice());
    assert.equal(await notice(), "");
  }
  assert.equal(await seen(), 6);
  await button("Guardar firma").click();
  await box.getByText("Firma guardada.").waitFor();
  const saved = await code.inputValue();
  assert.match(saved, /picture:5/);

  // Its code, copied to another account, finds the pictures by itself.
  await open("ventas@example.test");
  await paste(saved);
  assert.equal(await count(), 6);
  assert.equal(await seen(), 6);
  assert.equal(await notice(), "");

  // The list does the same without copying anything.
  await open("ventas@example.test");
  await box
    .getByLabel("Usar la firma de")
    .selectOption({ label: "alex@example.test" });
  assert.equal(await seen(), 6);
  await box.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  assert.equal(await seen(), 6);
  await page.screenshot({ path: "screens/signature/otra-cuenta.png" });
  await button("Guardar firma").click();
  await box.getByText("Firma guardada.").waitFor();

  // Names that belong to nobody are explained, and show no other picture.
  await paste('<p><img src="picture:0" alt="Ajena"> Otra persona</p>');
  assert.match(await notice(), /no dice dónde están sus imágenes/);
  assert.equal(await count(), 0);
  // The web ones are still offered in every account.
  await paste(
    '<p><img src="https://example.test/a.png" width="22"> Persona</p>',
  );
  await button("Traer imágenes").waitFor();
  assert.deepEqual(failures, []);
  console.log("Signature journey passed in two accounts");
} finally {
  await closeStage();
}
