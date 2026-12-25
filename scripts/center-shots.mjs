import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
await mkdir("screens", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 975 } });
  p.on("pageerror", (e) => console.error(e.message));
  p.setDefaultTimeout(8000);
  await p.addInitScript(() => (localStorage.lang = "es"));
  await p.goto(process.env.DEMO_URL || "http://127.0.0.1:4198/");
  await p.locator(".welcomeIntro .demoLink").click();
  const nav = (name) =>
    p.locator("nav").getByText(name, { exact: true }).click();
  const shot = async (name) => {
    await p.mouse.move(0, 0);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(260);
    await p.screenshot({ path: "screens/center-" + name + ".png" });
  };
  await nav("Configuración de IA");
  await p.locator(".providerOptions button").first().click();
  await p.locator("#apiKey:enabled").waitFor();
  await shot("desktop");
  await p.getByRole("button", { name: "Apariencia" }).click();
  await nav("Integraciones");
  await shot("integration");
  await nav("Configuración de IA");
  await p.locator(".providerOptions button").nth(1).click();
  await p.setViewportSize({ width: 820, height: 1080 });
  await shot("tablet");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  await p.setViewportSize({ width: 320, height: 640 });
  await shot("narrow");
} finally {
  await browser.close();
}
