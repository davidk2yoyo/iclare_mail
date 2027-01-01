// Pictures of every main screen with fictional mail.
// node scripts/mail-tour.mjs → screens/tour
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { closeStage, openWindow, origin } from "./mail-stage.mjs";
const failures = [];
mkdirSync("screens/tour", { recursive: true });
/** One window for each theme, at the same time. */
async function tour(theme) {
  const { context, page } = await openWindow(theme, failures);
  const shot = async (name) => {
    await page.waitForTimeout(160);
    await page.screenshot({
      path: "screens/tour/" + theme + "-" + name + ".png",
      animations: "disabled",
    });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (wide > 0) failures.push(theme + " " + name + " overflows " + wide);
  };
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const row = (t) => page.locator(".liveRow", { hasText: t }).first();
  await page.goto(origin);
  await page.locator(".accountPicker select").selectOption("*");
  await row("Presupuesto").waitFor();
  await page.locator(".folderRail").getByText("Facturas").waitFor();
  await page.getByText("Guardado en tu PC").waitFor({ timeout: 30000 });
  await shot("01-todas");
  await row("Factura 2041").hover();
  await shot("02-encima");
  await row("Notas de la reunión").click();
  await page.locator(".liveBody").waitFor();
  await shot("03-lectura");
  await page.locator(".liveReader").evaluate((el) => (el.scrollTop = 9999));
  await shot("04-lectura-final");
  await page.locator(".folderRail").getByText("Facturas").click();
  await row("semana 8").waitFor();
  await shot("05-carpeta");
  await page.locator(".messageLine").first().hover();
  await page.locator(".messageLine input").nth(0).check();
  await page.locator(".messageLine input").nth(2).check();
  await shot("06-seleccion");
  await page.locator(".messageLine input").nth(0).uncheck();
  await page.locator(".messageLine input").nth(2).uncheck();
  await page.locator(".folderRail").getByText("Papelera").first().click();
  await page.getByText("Esta carpeta está vacía.").waitFor();
  await shot("07-vacia");
  await page.locator(".folderRail button").nth(1).click();
  await row("Presupuesto").waitFor();
  await page.locator(".liveFind input").fill("contrato");
  await page.keyboard.press("Enter");
  await row("Contrato").waitFor();
  await shot("08-busqueda");
  await button("Búsqueda avanzada").click();
  await shot("09-busqueda-avanzada");
  await button("Quitar búsqueda").click();
  // Clara works in one mailbox at a time.
  const picker = page.locator(".accountPicker select");
  await picker.selectOption({ label: "alex@example.test" });
  await page.locator(".spacePrompt").waitFor();
  await button("Clara").click();
  await shot("10-clara");
  await button("Clara").click();
  await picker.selectOption("*");
  await row("Presupuesto").waitFor();
  await page.locator("#liveWrite").click();
  await page.locator(".liveEditor").waitFor();
  await shot("11-redactar");
  await page.keyboard.press("Escape");
  await page.locator(".liveEditor").waitFor({ state: "detached" });
  for (const [width, height] of [
    [1100, 720],
    [860, 700],
    [390, 780],
  ]) {
    await page.setViewportSize({ width, height });
    // A message that was open stays open when the window gets narrow.
    if (!(await row("Factura 2041").isVisible()))
      await button("Volver a la lista").click();
    await shot("12-bandeja-" + width);
    await row("Factura 2041").click();
    await page.locator(".liveBody").waitFor();
    await shot("13-lectura-" + width);
    if (width < 1081) await button("Volver a la lista").click();
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await button("Ajustes").click();
  await page.getByText("Firma de correo").waitFor();
  await shot("20-cuentas");
  await button("Correo guardado").click();
  await page.locator(".copyAccounts li").first().waitFor();
  await shot("21-guardado");
  await button("Mis respuestas").click();
  await page.locator(".replyColumns").waitFor();
  await shot("22-respuestas");
  await button("IA").click();
  await page.locator(".providerOptions").waitFor();
  await shot("23-ia");
  await button("General y privacidad").click();
  await shot("24-general");
  await button("Filtros").click();
  await page.locator(".filterCenter").waitFor();
  await shot("25-filtros");
  await page.keyboard.press("Escape");
  await button("Cuentas").click();
  await button("Añadir cuenta").click();
  await shot("26-anadir");
  await page.setViewportSize({ width: 390, height: 780 });
  await shot("27-anadir-390");
  await button("Correo guardado").click();
  await shot("28-guardado-390");
  await context.close();
}
let failed;
try {
  await Promise.all(["light", "dark"].map(tour));
} catch (e) {
  failed = e;
} finally {
  await closeStage();
}
if (failed) throw failed;
assert.deepEqual(failures, []);
console.log("Tour ready · screens/tour");
