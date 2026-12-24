import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
await mkdir("screens", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({
    viewport: { width: 1366, height: 900 },
    locale: "es-ES",
  });
  p.setDefaultTimeout(9000);
  await p.addInitScript(() => (localStorage.lang = "es"));
  await p.goto("http://localhost:3000");
  await p.locator(".welcomeIntro .demoLink").click();
  const by = (name) => p.getByRole("button", { name, exact: true });
  const snap = async (name, dialog = true) => {
    await p.mouse.move(0, 0);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    await (dialog ? p.locator("dialog") : p).screenshot({
      path: "screens/compose-" + name + ".png",
    });
  };
  await p.locator(".accountSwitch").click();
  await p
    .locator(".accountLine")
    .filter({ hasText: "alex@studio.test" })
    .locator(".icon")
    .click();
  await p
    .locator('input[type="file"]')
    .setInputFiles("public/brand/app-192.png");
  await p.locator(".sampleAccount .has-logo").waitFor();
  await by("Guardar cambios").click();
  await p.locator("nav").getByText("Recibidos").click();
  await by("Responder").click();
  await p.locator(".ProseMirror").click();
  await p.keyboard.insertText("Hola Clara,");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText(
    "Me gusta la paleta violeta. Adjunto los ajustes para la ",
  );
  await p.keyboard.press("Control+b");
  await p.keyboard.insertText("versión final.");
  await p.keyboard.press("Control+b");
  await by("Firma").click();
  const pick = p.waitForEvent("filechooser");
  await by("Adjuntar archivos").click();
  await (
    await pick
  ).setFiles({
    name: "Revisión de marca.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Demo"),
  });
  await p.locator(".localFiles a").waitFor();
  await snap("rich");
  await by("Simular envío").click();
  await snap("review");
  await by("Confirmar simulación").click();
  await p.locator("article .thread summary").click();
  await p.locator(".toast").waitFor({ state: "hidden" });
  await snap("conversation", false);
  await by("Apariencia").click();
  await p.locator("nav").getByText("Recibidos").click();
  await by("Organizar mensaje").click();
  await by("Nueva carpeta").click();
  await p.getByPlaceholder("Nombre de la carpeta").fill("Propuestas");
  await p.keyboard.press("Enter");
  await by("Nueva etiqueta").click();
  await p.getByPlaceholder("Nombre de la etiqueta").fill("Diseño");
  await p.keyboard.press("Enter");
  await p.setViewportSize({ width: 820, height: 1024 });
  await snap("organize");
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("mobile-inbox", false);
} finally {
  await browser.close();
}
