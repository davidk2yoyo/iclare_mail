import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
await mkdir("screens", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1100 },
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    localStorage.lang = "es";
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const nav = (label) =>
    page.locator("nav").getByText(label, { exact: true }).click();
  const shot = async (n) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(280);
    await page.screenshot({ path: "screens/phase3-" + n + ".png" });
  };
  await page.goto("http://127.0.0.1:4198/");
  await page.locator(".welcomeIntro .demoLink").click();
  await nav("Integraciones");
  await page.locator(".integrationBrands").getByText("Nebius").click();
  await page.locator("#apiKey:enabled").waitFor();
  await shot("nebius");
  await page.locator(".providerOptions").getByText("Ollama local").click();
  await shot("local");
  await page.getByRole("button", { name: "Apariencia" }).click();
  await nav("Integraciones");
  await page.locator(".mailTabs").getByText("IMAP").click();
  if (process.env.ICLARE_SHOT_FORM) {
    await page.locator(".mailFields select").waitFor();
    assert.equal(
      await page.locator(".mailFields select").inputValue(),
      "mail.example.test",
    );
    await page
      .locator(".mailConnect")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot("imap");
    await page.setViewportSize({ width: 390, height: 850 });
    await page
      .locator(".mailConnect")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("imap-mobile");
    assert.ok(
      await page
        .locator(".mailConnect")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
    );
    await page.setViewportSize({ width: 1400, height: 1100 });
    await page.locator(".mailTabs").getByText("Gmail").click();
  }
  await shot("connections");
  await page.getByText("Ver ejemplo", { exact: true }).click();
  await page.locator(".mailHeaders").scrollIntoViewIfNeeded();
  await shot("example");
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: width === 820 ? 1060 : 843 });
    await page
      .locator(".mailConnect")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("connections" + width);
    assert.ok(
      await page
        .locator(".mailConnect")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
    );
  }
  await page.setViewportSize({ width: 1350, height: 980 });
  await nav("Configuración de IA");
  await page.locator(".providerOptions").getByText("Ollama Cloud").click();
  await shot("ollama");
  for (const width of [820, 390, 320]) {
    await page.setViewportSize({ width, height: width === 820 ? 1060 : 843 });
    await page.locator(".providerOptions").getByText("Nebius").click();
    await shot("center" + width);
    assert.ok(
      await page
        .locator(".aiCenter")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
