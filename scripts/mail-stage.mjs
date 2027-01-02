// A window of the app over fictional accounts on a real protocol server.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { ImapFlow } from "imapflow";
import { chromium, webkit } from "playwright";
import worker from "../site-build/server/index.js";
import { checkpoints } from "../server/mail/cache.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapServer } from "../tests/helpers/imap.mjs";
import { fake, gateway } from "../tests/helpers/gateway.mjs";
import { nebius } from "../tests/helpers/nebius.mjs";
import { defaults } from "../src/ai-contract.ts";
import { aiRequest, automationAi } from "../server/api.ts";
import { scene } from "./web-scene.mjs";

const day = 86400000,
  hour = 3600000;
const text = (name, topic) =>
  "Hola Alex:\n\nTe comparto " +
  topic +
  ". Cuando puedas, dime si te parece bien o si prefieres cambiar algo.\n\nPodemos verlo el jueves a las 10:00. Si no te va bien, propón otra hora.\n\nGracias,\n" +
  name;
const mail = [
  [
    "lucia@example.test",
    "Presupuesto de la campaña de enero",
    "el presupuesto revisado",
    0.4,
    ["\\Seen", "\\Flagged"],
    true,
  ],
  [
    "pagos@example.test",
    "Factura 2041 disponible",
    "la factura de diciembre",
    2,
    [],
    true,
  ],
  [
    "equipo@example.test",
    "Notas de la reunión de producto",
    "las notas de la reunión",
    5,
    [],
  ],
  [
    "marcos@example.test",
    "¿Confirmamos la visita del jueves?",
    "la propuesta de visita",
    26,
    [],
  ],
  [
    "estudio@example.test",
    "Primeras propuestas del logotipo",
    "tres propuestas",
    30,
    ["\\Seen"],
    true,
  ],
  [
    "envios@example.test",
    "Tu pedido sale mañana",
    "el seguimiento del pedido",
    51,
    ["\\Seen"],
  ],
  [
    "ana@example.test",
    "Contrato de colaboración para firmar",
    "el contrato",
    75,
    ["\\Seen"],
    true,
  ],
  [
    "banco@example.test",
    "Resumen mensual de tu cuenta",
    "el resumen mensual",
    120,
    ["\\Seen"],
  ],
  [
    "boletin@example.test",
    "Lo más leído de la semana",
    "los artículos de la semana",
    200,
    ["\\Seen"],
  ],
  [
    "sofia@example.test",
    "Cambios en el calendario de entregas",
    "el calendario nuevo",
    420,
    ["\\Seen"],
  ],
  [
    "soporte@example.test",
    "Hemos resuelto tu solicitud",
    "la solución",
    700,
    ["\\Seen"],
  ],
  [
    "viajes@example.test",
    "Reserva confirmada para febrero",
    "tu reserva",
    1100,
    ["\\Seen"],
    true,
  ],
].reverse();
const messages = mail.map(([from, subject, topic, ago, flags, attachment]) => ({
  from,
  to: "alex@example.test",
  subject,
  flags,
  attachment,
  date: Date.now() - ago * hour,
  body: text(from.split("@")[0], topic),
}));
if (process.env.STAGE_CALENDAR) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const start = new Date(Date.now() + 2 * day).setHours(15, 0, 0, 0);
  messages.push({
    from: "ana@example.test",
    to: "alex@example.test",
    subject: "Invitación: Revisión del plan",
    flags: [],
    date: Date.now() - 0.1 * hour,
    body: "Hola Alex:\n\nTe invito a revisar el plan.\n\nAna",
    invite: [
      "BEGIN:VCALENDAR",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "UID:plan-1",
      "SEQUENCE:0",
      "DTSTART:" + stamp(start),
      "DTEND:" + stamp(start + hour),
      "SUMMARY:Revisión del plan",
      "LOCATION:Sala 2",
      "URL:https://meet.google.com/abc-defg-hij",
      "ORGANIZER;CN=Ana Ruiz:mailto:ana@example.test",
      "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:alex@example.test",
      "ATTENDEE;PARTSTAT=ACCEPTED:mailto:marcos@example.test",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  });
}
const few = (n, from) =>
  Array.from({ length: n }, (_, i) => ({
    from,
    to: "alex@example.test",
    subject: "Avance del proyecto, semana " + (i + 1),
    flags: i < n - 1 ? ["\\Seen"] : [],
    date: Date.now() - (n - i) * 6 * day,
    body: text(from.split("@")[0], "el avance"),
  }));
// The website needs its own mail, in the language of the page.
const web = process.env.WEB_LANG && scene(process.env.WEB_LANG);
export const servers = {
  "alex@example.test": await imapServer({
    folders: web || {
      INBOX: { messages },
      Borradores: { use: "\\Drafts", messages: few(1, "alex@example.test") },
      Enviados: { use: "\\Sent", messages: few(4, "alex@example.test") },
      Archivo: { use: "\\Archive", messages: few(6, "ana@example.test") },
      Spam: { use: "\\Junk", messages: few(2, "promo@example.test") },
      Papelera: { use: "\\Trash" },
      Clientes: { messages: few(5, "marcos@example.test") },
      "Clientes/Estudio Norte": { messages: few(3, "estudio@example.test") },
      Facturas: { messages: few(8, "pagos@example.test") },
      Viajes: {},
    },
  }),
  "ventas@example.test": await imapServer({
    folders: { INBOX: { messages: few(3, "marta@example.test") } },
  }),
};
/** Lets a journey slow down or cut the connection to the mail server. */
export const network = { delay: 0, down: false };
/** Every message a journey would have sent. */
export const sent = [];
// The connection journey supplies all provider traffic and sign-in callbacks.
// Neither an external browser nor a network provider is a fallback.
export const provider = process.env.STAGE_CONNECT === "1" ? {} : undefined;
const port = provider ? 43582 : 4198;
const pool = connectionPool(3000);
const socket = async (a, previous, op, size) => {
  if (provider && a.provider && a.address === provider.reject)
    throw Object.assign(Error("expired"), { authenticationFailed: true });
  if (op?.draft) {
    sent.push(op.draft);
    // A real server answers for each recipient.
    const { to = [], cc = [], bcc = [] } = op.draft;
    return { accepted: [...to, ...cc, ...bcc], rejected: [] };
  }
  if (network.delay) await new Promise((r) => setTimeout(r, network.delay));
  if (network.down)
    throw Object.assign(Error("connection"), { code: "ECONNREFUSED" });
  return a.kind === "smtp"
    ? Promise.resolve({ epoch: "verify", rows: [] })
    : pool.use(
        a.address,
        async () => {
          const client = new ImapFlow({
            host: "127.0.0.1",
            port: servers[
              provider && a.provider ? "ventas@example.test" : a.address
            ].port,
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
// A journey that needs Clara asks for a fictional model.
const model = process.env.STAGE_AI ? nebius((...a) => ai.script(...a)) : null;
export const ai = { script: () => ({}) };
const { env, api, send: silent } = gateway();
const send = model?.send ?? silent;
export const app = mailGateway(
  { ICLARE_DESKTOP: "1", ICLARE_MAIL_COPY: "1" },
  provider ? (...args) => provider.send(...args) : undefined,
  socket,
  provider
    ? checkpoints(":memory:", randomBytes(32).toString("base64"))
    : undefined,
  model
    ? {
        ...automationAi(env, "native", send),
        guard: (allowed) => (env.allowed = allowed),
      }
    : undefined,
  provider ? (url) => provider.open(url) : undefined,
  port,
);
if (model) {
  const first = await (
    await api("profile", undefined, undefined, "native")
  ).json();
  const r = await api(
    "save",
    first,
    {
      id: "nebius",
      key: fake,
      prefs: {
        ...defaults,
        writer: "nebius",
        daily: 100,
        models: { ...defaults.models, nebius: "fiction/thinker" },
      },
    },
    "native",
  );
  assert.ok(r.ok, await r.text());
}
export const origin = "http://127.0.0.1:" + port;
/** The same request the window makes. */
export async function ask(route, value) {
  const body = JSON.stringify(value);
  const r = await app.request(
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
  const data = await r.json();
  assert.ok(r.ok, JSON.stringify(data));
  return data;
}
function connect(kind, address) {
  const host = kind + ".example.test";
  return ask("sync", {
    kind,
    address,
    host,
    approvedHost: host + ":" + (kind === "imap" ? 993 : 465),
    password: "fictional",
    enable: true,
  });
}
for (const a of Object.keys(servers)) await connect("imap", a);
await connect("smtp", "alex@example.test");
// The desktop app uses WebKit on Mac and Linux.
const browser =
  process.env.BROWSER === "webkit"
    ? await webkit.launch()
    : await chromium.launch({
        executablePath:
          process.env.CHROME ||
          (process.platform === "win32"
            ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
            : undefined),
      });
export async function openWindow(theme, failures, options = {}) {
  const context = await browser.newContext({
    locale: "es-CO",
    viewport: { width: 1360, height: 860 },
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => failures.push(theme + " " + e.message));
  page.on("dialog", (d) => d.accept());
  await page.addInitScript(
    ([launch, t, lang]) => {
      window.__iclareLaunch = launch;
      if (window !== top) return;
      localStorage.theme = t;
      if (lang) localStorage.lang = lang;
      localStorage.autoRead = "off";
    },
    [randomBytes(32).toString("hex"), theme, process.env.WEB_LANG],
  );
  await context.route("**/*", async (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (url.origin !== origin) return route.abort();
    const headers = new Headers(await r.allHeaders());
    const body = r.postDataBuffer();
    if (body) headers.set("content-length", String(body.length));
    const req = new Request(url, {
      method: r.method(),
      headers,
      body: body ?? undefined,
    });
    const res = url.pathname.startsWith("/api/mail/")
      ? await app.request(req)
      : url.pathname.startsWith("/api/ai/")
        ? await aiRequest(req, env, "native", send)
        : await worker.fetch(req, env);
    await route
      .fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      })
      .catch(() => {});
  });
  return { context, page };
}
export async function closeStage() {
  await browser.close();
  app.close();
  pool.drain();
  Object.values(servers).forEach((s) => s.close());
}
