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
  await button("Texto").click();
  const field = page.getByLabel("Firma", { exact: true });
  await field.fill(
    "Alex Rivera\nEstudio Norte\nalex@example.test · www.example.test",
  );
  // A real photo is far heavier than what a message should carry.
  const photo = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const draw = canvas.getContext("2d");
    const image = draw.createImageData(1600, 1200);
    for (let i = 0; i < image.data.length; i += 4) {
      const x = (i / 4) % 1600,
        y = i / 6400;
      const near = Math.hypot(x - 800, y - 560) < 430;
      image.data[i] = (near ? 225 : 40) + Math.random() * 25;
      image.data[i + 1] = (near ? 170 : 96) + Math.random() * 25;
      image.data[i + 2] = (near ? 130 : 190) + Math.random() * 25;
      image.data[i + 3] = 255;
    }
    draw.putImageData(image, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
  });
  await page.locator(".signatureLayout input[type=file]").setInputFiles({
    name: "retrato.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(photo, "base64"),
  });
  const drawn = page.frameLocator(".signatureReview iframe");
  await drawn.locator("td img").waitFor();
  const box = async (of) => {
    const b = await of.boundingBox();
    return b;
  };
  // Beside the text, at the chosen size.
  const image = await box(drawn.locator("td img")),
    name = await box(drawn.getByText("Alex Rivera"));
  assert.ok(image.x + image.width < name.x);
  assert.equal(Math.round(image.width), 96);
  await button("Redonda").click();
  await drawn.locator('img[src^="data:image/png"]').waitFor();
  await shot("firma-foto");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator(".signatureReview").scrollIntoViewIfNeeded();
  assert.ok(
    await page
      .locator(".mailSignature")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  await shot("firma-foto-estrecho");
  await page.setViewportSize({ width: 1360, height: 860 });
  await button("Guardar firma").click();
  await page.getByText("Firma guardada.").waitFor();
  // Written as text, it opens as text again.
  assert.match(await field.inputValue(), /^Alex Rivera\nEstudio Norte/);
  await button("Quitar foto").click();
  // A signature copied from another program keeps its design and pictures.
  const small = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 60;
    const draw = canvas.getContext("2d");
    draw.fillStyle = "#2563eb";
    draw.arc(30, 30, 28, 0, 7);
    draw.fill();
    return canvas.toDataURL("image/png");
  });
  const copied = (html, text) =>
    field.evaluate(
      (el, [html, text]) => {
        el.select();
        const data = new DataTransfer();
        data.setData("text/html", html);
        data.setData("text/plain", text);
        el.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [html, text],
    );
  await field.fill("Ana <ana@example.test>\nver web hoy");
  await field.evaluate((el) => {
    const at = el.value.indexOf("web");
    el.setSelectionRange(at, at + 3);
    const data = new DataTransfer();
    data.setData("text/html", '<a href="https://example.test/">web</a>');
    data.setData("text/plain", "web");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await drawn.locator('a[href="https://example.test/"]').waitFor();
  assert.match(
    await drawn.locator("body").innerText(),
    /Ana <ana@example\.test>\s+ver web hoy/,
  );
  await copied(
    "<html><head><style>" +
      "p{color:red}".repeat(6000) +
      "</style></head><body>" +
      signature.replace(
        "norte.",
        'norte.<img src="' +
          small +
          '" width="40"><img src="https://pictures.example.test/a.png?x=1&amp;y=2">',
      ) +
      "</body></html>",
    "norte. Alex Rivera",
  );
  await drawn.locator('img[width="40"]').waitFor();
  assert.match(await field.inputValue(), /src="picture:0"/);
  // The one on the web waits for the person.
  assert.equal(await drawn.locator("img").count(), 1);
  await page.getByText(/en pictures\.example\.test/).waitFor();
  assert.ok(await button("Guardar firma").isDisabled());
  // Looking at the words alone does not lose the design.
  const code = await field.inputValue();
  await button("Texto").click();
  await button("HTML").click();
  assert.equal(await field.inputValue(), code);
  await shot("firma-web");
  let asked;
  await page.route("**/api/mail/signature-pictures", (route) => {
    asked = route.request().postDataJSON().urls;
    return route.fulfill({ json: { pictures: [small] } });
  });
  await button("Traer imágenes").click();
  await drawn.locator("img").nth(1).waitFor();
  assert.deepEqual(asked, ["https://pictures.example.test/a.png?x=1&y=2"]);
  assert.equal(await button("Traer imágenes").count(), 0);
  await page
    .locator(".signatureLayout input[type=file]")
    .setInputFiles("public/brand/app-512.png");
  await drawn.locator("img").nth(2).waitFor();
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
