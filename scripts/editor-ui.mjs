// SPDX-License-Identifier: Apache-2.0
// Writes one message with everything the editor offers and compares what the
// person sees with the HTML that leaves. Nothing reaches a real server.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { closeStage, openWindow, origin, sent } from "./mail-stage.mjs";

const failures = [];
mkdirSync("screens/editor", { recursive: true });
try {
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(12000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const shot = (name) =>
    page.screenshot({
      path: "screens/editor/" + name + ".png",
      animations: "disabled",
    });
  await page.goto(origin);
  await button("Redactar").click();
  const editor = page.locator(".ProseMirror");
  await editor.waitFor();
  await page.getByLabel("Para", { exact: true }).fill("ana@example.test");
  await page.getByLabel("Asunto", { exact: true }).fill("Plan de la semana");
  const press = (key) => page.keyboard.press(key);
  const type = (text) => page.keyboard.type(text);
  const line = (n) => editor.locator("> div").nth(n);
  await editor.click();
  await type("Hola Ana:");
  await press("Enter");
  // A dash and a space start a list. Enter twice leaves it.
  await type("- Revisar el contrato");
  await press("Enter");
  await type("Llamar a Luis");
  assert.equal(await line(1).getAttribute("data-list"), "bullet");
  assert.equal(await line(2).getAttribute("data-list"), "bullet");
  await press("Enter");
  await press("Enter");
  assert.equal(await line(3).getAttribute("data-list"), null);
  await button("Lista numerada").click();
  await type("Lunes");
  await press("Enter");
  await type("Martes");
  assert.equal(
    await button("Lista numerada").getAttribute("aria-pressed"),
    "true",
  );
  await press("Enter");
  await press("Backspace");
  // A link on words already written.
  await type("Mira la propuesta");
  for (let i = 0; i < 9; i++) await press("Shift+ArrowLeft");
  await button("Enlace").click();
  const address = page.getByLabel("Dirección del enlace");
  await address.fill("no es una web");
  await press("Enter");
  await page.getByText("Revisa la dirección.").waitFor();
  await address.fill("www.example.test/plan");
  await shot("enlace");
  await press("Enter");
  await editor
    .locator('a[href="https://www.example.test/plan"]')
    .getByText("propuesta")
    .waitFor();
  await type(" hoy");
  assert.equal(await editor.locator("a").innerText(), "propuesta");
  await press("Enter");
  await button("Centrar texto").click();
  await type("Centrado");
  await press("Enter");
  await button("Centrar texto").click();
  await button("Cita").click();
  await type("Una cita");
  await press("Enter");
  await press("Enter");
  // Copied from a web page.
  await editor.evaluate((el) => {
    const data = new DataTransfer();
    data.setData(
      "text/html",
      '<ul><li><b>Uno</b></li><li>Dos</li></ul><p>Fin <a href="javascript:bad()">x</a></p><img src="https://x.test/t">',
    );
    data.setData("text/plain", "Uno\nDos\nFin x");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await editor.locator('div[data-list="bullet"] strong').waitFor();
  assert.equal(await editor.locator("img").count(), 0);
  // Undo and redo treat the list like any other change.
  await button("Deshacer").click();
  assert.equal(await editor.locator("strong").count(), 0);
  await button("Rehacer").click();
  await editor.locator('div[data-list="bullet"] strong').waitFor();
  await editor.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("completo");
  const dark = (on) =>
    page
      .locator(".app")
      .first()
      .evaluate((el, on) => el.classList.toggle("dark", on), on);
  await dark(true);
  await shot("completo-oscuro");
  await dark(false);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const dialog = page.locator(".liveEditor[open]");
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "The editor fits at " + width,
    );
    await page.locator(".formatTools").scrollIntoViewIfNeeded();
    await shot("completo-" + width);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await page
    .locator(".liveEditor[open]")
    .getByRole("button", { name: "Enviar", exact: true })
    .click();
  for (let i = 0; i < 200 && !sent.length; i++) await page.waitForTimeout(100);
  assert.equal(sent.length, 1);
  const { html, text } = sent[0];
  assert.match(
    html,
    /<ul [^>]*><li>Revisar el contrato<\/li><li>Llamar a Luis<\/li><\/ul><ol [^>]*><li>Lunes<\/li><li>Martes<\/li><\/ol>/,
  );
  assert.match(
    html,
    /<div>Mira la <a href="https:\/\/www\.example\.test\/plan">propuesta<\/a> hoy<\/div><div style="text-align:center">Centrado<\/div><blockquote [^>]*><div>Una cita<\/div><\/blockquote>/,
  );
  assert.match(html, /<li><strong>Uno<\/strong><\/li><li>Dos<\/li><\/ul>/);
  assert.doesNotMatch(html, /javascript|x\.test\/t/);
  assert.match(
    text,
    /• Revisar el contrato\n• Llamar a Luis\n1\. Lunes\n2\. Martes/,
  );
  assert.match(text, /propuesta \(https:\/\/www\.example\.test\/plan\) hoy/);
  // A saved draft that is only looked at is still there afterwards.
  const tap = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.locator(".liveEditor[open]").waitFor({ state: "detached" });
  await page.locator("#liveWrite").click();
  const open = page.locator(".liveEditor[open]");
  await open.locator(".header-subject input").fill("Solo mirar");
  await open.getByRole("button", { name: "Cerrar", exact: true }).click();
  await tap("Guardar borrador");
  await open.waitFor({ state: "detached" });
  const kept = page.locator("dialog.commandList[open]");
  for (let i = 0; i < 2; i++) {
    await tap("Borradores y salida");
    await kept.getByRole("button", { name: /Solo mirar/ }).click();
    await open.waitFor();
    // Long enough for the automatic save.
    await page.waitForTimeout(700);
    await open.getByRole("button", { name: "Cerrar", exact: true }).click();
    await open.waitFor({ state: "detached" });
  }
  await tap("Borradores y salida");
  await kept.getByRole("button", { name: /Solo mirar/ }).waitFor();
  await page.keyboard.press("Escape");
  // Forwarding takes the original files along.
  await page.locator(".accountPicker select").selectOption("*");
  await page.locator(".liveRow", { hasText: "Factura 2041" }).first().click();
  await page.locator(".liveFile").first().waitFor();
  await page.locator(".liveReader .forwardOne").click();
  await open
    .locator(".filePill")
    .getByText(/detail\.pdf/)
    .waitFor();
  await open.getByRole("button", { name: "Cerrar", exact: true }).click();
  await open.waitFor({ state: "detached" });
  assert.deepEqual(failures, []);
  console.log("Editor journey passed: lists, links, alignment, quote, paste");
} catch (error) {
  console.error(failures);
  throw error;
} finally {
  await closeStage();
}
