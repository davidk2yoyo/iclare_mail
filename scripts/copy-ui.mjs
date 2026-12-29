// The saved mail works in the window: instant, offline, full and cleared.
// node scripts/copy-ui.mjs → screens/copy
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import {
  app,
  ask,
  closeStage,
  network,
  openWindow,
  origin,
  servers,
} from "./mail-stage.mjs";
const failures = [];
mkdirSync("screens/copy", { recursive: true });
let page;
try {
  ({ page } = await openWindow("light", failures));
  const shot = (name) =>
    page.screenshot({
      path: "screens/copy/" + name + ".png",
      animations: "disabled",
    });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const row = (t) => page.locator(".liveRow", { hasText: t }).first();
  const rail = page.locator(".folderRail");
  await page.goto(origin);
  await page.locator(".accountPicker select").selectOption("*");
  await row("Presupuesto").waitFor();
  await page.getByText("Guardado en tu PC").waitFor({ timeout: 30000 });

  // A slow server no longer delays the screen.
  network.delay = 2500;
  let began = Date.now();
  await rail.getByText("Facturas").click();
  await row("semana 8").waitFor();
  const folder = Date.now() - began;
  began = Date.now();
  await row("semana 3").click();
  await page.locator(".liveBody", { hasText: "Te comparto" }).waitFor();
  const message = Date.now() - began;
  // Less than the server takes, also on a slow machine.
  assert.ok(folder < 2000, "folder " + folder);
  assert.ok(message < 2000, "message " + message);
  network.delay = 0;

  // Without a connection everything saved still opens.
  network.down = true;
  await rail.getByText("Clientes").click();
  await row("semana 5").waitFor();
  await page.getByText("Sin conexión. Ves el correo guardado").waitFor();
  await row("semana 2").click();
  await page.locator(".liveBody", { hasText: "Te comparto" }).waitFor();
  await page.locator(".folderRail").getByText("Todas las entradas").click();
  await row("Presupuesto").waitFor();
  await page.locator(".liveFind input").fill("calendario nuevo");
  await page.keyboard.press("Enter");
  await row("Cambios en el calendario").waitFor();
  // The result stays after the server fails to answer.
  await page.getByText("Buscando también en el servidor").waitFor({
    state: "detached",
  });
  await page.getByText("Sin conexión. Ves el correo guardado").waitFor();
  assert.equal(await page.locator(".liveRow").count(), 1);
  await shot("sin-conexion");
  await button("Quitar búsqueda").click();
  network.down = false;

  // New mail joins the copy on its own, without reading it on the server.
  const invoices = servers["alex@example.test"].boxes.get("Facturas");
  await rail.getByText("Facturas").click();
  await row("semana 8").waitFor();
  invoices.messages.push({
    ...invoices.messages[0],
    uid: invoices.next++,
    subject: "Factura recién llegada",
    date: Date.now(),
    flags: new Set(),
  });
  await ask("copy", { op: "now" });
  await row("Factura recién llegada").waitFor({ timeout: 26000 });
  assert.equal(invoices.messages.at(-1).flags.size, 0);

  // Reaching the limit warns and deletes nothing.
  const real = app.request;
  let full = true;
  app.request = async (req) => {
    const res = await real(req);
    if (!full || !req.url.endsWith("/api/mail/copy") || !res.ok) return res;
    const body = await res.json();
    if (body.limit > 1000) full = false;
    return Response.json(full ? { ...body, full: "limit" } : body);
  };
  await page.reload();
  await page.getByText("El correo guardado llegó a 1 GB").waitFor();
  await page.getByText("No se borró nada").waitFor();
  await shot("lleno");
  await button("Permitir 2 GB").click();
  await page.locator(".copyFull").waitFor({ state: "detached" });
  app.request = real;

  // Settings: pause, limit and delete.
  await button("Ajustes").click();
  await button("Correo guardado").click();
  const setting = (name) =>
    page.locator(".settingRow", { hasText: name }).locator("select, input");
  assert.equal(await setting("Espacio máximo").inputValue(), "2000");
  await setting("Descargar desde").selectOption("6");
  await setting("Guardar el correo aquí").uncheck();
  await page.getByText("En pausa").first().waitFor();
  await button("Borrar esta copia").click();
  await page.getByText("Copia borrada.").waitFor();
  await page.locator(".spaceUsed b", { hasText: /^0/ }).waitFor();
  await shot("pausado");
  await button("Bandeja").click();
  await row("Presupuesto").waitFor();
  await rail.getByText("Viajes").click();
  await page.getByText("Esta carpeta está vacía.").waitFor();
  await page.getByText("Sin guardar en tu PC").waitFor();
  // Turning it on again downloads everything.
  await button("Ajustes").click();
  await button("Correo guardado").click();
  await setting("Guardar el correo aquí").check();
  await button("Comprobar ahora").click();
  await page
    .getByText(/listos para leer/)
    .first()
    .waitFor({ timeout: 15000 });
  assert.equal(await setting("Descargar desde").inputValue(), "6");
  assert.deepEqual(failures, []);
  console.log(
    `Saved mail journey passed · folder ${folder} ms, message ${message} ms with a 2.5 s server`,
  );
} catch (e) {
  await page?.screenshot({ path: "screens/copy/error.png" });
  console.error(failures);
  throw e;
} finally {
  await closeStage();
}
