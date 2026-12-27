// Press every AI button in the packaged interface. The provider is fictional and
// behaves like a reasoning model. The mailbox speaks IMAP on this computer.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { ImapFlow } from "imapflow";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { mailGateway } from "../server/mail/gateway.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapServer } from "../tests/helpers/imap.mjs";
import { gateway, fake } from "../tests/helpers/gateway.mjs";
import { answers, letter, nebius } from "../tests/helpers/nebius.mjs";
import { aiRequest, automationAi } from "../server/api.ts";
import { defaults } from "../src/ai-contract.ts";

const address = "alex@example.test",
  origin = "http://127.0.0.1:4198",
  model = "fiction/thinker";
const imap = await imapServer({
  folders: {
    INBOX: {
      messages: [
        {
          from: "ana@example.test",
          to: address,
          subject: "Contrato",
          body: letter,
        },
      ],
    },
  },
});
const pool = connectionPool(3000);
const deliveries = [];
const socket = async (a, previous, op, size) => {
  if (op?.draft) deliveries.push(op.draft);
  if (a.kind === "smtp") return { epoch: "verify", rows: [] };
  return pool.use(
    a.address,
    async () => {
      const client = new ImapFlow({
        host: "127.0.0.1",
        port: imap.port,
        secure: false,
        doSTARTTLS: false,
        auth: { user: a.address, pass: "x" },
        logger: false,
        disableAutoIdle: true,
      });
      client.on("error", () => client.close());
      await client.connect();
      return client;
    },
    (client) => imapWork(client, previous, op, size),
  );
};
let script = () => ({});
const provider = nebius((...a) => script(...a));
const { env, api } = gateway();
const mail = mailGateway(
  { ICLARE_DESKTOP: "1" },
  undefined,
  socket,
  undefined,
  automationAi(env, "alice", provider.send),
);
for (const kind of ["imap", "smtp"]) {
  const body = JSON.stringify({
    kind,
    address,
    host: kind + ".example.test",
    approvedHost: kind + ".example.test:" + (kind === "imap" ? 993 : 465),
    password: "fictional",
    enable: true,
  });
  const r = await mail.request(
    new Request(origin + "/api/mail/sync", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)),
        "x-iclare": "1",
        "x-iclare-approve": "once",
      },
      body,
    }),
  );
  assert.ok(r.ok, await r.text());
}
const first = await (await api("profile")).json();
assert.ok(
  (
    await api("save", first, {
      id: "nebius",
      key: fake,
      prefs: {
        ...defaults,
        writer: "nebius",
        daily: 100,
        models: { ...defaults.models, nebius: model },
      },
    })
  ).ok,
);
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
});
const failures = [];
let page;
try {
  page = await browser.newPage({
    locale: "es-CO",
    viewport: { width: 1280, height: 860 },
  });
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.context().route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (url.origin !== origin) {
      failures.push("Unexpected network request");
      return route.abort();
    }
    const headers = new Headers(await r.allHeaders());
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
        ? await aiRequest(req, env, "alice", provider.send)
        : await worker.fetch(req, env);
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    if (!process.env.MAIL_SHOTS) return;
    mkdirSync("screens/ai", { recursive: true });
    await page.waitForTimeout(150);
    await page.screenshot({ path: "screens/ai/" + name + ".png" });
  };
  const allow = () => button("Autorizar una vez").click();
  const text = () => page.locator(".aiPreview").inputValue();
  const wait = (value) =>
    page.waitForFunction(
      (v) => document.querySelector(".aiPreview")?.value === v,
      value,
    );
  await page.goto(origin);
  await page.locator(".liveRows").getByText("Contrato").first().click();
  await page.locator(".readAssist").waitFor();

  // Reading: summary, a question, and a suggested reply.
  await button("Resumir").click();
  await allow();
  await page.getByText(answers.summary, { exact: true }).waitFor();
  await shot("resumen");
  await page.getByLabel("Preguntar sobre este correo").fill("¿Para cuándo?");
  await button("Preguntar").click();
  await allow();
  await page.getByText(answers.ask, { exact: true }).waitFor();
  await button("Sugerir respuesta").click();
  await allow();
  await page
    .locator(".readAssist .readerText")
    .getByText(/firmado/)
    .waitFor();

  // Writing: one click answers the open message, without any instructions.
  await button("Responder").click();
  await button("Escribir con IA").click();
  await shot("asistente");
  assert.ok(
    await button("Escribir la respuesta").evaluate(
      (el) => el.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  await button("Escribir la respuesta").click();
  await allow();
  await wait(answers.reply);
  await shot("respuesta");
  // Changes on the suggestion do not ask again.
  for (const [name, task] of [
    ["Más corto", "shorten"],
    ["Más formal", "formal"],
    ["Más cercano", "friendly"],
    ["Otra versión", "revise"],
  ]) {
    await button(name).click();
    await wait(answers[task]);
  }
  await page.getByLabel("Pedir un cambio").fill("Será por Teams");
  await button("Aplicar").click();
  await wait(answers.revise);
  assert.match(
    provider.calls.at(-1).body.messages[0].content,
    /Será por Teams/,
  );
  await button("Usar este texto").click();
  const body = page.locator(".ProseMirror");
  await body.getByText(/por Teams/).waitFor();

  // Improving text that is already written.
  await body.fill("hola ana como estas");
  await button("Escribir con IA").click();
  for (const [name, task] of [
    ["Mejorar", "polish"],
    ["Acortar", "shorten"],
    ["Formal", "formal"],
    ["Cercano", "friendly"],
    ["Asunto", "subject"],
  ]) {
    await button(name).click();
    await allow();
    await wait(answers[task]);
    if (task === "polish") {
      assert.ok(await page.locator(".aiMarks mark").count());
      await shot("mejorar");
    }
    await button("Volver").click();
  }
  await page.getByLabel("Traducir mi texto").selectOption("en");
  await allow();
  await wait(answers.translate);
  await button("Volver").click();
  // Text that needs nothing is good news, not an error.
  await body.fill(answers.polish);
  await button("Escribir con IA").waitFor();
  await button("Mejorar").click();
  await allow();
  await page.getByText(/Tu texto ya está bien/).waitFor();
  assert.equal(await page.locator(".aiCard [role=alert]").count(), 0);
  // A model that spends everything thinking is explained, and can be retried.
  script = () => ({ text: "", finish: "length" });
  await button("Acortar").click();
  await allow();
  await page.getByText(/gastó todo su espacio pensando/).waitFor();
  await shot("error");
  script = () => ({});
  await button("Reintentar").click();
  await allow();
  await wait(answers.shorten);
  // Stop leaves the message untouched.
  await button("Volver").click();
  script = () => ({ wait: 1500 });
  await button("Formal").click();
  await allow();
  await button("Detener").click();
  script = () => ({});
  assert.match(await body.innerText(), /¿Cómo estás\?/);
  await button("Cerrar asistente").click();
  assert.equal(deliveries.length, 0);

  // Agent: a question about the mailbox, then an agent that reads with AI.
  await button("Agente de correo").click();
  const desk = page.locator("dialog[open]").last();
  script = (task) =>
    task === "find"
      ? { text: JSON.stringify({ answer: "", read: [1, "999"] }) }
      : {};
  await desk.locator(".deskAsk input").fill("¿Qué me pidió Ana?");
  await page.keyboard.press("Enter");
  await desk.getByText(answers.ask, { exact: true }).waitFor();
  await desk
    .getByRole("button", { name: /Contrato/ })
    .first()
    .waitFor();
  await shot("pregunta-buzon");
  await desk
    .locator(".deskAsk input")
    .fill("Cada vez que llegue un contrato, resume y prepara una respuesta");
  await page.keyboard.press("Enter");
  await button("Ejecutar una vez").waitFor();
  await desk.getByText(/Leer con/).waitFor();
  await shot("agente-plan");
  await button("Ejecutar una vez").click();
  await button("Revisar respuesta").first().waitFor();
  await desk
    .getByText(/Con IA/)
    .first()
    .waitFor();
  await desk.getByText(/Enviar el contrato firmado/).waitFor();
  assert.doesNotMatch(await desk.innerText(), /Voy a revisarlo/);
  await shot("agente-resultado");
  await button("Revisar respuesta").first().click();
  await page
    .locator(".ProseMirror")
    .getByText(/te enviaré/)
    .first()
    .waitFor();
  assert.equal(deliveries.length, 0);

  // Settings: the self-test runs every feature with fictional text.
  await page.reload();
  await page.locator(".liveRows").waitFor();
  await button("Ajustes").click();
  await button("Redacción e IA").click();
  script = (task) => (task === "summary" ? { status: 503 } : {});
  await button("Probar todas las funciones").click();
  await button("Copiar informe").waitFor();
  assert.equal(await page.locator(".aiCheck li").count(), 11);
  assert.equal(await page.locator('.aiCheck li[data-state="fail"]').count(), 1);
  await page.locator(".aiCheck").scrollIntoViewIfNeeded();
  await shot("prueba");
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(failures, []);
  const used = new Set(provider.calls.map((c) => c.task));
  assert.ok(!used.has(undefined));
  console.log("AI journey passed · " + used.size + " tasks");
} catch (e) {
  await page?.screenshot({ path: "screens/ai-failure.png" }).catch(() => {});
  if (failures.length) console.error(failures);
  throw e;
} finally {
  await browser.close();
  mail.close();
  pool.drain();
  imap.close();
}
