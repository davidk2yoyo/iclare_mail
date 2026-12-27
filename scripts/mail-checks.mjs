import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { checkpoints } from "../server/mail/cache.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { aiRequest } from "../server/api.ts";
import { gateway } from "../tests/helpers/gateway.mjs";

export async function mailChecks(browser, base = "http://127.0.0.1:4197") {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 920 },
  });
  page.setDefaultTimeout(9000);
  const prompts = [];
  const calls = [],
    errors = [];
  const { env } = gateway();
  env.localRuntime = true;
  const deliveries = [];
  let rejectOutgoing = false;
  let expectSaved = true;
  const desktop = mailGateway(
    { ICLARE_DESKTOP: "1" },
    undefined,
    async (account) => {
      assert.equal(account.remember, expectSaved);
      if (account.kind === "smtp") {
        assert.equal(account.host, "smtp.example.test");
        assert.equal(account.port, 587);
        assert.equal(account.address, "pilot@example.test");
        assert.equal(account.login, account.address);
        assert.equal(account.password, "fake-smtp-secret");
        calls.push(account.kind);
        if (rejectOutgoing) throw Error("connection");
        return { epoch: "verify", rows: [] };
      }
      assert.equal(account.host, "imap.example.test");
      assert.equal(account.port, 1993);
      assert.equal(account.login, "pilot");
      calls.push(account.kind);
      return {
        epoch: "12",
        rows: [
          { id: "13", from: "Sam", subject: "Example", date: 1, unread: true },
        ],
      };
    },
    checkpoints(":memory:", randomBytes(32).toString("base64")),
  );
  let setupMode = true;
  const app = mailGateway(
    { ICLARE_MAIL_HOSTS: "mail.example.test" },
    undefined,
    async (a, previous, operation) => {
      if (operation?.draft) {
        deliveries.push(operation.draft);
        return { accepted: operation.draft.to, rejected: [] };
      }
      if (operation?.part) return { name: "agenda.txt", data: "YWdlbmRh" };
      if (operation)
        return {
          reply: "sam@example.test",
          runs: [{ text: "Sample message" }],
          files: [{ id: "1", name: "agenda.txt", size: 6 }],
        };
      calls.push(a.kind);
      return {
        epoch: "12",
        rows:
          a.kind === "smtp"
            ? []
            : [
                {
                  id: "13",
                  from: "Sam",
                  subject: "Test <img onerror=bad>",
                  date: 1,
                  unread: true,
                },
              ],
      };
    },
  );
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const r = route.request(),
      h = new Headers(await r.allHeaders());
    const body = r.postDataBuffer();
    const mail = r.url().includes("/api/mail/");
    if (mail) {
      // Adapt the Vite test origin to the Node loopback origin.
      if (r.method() === "POST") h.set("origin", "http://127.0.0.1:4198");
      h.set("sec-fetch-site", "same-origin");
      if (body) h.set("content-length", String(body.length));
    }
    const req = new Request(
      mail ? r.url().replace(":4197", ":4198") : r.url(),
      { method: r.method(), headers: h, body: body ?? undefined },
    );
    const res = mail
      ? await (setupMode ? desktop : app).request(req)
      : await aiRequest(req, env, "demo", async (url, options) => {
          if (url.endsWith("/tags"))
            return Response.json({ models: [{ name: "gemma3:4b" }] });
          if (url.endsWith("/show"))
            return Response.json({ details: { family: "llama" } });
          const payload = JSON.parse(options.body);
          if (!payload.messages) {
            assert.equal(url, "http://127.0.0.1:11434/api/chat");
            assert.deepEqual(Object.keys(payload).sort(), [
              "keep_alive",
              "model",
              "options",
              "stream",
            ]);
            return Response.json({ done: true, done_reason: "load" });
          }
          const input = payload.messages[0].content;
          prompts.push(input);
          return Response.json({
            message: {
              content: input.includes("Translate the request into")
                ? JSON.stringify({ command: "Dar seguimiento a todos" })
                : "ok",
            },
          });
        });
    await route.fulfill({
      status: res.status,
      contentType: "application/json",
      body: await res.text(),
    });
  });
  const nav = (name) =>
    page.locator("nav").getByText(name, { exact: true }).click();
  const by = (name) => page.getByRole("button", { name, exact: true });
  try {
    await page.addInitScript(() => (localStorage.lang = "es"));
    await page.goto(base);
    await by("Empezar").click();
    await by("Continuar").click();
    await page.getByText("Conectar mi correo").click();
    await page.locator(".mailTabs").getByText("IMAP").click();
    const setup = page.locator(".mailFields");
    const tabs = page.locator(".mailTabs");
    const port = setup.locator("[type=number]").first();
    const host = setup.locator("[type=text]").first();
    await host.waitFor();
    assert.equal(await page.getByText(/npm ci|ICLARE_MAIL_HOSTS/).count(), 0);
    assert.equal(await port.inputValue(), "993");
    await tabs.getByText("POP3").click();
    assert.equal(await port.inputValue(), "995");
    await tabs.getByText("SMTP").click();
    assert.equal(await port.inputValue(), "465");
    await port.fill("587");
    await page
      .locator(".manualGuide")
      .getByText(/STARTTLS/)
      .waitFor();
    await tabs.getByText("IMAP").click();
    await host.fill("imap.example.test");
    await port.fill("1993");
    await setup
      .locator(".mailServer")
      .first()
      .locator("input[autocomplete=off]")
      .last()
      .fill("pilot");
    await setup.locator("[type=email]").fill("pilot@example.test");
    const consent = page.locator(".mailDetail input[type=checkbox]").first();
    await consent.check();
    await host.fill("edited.example.test");
    assert.equal(await consent.isChecked(), false);
    await host.fill("imap.example.test");
    await consent.check();
    await setup.locator("[type=password]").fill("test-setup-fake");
    assert.equal(calls.length, 0);
    await by("Guardar recepción").click();
    await page.locator(".mailHeaders").waitFor();
    assert.deepEqual(calls, ["imap"]);
    await by("Continuar").click();
    await page.reload();
    const pair = page.locator(".mailPair");
    await pair.getByText("pilot@example.test").waitFor();
    await pair.getByText(/IMAP · Solo recepción/).waitFor();
    const paint = pair.locator('input[type="color"]');
    const swatch = pair.locator(".inboxPaint i");
    await paint.fill("#c2396d");
    assert.equal(
      await swatch.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(194, 57, 109)",
    );
    assert.equal(
      await pair.evaluate((el) => getComputedStyle(el).borderInlineStartColor),
      "rgb(194, 57, 109)",
    );
    await page.reload();
    await paint.waitFor();
    assert.equal(await paint.inputValue(), "#c2396d");
    const configure = by("Configurar envío (SMTP)");
    await configure.click();
    await host.waitFor();
    assert.equal(
      await setup.locator("[type=email]").inputValue(),
      "pilot@example.test",
    );
    assert.equal(await setup.locator("[type=email]").isEditable(), false);
    assert.equal(await setup.locator("[type=password]").inputValue(), "");
    assert.equal(await host.inputValue(), "");
    assert.equal(await port.inputValue(), "465");
    assert.equal(await consent.isChecked(), false);
    await by("Configurar más tarde").click();
    assert.deepEqual(calls, ["imap"]);
    await by("Volver").click();
    await configure.click();
    await by("Volver").click();
    await configure.click();
    await host.fill("smtp.example.test");
    await port.fill("587");
    await consent.check();
    await setup.locator("[type=password]").fill("fake-smtp-secret");
    assert.equal(await by("Verificar SMTP").count(), 0);
    await by("Guardar y habilitar SMTP").click();
    await pair.getByText(/Recepción y envío/).waitFor();
    assert.equal(await pair.count(), 1);
    assert.equal(await configure.count(), 0);
    assert.equal(deliveries.length, 0);
    assert.deepEqual(calls, ["imap", "smtp"]);
    await page.reload();
    await pair.getByText(/Recepción y envío/).waitFor();
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
      /test-setup-fake|fake-smtp-secret|pilot@example/,
    );
    await by("Continuar").click();
    await by("Continuar").click();
    await by("Continuar").click();
    await by("Abrir bandeja unificada").click();
    await page.locator(".liveRow").first().waitFor();
    assert.deepEqual(calls, ["imap", "smtp"]);
    const scope = page.locator(".liveScope").getByText("pilot@example.test");
    await scope.click();
    await page.locator(".livePrefs input[type=color]").waitFor();
    assert.equal(
      await page.locator(".livePrefs input[type=color]").inputValue(),
      "#c2396d",
    );
    assert.equal(
      await page
        .locator(".liveRow")
        .first()
        .evaluate((el) => getComputedStyle(el).borderInlineStartColor),
      "rgb(194, 57, 109)",
    );
    await by("Configurar cuentas").click();
    await page.locator(".linkedMail button").first().click();
    await by("Administrar envío (SMTP)").click();
    await page.locator(".mailDetail").getByText("Envío habilitado").waitFor();
    await page.locator(".linkedMail button").first().click();
    page.once("dialog", (d) => d.accept());
    await by("Desconectar").click();
    await setup.waitFor();
    await page.locator(".linkedMail button").first().click();
    page.once("dialog", (d) => d.accept());
    await by("Desconectar").click();
    await setup.waitFor();
    async function fillPair() {
      await tabs.getByText("IMAP").click();
      await setup.locator("[type=email]").fill("pilot@example.test");
      await host.fill("imap.example.test");
      await port.fill("1993");
      const input = setup.locator(".mailServer").first();
      const output = setup.locator(".mailServer").last();
      await input.locator("input[autocomplete=off]").last().fill("pilot");
      await input.locator("[type=password]").fill("test-setup-fake");
      await consent.check();
      await page.getByLabel("Configurar envío (opcional)").check();
      await output.locator("[type=text]").fill("smtp.example.test");
      await output.locator("[type=number]").fill("587");
      const share = output.getByLabel("Usar usuario y contraseña de entrada");
      await share.check();
      assert.equal(await output.locator("[type=password]").count(), 0);
      await output.locator("[type=number]").fill("465");
      assert.equal(await share.isChecked(), false);
      await output.locator("[type=number]").fill("587");
      await output.locator("[type=password]").fill("fake-smtp-secret");
      assert.ok(await by("Guardar recepción y envío").isDisabled());
      await output.getByLabel(/Autorizo la conexión/).check();
    }
    calls.length = 0;
    await fillPair();
    expectSaved = true;
    assert.ok(
      await page.getByLabel(/Guardar la cuenta en este equipo/).isChecked(),
    );
    await by("Guardar recepción y envío").click();
    await page.getByText(/Recepción y envío guardados/).waitFor();
    assert.deepEqual(calls, ["imap", "smtp"]);
    assert.equal(await page.locator(".linkedMail button").count(), 2);
    await by("Administrar envío (SMTP)").click();
    page.once("dialog", (d) => d.accept());
    await by("Desconectar").click();
    await setup.waitFor();
    expectSaved = false;
    rejectOutgoing = true;
    await fillPair();
    await page.getByLabel(/Guardar la cuenta en este equipo/).uncheck();
    await by("Guardar recepción y envío").click();
    await page.getByText(/No se pudo guardar SMTP/).waitFor();
    assert.equal(await host.inputValue(), "smtp.example.test");
    assert.equal(await setup.locator("[type=password]").inputValue(), "");
    assert.equal(await consent.isChecked(), false);
    assert.equal(await page.locator(".linkedMail button").count(), 1);
    rejectOutgoing = false;
    await consent.check();
    await setup.locator("[type=password]").fill("fake-smtp-secret");
    await by("Guardar y habilitar SMTP").click();
    await page.getByText(/SMTP guardado/).waitFor();
    assert.deepEqual(calls, ["imap", "smtp", "imap", "smtp", "smtp"]);
    assert.equal(deliveries.length, 0);
    page.once("dialog", (d) => d.accept());
    await by("Desconectar").click();
    await setup.waitFor();
    setupMode = false;
    await setup.waitFor();
    calls.length = 0;
    await nav("Integraciones");
    await page.locator(".integrationBrands").getByText("Ollama local").click();
    await page
      .locator(".providerOptions [aria-pressed=true]")
      .filter({ hasText: "Ollama local" })
      .waitFor();
    assert.equal(await page.locator("#apiKey").count(), 0);
    await by("Guardar cambios").click();
    await by("Verificar modelo").click();
    await by("Verificar conexión").click();
    await page
      .getByText(
        "La conexión funciona. Guarda y prueba abajo todas las funciones.",
      )
      .waitFor();
    await nav("Integraciones");
    await page.locator(".mailTabs").getByText("IMAP").click();
    const form = page.locator(".mailFields");
    await form.locator("[type=email]").fill("a@example.test");
    await form.locator("[type=password]").fill("fake-test-only");
    assert.equal(calls.length, 0);
    await by("Guardar recepción").click();
    await page
      .locator(".mailHeaders")
      .getByText("Test <img onerror=bad>")
      .waitFor();
    assert.equal(await page.locator(".mailHeaders img").count(), 0);
    await by("Sincronizar encabezados").click();
    await page.getByText(/Nuevos en esta vista · 0/).waitFor();
    assert.equal(calls.length, 2);
    await by("Configurar envío (SMTP)").click();
    assert.equal(
      await form.locator("[type=email]").inputValue(),
      "a@example.test",
    );
    assert.equal(await form.locator("[type=password]").inputValue(), "");
    assert.ok(await by("Guardar y habilitar SMTP").isVisible());
    assert.equal(calls.length, 2);
    await page.locator(".linkedMail button").first().click();
    page.once("dialog", (d) => d.accept());
    await by("Desconectar").click();
    await form.waitFor();
    assert.equal(await page.locator(".linkedMail").count(), 0);
    await page.locator(".mailTabs").getByText("SMTP").click();
    await form.locator("[type=email]").fill("a@example.test");
    await form.locator("[type=password]").fill("fake-test-only");
    await by("Guardar y habilitar SMTP").click();
    await page.getByText(/Envío habilitado/).waitFor();
    await page.locator(".mailTabs").getByText("IMAP").click();
    await page.locator(".mailWizard input").fill("a@example.test");
    await by("Detectar proveedor").click();
    assert.equal(
      await form.locator("[type=email]").inputValue(),
      "a@example.test",
    );
    await form.locator("[type=password]").fill("fake-test-only");
    await by("Guardar recepción").click();
    await by("Abrir bandeja unificada").click();
    await page.locator(".liveScope").getByText("a@example.test").click();
    await page.locator(".livePrefs input[type=color]").fill("#336699");
    await by("Agente de correo").click();
    await page.locator(".grantChoice>button").nth(1).click();
    await by("Permitir acceso").click();
    const agentInput = page.getByLabel("Instrucción del agente", {
      exact: true,
    });
    await agentInput.fill("Recuérdame atender cada mensaje");
    await by("Interpretar con IA").click();
    await by("Autorizar una vez").waitFor();
    assert.equal(prompts.length, 1);
    await by("Autorizar una vez").click();
    await page.getByText(/Orden sugerida/).waitFor();
    assert.equal(prompts.length, 2);
    assert.doesNotMatch(
      prompts.at(-1),
      /Sam|Sample message|example.test|onerror/,
    );
    assert.equal(await agentInput.inputValue(), "Dar seguimiento a todos");
    assert.equal(await page.locator(".agentReview").count(), 0);
    await by("Vista previa").click();
    await by("Aprobar (1)").click();
    await page.locator(".agentBatch").waitFor();
    assert.equal(await page.locator(".agentBatch img").count(), 0);
    await by("Deshacer lote (1)").click();
    await page.getByText("Seguimientos deshechos").waitFor();
    await by("Revocar").click();
    await page.locator(".grantChoice").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".liveRow").first().click();
    await page.getByText("Sample message").waitFor();
    assert.equal(await page.locator(".liveReader img").count(), 0);
    const downloaded = page.waitForEvent("download");
    await page.locator("button.liveFile").click();
    assert.equal((await downloaded).suggestedFilename(), "agenda.txt");
    await by("Responder").click();
    const editor = page.locator(".liveEditor");
    assert.equal(
      await editor.locator("input").first().inputValue(),
      "sam@example.test",
    );
    await editor.locator(".ProseMirror").fill("Review me");
    await by("Revisar").click();
    await by("Editar").click();
    await editor.locator(".ProseMirror").fill("Approved fictional reply");
    await by("Revisar").click();
    await by("Confirmar y enviar").waitFor();
    assert.equal(deliveries.length, 0);
    await by("Confirmar y enviar").click();
    await page.getByText("Mensaje aceptado por SMTP").waitFor();
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].text, "Approved fictional reply");
    await by("Reenviar").click();
    assert.match(
      await editor.locator(".ProseMirror").innerText(),
      /Sample message/,
    );
    assert.equal(await editor.locator("input").first().inputValue(), "");
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, []);
  } finally {
    desktop.close();
    app.close();
    await page.close();
  }
}
