import { chromium } from "playwright";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await b.newPage({
    viewport: { width: 1366, height: 900 },
    locale: "es-ES",
  });
  await p.addInitScript(() => {
    localStorage.lang = "es";
  });
  await p.goto("http://localhost:3000");
  await p.locator(".welcomeIntro .demoLink").click();
  await p.locator(".accountSwitch").click();
  await p
    .locator(".accountLine")
    .filter({ hasText: "sales@nova.test" })
    .locator("button")
    .first()
    .click();
  await p.locator(".compose").click();
  p.setDefaultTimeout(7000);
  const by = (name) => p.getByRole("button", { name, exact: true });
  const snap = async (name) => {
    await p.mouse.move(0, 0);
    await p.waitForTimeout(280);
    console.log(
      name,
      await p
        .locator("dialog")
        .evaluate((el) => [
          el.clientWidth,
          el.scrollWidth,
          el.clientHeight,
          el.scrollHeight,
        ]),
    );
    await p
      .locator("dialog")
      .screenshot({ path: "screens/compose-" + name + ".png" });
  };
  await snap("blank");
  await by("Plantillas").click();
  await snap("templates");
  await p.getByText("Agradecimiento", { exact: true }).click();
  await snap("after");
  await p.screenshot({ path: "screens/compose-current.png" });
  await p.locator("#recipient").fill("Sofía Rivera");
  await p.locator("#subject").fill("Revisión de la propuesta");
  await by("Firma").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("phone");
  await p.setViewportSize({ width: 474, height: 521 });
  await snap("compact");
  await p.setViewportSize({ width: 320, height: 568 });
  await snap("small");
  await by("Cerrar").click();
  await by("Descartar").click();
  await p.setViewportSize({ width: 820, height: 1024 });
  await by("Apariencia").click();
  await p.locator("header .icon").first().click();
  await p.locator(".compose").click();
  await p.locator("#recipient").fill("Sofía Rivera");
  await p.locator("#subject").fill("Revisión de la propuesta");
  await by("Plantillas").click();
  await p.getByText("Agradecimiento", { exact: true }).click();
  await by("Firma").click();
  await snap("dark");
} finally {
  await b.close();
}
