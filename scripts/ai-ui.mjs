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
import { chatArchive } from "../server/mail/chats.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { defaults } from "../src/ai-contract.ts";

const address = "alex@example.test",
  origin = "http://127.0.0.1:4198",
  model = "fiction/thinker";
const imap = await imapServer({
  folders: {
    ArchivoPersonal: {},
    INBOX: {
      messages: [
        {
          from: "ana@example.test",
          to: address,
          subject: "Contrato",
          body: letter,
        },
        ...[
          ["archivo", "Registro privado 781", "Solo para archivo 781."],
          ["luis", "Horario", "¿Te viene bien el martes?"],
          ["eva", "Factura 12", "Adjunto la factura de 80 euros."],
          ...Array.from({ length: 20 }, (_, i) => [
            "avisos",
            "Boletín " + (i + 1),
            "Novedades de la semana.",
          ]),
        ].map(([from, subject, body]) => ({
          from: from + "@example.test",
          to: address,
          subject,
          body,
        })),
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
  {
    ...automationAi(env, "alice", provider.send),
    // The same check the installed app makes before each request.
    guard: (allowed) => (env.allowed = allowed),
  },
);
async function connect(kind, address) {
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
for (const kind of ["imap", "smtp"]) await connect(kind, address);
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
// Conversations go to a real encrypted store, as with a remembered account.
// It starts with the single record that older versions kept.
const vault = checkpoints();
let owner;
const chats = async (b) => {
  // Reading from a slow disk must not change what the person sees.
  if (b.op === "get") await new Promise((r) => setTimeout(r, 400));
  if (!owner) {
    owner = b.id;
    vault.writeFeature(
      "chat",
      owner,
      Array.from({ length: 60 }, (_, i) => ({
        key: crypto.randomUUID(),
        at: Date.now() - (i + 1) * 86400000,
        turns: [
          { who: "user", text: "Consulta antigua " + (i + 1) },
          { who: "ai", text: i === 47 ? "El código es cigüeña." : "Listo." },
        ],
      })),
    );
  }
  try {
    return Response.json(chatArchive(vault, b));
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }
};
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
    let res =
      url.pathname === "/api/mail/chats"
        ? await chats(r.postDataJSON())
        : url.pathname.startsWith("/api/mail/")
          ? await mail.request(req)
          : url.pathname.startsWith("/api/ai/")
            ? await aiRequest(req, env, "alice", provider.send)
            : await worker.fetch(req, env);
    if (url.pathname === "/api/mail/inbox" && res.ok) {
      const inbox = await res.json();
      for (const a of inbox.accounts ?? [])
        if (a.kind === "imap") a.remember = true;
      res = Response.json(inbox);
    }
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
    await page.screenshot({
      path: "screens/ai/" + name + ".png",
      animations: "disabled",
      timeout: 30000,
    });
  };
  const text = () => page.locator(".aiPreview").inputValue();
  const wait = (value) =>
    page.waitForFunction(
      (v) => document.querySelector(".aiPreview")?.value === v,
      value,
    );
  await page.goto(origin);
  await page.locator(".spaceHeading").first().click();
  // A deterministic inbox filter runs without the AI provider. The subsequent
  // chat must use the remaining messages only, even when the filter is active.
  const archived = page.locator(".liveRow", {
    hasText: "Registro privado 781",
  });
  await archived.click();
  await page.locator(".liveReader .readerMore").click();
  await page.locator(".readerMenu .makeFilter").click();
  await page.locator(".pickFilterFolder").click();
  await page
    .locator(".destination .pickerList")
    .getByText("ArchivoPersonal", { exact: true })
    .click();
  await page.locator(".filterSamples input").check();
  await shot("filtro-integrado");
  await page.locator(".filterFoot .primary:enabled").click();
  await page.locator(".filterItem").first().waitFor();
  await page.keyboard.press("Escape");
  await archived.waitFor({ state: "detached" });
  assert.equal(imap.boxes.get("ArchivoPersonal").messages.length, 1);
  assert.equal(provider.calls.length, 0);
  await page.locator(".liveRows").getByText("Contrato").first().click();
  await page.locator(".claraTop").waitFor();

  // Reading: summary, a question, and a suggested reply.
  const consent = page.locator("dialog.aiConsent");
  await button("Resumir").click();
  await consent.getByText(/¿Permitir que Nebius/).waitFor();
  assert.equal(provider.calls.length, 0);
  await shot("permiso");
  // Saying no sends nothing and explains why.
  await button("Ahora no").click();
  await page.getByText(/no tiene permiso para leer tu correo/).waitFor();
  assert.equal(provider.calls.length, 0);
  await button("Reintentar").click();
  await button("Permitir").click();
  // From here on nothing asks again, in any function.
  await page.getByText(answers.summary, { exact: true }).waitFor();
  await shot("resumen");
  await button("Preguntar").click();
  await page.getByLabel("Preguntar sobre este correo").fill("¿Para cuándo?");
  await page.locator(".askMail button[type='submit']").click();
  await page.getByText(answers.ask, { exact: true }).waitFor();
  await button("Responder con Clara").click();
  await page
    .locator(".claraBottom .readerText")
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
    await wait(answers[task]);
    if (task === "polish") {
      assert.ok(await page.locator(".aiMarks mark").count());
      await shot("mejorar");
    }
    await button("Volver").click();
  }
  await page.getByLabel("Traducir mi texto").selectOption("en");
  await wait(answers.translate);
  await button("Volver").click();
  // A request with text already written changes that text, never answers it.
  await body.fill("Hola, Ana: nos vemos el 4 de diciembre.");
  await page.getByLabel("Instrucciones", { exact: true }).waitFor();
  assert.ok(await button("Cambiar mi texto").isDisabled());
  assert.ok(await button("Escribir de cero").isVisible());
  await page
    .getByLabel("Instrucciones", { exact: true })
    .fill("pon la fecha del 4 de enero y hazlo más cordial");
  await shot("cambiar-mi-texto");
  if (process.env.MAIL_SHOTS) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator(".app").evaluate((el) => el.classList.add("dark"));
    await button("Cambiar mi texto").scrollIntoViewIfNeeded();
    await shot("cambiar-mi-texto-estrecho");
    await page.locator(".app").evaluate((el) => el.classList.remove("dark"));
    await page.setViewportSize({ width: 1280, height: 860 });
  }
  await button("Cambiar mi texto").click();
  await wait(answers.revise);
  assert.equal(provider.calls.at(-1).task, "revise");
  const change = JSON.parse(
    provider.calls.at(-1).body.messages[0].content.split("\n").at(-1),
  );
  assert.match(change.content, /4 de enero/);
  assert.match(change.draft, /4 de diciembre/);
  assert.match(change.receivedEmail, /firmado/);
  assert.ok(change.today && change.subject);
  await button("Volver").click();
  await page.getByLabel("Instrucciones", { exact: true }).fill("");
  // Text that needs nothing is good news, not an error.
  await body.fill(answers.polish);
  await button("Escribir con IA").waitFor();
  await button("Mejorar").click();
  await page.getByText(/Tu texto ya está bien/).waitFor();
  assert.equal(await page.locator(".aiCard [role=alert]").count(), 0);
  // A model that spends everything thinking is explained, and can be retried.
  script = () => ({ text: "", finish: "length" });
  await button("Acortar").click();
  await page.getByText(/gastó todo su espacio pensando/).waitFor();
  await shot("error");
  script = () => ({});
  await button("Reintentar").click();
  await wait(answers.shorten);
  // Stop leaves the message untouched.
  await button("Volver").click();
  script = () => ({ wait: 1500 });
  await button("Formal").click();
  await button("Detener").click();
  script = () => ({});
  assert.match(await body.innerText(), /¿Cómo estás\?/);
  await button("Cerrar asistente").click();
  assert.equal(deliveries.length, 0);

  // Chat: an overview in batches, a follow-up, a full read and a draft.
  await button("Clara").click();
  const desk = page.locator("#claraDock");
  const chat = desk.locator(".mailChat");
  const inbox = 23;
  const numbers = (prompt) =>
    [...prompt.matchAll(/\[(\d+)\]\\n(?:De|From): ([^·\\]+)/g)].map((m) => ({
      id: m[1],
      from: m[2].trim(),
    }));
  let broken = 1;
  const turn = (v) => ({
    text: JSON.stringify({
      answer: "",
      read: [],
      show: [],
      reply: "",
      note: "",
      digest: "",
      ...v,
    }),
  });
  const line = (prompt, name) =>
    new RegExp("(\\d+) \\| [\\d-]+ \\| [^|]+ \\| " + name).exec(prompt)?.[1];
  script = (task, n, body) => {
    const prompt = body.messages[0].content;
    if (task === "digest") {
      if (broken-- === 1) return { status: 503 };
      return {
        text: JSON.stringify({
          items: numbers(prompt).map((m) => ({
            id: m.id,
            group:
              { ana: "urgent", luis: "reply", eva: "pay" }[m.from] ?? "info",
            summary: "Resumen de " + m.from,
            due: m.from === "eva" ? "2027-01-20" : "",
          })),
        }),
      };
    }
    if (task !== "chat") return {};
    const data = JSON.parse(prompt.split("\n").at(-1));
    if (/qué hay/i.test(data.content)) return turn({ digest: "all" });
    if (/^Organízame/.test(data.content)) {
      assert.match(data.originalEmail, /Carpetas de .*ArchivoPersonal/);
      const all = [
        ...data.originalEmail.matchAll(/^(\d+) \| [^\n]*Bolet/gm),
      ].map((m) => m[1]);
      const none = { from: "", subject: "", contains: "" };
      return turn({
        answer: "Separo la factura y los boletines.",
        actions: [
          {
            do: "move",
            mails: [line(data.originalEmail, "eva")],
            folder: "Facturas",
            ...none,
          },
          { do: "move", mails: all, folder: "Boletines", ...none },
        ],
      });
    }
    if (/registro 781/i.test(data.content)) {
      const hit = /^(\d+) \|[^\n]*Registro privado 781/m.exec(
        data.originalEmail,
      );
      if (hit) return turn({ answer: "Está en tu archivo.", show: [hit[1]] });
      return turn({
        search: {
          text: "781",
          from: "",
          subject: "",
          since: "",
          before: "",
          folder: "",
          unread: false,
        },
      });
    }
    if (/solo los de Luis/i.test(data.content)) {
      assert.match(data.conversation, /Mostrados en orden: \d+/);
      return turn({
        answer: "Este es el de Luis.",
        show: [line(data.originalEmail, "luis"), "999"],
      });
    }
    if (/pidió Ana/i.test(data.content))
      return turn({ read: [line(data.originalEmail, "ana")] });
    if (/responde a Ana/i.test(data.content))
      return turn({ reply: line(data.originalEmail, "ana"), note: "que sí" });
    if (/más corta/i.test(data.content)) {
      assert.match(data.conversation, /Respuesta preparada para/);
      return turn({
        reply: line(data.originalEmail, "ana"),
        note: "más corta",
      });
    }
    if (data.content === "formato")
      return turn({
        answer:
          "### Revisión\n1. **Clientes**: consultas\n2. **Pagos**: pendientes\n\n- Facturas\n- <img src=x> Registro",
      });
    return turn({ answer: "Listo" });
  };
  await chat.getByRole("heading", { name: "Hola, soy Clara" }).waitFor();
  assert.equal(await page.locator("dialog:modal").count(), 0);
  const question = chat.getByLabel("Mensaje", { exact: true });
  await question.fill("Conservar al minimizar");
  await desk.getByRole("button", { name: "Minimizar Clara" }).click();
  assert.ok(!(await desk.isVisible()));
  await button("Clara").click();
  assert.equal(await question.inputValue(), "Conservar al minimizar");
  await question.fill("");
  // The real list is reachable while the dock is open.
  await page.locator(".liveFind input").focus();
  assert.ok(
    await page
      .locator(".liveFind input")
      .evaluate((el) => el === document.activeElement),
  );
  await button("Carpetas").click();
  await page.locator(".folderDrawer .folderRail").waitFor();
  await page.keyboard.press("Escape");
  await desk.waitFor();
  await shot("chat-vacio");
  const say = async (words) => {
    await chat.getByLabel("Mensaje", { exact: true }).fill(words);
    await page.keyboard.press("Enter");
  };
  let before = provider.calls.length;
  await page.evaluate(() =>
    fetch("/api/mail/permissions", {
      method: "POST",
      headers: {
        "x-iclare": "1",
        "x-iclare-approve": "once",
        "content-type": "application/json",
      },
      body: JSON.stringify({ op: "reset" }),
    }),
  );
  // The shortcuts ask too, not only the written messages.
  await chat.locator(".digestHelp > summary").click();
  await chat.getByRole("button", { name: /^Cargados \d/ }).click();
  await chat.getByText(/¿Permitir que Nebius/).waitFor();
  await button("Ahora no").click();
  await chat.locator(".chatAsk").waitFor({ state: "detached" });
  assert.equal(provider.calls.length, before);
  await say("¿Qué hay en mi correo?");
  await chat.getByText(/¿Permitir que Nebius/).waitFor();
  assert.equal(provider.calls.length, before);
  await shot("chat-permiso");
  // Saying no sends nothing.
  await button("Ahora no").click();
  await chat.locator(".chatAsk").waitFor({ state: "detached" });
  assert.equal(provider.calls.length, before);
  // One yes is enough: nothing else is asked, not even for an overview.
  await say("¿Qué hay en mi correo?");
  await button("Permitir").click();
  // One batch fails. The rest is shown and only the missing part is repeated.
  await chat.getByText(/correos no se pudieron resumir/).waitFor();
  const partly = await chat.locator(".chatMail").count();
  assert.ok(partly > 0 && partly < inbox);
  await button("Reintentar").click();
  await chat.getByText(inbox + " correos · Cargados").waitFor();
  assert.equal(provider.calls.filter((c) => c.task === "digest").length, 4);
  const full = chat.locator(".chatTurn").last();
  assert.deepEqual(
    await full
      .locator(".chatGroup")
      .evaluateAll((all) =>
        all.map((g) => [g.dataset.group, g.querySelectorAll("li").length]),
      ),
    [
      ["urgent", 1],
      ["reply", 1],
      ["pay", 1],
      ["info", 20],
    ],
  );
  await full.getByText("Para el 20 ene").waitFor();
  await full.locator(".chatGroup").first().scrollIntoViewIfNeeded();
  assert.doesNotMatch(
    JSON.stringify(provider.calls),
    /Registro privado 781|Solo para archivo 781/,
  );
  await shot("chat-resumen");
  if (process.env.MAIL_SHOTS) {
    const dark = (on) =>
      page
        .locator(".app")
        .evaluate((el, on) => el.classList.toggle("dark", on), on);
    await dark(true);
    await shot("chat-oscuro");
    await dark(false);
  }
  await page.setViewportSize({ width: 390, height: 800 });
  assert.ok(
    await chat.evaluate((el) =>
      [el, ...el.querySelectorAll(".chatLog,.chatFoot,li")].every(
        (x) => x.scrollWidth <= x.clientWidth + 1,
      ),
    ),
  );
  assert.ok(await chat.isVisible());
  await shot("chat-estrecho");
  await page.setViewportSize({ width: 1280, height: 860 });
  // The same overview again costs nothing.
  before = provider.calls.length;
  await chat.locator(".digestHelp > summary").click();
  await chat.getByRole("button", { name: /^Cargados \d/ }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('.chatTurn[data-who="user"]').length === 4,
  );
  assert.equal(provider.calls.length, before);
  await say("solo los de Luis");
  await chat.getByText("Este es el de Luis.").waitFor();
  const luis = chat.locator(".chatTurn").last();
  assert.equal(await luis.locator(".chatMail").count(), 1);
  await luis.getByText("Resumen de luis").waitFor();
  await say("¿Qué me pidió Ana?");
  await chat.getByText(answers.ask, { exact: true }).waitFor();
  assert.match(provider.calls.at(-1).body.messages[0].content, /firmado/);
  await shot("chat-pregunta");
  await say("formato");
  const formatted = chat
    .locator(".claraAnswer")
    .filter({ hasText: "Registro" });
  await formatted.locator("h3").waitFor();
  assert.equal(await formatted.locator("ol li strong").count(), 2);
  assert.equal(await formatted.locator("ul li").count(), 2);
  assert.equal(await formatted.locator("img").count(), 0);
  await say("responde a Ana que sí");
  await chat.locator(".chatDraft").waitFor();
  await say("hazla más corta");
  await chat.locator(".chatDraft").nth(1).waitFor();
  assert.equal(provider.calls.at(-1).task, "revise");
  await shot("chat-borrador");
  // Organizing: reviewed first, one message left out, done, undone and done again.
  await say("Organízame la bandeja en carpetas");
  const plan = chat.locator(".chatPlan").last();
  await plan.getByText("Mover a Boletines").waitFor();
  assert.equal(await plan.getByText("carpeta nueva").count(), 2);
  await plan.getByText("Ver correos").last().click();
  await plan.locator("details").last().locator("input").first().uncheck();
  await plan.getByText("19 correos").waitFor();
  await plan.scrollIntoViewIfNeeded();
  await shot("chat-organizar");
  assert.ok(!imap.boxes.has("Boletines"));
  await plan.getByRole("button", { name: "Hacerlo", exact: true }).click();
  await plan.getByText("Hecho", { exact: true }).waitFor();
  assert.equal(imap.boxes.get("Boletines").messages.length, 19);
  assert.equal(imap.boxes.get("Facturas").messages.length, 1);
  await plan.scrollIntoViewIfNeeded();
  await shot("chat-organizado");
  await plan.getByRole("button", { name: "Deshacer" }).click();
  await plan.getByText("Deshecho", { exact: true }).waitFor();
  assert.equal(imap.boxes.get("Boletines").messages.length, 0);
  assert.equal(imap.boxes.get("INBOX").messages.length, inbox);
  await page.waitForTimeout(600);
  await say("Organízame la bandeja en carpetas");
  const again = chat.locator(".chatPlan").nth(1);
  await again.getByRole("button", { name: "Hacerlo", exact: true }).click();
  await again.getByRole("button", { name: "Hacerlo siempre" }).click();
  const always = chat.locator(".chatPlan").nth(2);
  await always.getByText("Mover siempre a Boletines").waitFor();
  await always.scrollIntoViewIfNeeded();
  await shot("chat-siempre");
  await always.getByRole("button", { name: "Hacerlo", exact: true }).click();
  await always.getByText("Hecho", { exact: true }).waitFor();
  await always
    .getByRole("button", { name: "Gestionar filtros guardados" })
    .click();
  const rules = page.locator(".filterCenter");
  await rules.getByText("Creado por Clara", { exact: false }).first().waitFor();
  await rules.getByRole("button", { name: "Historial", exact: true }).click();
  await rules.getByText("Cambios en las reglas").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(imap.boxes.get("INBOX").messages.length, 2);
  // Searching reaches the messages that are not in the inbox.
  await say("busca el registro 781");
  await chat.getByText("Está en tu archivo.").waitFor();
  const kept = chat.locator(".chatTurn").last().locator(".chatMail");
  await kept.getByText("ArchivoPersonal").waitFor();
  await shot("chat-buscar");
  await kept.click();
  await page.locator(".liveBody").getByText("Solo para archivo 781.").waitFor();
  // The unsent reply is still there with its words, so closing it asks.
  const unsent = page.locator(".liveEditor[open]");
  assert.ok((await unsent.locator(".ProseMirror").innerText()).trim());
  await unsent
    .getByRole("button", { name: "Cerrar", exact: true })
    .first()
    .click();
  await unsent.getByRole("button", { name: "Descartar", exact: true }).click();
  await desk.getByRole("button", { name: "Minimizar Clara" }).click();
  await button("Clara").click();
  assert.equal(await desk.getByText(/Organizar sin preguntarme/).count(), 0);
  await shot("clara");
  const turns = await chat.locator(".chatTurn").count();
  await chat
    .getByRole("button", { name: "Nueva conversación", exact: true })
    .click();
  assert.equal(await chat.locator(".chatTurn").count(), 0);
  await chat.getByRole("button", { name: "Historial", exact: true }).click();
  const past = chat.locator(".pastTalks");
  // The sixty older ones came along, and the list grows on request.
  assert.equal(await past.locator("> div").count(), 40);
  await past.getByRole("button", { name: /^Ver más · 21/ }).click();
  assert.equal(await past.locator("> div").count(), 61);
  await shot("historial-largo");
  // Words that only appear inside a conversation that was never opened.
  await past.getByLabel("Buscar conversaciones").fill("ciguena");
  await past.getByText("El código es cigüeña.").waitFor();
  assert.equal(await past.locator("> div").count(), 1);
  await past.getByRole("button", { name: /^Consulta antigua 48/ }).click();
  // The same words are in the list, so wait for the conversation itself.
  await chat.locator(".chatTurn").getByText("El código es cigüeña.").waitFor();
  assert.equal(await chat.locator(".chatTurn").count(), 2);
  await chat.getByRole("button", { name: "Historial", exact: true }).click();
  await past
    .getByRole("button", { name: "Eliminar conversación Consulta antigua 60" })
    .or(past.getByRole("button", { name: /^Ver más/ }))
    .first()
    .click();
  await past
    .getByRole("button", { name: "Eliminar conversación Consulta antigua 60" })
    .click();
  await past
    .getByRole("button", { name: /^Cambiar nombre de/ })
    .first()
    .click();
  await past.getByLabel("Nombre de la conversación").fill("Boletines de enero");
  await past.getByRole("button", { name: "Guardar", exact: true }).click();
  await past.getByRole("button", { name: "Fijar Boletines de enero" }).click();
  await past
    .getByRole("button", { name: "Soltar Boletines de enero" })
    .waitFor();
  await past.getByLabel("Buscar conversaciones").fill("zzz");
  await past.getByText("No hay conversaciones con esas palabras.").waitFor();
  await past.getByLabel("Buscar conversaciones").fill("BOLETINES");
  await shot("historial");
  await past.locator("> div").first().getByRole("button").first().click();
  assert.equal(await chat.locator(".chatTurn").count(), turns);
  // Another window deletes the conversation that is open in this one.
  const inStore = (op, extra) =>
    chatArchive(vault, { id: owner, op, ...extra });
  const lost = inStore("list").items.find(
    (c) => c.title === "Consulta antigua 2",
  );
  await chat.getByRole("button", { name: "Historial", exact: true }).click();
  await past.getByRole("button", { name: /^Consulta antigua 2 / }).click();
  await chat.getByText("Listo.", { exact: true }).waitFor();
  inStore("remove", { key: lost.key, rev: lost.rev });
  await say("sigo aquí");
  await chat.locator(".chatApart").waitFor();
  assert.ok(!inStore("list").items.some((c) => c.key === lost.key));
  await shot("historial-conflicto");
  await chat.getByRole("button", { name: "Guardar esta copia aparte" }).click();
  await chat.locator(".chatApart").waitFor({ state: "detached" });
  let copy;
  for (let i = 0; i < 40 && !copy; i++) {
    copy = inStore("list").items.find((c) => c.title === "Consulta antigua 2");
    if (!copy) await page.waitForTimeout(50);
  }
  assert.ok(copy && copy.key !== lost.key);
  assert.ok(
    inStore("get", { key: copy.key }).turns.some((x) => x.text === "sigo aquí"),
  );
  await chat.getByRole("button", { name: "Historial", exact: true }).click();
  await past.getByRole("button", { name: /^Boletines de enero/ }).click();
  assert.equal(await chat.locator(".chatTurn").count(), turns);
  // Everything that can be configured is in one place, one click away.
  await button("Ajustes de IA").click();
  const rail = page.locator(".providerRail"),
    center = page.locator(".aiCenter");
  await shot("ajustes-modelo");
  await rail.getByText("Clara", { exact: true }).click();
  await center.getByText("Lo hace directamente").click();
  await rail.getByText("Organiza directamente").waitFor();
  await button("Retirar permiso").click();
  await center.getByText(/ya no lee tu correo/).waitFor();
  await shot("ajustes-clara");
  await rail.getByText("Avanzado", { exact: true }).click();
  await shot("ajustes-avanzado");
  // Other assistants: off by default, and the key is hidden on screen.
  await rail.getByText("Otras IA", { exact: true }).click();
  await button("Activar").click();
  await button("Copiar con mi clave").waitFor();
  assert.match(await center.locator("pre").innerText(), /••••/);
  await shot("otras-ia");
  await button("Claude Code").click();
  await center.getByText(/claude mcp add/).waitFor();
  await button("Bandeja").click();
  await page.locator(".liveRow").first().waitFor();
  await button("Clara").click();
  // The chat says that she organizes directly and leads to where it changes.
  await button("Organiza sin preguntar").click();
  await center.getByText("Me lo enseña antes").click();
  await rail.getByText("Pregunta antes de cambiar").waitFor();
  await button("Bandeja").click();
  await page.locator(".liveRow").first().waitFor();
  await button("Clara").click();
  await desk.getByRole("button", { name: "Automatizaciones" }).click();
  await desk.getByRole("button", { name: /Que Clara ordene/ }).click();
  await desk.getByText("Lo puedo deshacer").waitFor();
  await shot("automatico");
  await button("Conversar").click();
  // Closing the panel keeps the conversation.
  await desk.getByRole("button", { name: "Cerrar", exact: true }).click();
  await button("Clara").click();
  assert.equal(await chat.locator(".chatDraft").count(), 2);
  await chat
    .locator(".chatDraft")
    .last()
    .getByRole("button", { name: "Abrir en el editor" })
    .click();
  await page
    .locator(".ProseMirror")
    .getByText(/por Teams/)
    .waitFor();
  assert.equal(deliveries.length, 0);
  // Only the message the person opened is read on the server.
  assert.equal(
    imap.boxes.get("INBOX").messages.filter((m) => m.flags.has("\\Seen"))
      .length,
    1,
  );
  // A draft can open without hiding the conversation.
  assert.ok(await chat.isVisible());
  // Stop leaves the conversation usable.
  script = () => ({ wait: 1500 });
  // The permission was taken back, so it asks once more before sending.
  const held = provider.calls.length;
  await say("espera");
  await chat.locator(".chatAsk").waitFor();
  assert.equal(provider.calls.length, held);
  await button("Permitir").click();
  await button("Detener").click();
  await chat.locator(".chatWork").waitFor({ state: "detached" });
  assert.equal(await chat.locator(".chatProblem").count(), 0);
  script = () => ({ status: 429 });
  await say("otra");
  await chat.locator(".chatProblem").waitFor();
  await shot("chat-error");
  script = () => ({});
  await chat.getByRole("button", { name: "Reintentar" }).click();
  await chat.getByText("Ana pide el contrato.").waitFor();

  // A repeated task becomes an agent that is reviewed before it runs.
  await say("Cada vez que llegue un contrato, resume y prepara una respuesta");
  await button("Probar con un correo").click();
  await desk.getByText(/se envía a Nebius/).waitFor();
  await shot("agente-plan");
  await button("Probar").click();
  await desk.getByText("Esto es lo que pasaría").waitFor();
  await shot("agente-prueba");
  await button("Hacerlo ya con este correo").click();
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
  // After starting again, the whole conversation is still there.
  const stored = chatArchive(vault, { id: owner, op: "list" }).items;
  assert.ok(!stored.some((c) => c.title === "Consulta antigua 60"));
  const mine = stored.find((c) => c.title === "Boletines de enero");
  assert.ok(mine.pinned && mine.count > turns);
  await button("Clara").click();
  await chat.getByRole("button", { name: "Historial", exact: true }).click();
  await chat
    .locator(".pastTalks > div")
    .first()
    .getByRole("button", { name: /^Boletines de enero/ })
    .click();
  await chat.locator(".chatTurn").first().waitFor();
  assert.equal(await chat.locator(".chatTurn").count(), mine.count);
  // What was saved is text. Nothing in it can be pressed again.
  assert.equal(await chat.locator(".chatPlan, .chatDraft").count(), 0);
  // The overview kept its summaries, not only how many there were.
  await chat
    .getByText(/Por responder/)
    .first()
    .waitFor();
  await shot("historial-abierto");
  await desk.getByRole("button", { name: "Cerrar", exact: true }).click();
  // The Command Center keeps the conversation in all its space.
  const home = page.locator(".spacePrompt textarea");
  const centre = page.getByRole("button", { name: "Centro de comandos" });
  await centre.click();
  script = () => ({ wait: 1200 });
  await home.fill("¿Qué pide Ana?");
  await page.keyboard.press("Enter");
  const stage = page.locator("#claraDock.spread");
  await stage.locator(".chatWork").waitFor();
  assert.equal(await home.count(), 0);
  // A new question there is a new conversation.
  assert.equal(await stage.locator(".chatTurn").count(), 1);
  const room = await stage.boundingBox();
  assert.ok(room.width > 900 && room.height > 700, JSON.stringify(room));
  await shot("centro-trabajando");
  // Opening mail moves it aside and Clara goes on with the same answer.
  const asked = provider.calls.length;
  await stage.getByRole("button", { name: "Poner junto al correo" }).click();
  await page.locator(".liveRow").first().click();
  await chat.getByText("Ana pide el contrato.").waitFor();
  assert.equal(await stage.count(), 0);
  assert.equal(await chat.locator(".chatTurn").count(), 2);
  assert.ok(provider.calls.length - asked <= 1);
  await page.locator(".liveReader").waitFor();
  await shot("centro-al-lado");
  // Back in the Center the same conversation can go on.
  script = () => ({});
  await button("Carpetas").click();
  await centre.click();
  await home.waitFor();
  await shot("centro-seguir");
  await button("Seguir la conversación").click();
  await stage.getByText("Ana pide el contrato.").waitFor();
  await say("¿Y algo más?");
  await stage.locator(".chatTurn").nth(3).waitFor();
  await shot("centro-chat");
  // Clara goes on while the person reads something else, and says so above.
  const news = page.locator(".claraStatus");
  const replies = await stage.locator(".chatTurn").count();
  script = () => ({ wait: 2500 });
  await say("Mira esto con calma");
  await news.getByText("Clara está trabajando").waitFor({ state: "attached" });
  await button("Entrada").first().click();
  await page.locator(".liveRow").first().click();
  await page.locator(".liveReader h2").waitFor();
  await shot("clara-sigue");
  await button("Ajustes").first().click();
  await news.getByText("Clara está trabajando").waitFor();
  await shot("clara-sigue-ajustes");
  await news.getByText("Clara terminó").waitFor();
  await news.locator(".claraNews").click();
  await chat
    .locator(".chatTurn")
    .nth(replies + 1)
    .waitFor();
  assert.ok(await chat.isVisible());
  assert.equal(await chat.locator(".chatTurn").count(), replies + 2);
  assert.equal(await news.locator("button").count(), 0);
  // The stop above works without opening her window.
  await say("Otra consulta larga");
  await button("Minimizar Clara").click();
  await button("Detener a Clara").click();
  await news.locator("button").first().waitFor({ state: "detached" });
  await page.waitForTimeout(2800);
  assert.equal(await news.locator("button").count(), 0);
  await button("Clara").click();
  assert.equal(await chat.locator(".chatTurn").count(), replies + 3);
  script = () => ({});
  await button("Carpetas").click();
  await centre.click();
  await button("Seguir la conversación").click();
  await stage.waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("centro-movil");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1280, height: 860 });
  await button("Volver al Centro").click();
  await home.waitFor();
  await centre.click();
  await button("Ajustes").click();
  await button("IA").click();
  script = (task) => (task === "summary" ? { status: 503 } : {});
  await button("Probar todas las funciones").click();
  await button("Copiar informe").waitFor();
  assert.equal(await page.locator(".aiCheck li").count(), 14);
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
  // With another account on screen she goes on, and the notice comes back.
  await page.setViewportSize({ width: 1400, height: 860 });
  await connect("imap", "ventas@example.test");
  await page.reload();
  const picker = page.locator(".accountPicker select");
  await picker.selectOption({ label: address });
  script = () => ({ wait: 2500 });
  if (!(await chat.isVisible())) await button("Clara").click();
  await say("Sigue aunque cambie de cuenta");
  await chat.locator(".chatWork").waitFor();
  const soFar = await chat.locator(".chatTurn").count();
  await picker.selectOption({ label: "ventas@example.test" });
  await news.getByText("Clara está trabajando").waitFor();
  await shot("clara-otra-cuenta");
  await news.getByText("Clara terminó").waitFor();
  await news.locator(".claraNews").click();
  await chat.locator(".chatTurn").nth(soFar).waitFor();
  assert.equal(
    await picker.evaluate((s) => s.selectedOptions[0].textContent.trim()),
    address,
  );
  assert.deepEqual(failures, []);
  const used = new Set(provider.calls.map((c) => c.task));
  assert.ok(!used.has(undefined));
  console.log("AI journey passed · " + used.size + " tasks");
} catch (e) {
  await page?.screenshot({ path: "screens/ai-failure.png" }).catch(() => {});
  if (failures.length) console.error(failures);
  throw e;
} finally {
  for (const context of browser.contexts())
    await context.unrouteAll({ behavior: "wait" });
  await browser.close();
  mail.close();
  pool.drain();
  imap.close();
}
