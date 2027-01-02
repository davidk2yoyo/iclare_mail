// Test the packaged UI and real SQLite session store with a fictional transport.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { localAi } from "../server/ai-store.mjs";
import { gateway, fake } from "../tests/helpers/gateway.mjs";
import { aiRequest } from "../server/api.ts";

const root = mkdtempSync(join(tmpdir(), "native-ui-"));
const key = randomBytes(32).toString("base64");
const calls = [];
const probes = [];
const deliveries = [];
let readAttempts = 0;
import { mailHtml } from "../server/mail/html.mjs";
const newsletter =
  '<table><tr><td style="padding:16px"><h1>Una nueva colección para diciembre</h1><p>Conoce los proyectos que seleccionó nuestro equipo esta semana.</p><a href="https://example.test/cards" style="display:block;text-align:center;background:#1f59dc;color:#fff;padding:14px;border-radius:22px;font-weight:700">Ver la colección</a><img src="https://tracker.invalid/open"><h2>Arquitectura y diseño</h2><p>El nuevo estudio aprovecha la luz natural con grandes ventanales y espacios abiertos.</p></td></tr></table>' +
  '<table><tr><td></td><td style="padding:32px"><table><tr><td style="padding:24px"><table><tr><td style="padding:30px">Importe<h2>$50.00</h2></td><td>Factura</td></tr></table></td></tr></table></td><td></td></tr></table>' +
  "<p>Contenido adicional de la selección semanal.</p>".repeat(16);

const start = () =>
  mailGateway(
    { ICLARE_DESKTOP: "1" },
    undefined,
    async (account, previous, operation) => {
      if (operation?.probe) {
        assert.equal(account.remember, false);
        probes.push(account.kind);
        if (account.kind === "smtp" && probes.length === 2)
          throw Object.assign(Error("private failure"), { code: "EAUTH" });
        return { epoch: "verify", rows: [] };
      }
      if (operation?.folderOp && operation.kind === "folders")
        return [
          "Inbox",
          "Sent",
          "Drafts",
          "Archive",
          "Junk",
          "Trash",
          "Clientes",
        ].map((path) => ({
          role: path.toLowerCase(),
          path: path === "Inbox" ? "INBOX" : path,
        }));
      if (operation?.folderOp && operation.kind === "edit") return null;
      if (operation?.folderOp && operation.kind === "counts") return {};
      if (operation?.draft) {
        deliveries.push(operation.draft);
        return { accepted: operation.draft.to, rejected: [] };
      }
      if (operation?.before)
        return {
          epoch: "123",
          hasMore: false,
          rows: [
            {
              id: "4",
              from: "Anterior",
              subject: "Archivo de abril",
              date: Date.UTC(2026, 3, 12),
            },
          ],
        };
      if (operation?.message && readAttempts++ === 0) throw Error("busy");
      if (operation?.message)
        return {
          reply: "editor@example.test",
          fromAddress: "studio@example.test",
          to: ["alex@example.test"],
          cc: ["team@example.test", "TEAM@example.test"],
          messageId: "<123@example.test>",
          runs: [{ text: "Texto de la colección" }],
          files: [],
          ...mailHtml(newsletter),
        };
      assert.equal(account.address, "alex@example.test");
      assert.equal(account.host, account.kind + ".example.test");
      calls.push(account.kind);
      return {
        epoch: "123",
        hasMore: true,
        rows:
          account.kind === "smtp"
            ? []
            : [
                {
                  id: "51",
                  from: "Estudio Norte",
                  subject: "Selección semanal de diseño",
                  date: Date.UTC(2026, 11, 24, 18, 30),
                  unread: true,
                },
              ],
      };
    },
    checkpoints(join(root, "sessions.sqlite"), key),
  );
let mail = start();
const openAiStore = () => {
  const store = localAi(
    join(root, "ai-profiles.sqlite"),
    Buffer.from(key, "base64"),
  );
  store.env.dictate = async (pcm, lang) => {
    assert.equal(lang, "es");
    assert.ok(pcm.length >= 4800);
    return "texto dictado";
  };
  return store;
};
let store = openAiStore();
// Chromium fetches AudioWorklet modules outside Playwright page.route.
const assets = createServer(async (req, res) => {
  if (req.url !== "/voice-processor.js" || req.method !== "GET") {
    res.writeHead(404).end();
    return;
  }
  const response = await worker.fetch(
    new Request("http://127.0.0.1:4198/voice-processor.js"),
    {},
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
assets.listen(0, "127.0.0.1");
await once(assets, "listening");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
  args: [
    "--host-resolver-rules=MAP 127.0.0.1:4198 127.0.0.1:" +
      assets.address().port,
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  const page = await browser.newPage({
    locale: "es-CO",
    viewport: { width: 1260, height: 820 },
  });
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const { send, calls: aiCalls } = gateway();
  const origin = "http://127.0.0.1:4198";
  const launch = randomBytes(32).toString("hex");
  await page.context().addInitScript((value) => {
    window.__iclareLaunch = value;
  }, launch);
  await page.context().route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (url.origin !== origin) {
      failures.push("Unexpected network request");
      return route.abort();
    }
    const headers = new Headers(await r.allHeaders());
    if (
      url.pathname.startsWith("/api/") &&
      headers.get("x-iclare-launch") !== launch
    ) {
      failures.push("Missing desktop authorization");
      return route.abort();
    }
    const body = r.postDataBuffer();
    if (body) headers.set("content-length", String(body.length));
    const req = new Request(url, {
      method: r.method(),
      headers,
      body: body ?? undefined,
    });
    const res = url.pathname.startsWith("/api/mail/")
      ? await mail.request(req)
      : url.pathname.startsWith("/api/ai/")
        ? await aiRequest(req, store.env, "native", (url, opts) =>
            url.endsWith("/tags")
              ? Response.json({
                  models: [{ name: "fiction:3b" }, { name: "model:custom" }],
                })
              : send(url, opts),
          )
        : await worker.fetch(req, store.env);
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  page.setDefaultTimeout(9000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function check(name) {
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /\bdemo\b|ficticios|cuentas de prueba|prototipo|7 días|7 days|sesión temporal/i,
    );
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "html,.nativeHeader,.nativeAccounts,.accountSetup,.liveMail,.flowModal,.aiCenter,.providerOptions,.aiCenter .setup",
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [
          el.className || el.tagName,
          el.scrollWidth,
          el.clientWidth,
        ]),
    );
    assert.deepEqual(overflow, [], name);
    if (process.env.MAIL_SHOTS) {
      mkdirSync("screens", { recursive: true });
      await page.mouse.move(0, 0);
      await page.evaluate(() =>
        document.querySelector(".aiCenter")?.scrollTo(0, 0),
      );
      await page.waitForTimeout(350);
      await page.screenshot({ path: "screens/native-" + name + ".png" });
    }
  }
  await page.goto(origin, { timeout: 30000 });
  const fields = page.locator(".mailServer");
  await fields.first().waitFor();
  assert.ok(
    await page.getByLabel(/Guardar la cuenta en este equipo/).isChecked(),
  );
  await page.locator("input[type=email]").fill("alex@example.test");
  await fields.first().locator("input[type=text]").fill("imap.example.test");
  await page.getByLabel("Configurar envío (opcional)").check();
  await fields.last().locator("input[type=text]").fill("smtp.example.test");
  await page.getByLabel("Usar usuario y contraseña de entrada").check();
  await fields
    .first()
    .locator("input[type=password]")
    .fill("fictional-password");
  for (const f of await fields.all())
    await f.getByLabel(/Autorizo la conexión/).check();
  await button("Probar conexión").click();
  await page.getByText(/IMAP ✓ · SMTP · Revisa tu usuario/).waitFor();
  await button("Probar conexión").click();
  await page.getByText(/IMAP ✓ · SMTP ✓ · Conexión verificada/).waitFor();
  assert.deepEqual(probes, ["imap", "smtp", "imap", "smtp"]);
  assert.deepEqual(calls, []);
  assert.deepEqual(deliveries, []);
  assert.deepEqual(
    await page.evaluate(
      async (key) =>
        (
          await (
            await fetch("/api/mail/status", {
              headers: { "x-iclare": "1", "x-iclare-launch": key },
            })
          ).json()
        ).accounts,
      launch,
    ),
    [],
  );
  await check("accounts");
  await button("Modo oscuro").click();
  await page.setViewportSize({ width: 390, height: 850 });
  await check("phone");
  await page.setViewportSize({ width: 320, height: 780 });
  await check("small");
  await page.setViewportSize({ width: 1260, height: 820 });
  await button("Guardar recepción y envío").click();
  await page.getByText(/Recepción y envío guardados/).waitFor();
  assert.deepEqual(calls, ["imap", "smtp"]);
  await button("Abrir bandeja").click();
  await page.locator(".liveRow").waitFor();
  await button("Redactar").click();
  await page.locator(".liveEditor").waitFor();
  const bodyField = page.locator(".liveEditor .ProseMirror");
  await bodyField.click();
  await page.keyboard.type("Hola equipo");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => getSelection()?.anchorOffset === 5);
  await button("Dictar mensaje").click();
  await button("Detener dictado")
    .waitFor({ timeout: 10000 })
    .catch(async (e) => {
      console.error(
        await page.locator(".liveFoot").allTextContents(),
        failures,
      );
      throw e;
    });
  assert.equal(await page.locator("dialog.voicePanel").count(), 0);
  await check("dictating");
  await page.locator(".liveWords").waitFor();
  assert.equal(await bodyField.innerText(), "Hola equipo");
  await check("live-words");
  await button("Detener dictado").click();
  await bodyField
    .getByText(/Hola texto dictado equipo/)
    .waitFor({ timeout: 8000 })
    .catch(async (e) => {
      console.log(await page.locator(".liveEditor").innerText(), failures);
      throw e;
    });
  await button("Dictar mensaje").click();
  await button("Cancelar dictado").click();
  await page.keyboard.press("Escape");
  await button("Descartar").click();
  await check("inbox");
  await button("Mensajes anteriores").click();
  await page.getByText("Archivo de abril").click();
  await page.frameLocator(".mailDocument iframe").locator("h1").waitFor();
  assert.equal(readAttempts, 2);
  await button("Volver a los más recientes").click();
  await page.locator(".liveRow").getByText("Estudio Norte").waitFor();
  await button("Añadir cuenta").click();
  await fields.first().waitFor();
  assert.equal(await page.locator("input[type=email]").inputValue(), "");
  await button("Bandeja").click();
  await page.locator(".liveRow").waitFor();
  await button("Clara").click();
  // Without a provider Clara says what is missing and leads to the only place.
  await button("Conectar mi IA").click();
  await page.locator(".providerOptions").waitFor();
  await button("Bandeja").click();
  await page.locator(".liveRow").waitFor();
  await button("Clara").click();
  const dock = page.locator("#claraDock");
  await dock.getByRole("button", { name: "Automatizaciones" }).click();
  await dock.locator(".flowIdeas:not(.blockList) button").first().click();
  await button("Probar con un correo").click();
  await button("Probar").click();
  await dock.locator(".flowResult").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await dock.isVisible(), false);
  // A rule made with an earlier version keeps working and is managed in Filters.
  const rules = (body) =>
    page.evaluate(
      async ([launch, body]) => {
        const headers = {
          "content-type": "application/json",
          "x-iclare": "1",
          "x-iclare-approve": "once",
          "x-iclare-launch": launch,
        };
        const call = async (path, value) => {
          const r = await fetch("/api/mail/" + path, {
            method: value ? "POST" : "GET",
            headers,
            body: value && JSON.stringify(value),
          });
          if (!r.ok) throw Error(await r.text());
          return r.json();
        };
        const { accounts } = await call("status");
        const id = accounts.find((a) => a.kind === "imap").id;
        return call("automations", { id, ...body });
      },
      [launch, body],
    );
  await page.keyboard.press("Escape");
  const { ticket, matches } = await rules({
    op: "preview",
    input: { from: "", subject: "diseño", action: "follow", target: "" },
  });
  assert.equal(matches, 1);
  await rules({ op: "activate", ticket });
  const previous = async () => {
    await button("Ajustes").click();
    await button("Filtros").click();
    await button("Reglas anteriores · 1").click();
  };
  const leave = async () => {
    await page.locator(".flowModal").press("Escape");
    await page.locator(".flowModal").waitFor({ state: "detached" });
    await page.locator(".filterCenter").press("Escape");
    await page.locator(".filterCenter").waitFor({ state: "detached" });
  };
  mail.close();
  mail = start();
  await page.reload();
  await page.locator(".liveRow").waitFor();
  assert.deepEqual(calls, ["imap", "smtp", "imap"]);
  await previous();
  assert.equal(await button("Crear").count(), 0);
  await check("flows-dark");
  await page.setViewportSize({ width: 390, height: 850 });
  await check("flows-mobile");
  await page.setViewportSize({ width: 1260, height: 820 });
  await button("Pausar").click();
  await button("Reanudar").waitFor();
  await leave();
  await button("Modo claro").click();
  await button("Bandeja").click();
  await previous();
  await button("Reanudar").waitFor();
  await check("flows-light");
  await leave();
  await button("Modo oscuro").click();
  await button("IA").click();
  const options = page.locator(".providerOptions");
  await options.getByText("OpenAI", { exact: true }).click();
  await page.getByText(/Tus claves quedan cifradas/).waitFor();
  await page
    .locator(".providerOptions img")
    .evaluateAll((icons) => Promise.all(icons.map((i) => i.decode())));
  assert.equal(await options.locator("img").count(), 7);
  await check("ai-dark");
  assert.equal(await page.locator(".aiCenter .centerGrid select").count(), 0);
  await page.locator("#apiKey").fill(fake);
  await button("Verificar modelo").click();
  assert.equal(aiCalls.length, 0);
  await button("Verificar conexión").click();
  await page
    .getByText(
      "La conexión funciona. Guarda y prueba abajo todas las funciones.",
    )
    .waitFor();
  assert.equal(aiCalls.length, 1);
  await page.getByText("Clave sin guardar").waitFor();
  assert.equal(await options.getByText("IA del dispositivo").count(), 0);
  await check("unsaved");
  await button("Guardar cambios").click();
  await page.getByText("Guardado. Clara ya lo usa.").waitFor();
  await options.getByText("En uso").waitFor();
  await page.locator(".providerRail").getByText("Dictado").click();
  await options.getByText("GPT Transcribe · OpenAI").click();
  await button("Guardar cambios").click();
  await page.getByText("Dictado guardado.").waitFor();
  await page.locator(".providerRail").getByText("Modelo de IA").click();
  await options.getByText("Ollama local").click();
  assert.equal(await page.locator("#apiKey").count(), 0);
  await button("fiction:3b").waitFor();
  assert.equal(await page.locator("#modelId").inputValue(), "fiction:3b");
  assert.equal(await page.locator(".aiMeter").count(), 0);
  await button("model:custom").click();
  await button("Guardar cambios").click();
  await page.getByText("Guardado. Clara ya lo usa.").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await check("ai-phone");
  store.close();
  store = openAiStore();
  await page.reload();
  await page.locator(".liveRow").waitFor();
  await button("Ajustes").click();
  await button("IA").click();
  await page
    .locator(".providerRail")
    .getByText("GPT Transcribe · OpenAI")
    .waitFor();
  assert.equal(await page.locator("#modelId").inputValue(), "model:custom");
  await button("Modo claro").click();
  await page.setViewportSize({ width: 320, height: 730 });
  await check("ai-small");
  await page.setViewportSize({ width: 1260, height: 820 });
  await check("ai-light");
  await page.locator(".providerRail").getByText("Dictado").click();
  assert.equal(await page.locator("#apiKey").inputValue(), "");
  await check("ai-voice");
  await page.locator(".providerRail").getByText("Otras IA").click();
  await button("Activar").waitFor();
  await check("ai-connect");
  await page.locator(".providerRail").getByText("Clara").click();
  await page.getByText("Lo hace directamente").waitFor();
  await check("ai-clara");
  await page.locator(".providerRail").getByText("Avanzado").click();
  await page.locator(".functionRouting select").last().selectOption("openai");
  await button("Guardar cambios").click();
  await page.getByText("Funciones guardadas.").waitFor();
  await check("assignments");
  assert.equal(aiCalls.length, 1);
  assert.ok(
    !(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    ).includes(fake),
  );
  await page.locator(".providerRail").getByText("Modelo de IA").click();
  await options.getByText("OpenAI", { exact: true }).click();
  await button("Guardar cambios").click();
  await page.getByText("Guardado. Clara ya lo usa.").waitFor();
  await button("Cuentas").click();
  await page.locator(".linkedMail button").first().click();
  await check("settings");
  await button("Añadir cuenta").click();
  await page.locator(".mailServer").first().waitFor();
  assert.equal(await page.locator("input[type=email]").inputValue(), "");
  await page.locator(".linkedMail button").first().click();
  await page.getByText("Firma de correo", { exact: true }).click();
  await page
    .getByLabel("Firma", { exact: true })
    .fill("Alex Torres\nDirección de diseño · Estudio Sur");
  // Saving the AI was the permission, so nothing else is asked.
  await button("Mejorar con IA").click();
  await page.locator(".signatureIdea").waitFor();
  assert.match(aiCalls.at(-1).body, /Alex Torres/);
  assert.doesNotMatch(aiCalls.at(-1).body, /alex@example.test/);
  await check("signature-idea");
  await page
    .locator(".signatureIdea")
    .getByRole("button", { name: "Descartar" })
    .click();
  await button("Guardar firma").click();
  await page.getByText("Firma guardada.").waitFor();
  mail.close();
  mail = start();
  await page.reload();
  await page.locator(".liveRow").first().click();
  await page.frameLocator(".mailDocument iframe").locator("h1").waitFor();
  const amount = page
    .frameLocator(".mailDocument iframe")
    .locator("h2")
    .filter({ hasText: "$50.00" });
  const checkReceipt = async () =>
    assert.ok(
      await amount.evaluate(
        (el) =>
          el.clientHeight < 2 * parseFloat(getComputedStyle(el).lineHeight),
      ),
    );
  await checkReceipt();
  await check("reader");
  await button("Responder a todos").click();
  assert.equal(
    await page.locator(".header-cc input").inputValue(),
    "team@example.test",
  );
  await page.keyboard.press("Escape");
  await page
    .frameLocator(".mailDocument iframe")
    .locator("a[href]")
    .first()
    .click();
  await page.getByText("https://example.test/cards", { exact: true }).waitFor();
  await page.locator(".linkReview button").last().click();
  await page.locator(".liveReader .readerMore").click();
  await button("Texto plano").click();
  await page.getByText("Texto de la colección", { exact: true }).waitFor();
  await page.locator(".liveReader .readerMore").click();
  await button("Ver con formato").click();
  await page
    .locator(".liveReader")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  assert.ok(
    await button("Responder").evaluate(
      (el) =>
        el.getBoundingClientRect().top >=
        el.closest(".liveReader").getBoundingClientRect().top - 1,
    ),
  );
  await check("reader-assistant");
  await page.locator(".liveReader").evaluate((el) => (el.scrollTop = 0));
  await button("Modo oscuro").click();
  await page.setViewportSize({ width: 390, height: 820 });
  await checkReceipt();
  await check("reader-phone");
  await button("Responder").click();
  const editor = page.locator(".liveEditor");
  await editor.locator(".ProseMirror").click();
  await page.keyboard.type("Gracias por compartir el proyecto.");
  await page.keyboard.press("Control+a");
  await button("Negrita").click();
  await editor.getByLabel("Fuente", { exact: true }).selectOption("Georgia");
  await editor.getByLabel("Tamaño", { exact: true }).selectOption("18");
  await editor.locator(".ProseMirror strong").waitFor();
  assert.equal(
    await editor.getByLabel("Fuente", { exact: true }).inputValue(),
    "Georgia",
  );
  await check("composer-phone");
  await page.setViewportSize({ width: 1260, height: 820 });
  await button("Quitar firma").click();
  await button("Insertar firma").click();
  await check("composer");
  await editor.locator(".ProseMirror").click();
  await editor
    .locator(".ProseMirror strong")
    .first()
    .evaluate((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      getSelection().setBaseAndExtent(text, 0, text, 7);
    });
  await page.waitForTimeout(100);
  await page.waitForFunction(
    () => getSelection()?.toString().trim() === "Gracias",
  );
  await button("Escribir con IA").click();
  await page.getByText("Editando solo el texto seleccionado").waitFor();
  await button("Cerrar asistente").click();
  await editor.locator(".ProseMirror").click();
  await page.keyboard.press("End");
  await page.waitForFunction(() => getSelection()?.isCollapsed);
  await button("Escribir con IA").click();
  await page
    .getByLabel("Instrucciones", { exact: true })
    .fill("Añade una pregunta por los horarios");
  // The model is chosen in Settings, so the editor only says which one it is.
  assert.equal(await page.locator(".aiHeading select").count(), 0);
  await page
    .locator(".aiHeading")
    .getByText(/OpenAI/)
    .waitFor();
  // There is a draft already, so the request changes it.
  await button("Cambiar mi texto").click();
  // Saving the AI in Settings was the permission. Writing does not ask again.
  await page.locator(".aiPreview").waitFor();
  assert.equal(await page.locator(".transferReview").count(), 0);
  await check("context");
  assert.match(aiCalls.at(-1).body, /Texto de la colección/);
  assert.match(aiCalls.at(-1).body, /Gracias por compartir el proyecto/);
  assert.doesNotMatch(aiCalls.at(-1).body, /Alex Torres|editor@example/);
  await button("Cerrar asistente").click();
  assert.equal(deliveries.length, 0);
  await page.evaluate(() => (localStorage.undoSeconds = "3"));
  page.once("dialog", (d) => d.accept());
  await button("Enviar").click();
  await editor
    .locator(".outFiles")
    .getByText("Deshacer", { exact: true })
    .click();
  await editor.locator(".ProseMirror strong").waitFor();
  assert.equal(deliveries.length, 0);
  page.once("dialog", (d) => d.accept());
  await button("Enviar").click();
  await page.getByText("Enviado", { exact: true }).waitFor();
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].inReplyTo, "<123@example.test>");
  assert.match(deliveries[0].html, /font-family:Georgia;font-size:18px/);
  assert.match(deliveries[0].html, /<strong>Gracias/);
  assert.match(deliveries[0].text, /Alex Torres/);
  await button("Modo claro").click();
  await button("Reenviar").click();
  await check("composer-light");
  await page.keyboard.press("Escape");
  // Exercise independent webviews with the same ephemeral launch capability.
  await page.context().addInitScript(() => {
    window.__iclareWindows = false;
    window.__iclareFrame = true;
  });
  await page.reload();
  await page.locator(".liveRow").first().waitFor();
  await page
    .locator(".windowFrame")
    .getByRole("button", { name: "Minimizar", exact: true })
    .waitFor();
  async function openEditor() {
    const opened = page.waitForEvent("popup");
    await button("Redactar").click();
    const win = await opened;
    win.setDefaultTimeout(9000);
    await win.locator(".detached .ProseMirror").waitFor();
    return win;
  }
  const one = await openEditor();
  await one.locator(".ProseMirror").fill("Primer borrador");
  await one.setViewportSize({ width: 1100, height: 760 });
  await one.locator(".composeTools input[type=file]").setInputFiles({
    name: "propuesta.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("ejemplo"),
  });
  await one.locator(".filePill").waitFor();
  assert.ok(
    await one
      .locator(".composeTools")
      .evaluate((el) => el.getBoundingClientRect().top > innerHeight * 0.65),
  );
  if (process.env.MAIL_SHOTS)
    await one.screenshot({ path: "screens/new-window.png" });
  await one.locator(".filePill").click();
  const two = await openEditor();
  await two.locator(".ProseMirror").fill("Segundo borrador");
  assert.equal(
    await one.locator(".ProseMirror").innerText(),
    "Primer borrador",
  );
  // Open drafts follow the theme of the main window and keep their text.
  await button("Modo oscuro").click();
  await one.locator(".app.dark").waitFor();
  await two.locator(".app.dark").waitFor();
  assert.equal(
    await one.locator(".ProseMirror").innerText(),
    "Primer borrador",
  );
  await one.getByRole("button", { name: "Escribir con IA" }).click();
  await one.locator(".aiCard").waitFor();
  for (const width of [860, 390]) {
    await one.setViewportSize({ width, height: 740 });
    assert.ok(
      await one.evaluate(
        () =>
          document.querySelector(".aiCard").clientHeight < innerHeight * 0.4 &&
          document.querySelector(".liveFields").clientHeight > 240,
      ),
    );
    if (process.env.MAIL_SHOTS)
      await one.screenshot({ path: "screens/native-window-" + width + ".png" });
  }
  await button("Ajustes").click();
  assert.equal(
    await two.locator(".ProseMirror").innerText(),
    "Segundo borrador",
  );
  // Closing the window asks what to do with the message.
  for (const [win, choice] of [
    [one, "Guardar borrador"],
    [two, "Descartar"],
  ]) {
    const closed = win.waitForEvent("close");
    await win.evaluate(() => window.dispatchEvent(new Event("iclare-close")));
    await win.getByRole("button", { name: choice, exact: true }).click();
    await closed;
  }
  assert.equal(await page.locator(".nativeOptions select").count(), 1);
  await page.getByLabel("Idioma").selectOption("en");
  await button("Accounts").click();
  await page
    .locator(".linkedMail")
    .getByText(/IMAP \+ SMTP/)
    .waitFor();
  assert.equal(await page.locator(".linkedMail button").count(), 1);
  await page.locator(".linkedMail button").first().click();
  await button("Update password").click();
  assert.equal(await page.locator("input[type=password]").inputValue(), "");
  assert.equal(
    await page.locator(".mailServer input[type=text]").inputValue(),
    "imap.example.test",
  );
  await page.locator("input[type=password]").fill("changed-fictional-password");
  await page.getByLabel(/I authorize/).check();
  await button("Update password").click();
  await button("Manage sending (SMTP)").click();
  page.once("dialog", (d) => d.accept());
  await button("Disconnect").click();
  await page.locator(".mailFields").waitFor();
  await page.reload();
  await page.locator(".liveRow").waitFor();
  await button("Settings").click();
  await button("Accounts").click();
  await page.locator(".linkedMail button").first().click();
  await button("Set up sending (SMTP)").waitFor();
  assert.equal(await page.locator(".linkedMail button").count(), 1);
  await check("saved");
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
    /fictional-password|alex@example/,
  );
  assert.deepEqual(failures, []);
  console.log(
    "Desktop account creation, restart, refresh, password update and SMTP removal passed",
  );
} finally {
  for (const context of browser.contexts())
    await context.unrouteAll({ behavior: "wait" });
  assets.close();
  store.close();
  await browser.close();
  mail.close();
  rmSync(root, { recursive: true, force: true });
}
