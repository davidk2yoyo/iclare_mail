import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("screens", { recursive: true });
const app = spawn(process.execPath, ["server/local.mjs"], {
  env: {
    PATH: process.env.PATH,
    ICLARE_MAIL_HOSTS: "mail.example.test,smtp.example.test",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const ready = await Promise.race([
    once(app.stdout, "data"),
    once(app, "exit"),
  ]);
  assert.equal(String(ready[0]).trim(), "http://127.0.0.1:4198");
  browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
  });
  const page = await browser.newPage({
    viewport: { width: 1380, height: 960 },
  });
  await page.addInitScript(() => {
    localStorage.lang = "es";
    localStorage.theme = "dark";
  });
  await page.goto("http://127.0.0.1:4198");
  await page.locator(".welcomeIntro .demoLink").click();
  await page.locator("nav").getByText("Correo unificado").click();
  await page.getByRole("button", { name: "Añadir cuenta" }).click();
  await page.locator(".mailWizard input").fill("alex@example.test");
  await page.getByRole("button", { name: "Detectar proveedor" }).click();
  await page.locator(".mailFields select").waitFor();
  assert.equal(
    await page.locator(".mailFields select").inputValue(),
    "mail.example.test",
  );
  for (const width of [1380, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1380 ? 960 : 880 });
    const el = page.locator(".mailConnect");
    await el.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(320);
    assert.ok(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 2));
    await page.screenshot({ path: "screens/v8-setup-" + width + ".png" });
  }
} finally {
  app.kill();
  await browser?.close();
}
