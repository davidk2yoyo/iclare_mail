// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { app, closeStage, openWindow, origin } from "./mail-stage.mjs";

const failures = [];
const dir = "screens/042";
mkdirSync(dir, { recursive: true });
try {
  const { page } = await openWindow("light", failures);
  const snap = await (
    await app.request(
      new Request(origin + "/api/mail/inbox", { headers: { "x-iclare": "1" } }),
    )
  ).json();
  const alex = snap.accounts.find(
    (a) => a.address === "alex@example.test" && a.kind === "imap",
  );
  const sales = snap.accounts.find((a) => a.address === "ventas@example.test");
  const message = snap.windows[sales.id].rows[0];
  await page.addInitScript((id) => {
    localStorage.setItem("mail.active", id);
    sessionStorage.setItem("mail.view." + id, "mail");
  }, alex.id);
  await page.route("**/api/mail/arrivals", (route) =>
    route.fulfill({
      json: [
        {
          key: "example",
          id: sales.id,
          message: message.id,
          epoch: snap.windows[sales.id].epoch,
          at: Date.now(),
          subject: "Aviso de la cuenta Ventas",
          account: sales.address,
        },
      ],
    }),
  );
  page.setDefaultTimeout(27000);
  await page.goto(origin, { timeout: 45000 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const shot = (name) =>
    page.screenshot({
      path: dir + "/" + name + ".png",
      animations: "disabled",
    });
  await button("Avisos de correo").click();
  await page.locator(".arrivalCenter .arrivalItem").first().waitFor();
  await shot("avisos");
  await page.locator(".arrivalCenter .arrivalItem").first().click();
  await page
    .locator(".liveReader h2")
    .filter({ hasText: message.subject })
    .waitFor();
  assert.equal(
    await page.locator(".accountPicker select").inputValue(),
    sales.id,
  );

  await button("Ajustes").first().click();
  await page
    .getByRole("button", { name: "alex@example.test", exact: false })
    .first()
    .click();
  await page.locator(".mailSignature summary").click();
  await button("HTML").click();
  await page
    .getByLabel("Firma", { exact: true })
    .fill("<p><b>Alex Rivera</b><br>Estudio Norte</p>");
  await page
    .locator(".signatureUpload input")
    .setInputFiles("public/brand/app-512.png");
  await page.locator(".signatureReview img").waitFor();
  await button("Guardar firma").click();
  await page.getByText("Firma guardada.").waitFor();
  await shot("firma");

  await button("Mis respuestas").first().click();
  await page.setViewportSize({ width: 760, height: 520 });
  const target = page.getByLabel("Siempre haz esto", { exact: true });
  await target.scrollIntoViewIfNeeded();
  await target.fill("Responder en dos párrafos");
  await page.getByLabel(/Horario, dirección/).scrollIntoViewIfNeeded();
  await button("Guardar cambios").click();
  await shot("respuestas");

  await page.setViewportSize({ width: 1360, height: 860 });
  await page
    .locator(".settingsTabs")
    .getByRole("button", { name: "Contactos", exact: true })
    .click();
  await page.locator(".contactsPage select").selectOption(alex.id);
  await button("Nuevo contacto").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Ana Gómez");
  await page.getByLabel("Correo", { exact: true }).fill("ana@example.test");
  await page.getByLabel("Grupo", { exact: true }).fill("Clientes");
  await page.getByLabel("Favorito", { exact: true }).check();
  await button("Guardar contacto").click();
  await page.locator(".contactList").getByText("Ana Gómez").waitFor();
  await page.locator(".contactsPage select").selectOption(sales.id);
  await page.getByText("Tu libreta está vacía.").waitFor();
  await page.locator(".contactsPage select").selectOption(alex.id);
  await page.locator(".contactList").getByText("Ana Gómez").waitFor();
  await page.getByRole("button", { name: /Ana Gómez/ }).click();
  await shot("contactos");
  assert.deepEqual(failures, []);
  console.log(
    "Arrival routing, HTML signature with logo, replies scrolling and scoped address books passed.",
  );
} catch (error) {
  console.error(failures);
  throw error;
} finally {
  await closeStage();
}
