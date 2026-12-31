// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import {
  app,
  ask,
  network,
  closeStage,
  openWindow,
  origin,
} from "./mail-stage.mjs";

const signature =
  '<table cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;font-size:13px;color:#334155"><tr><td style="padding-right:18px"><span style="font-size:25px;font-weight:bold;color:#2563eb">norte.</span></td><td style="border-left:2px solid #2563eb;padding-left:18px"><strong style="font-size:17px;color:#0f172a">Alex Rivera</strong><br><a href="https://example.test" style="color:#2563eb;text-decoration:none">Estudio Norte</a></td></tr></table>';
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
    if (window !== top) return;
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
  await page.getByLabel("Firma", { exact: true }).fill(signature);
  await page
    .locator(".signatureUpload input")
    .setInputFiles("public/brand/app-512.png");
  const drawn = page.frameLocator(".signatureReview iframe");
  await drawn.locator("img").waitFor();
  // The preview keeps the whole look: sizes, spaces and the line in between.
  assert.deepEqual(
    await drawn
      .getByText("Alex Rivera")
      .evaluate((e) => [
        getComputedStyle(e).fontSize,
        getComputedStyle(e.closest("td")).borderLeft,
        getComputedStyle(e.closest("td")).paddingLeft,
      ]),
    ["17px", "2px solid rgb(37, 99, 235)", "18px"],
  );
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
  const input = {
    mode: "all",
    from: "lucia@example.test",
    label: "Clientes",
    name: "Etiquetar correos de Lucía",
  };
  const { ticket } = await ask("filters", {
    id: alex.id,
    op: "preview",
    input,
  });
  const list = await ask("filters", {
    id: alex.id,
    op: "activate",
    ticket,
    confirm: true,
  });
  assert.ok(list.rules.some((rule) => rule.input.name === input.name));
  network.down = true;
  await page
    .locator(".settingsTabs")
    .getByRole("button", { name: "Filtros", exact: true })
    .click();
  const filters = page.locator("dialog.filterCenter");
  // The last opened inbox was Sales. Its registry must not include Alex’s rule.
  const account = filters.getByLabel("Cuenta", { exact: true });
  assert.equal(await account.inputValue(), sales.id);
  assert.equal(await filters.getByText(input.name, { exact: true }).count(), 0);
  await account.selectOption(alex.id);
  await filters.getByText(input.name, { exact: true }).waitFor();
  await filters.getByRole("button", { name: "Pausar", exact: true }).click();
  await filters.getByText("En pausa", { exact: false }).first().waitFor();
  await shot("filtros");
  await filters.getByRole("button", { name: "Historial", exact: true }).click();
  await filters.getByText("Cambios en las reglas", { exact: true }).waitFor();
  network.down = false;
  await filters
    .getByRole("button", { name: "Ver automatizaciones", exact: true })
    .click();
  await page.locator(".spaceStudio .flows").waitFor();
  assert.equal(
    await page.locator(".accountPicker select").inputValue(),
    alex.id,
  );
  assert.deepEqual(failures, []);
  console.log(
    "Arrival routing, HTML signature with logo, replies scrolling scoped address books and offline filter registry passed.",
  );
} catch (error) {
  console.error(failures);
  throw error;
} finally {
  await closeStage();
}
