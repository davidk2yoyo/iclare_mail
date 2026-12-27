import assert from "node:assert/strict";
import { aiRequest } from "../server/api.ts";
import { gateway, fake } from "../tests/helpers/gateway.mjs";
export async function cloudChecks(browser, url = "http://127.0.0.1:4197/") {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
  });
  page.setDefaultTimeout(8000);
  const { env, calls, send } = gateway((n) =>
    n === 4
      ? JSON.stringify({ texto: "Texto revisado." })
      : "Respuesta de prueba",
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.lang = "es";
  });
  await page.route("**/api/ai/**", async (route) => {
    const r = route.request();
    const response = await aiRequest(
      new Request(r.url(), {
        method: r.method(),
        headers: r.headers(),
        body: r.postDataBuffer() ?? undefined,
      }),
      env,
      "alice",
      send,
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  const by = (name) => page.getByRole("button", { name, exact: true });
  const nav = (name) => page.locator("nav").getByText(name).click();
  const shot = async (name) => {
    if (process.env.AI_SHOTS)
      await page.screenshot({ path: "screens/center-" + name + ".png" });
  };
  try {
    await page.goto(url);
    await page.locator(".welcomeIntro .demoLink").click();
    await nav("Integraciones");
    await page
      .locator(".integrationBrands")
      .getByText("Dictado", { exact: true })
      .click();
    await page.getByText("Dictado por voz", { exact: true }).waitFor();
    await nav("Integraciones");
    await page.locator(".integrationBrands button").nth(1).click();
    await page.locator(".providerHeading").getByText("Claude").waitFor();
    await page
      .locator(".providerOptions")
      .getByText("OpenAI", { exact: true })
      .click();
    await page.locator("#apiKey").fill(fake);
    assert.equal(await page.locator(".aiCenter select").count(), 0);
    await by("Guardar cambios").click();
    await page.getByText("Redacción guardada.").waitFor();
    await page.locator(".providerRail").getByText("Dictado").click();
    await page
      .locator(".providerOptions")
      .getByText("Whisper · OpenAI")
      .click();
    assert.equal(await page.locator("#apiKey").inputValue(), "");
    await by("Guardar cambios").click();
    await page.getByText("Dictado guardado.").waitFor();
    await page.locator(".providerRail").getByText("Redacción").click();
    await by("Verificar modelo").click();
    assert.equal(calls.length, 0);
    await by("Verificar conexión").click();
    await page
      .getByText(
        "La conexión funciona. Guarda y prueba abajo todas las funciones.",
      )
      .waitFor();
    await page.reload();
    await nav("Configuración de IA");
    await by("Verificar modelo").waitFor();
    assert.equal(await page.locator("#apiKey").inputValue(), "");
    assert.equal(
      await page.locator(".providerOptions [aria-pressed=true]").innerText(),
      "OpenAI",
    );
    await page.locator(".providerRail").getByText("Whisper · OpenAI").waitFor();
    assert.ok(
      !(
        await page.evaluate(() =>
          JSON.stringify([localStorage, sessionStorage]),
        )
      ).includes(fake),
    );
    await nav("Recibidos");
    await page.locator(".notes input").fill("Private hidden note");
    await by("Añadir").click();
    await by("Resumir").click();
    await by("Autorizar una vez").waitFor();
    assert.equal(calls.length, 1);
    await shot("review");
    await by("Autorizar una vez").click();
    await page.getByText("Respuesta de prueba", { exact: true }).waitFor();
    assert.doesNotMatch(calls[1].body, /Private hidden note/);
    await by("Redactar").click();
    await by("Dictar mensaje").click();
    await page
      .context()
      .grantPermissions(["microphone"], { origin: new URL(url).origin });
    await by("Grabar").click();
    await by("Detener grabación").waitFor();
    await page.waitForTimeout(450);
    await by("Detener grabación").click();
    await page.locator(".remoteVoice audio").waitFor();
    await by("Descartar").click();
    assert.equal(calls.length, 2);
    await page.locator(".remoteVoice input[type=file]").setInputFiles({
      name: "fixture.mp3",
      mimeType: "audio/mpeg",
      buffer: Buffer.from("mock audio"),
    });
    await by("Enviar y transcribir").waitFor();
    assert.equal(calls.length, 2);
    await by("Enviar y transcribir").click();
    const transcript = page.getByLabel("Transcripción", { exact: true });
    await transcript.waitFor();
    assert.equal(await transcript.inputValue(), "Texto dictado");
    await shot("voice");
    await transcript.fill("");
    await transcript.fill("Texto revisado");
    await by("Insertar texto").click();
    assert.match(
      await page.locator(".ProseMirror").innerText(),
      /Texto revisado/,
    );
    await by("Escribir con IA").click();
    await by("Mejorar").click();
    await by("Autorizar una vez").click();
    await by("Reemplazar texto").click();
    assert.equal(
      await page.locator(".ProseMirror").innerText(),
      "Texto revisado.",
    );
    assert.match(calls[3].body, /Corrige ortografía/);
    assert.equal(calls.length, 4);
    await page.reload();
    await nav("Configuración de IA");
    await by("Quitar").click();
    await by("Confirmar eliminación").click();
    await page.getByText("Clave eliminada de iClare.").waitFor();
    await page
      .locator(".providerOptions [aria-pressed=true]")
      .filter({ hasText: "Plantillas locales" })
      .waitFor();
    await page
      .locator(".providerRail")
      .getByText("En el dispositivo")
      .waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
