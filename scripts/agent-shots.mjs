import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("screens", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  for (const [width, height, dark] of [
    [1410, 960, false],
    [390, 844, true],
    [820, 1060, false],
    [1280, 885, true],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(6500);
    await page.addInitScript((d) => {
      localStorage.lang = "es";
      localStorage.theme = d ? "dark" : "light";
    }, dark);
    await page.goto(process.env.MAIL_URL || "http://127.0.0.1:4202");
    await page.locator(".welcomeIntro .demoLink").click();
    const by = (name) => page.getByRole("button", { name, exact: true });
    const click = async (name) => by(name).click();
    const snap = async (name) => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(200);
      await page.screenshot({
        path: "screens/v9-" + width + "-" + name + ".png",
      });
      assert.ok(
        await page.evaluate(() =>
          [...document.querySelectorAll("main,dialog[open]")].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ),
        name + " overflow",
      );
    };
    if (width <= 950) await page.locator("header button").first().click();
    await page.locator("nav").getByText("Correo unificado").click();
    await click("Agente de correo");
    await page.locator(".grantChoice button").nth(1).click();
    await snap("access");
    await click("Permitir acceso");
    await click("Dar seguimiento a los no leídos");
    await snap("assistant");
    await click("Vista previa");
    await page.locator(".agentList input").first().uncheck();
    await snap("preview");
    await click("Aprobar (1)");
    await page.locator(".agentBatch").waitFor();
    const download = page.waitForEvent("download");
    await page.locator(".agentExport").click();
    assert.equal((await download).suggestedFilename(), "iclare.ics");
    await click("Asistente");
    await click("Vigila asunto Atlas");
    await click("Vista previa");
    await click("Activar regla");
    await click("Pausar");
    await click("Reanudar");
    await page.locator(".agentHeading button").click();
    await click("Sincronizar correo");
    await click("Agente de correo");
    await page.locator(".agentTabs button").nth(1).click();
    await page.getByText(/Restantes 4/).waitFor();
    await snap("tasks");
    assert.equal(await page.locator(".agentBatch").count(), 2);
    await page.locator(".agentBatch button:last-child").first().click();
    await page.getByText("Seguimientos deshechos").waitFor();
    await click("Detener regla");
    await page.locator(".agentTabs button").last().click();
    await page.getByText("Regla ejecutada").waitFor();
    await click("Revocar");
    await page.locator(".grantChoice").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".liveRow").first().click();
    await click("Sugerir respuesta");
    await click("Editar respuesta");
    await page.locator(".liveFields .ProseMirror").waitFor();
    assert.ok(
      (await page.locator(".liveFields .ProseMirror").innerText()).length > 5,
    );
    await click("Escribir con IA");
    await page
      .getByLabel("Instrucciones", { exact: true })
      .fill("Propón una llamada el martes");
    await snap("write");
    await click("Generar borrador");
    await click("Reemplazar texto");
    await page.locator(".liveFoot .primary").click();
    await click("Simular envío");
    await page.getByText(/Simulación completada/).waitFor();
    assert.deepEqual(errors, []);
    console.log("Passed", width);
    await page.close();
  }
} finally {
  await browser.close();
}
