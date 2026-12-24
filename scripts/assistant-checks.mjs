import assert from "node:assert/strict";
export async function assistantChecks(browser, url = "http://127.0.0.1:4197/") {
  const p = await browser.newPage({ viewport: { width: 1300, height: 880 } });
  const errors = [];
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith("data:"))
      errors.push("Unexpected external request");
  });
  await p.addInitScript(() => {
    localStorage.lang = "es";
    window.starts = window.aborts = 0;
    window.prompts = [];
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class {
        processLocally = false;
        static async available(cfg) {
          return cfg.processLocally && cfg.langs[0] === "es-ES"
            ? "available"
            : "unavailable";
        }
        start() {
          if (!this.processLocally) throw Error("Not local");
          window.starts++;
          if (window.deny) {
            this.onerror({ error: "not-allowed" });
            return;
          }
          this.onresult({
            results: [[{ transcript: "Propuesta para el viernes" }]],
          });
        }
        stop() {
          this.onend();
        }
        abort() {
          window.aborts++;
        }
      },
    });
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async () => ({
          prompt: async (prompt) => {
            window.prompts.push(prompt);
            return "Sugerencia <img src=demo>";
          },
          destroy: () => {},
        }),
      },
    });
  });
  await p.goto(url);
  await p.locator(".welcomeIntro .demoLink").click();
  const by = (name) => p.getByRole("button", { name, exact: true });
  await by("Dictar comando").click();
  assert.equal(await p.evaluate(() => window.starts), 0);
  await by("Iniciar dictado").click();
  await by("Detener").click();
  assert.equal(await p.locator(".ask>textarea").inputValue(), "");
  await by("Insertar texto").click();
  assert.equal(
    await p.locator(".ask>textarea").inputValue(),
    "Propuesta para el viernes",
  );
  await p.locator("nav").getByText("Recibidos").click();
  await p.locator(".notes input").fill("Private hidden note");
  await by("Añadir").click();
  await by("Resumir").click();
  await p.locator(".readerText").waitFor();
  await by("Sugerir respuesta").click();
  await by("Editar respuesta").click();
  const editor = p.locator(".ProseMirror");
  const initial = await editor.innerText();
  assert.match(initial, /Hola Maya/);
  await by("Dictar mensaje").click();
  await by("Iniciar dictado").click();
  await p.keyboard.press("Escape");
  assert.equal(await p.evaluate(() => window.aborts), 1);
  assert.equal(await editor.innerText(), initial);
  await by("Escribir con IA").click();
  await by("Dictar instrucciones").click();
  await p.evaluate(() => (window.deny = true));
  await by("Iniciar dictado").click();
  await p.getByText(/Micrófono bloqueado/).waitFor();
  await p.locator(".voicePanel select").selectOption("en-US");
  await p.getByText(/no ofrece dictado local/).waitFor();
  await by("Cerrar dictado").click();
  await p.locator(".ideaRow>textarea").fill("confirmar la agenda");
  await by("Generar borrador").click();
  assert.match(
    await p.locator(".aiPreview").inputValue(),
    /Te confirmo la agenda/,
  );
  assert.equal(await editor.innerText(), initial);
  await by("Revisar").click();
  await p.locator(".composer .aiHeading select").selectOption("device");
  await p
    .locator(".composer")
    .getByText("Sugerir respuesta", { exact: true })
    .click();
  assert.equal(
    await p.locator(".aiPreview").inputValue(),
    "Sugerencia <img src=demo>",
  );
  const prompts = await p.evaluate(() => window.prompts);
  assert.equal(prompts.length, 1);
  assert.doesNotMatch(prompts[0], /Private hidden note|confirmar la agenda/);
  assert.match(prompts[0], /roadmap/);
  await by("Reemplazar texto").click();
  assert.equal(await editor.locator("img").count(), 0);
  assert.equal(await editor.innerText(), "Sugerencia <img src=demo>");
  await editor.focus();
  await p.keyboard.press("Control+z");
  assert.equal(await editor.innerText(), initial);
  await by("Escribir con IA").click();
  for (const width of [320, 390, 820, 1366]) {
    await p.setViewportSize({ width, height: 800 });
    assert.ok(
      await p
        .locator(".writePane")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  assert.deepEqual(errors, []);
  await p.close();
}
