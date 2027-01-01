// Saved mail opens at once over real connections. The other journeys answer
// inside the browser, so they never meet its limit of six per address.
// node scripts/speed-ui.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { aiRequest } from "../server/api.ts";
import { gateway } from "../tests/helpers/gateway.mjs";
import { imapServer } from "../tests/helpers/imap.mjs";
import {
  app,
  ask,
  closeStage,
  network,
  origin,
  servers,
} from "./mail-stage.mjs";
// GitHub's machines are slower. A blocked window takes longer than either.
const second = process.env.CI ? 2000 : 1000;
for (const n of [3, 4, 5, 6, 7]) {
  const address = "cuenta" + n + "@example.test";
  servers[address] = await imapServer({
    folders: {
      INBOX: {
        messages: [
          {
            from: "ana@example.test",
            to: address,
            subject: "Hola " + n,
            body: "Hola",
            date: Date.now() - 9e6,
          },
        ],
      },
    },
  });
  await ask("sync", {
    kind: "imap",
    address,
    host: "imap.example.test",
    approvedHost: "imap.example.test:993",
    password: "fictional",
    enable: true,
  });
}
const { env, send } = gateway();
let waiting = 0,
  most = 0,
  asked = [],
  slow = 0;
const http = createServer(async (q, s) => {
  const url = new URL(origin + q.url);
  const parts = [];
  for await (const part of q) parts.push(part);
  const body = parts.length ? Buffer.concat(parts) : undefined;
  if (url.pathname === "/api/mail/watch") {
    // A mail server with no news keeps this open for almost a minute.
    asked = JSON.parse(body).ids;
    most = Math.max(most, ++waiting);
    const timer = setTimeout(() => s.end('{"available":true}'), 55000);
    s.writeHead(200, { "content-type": "application/json" });
    s.flushHeaders();
    s.once("close", () => {
      clearTimeout(timer);
      waiting--;
    });
    return;
  }
  const api = url.pathname.startsWith("/api/");
  if (api && slow) await new Promise((r) => setTimeout(r, slow));
  const req = new Request(url, { method: q.method, headers: q.headers, body });
  const r = url.pathname.startsWith("/api/mail/")
    ? await app.request(req)
    : url.pathname.startsWith("/api/ai/")
      ? await aiRequest(req, env, "native", send)
      : await worker.fetch(req, env);
  s.writeHead(r.status, Object.fromEntries(r.headers));
  s.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((done) => http.listen(0, "127.0.0.1", done));
// The app only accepts its own address, so the browser is sent to this port.
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
  args: [
    "--host-resolver-rules=MAP 127.0.0.1:4198 127.0.0.1:" + http.address().port,
  ],
});
const failures = [];
let page;
try {
  page = await browser.newPage({
    locale: "es-CO",
    viewport: { width: 1360, height: 860 },
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => failures.push(e.message));
  await page.addInitScript(() => {
    window.__iclareLaunch = "a".repeat(64);
    localStorage.autoRead = "off";
  });
  await page.goto(origin);
  const row = (t) => page.locator(".liveRow", { hasText: t }).first();
  const press = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  async function timed(what, limit, action, ready) {
    const began = Date.now();
    await action();
    await ready.waitFor();
    const ms = Date.now() - began;
    console.log(what, ms, "ms");
    assert.ok(ms < limit, what + " took " + ms + " ms");
  }
  const open = (what, subject, topic) =>
    timed(
      what,
      second,
      () => row(subject).click(),
      page.locator(".liveBody", { hasText: topic }),
    );
  const settle = async () => {
    for (let i = 0; i < 50 && waiting !== 1; i++)
      await page.waitForTimeout(100);
    assert.equal(waiting, 1, "one wait for every account");
  };
  await page.locator(".accountPicker select").selectOption("*");
  await row("Presupuesto").waitFor();
  await page.getByText("Guardado en tu PC").waitFor({ timeout: 30000 });
  await settle();
  // The first drawing of the window is not part of what is measured.
  await page.waitForTimeout(800);
  assert.equal(asked.length, 7, "every account is listened to");
  await open("saved message", "Presupuesto", "el presupuesto revisado");
  await open("another", "Contrato", "el contrato");

  // Going to Settings and back used to leave every connection taken.
  for (let i = 0; i < 3; i++) {
    await press("Ajustes");
    await page.locator(".settingsTabs").waitFor();
    await page.waitForTimeout(300);
    assert.equal(waiting, 0, "leaving the inbox releases the wait");
    await timed(
      "inbox after Settings",
      second,
      () => page.getByRole("button", { name: "Bandeja" }).first().click(),
      row("Presupuesto"),
    );
    await settle();
  }
  await open("saved message after Settings", "Contrato", "el contrato");
  await open("a new one after Settings", "Tu pedido", "el seguimiento");

  // A mail server that takes its time, with every account checking at once.
  network.delay = 3000;
  await press("Sincronizar correo");
  await page.locator(".folderRail").getByText("Facturas").click();
  await row("semana 8").waitFor();
  await page.locator(".folderRail").getByText("Todas las entradas").click();
  await row("Presupuesto").waitFor();
  await page.waitForTimeout(400);
  await open("saved message while syncing", "Notas de", "las notas");
  await open("another while syncing", "Cambios en", "el calendario");
  // The same when the app has just been opened.
  await page.reload();
  await row("Presupuesto").waitFor();
  await page.waitForTimeout(800);
  await open("saved message after opening the app", "Contrato", "el contrato");
  network.delay = 0;
  // Settings is prepared a few seconds after the start.
  await page.waitForTimeout(4000);

  // With a slow service, what was already seen does not wait for it.
  slow = 2500;
  await open("going back to a message", "Contrato", "el contrato");
  await timed(
    "accounts in Settings",
    second,
    () => press("Ajustes"),
    page.getByText("ventas@example.test").first(),
  );
  await timed(
    "saved mail in Settings",
    second,
    () => press("Correo guardado"),
    page.getByText("Espacio máximo"),
  );
  assert.equal(await page.getByText("Cargando").count(), 0);
  // A change is what appears next, not the value remembered from before.
  const months = page
    .locator(".settingRow", { hasText: "Descargar desde" })
    .locator("select");
  await months.selectOption("6");
  await press("Cuentas");
  await press("Correo guardado");
  assert.equal(await months.inputValue(), "6");
  await page.waitForTimeout(slow + 500);
  assert.equal(await months.inputValue(), "6");
  await timed(
    "inbox with a slow service",
    second,
    () => page.getByRole("button", { name: "Bandeja" }).first().click(),
    row("Presupuesto"),
  );
  slow = 0;
  assert.equal(most, 1);
  assert.deepEqual(failures, []);
  console.log("Speed journey passed");
} catch (e) {
  await page?.screenshot({ path: "screens/speed-failure.png" }).catch(() => {});
  throw e;
} finally {
  await browser.close();
  http.closeAllConnections();
  http.close();
  await closeStage();
}
