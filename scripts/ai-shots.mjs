import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
await mkdir("screens", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({
    viewport: { width: 1366, height: 920 },
    locale: "es-ES",
  });
  p.setDefaultTimeout(12000);
  await p.addInitScript(() => (localStorage.lang = "es"));
  await p.goto("http://localhost:3000");
  await p.locator(".welcomeIntro .demoLink").click();
  console.log(
    await p.evaluate(async () => {
      const s = window.SpeechRecognition || window.webkitSpeechRecognition;
      return {
        model: typeof window.LanguageModel,
        voice: typeof s,
        local: s && "processLocally" in new s(),
        es: await s
          ?.available?.({ langs: ["es-ES"], processLocally: true })
          .catch(() => null),
      };
    }),
  );
  const by = (name) => p.getByRole("button", { name, exact: true });
  const snap = async (name, dialog = true) => {
    await p.mouse.move(0, 0);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(260);
    await (dialog ? p.locator("dialog[open]").last() : p).screenshot({
      path: "screens/compose-" + name + ".png",
    });
  };
  await p.locator(".accountSwitch").click();
  await p
    .locator(".accountLine")
    .filter({ hasText: "sales@nova.test" })
    .locator("button")
    .first()
    .click();
  await p.locator("nav").getByText("Recibidos").click();
  await by("Sugerir respuesta").click();
  await snap("ai-reader", false);
  await by("Responder").click();
  await by("Escribir con IA").click();
  await p
    .locator(".ideaRow>textarea")
    .fill(
      "Te propongo el viernes a las 10 para la demostración. ¿Te viene bien?",
    );
  await snap("ai");
  await by("Generar borrador").click();
  await snap("ai-result");
  await by("Insertar borrador").click();
  await by("Dictar mensaje").click();
  await snap("voice");
  await by("Cerrar dictado").click();
  await by("Escribir con IA").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("ai-mobile");
  await p.setViewportSize({ width: 320, height: 596 });
  await snap("ai-small");
  await by("Cerrar asistente").click();
  await by("Cerrar").click();
  await by("Descartar").click();
  await p.setViewportSize({ width: 1366, height: 900 });
  await by("Apariencia").click();
  await by("Responder").click();
  await by("Escribir con IA").click();
  await by("Sugerir respuesta").last().click();
  await snap("ai-dark");
} finally {
  await browser.close();
}
