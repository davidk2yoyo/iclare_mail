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

import { cpus, release, totalmem } from "node:os";
import { writeFileSync } from "node:fs";
// Another window of the app changed it. The open screen stays as it is.
const prefer = (page, key, value) =>
  page.evaluate(
    ([key, newValue]) => {
      localStorage[key] = newValue;
      dispatchEvent(new StorageEvent("storage", { key, newValue }));
    },
    [key, value],
  );
const performanceTest = process.env.GALLERY === "performance";
const root = mkdtempSync(join(tmpdir(), "native-ui-"));
const key = randomBytes(32).toString("base64");
const calls = [];
const deliveries = [];
let readAttempts = 0;
import { mailLayout } from "../server/mail/layout.mjs";
const newsletter =
  '<table><tr><td style="padding:16px"><h1>Una nueva colección para diciembre</h1><p>Conoce los proyectos que seleccionó nuestro equipo esta semana.</p><a href="https://example.test/cards" style="display:block;text-align:center;background:#1f59dc;color:#fff;padding:14px;border-radius:22px;font-weight:700">Ver la colección</a><img src="https://tracker.invalid/open"><h2>Arquitectura y diseño</h2><p>El nuevo estudio aprovecha la luz natural con grandes ventanales y espacios abiertos.</p></td></tr></table>' +
  "<p>Contenido adicional de la selección semanal.</p>".repeat(16);

const start = () =>
  mailGateway(
    { ICLARE_DESKTOP: "1" },
    undefined,
    async (account, previous, operation) => {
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
      if (performanceTest && account.kind === "imap" && !operation?.message) {
        if (!operation?.before) calls.push(account.kind);
        const first = Number(operation?.before ?? 5001) - 1;
        return {
          epoch: "123",
          hasMore: first > 100,
          rows: Array.from({ length: 100 }, (_, i) => ({
            id: String(first - i),
            from: "Estudio Norte",
            subject: "Aviso de proyecto " + (first - i),
            date: Date.UTC(2026, 11, 22) - i * 3600000,
            unread: true,
          })),
        };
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
      if (process.env.GALLERY === "invoice" && operation?.part)
        return {
          name: "Detalle.txt",
          data: Buffer.from(
            "Emisor: Estudio Norte\nSubtotal: COP 1.200,00\nIVA: 160,20\nDescuento: 10\nTotal: COP 1.350,20\nVence: 2027-01-12",
          ).toString("base64"),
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
          files:
            process.env.GALLERY === "invoice"
              ? [{ id: "2", name: "Detalle.txt", size: 130 }]
              : [],
          ...mailLayout(newsletter),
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
                  subject: ["agents", "invoice"].includes(process.env.GALLERY)
                    ? "Factura de diciembre"
                    : "Selección semanal de diseño",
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
              : process.env.GALLERY === "mejorar" && url.endsWith("/show")
                ? Response.json({
                    details: { family: "qwen3" },
                    capabilities: ["thinking"],
                  })
                : process.env.GALLERY === "mejorar" && url.endsWith("/chat")
                  ? Response.json({
                      message: {
                        thinking: "private",
                        content: JSON.stringify({
                          texto: "Hola, Ana. ¿Cómo estás?",
                        }),
                      },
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
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          Array.from(
            document.querySelectorAll(
              ".nativeHeader,.nativeAccounts,.accountSetup,.liveMail,.flowModal,.aiCenter,.providerOptions,.aiCenter .setup",
            ),
          ).every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
    );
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
  await page.goto(origin);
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
  await button("Abrir bandeja unificada").click();
  await page.locator(".spaceHeading").first().click();
  await page.locator(".liveRow").first().waitFor();
  if (performanceTest) {
    mail.close();
    mail = start();
    const then = performance.now();
    await page.reload();
    await page.locator(".liveRow").first().waitFor();
    const openMs = Math.round(performance.now() - then);
    const frames = [],
      times = [];
    for (let i = 0; i < 50; i++) {
      const start = performance.now();
      if (i) await button("Mensajes anteriores").click();
      await page
        .locator(".liveRow")
        .first()
        .getByText("Aviso de proyecto " + (5000 - i * 100), { exact: true })
        .waitFor();
      assert.equal(await page.locator(".liveRow").count(), 100);
      times.push(Math.round(performance.now() - start));
      frames.push(
        ...(await page.locator(".liveRows").evaluate(async (el) => {
          const d = [];
          let last = 0;
          for (let step = 0; step <= 12; step++) {
            const t = await new Promise(requestAnimationFrame);
            if (last) d.push(t - last);
            last = t;
            el.scrollTop = ((el.scrollHeight - el.clientHeight) * step) / 12;
          }
          return d;
        })),
      );
    }
    const percentile = (v, p) =>
      Math.round(v.sort((a, b) => a - b)[Math.floor(v.length * p)] * 10) / 10;
    const result = {
      cpu: cpus()[0].model,
      ramGiB: Math.round(totalmem() / 2 ** 30),
      os: process.platform + " " + release(),
      browser: browser.version(),
      openMs,
      rows: 5000,
      pages: 50,
      pageMsP95: percentile(times, 0.95),
      frameMsP95: percentile(frames, 0.95),
      over50ms: frames.filter((n) => n > 50).length,
      frames: frames.length,
    };
    console.log(result);
    mkdirSync("screens", { recursive: true });
    writeFileSync("screens/performance.json", JSON.stringify(result, null, 2));
    assert.ok(openMs < 2000);
  } else {
    const dest = process.env.GALLERY || "after";
    mkdirSync("screens/" + dest, { recursive: true });
    await page.locator(".liveRow").first().click();
    const retry = page.getByRole("button", { name: /Reintentar/ });
    await page.waitForTimeout(300);
    if (await retry.first().isVisible()) await retry.first().click();
    await page.locator(".mailDocument h1").waitFor();
    if (dest === "invoice") {
      await button("Revisar · Detalle.txt").click();
      await page.getByText("Los importes cuadran").waitFor();
    }
    if (dest === "phase6") {
      await button("Añadir cuenta").click();
      await page.locator("input[type=email]").fill("alex@gmail.com");
      await button("Detectar proveedor").click();
      await page.getByLabel("Configurar envío (opcional)").check();
    }
    if (dest === "search") {
      await page.setViewportSize({ width: 820, height: 900 });
      await button("Volver").click();
      await button("Búsqueda avanzada").click();
      await page.locator(".searchPanel input[name=subject]").fill("Factura");
      await page.locator(".searchPanel input[name=file]").check();
      await button("Guardar búsqueda").click();
      await page
        .locator(".searchPanel input[required]")
        .fill("Facturas del mes");
      await button("Guardar").click();
      await page.locator(".savedFinds").waitFor();
    }
    if (dest === "phase3") {
      await button("Ajustes").click();
      await button("Mis respuestas").click();
      await page.locator(".replyColumns").waitFor();
    }
    if (dest === "mejorar") {
      await button("Ajustes").click();
      await button("IA").click();
      await page.locator(".providerOptions").getByText("Ollama local").click();
      await button("Guardar cambios").click();
      await page.getByText("Guardado. Clara ya lo usa.").waitFor();
      await button("Bandeja").click();
      await page.locator(".liveRow").first().click();
      await page.locator(".mailDocument h1").waitFor();
      await button("Responder").click();
      await page.locator(".ProseMirror").fill("hola ana como estas");
      await button("Escribir con IA").click();
      await button("Mejorar").click();
      await button("Autorizar una vez").click();
      await page.locator(".aiPreview").waitFor();
      assert.equal(
        await page.locator(".aiPreview").inputValue(),
        "Hola, Ana. ¿Cómo estás?",
      );
      assert.match(
        await page.locator(".ProseMirror").innerText(),
        /hola ana como estas/,
      );
    }
    if (dest === "phase2") {
      await button("Responder").click();
      await page
        .locator(".ProseMirror")
        .fill("Gracias por compartir la colección.");
    }
    if (dest === "phase4") {
      await button("Ajustes").click();
      await button("IA").click();
    }
    for (const lang of ["es", "en"]) {
      await prefer(page, "lang", lang);
      for (const theme of ["dark", "light"]) {
        await prefer(page, "theme", theme);
        if (dest === "phase5" || dest === "agents") {
          // Escape closes Clara only while the keyboard is inside the panel.
          if (!(await page.locator("#claraDock").isVisible()))
            await button("Clara").click();
          await page
            .locator("#claraDock")
            .getByRole("button", {
              name: lang === "es" ? "Automatizaciones" : "Automations",
            })
            .first()
            .click();
          // A drawing left open by the previous language or theme.
          const back = page.locator(".flowBack");
          if (await back.isVisible()) await back.click();
          if (dest === "agents" && lang === "es" && theme === "dark") {
            await page.locator(".flowIdeas button").first().click();
            await button("Probar con un correo").click();
            await button("Probar").click();
            await button("Hacerlo ya con este correo").click();
            await page.locator(".flowTask").first().waitFor();
          } else if (dest === "agents")
            await page.locator(".flowViews button").last().click();
          else await page.locator(".flowIdeas button").first().click();
        }
        for (const width of [390, 820, 1280, 1600]) {
          await page.setViewportSize({
            width,
            height: width < 500 ? 844 : 900,
          });
          if (dest === "invoice")
            await page
              .locator(".invoiceReview")
              .evaluate((el) => el.scrollIntoView({ block: "center" }));
          if (dest === "mejorar")
            await page
              .locator(".aiCard")
              .evaluate((el) => el.scrollIntoView({ block: "center" }));
          if (dest === "phase2")
            await page
              .locator(".inlineReply")
              .evaluate((el) => el.scrollIntoView({ block: "center" }));
          await page.waitForTimeout(160);
          await page.screenshot({
            path:
              "screens/" +
              dest +
              "/" +
              lang +
              "-" +
              theme +
              "-" +
              width +
              ".png",
          });
        }
        if (dest === "phase5" || dest === "agents")
          await page.keyboard.press("Escape");
      }
    }
  }
  if (process.env.GALLERY === "mejorar") {
    await page.locator(".aiCard .aiActions .primary").click();
    await page
      .locator(".ProseMirror")
      .getByText("Hola, Ana. ¿Cómo estás?")
      .waitFor();
    assert.equal(deliveries.length, 0);
  }
  assert.deepEqual(failures, []);
} finally {
  for (const context of browser.contexts())
    await context.unrouteAll({ behavior: "wait" });
  assets.close();
  store.close();
  await browser.close();
  mail.close();
  rmSync(root, { recursive: true, force: true });
}
