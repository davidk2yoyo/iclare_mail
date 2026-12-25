import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
mkdirSync("screens", { recursive: true });
try {
  for (const [width, height, dark] of [
    [1440, 940, false],
    [1120, 860, true],
    [820, 1024, false],
    [390, 844, true],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(16000);
    const errs = [];
    page.on("pageerror", (e) => errs.push(e.message));
    await page.addInitScript((d) => {
      localStorage.lang = "es";
      localStorage.theme = d ? "dark" : "light";
    }, dark);
    await page.goto(process.env.MAIL_URL || "http://127.0.0.1:4202");
    await page.locator(".welcomeIntro .demoLink").click();
    const by = (name) => page.getByRole("button", { name, exact: true });
    if (width <= 950) await page.locator("header button").first().click();
    await page.locator("nav").getByText("Correo unificado").click();
    const snap = async (name) => {
      await page.waitForTimeout(180);
      await page.screenshot({
        path: "screens/v8-" + width + "-" + name + ".png",
      });
    };
    await page.locator(".liveRow").first().waitFor();
    if (width < 741) await snap("list");
    await page.locator(".liveRow").first().click();
    await by("Responder").waitFor();
    await snap("mail");
    await by("Responder").click();
    await page
      .locator(".liveFields .ProseMirror")
      .fill(
        "Hola, Maya.\n\nConfirmo ambas fechas. Puedes compartir el plan con el equipo.\n\nGracias,\nAlex",
      );
    await by("Revisar").click();
    await by("Simular envío").waitFor();
    if (width === 1440 || width === 390) await snap("review");
    await by("Simular envío").click();
    await page.getByText(/Simulación completada/).waitFor();
    assert.deepEqual(errs, []);
    await page.close();
  }
} finally {
  await browser.close();
}
