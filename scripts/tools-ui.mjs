// Another assistant prepares a message and the person sends it. Then Clara uses
// a connected service. Everything is fictional and stays on this computer.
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
import { nebius } from "../tests/helpers/nebius.mjs";
import { service } from "../tests/helpers/mcp-service.mjs";
import { aiRequest } from "../server/api.ts";
import { defaults } from "../src/ai-contract.ts";
const address = "alex@example.test",
  origin = "http://127.0.0.1:4198",
  model = "fiction/thinker";
const imap = await imapServer({
  folders: {
    INBOX: {
      messages: [
        ["Ricardo Pérez <ricardo@norte.test>", "Reunión de enero"],
        ["Ricardo Gil <rgil@sur.test>", "Presupuesto"],
        ["Ana Ruiz <ana@example.test>", "Contrato"],
      ].map(([from, subject]) => ({
        from,
        to: address,
        subject,
        body: "Hola Alex:\n¿Lo vemos el jueves?\nGracias",
      })),
    },
    Enviados: { use: "\\Sent" },
  },
});
const pool = connectionPool(3000);
const deliveries = [];
const socket = async (a, previous, op, size) => {
  if (op?.draft) {
    deliveries.push(op.draft);
    return { accepted: op.draft.to, rejected: [] };
  }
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
const mail = mailGateway({ ICLARE_DESKTOP: "1" }, undefined, socket);
const after = [];
const notes = await service({ after: (f) => after.push(f) }, { key: fake });
async function ask(route, value) {
  const body = JSON.stringify(value);
  const r = await mail.request(
    new Request(origin + "/api/mail/" + route, {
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
  assert.ok(r.ok, route);
  return r.json();
}
for (const kind of ["imap", "smtp"])
  await ask("sync", {
    kind,
    address,
    host: kind + ".example.test",
    approvedHost: kind + ".example.test:" + (kind === "imap" ? 993 : 465),
    password: "fictional",
    enable: true,
  });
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
const { token } = await ask("mcp", { op: "on" });
/** Claude, on this same computer. */
async function claude(name, args) {
  const r = await mail.mcp(
    new Request(origin + "/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        "x-iclare-client": "Claude",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
  );
  const { result } = await r.json();
  assert.equal(result.isError, false, result.content[0].text);
  return result.structuredContent;
}
const chat = (turn) => ({
  text: JSON.stringify({ answer: "", actions: [], ...turn }),
});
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
  await page.addInitScript(() => {
    localStorage.undoSeconds ??= "3";
  });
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
  const button = (name, at = page) =>
    at.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    if (!process.env.MAIL_SHOTS) return;
    mkdirSync("screens/tools", { recursive: true });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: "screens/tools/" + name + ".png",
      animations: "disabled",
    });
  };
  const fits = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const inbox = async () => {
    const row = page.locator(".liveRow").first();
    const home = page.locator(".spaceHeading").first();
    await row.or(home).first().waitFor();
    if (await home.count()) await home.click();
    await row.waitFor();
  };
  await page.goto(origin);
  await inbox();

  // Claude finds the person and leaves the message ready.
  const { people } = await claude("find_people", { name: "ricardo" });
  assert.equal(people.length, 2);
  const message = {
    to: "ricardo@norte.test",
    subject: "Reunión del jueves",
    text: "Hola, Ricardo:\n\n¿Te va bien el jueves a las 10:00?\n\nGracias",
    ready: true,
  };
  const { draft } = await claude("create_draft", message);
  const card = page.locator(".readyMail");
  await card.getByText("Claude preparó este correo").waitFor();
  await card.getByText("primera vez").waitFor();
  assert.match(await card.innerText(), /ricardo@norte\.test/);
  await shot("listo");
  // A change of the text a moment before cannot be sent by the same click.
  await claude("create_draft", {
    ...message,
    draft,
    text: message.text + "\nAlex",
  });
  await card.getByText(/Gracias\s+Alex/).waitFor();
  assert.equal(await button("Enviar", card).isDisabled(), true);
  await button("Enviar", card).click();
  await card.getByText(/Se enviará en/).waitFor();
  await shot("enviando");
  await button("Deshacer", card).click();
  await button("Enviar", card).waitFor();
  assert.equal(deliveries.length, 0);
  await button("Enviar", card).click();
  await card.getByText("Enviado").waitFor({ timeout: 15000 });
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0].to, ["ricardo@norte.test"]);
  assert.match(deliveries[0].text, /Gracias\nAlex$/);
  assert.equal((await claude("draft_status", { draft })).status, "sent");

  // Not now keeps it in Drafts. Edit opens the editor with everything.
  await claude("create_draft", { ...message, subject: "Para luego" });
  await card.getByText("Para luego").waitFor({ timeout: 15000 });
  await button("Ahora no, a Borradores", card).click();
  await card.waitFor({ state: "detached" });
  await claude("create_draft", { ...message, subject: "Para editar" });
  await card.getByText("Para editar").waitFor();
  await button("Editar", card).click();
  const editor = page.locator(".liveEditor");
  await editor.getByText(/¿Te va bien el jueves/).waitFor();
  await shot("editar");
  await page.waitForTimeout(900);
  assert.equal((await ask("outgoing", { op: "waiting" })).items.length, 0);
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "detached" }).catch(() => {});
  await page.reload();
  await inbox();

  // Settings: connect a service with its key.
  await button("Ajustes").click();
  await button("IA").click();
  await page.getByText("Herramientas", { exact: true }).click();
  const tools = page.locator(".claraTools");
  await tools.getByRole("button", { name: "Notion" }).waitFor();
  await shot("ajustes");
  await tools.getByRole("button", { name: "Otro servicio" }).click();
  await tools.getByLabel("Nombre").fill("Mis notas");
  await tools.getByLabel("Dirección MCP").fill(notes.url);
  await tools.getByLabel("Clave, si te dio una").fill("otra");
  await tools.getByText("Avanzado").click();
  await tools.getByLabel(/Cabecera de la clave/).fill("x-api-key");
  await button("Conectar", tools).click();
  await tools.getByText("El servicio no aceptó la clave.").waitFor();
  await shot("clave-mal");
  await tools.getByLabel("Clave, si te dio una").fill(fake);
  await button("Conectar", tools).click();
  await tools.getByText("2 herramientas en uso").click();
  // Only the one that reads can be used without asking.
  assert.deepEqual(
    await tools
      .locator("li select")
      .evaluateAll((all) => all.map((s) => s.options.length)),
    [3, 2],
  );
  await shot("conectado");
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await fits(), "Settings at " + width);
    if (width === 390) await shot("ajustes-movil");
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await button("Bandeja").click();
  await inbox();

  // Clara looks in the notes, asks which Ricardo, and leaves it ready.
  await button("Clara").click();
  const desk = page.locator("#claraDock");
  const input = desk.getByRole("textbox", { name: "Mensaje" });
  let step = 0;
  script = (task, n, body) => {
    if (task !== "chat") return {};
    const prompt = body.messages[0].content;
    step++;
    if (step === 1) {
      assert.match(prompt, /mis_notas\.find_note\(words\*: string/);
      return chat({
        tool: { name: "mis_notas.find_note", input: '{"words":"Ricardo"}' },
      });
    }
    if (step === 2) {
      assert.match(prompt, /Nota: Ricardo/);
      return chat({
        answer: "Lo dejo listo.",
        write: {
          to: "Ricardo",
          cc: "",
          subject: "Lo acordado",
          text: "Hola, Ricardo:\n\nTe confirmo lo que acordamos.\n\nSaludos",
        },
      });
    }
    assert.match(prompt, /Correo preparado para ricardo@norte\.test/);
    return chat({
      answer: "Más corto.",
      write: {
        to: "ricardo@norte.test",
        cc: "",
        subject: "Lo acordado",
        text: "Confirmado, Ricardo. Saludos",
      },
    });
  };
  await input.fill("Mira en mis notas qué acordé con Ricardo y escríbele");
  await input.press("Enter");
  await desk.getByText(/También las herramientas que conectaste/).waitFor();
  await button("Permitir en esta conversación", desk).click();
  await desk.getByText("¿Usar Mis notas · Buscar notas?").waitFor();
  assert.match(await desk.locator(".chatAsk").innerText(), /words: Ricardo/);
  assert.equal(notes.called, undefined);
  await shot("clara-pregunta");
  await button("Usarla", desk).click();
  await desk.getByText("¿A qué Ricardo?").waitFor();
  await desk.getByText("Mis notas · Buscar notas").waitFor();
  await shot("clara-elige");
  await desk.getByRole("button", { name: /Ricardo Pérez/ }).click();
  await card.getByText("Clara preparó este correo").waitFor();
  await shot("clara-listo");
  await input.fill("Hazlo más corto");
  await input.press("Enter");
  await card.getByText("Confirmado, Ricardo. Saludos").waitFor();
  assert.equal((await ask("outgoing", { op: "waiting" })).items.length, 1);
  await page.evaluate(() => {
    localStorage.undoSeconds = "1";
  });
  await button("Enviar", card).click();
  await card.getByText("Enviado").waitFor({ timeout: 15000 });
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[1].text, "Confirmado, Ricardo. Saludos");

  // Saying no uses nothing.
  notes.called = undefined;
  script = (task) =>
    task === "chat"
      ? chat({ tool: { name: "mis_notas.add_note", input: '{"words":"x"}' } })
      : {};
  await input.fill("Apunta x en mis notas");
  await input.press("Enter");
  await desk.getByText(/Puede hacer cambios allí/).waitFor();
  await button("Ahora no", desk).click();
  await desk.locator(".chatWork").waitFor({ state: "detached" });
  assert.equal(notes.called, undefined);
  await claude("create_draft", message);
  await card
    .getByText("Claude preparó este correo")
    .waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await fits(), "Card at 390");
  await shot("listo-movil");
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => (localStorage.theme = "dark"));
  await page.reload();
  await card
    .getByText("Claude preparó este correo")
    .waitFor({ timeout: 15000 });
  await shot("listo-oscuro");
  assert.deepEqual(failures, []);
  console.log("Tools journey passed");
} catch (e) {
  mkdirSync("screens", { recursive: true });
  await page?.screenshot({ path: "screens/tools-failure.png" }).catch(() => {});
  if (failures.length) console.error(failures);
  throw e;
} finally {
  for (const context of browser.contexts())
    await context.unrouteAll({ behavior: "ignoreErrors" });
  await browser.close();
  mail.close();
  pool.drain();
  imap.close();
  for (const f of after) f();
}
