import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
await mkdir("screens", { recursive: true });
try {
  for (const [width, height] of [
    [1380, 860],
    [390, 844],
    [820, 1024],
    [320, 660],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      locale: "es-ES",
    });
    p.setDefaultTimeout(4000);
    p.on("pageerror", (e) => console.error(e));
    await p.goto(process.env.MAIL_URL || "http://127.0.0.1:4198");
    await p.locator(".welcomeIntro").waitFor();
    await p.evaluate(() => document.fonts.ready);
    async function snap(name) {
      await p.waitForTimeout(350);
      const overflowing = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            ".welcomeScroll,.welcomePanel,.welcomeRow,.setupActions,.welcomeBar,.welcomeBody,.welcome .mailDetail,.welcome .setup,.welcome .aiCenter",
          ),
        ]
          .filter((n) => n.scrollWidth > n.clientWidth + 1)
          .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
      );
      if (overflowing.length) console.log(width, name, overflowing);
      if (width !== 320 || name === "connect" || name === "ai")
        await p.screenshot({
          path: "screens/welcome-" + width + "-" + name + ".png",
        });
    }
    const btn = (s) => p.getByRole("button", { name: s, exact: true }).click();
    await snap("start");
    await btn("Oscuro");
    await snap("dark");
    if (width !== 390) await btn("Claro");
    await btn("Empezar");
    await snap("theme");
    await btn("Continuar");
    await snap("choose");
    await p.getByText("Conectar mi correo").click();
    await snap("connect");
    await btn("Usar cuentas de prueba");
    await snap("accounts");
    await btn("Continuar");
    await snap("privacy");
    await btn("Continuar");
    await snap("writing");
    await p.getByText("Configurar IA y Whisper").click();
    await snap("ai");
    await btn("Continuar");
    await snap("end");
    await btn("Abrir bandeja de prueba");
    await p.locator(".item").first().waitFor();
    await p.close();
  }
} finally {
  await browser.close();
}
