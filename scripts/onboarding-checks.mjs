import assert from "node:assert/strict";

export async function onboardingChecks(browser) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  });
  p.setDefaultTimeout(9000);
  const errors = [],
    posts = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (r.method() !== "GET") posts.push(r.url());
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  const next = () => button("Continuar").click();
  try {
    await p.goto("http://127.0.0.1:4197");
    await button("Get started").waitFor();
    await p.keyboard.press("Control+k");
    assert.equal(await p.locator("dialog").count(), 0);
    await p.getByLabel("Language").selectOption("1");
    await button("Oscuro").click();
    await button("Empezar").click();
    await button("#8b5cf6").click();
    await p.getByText("Logo del espacio").click();
    await p
      .locator("dialog input[type=file]")
      .setInputFiles("public/brand/app-32.png");
    await p.locator(".sampleAccount img").waitFor();
    await button("Guardar cambios").click();
    await next();
    await p.reload();
    await p.locator(".dark .welcomeHeading").waitFor();
    await button("Volver").click();
    await p.locator(".welcomeRow img").waitFor();
    assert.equal(await button("#8b5cf6").getAttribute("aria-pressed"), "true");
    await next();
    await p.getByText("Usar cuentas de prueba").click();
    await p.getByText("sales@nova.test").click();
    await next();
    await p.getByRole("checkbox").check();
    await next();
    await p.getByText("Configurar IA y Whisper").click();
    await p
      .locator(".providerOptions")
      .getByText("OpenAI", { exact: true })
      .click();
    assert.equal(await p.locator("#apiKey").isDisabled(), true);
    await next();
    await button("Abrir bandeja de prueba").click();
    await p.locator(".item").first().waitFor();
    assert.match(await p.locator(".item").first().innerText(), /Asunto oculto/);
    await p.setViewportSize({ width: 1260, height: 820 });
    await p.reload();
    await p.locator(".ask textarea").waitFor();
    assert.equal(await p.locator(".welcome").count(), 0);
    await button("Ajustes").click();
    await button("Asistente de bienvenida").click();
    await button("Empezar").click();
    await button("Omitir configuración").click();
    await p.reload();
    await p.locator(".ask textarea").waitFor();
    await p.evaluate(() => localStorage.setItem("iclare.welcome.v1", "4:live"));
    await p.reload();
    await p.getByText("Revisar conexiones").waitFor();
    await button("Usar cuentas de prueba").click();
    await p
      .locator(".welcomeRow[aria-pressed=true]")
      .getByText("sales@nova.test")
      .waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(posts, []);
  } finally {
    await p.close();
  }
}
