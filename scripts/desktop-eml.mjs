// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { closeStage, openWindow, origin, servers } from "./mail-stage.mjs";
const failures = [];
let testPage;
mkdirSync("screens/eml", { recursive: true });
try {
  const original = [
    "From: Sara Vega <sara@example.test>",
    "To: Alex <alex@example.test>",
    "Subject: Confirmación de la propuesta",
    "Date: Tue, 10 Dec 2024 12:00:00 +0000",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=utf-8",
    "",
    '<h2>Propuesta aprobada</h2><p>Hola, Alex.</p><p>El equipo aprobó el proyecto. ¿Nos vemos el martes para revisar el calendario?</p><p>Gracias,<br>Sara</p><img src="https://tracker.invalid/track"><script>throw Error("unsafe")</script>',
    "",
  ].join("\r\n");
  const server = servers["alex@example.test"];
  const item = server.boxes
    .get("INBOX")
    .messages.find((m) => m.subject.includes("Presupuesto"));
  item.eml = original;
  item.body =
    "Tu equipo compartió una actualización.\n\n[vc]: #" +
    "abc9_".repeat(95) +
    "\n\nMensaje original adjunto para contexto.";
  const { page } = await openWindow("light", failures);
  testPage = page;
  page.setDefaultTimeout(20000);
  page.on("request", (r) => {
    if (r.url().includes("tracker.invalid")) failures.push("tracker");
  });
  const boot = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/mail\/(inbox|status)$/.test(path)) boot.push(path);
  });
  await page.goto(origin);
  const picker = page.locator(".accountPicker select");
  await picker.waitFor();
  assert.deepEqual(boot, ["/api/mail/inbox"]);
  const options = await picker
    .locator("option")
    .evaluateAll((o) => o.map((x) => [x.label, x.value]));
  await page.evaluate(
    (items) =>
      items.forEach(([, id]) =>
        sessionStorage.setItem("mail.view." + id, "mail"),
      ),
    options,
  );
  let proceed;
  const barrier = new Promise((resolve) => {
    proceed = resolve;
  });
  let paused = 0;
  await page.route("**/api/mail/inbox", async (r) => {
    paused++;
    await barrier;
    await r.fallback();
  });
  try {
    for (const [label, expected, other] of [
      ["ventas@example.test", "Avance del proyecto", "Presupuesto"],
      ["alex@example.test", "Presupuesto", "Avance del proyecto"],
    ]) {
      await picker.selectOption({ label });
      await page.locator(".liveRow", { hasText: expected }).first().waitFor();
      assert.equal(
        await page.locator(".liveRow", { hasText: other }).count(),
        0,
      );
      assert.equal(await page.locator(".mailSplit > .liveEmpty").count(), 0);
    }
    assert.ok(paused > 0);
  } finally {
    proceed();
  }
  const row = page.locator(".liveRow", { hasText: "Presupuesto" }).first();
  await row.click();
  await page.locator(".emlFile").waitFor();
  const marker = page.locator(".mailMetadata summary");
  await marker.waitFor();
  assert.equal(await page.locator(".mailMetadata code").isVisible(), false);
  await marker.click();
  assert.equal(await page.locator(".mailMetadata code").isVisible(), true);
  await marker.click();
  const shot = async (name) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "screens/eml/" + name + ".png",
      animations: "disabled",
    });
  };
  await shot("reader");
  assert.equal(server.log.filter((x) => x.includes("[2]")).length, 0);
  await page.getByRole("button", { name: /Ver correo/ }).click();
  const panel = page.locator("dialog.emlPreview");
  const sheet = panel.frameLocator("iframe");
  await sheet.getByText("Propuesta aprobada").waitFor();
  assert.equal(await panel.locator("iframe").count(), 1);
  assert.equal(
    await panel.locator("iframe").getAttribute("sandbox"),
    "allow-scripts",
  );
  assert.equal(
    await sheet.locator("body :is(img[src],script,iframe)").count(),
    0,
  );
  // The window also hears its keys from inside the message.
  await sheet.getByText("Propuesta aprobada").click();
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Ver correo/ }).click();
  await sheet.getByText("Propuesta aprobada").waitFor();
  assert.ok(
    await page.getByRole("button", { name: "Descargar original.eml" }).count(),
  );
  await shot("light");
  await panel.getByText("Texto simple").click();
  await panel.locator(".liveBody").waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Modo oscuro", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: /Ver correo/ }).click();
  await panel.waitFor();
  await shot("dark");
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await panel.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
    await shot(String(width));
  }
  assert.deepEqual(failures, []);
  console.log(
    "Account switches while inbox blocked, metadata disclosure and protected EML preview passed",
  );
} catch (error) {
  console.error(failures);
  await testPage?.screenshot({ path: "screens/eml/error.png" });
  throw error;
} finally {
  await closeStage();
}
