// Drive the packaged inbox with two accounts on a real protocol test server.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { ImapFlow } from "imapflow";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { mailGateway } from "../server/mail/gateway.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapServer } from "../tests/helpers/imap.mjs";
import { gateway } from "../tests/helpers/gateway.mjs";
import { desktopAi } from "../server/ai-store.mjs";

const letters = (from, names) =>
  names.map((subject) => ({
    from: from + "@example.test",
    to: "alex@example.test",
    subject,
    attachment: subject === "Factura marzo",
    ...(subject === "Contrato"
      ? { messageId: "<contract@example.test>" }
      : subject === "Presupuesto"
        ? { references: "<contract@example.test>" }
        : {}),
    body: "Hola Alex, te escribo por " + subject + ".",
  }));
const servers = {
  "alex@example.test": await imapServer({
    folders: {
      INBOX: {
        messages: letters("ana", [
          "Contrato",
          "Factura marzo",
          "Reunión",
          "Presupuesto",
        ]),
      },
      Borradores: { use: "\\Drafts", messages: letters("alex", ["A medias"]) },
      Enviados: { use: "\\Sent", messages: letters("alex", ["Propuesta"]) },
      Papelera: { use: "\\Trash", messages: letters("eva", ["Viejo"]) },
      Spam: { use: "\\Junk", messages: letters("promo", ["Gana ya"]) },
      Clientes: {},
      ...(process.env.CORREO_SHOTS
        ? Object.fromEntries(
            Array.from({ length: 38 }, (_, i) => [
              "Proyectos internacionales y conciliación de pagos " + (i + 1),
              {},
            ]),
          )
        : {}),
      "Clientes/Norte": { messages: letters("luis", ["Plano", "Medidas"]) },
    },
  }),
  "ventas@example.test": await imapServer({
    move: false,
    folders: { INBOX: { messages: letters("marta", ["Pedido 12"]) } },
  }),
};
const pool = connectionPool(3000);
const socket = async (a, previous, op, size) =>
  a.kind === "smtp"
    ? { epoch: "verify", rows: [] }
    : pool.use(
        a.address,
        async () => {
          const client = new ImapFlow({
            host: "127.0.0.1",
            port: servers[a.address].port,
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
const { env, send } = gateway();
env.localRuntime = true;
const mail = mailGateway(
  { ICLARE_DESKTOP: "1" },
  undefined,
  socket,
  undefined,
  desktopAi(env, "native", send),
);
const origin = "http://127.0.0.1:4198";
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
for (const a of Object.keys(servers)) await connect("imap", a);
await connect("smtp", "alex@example.test");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
});
// Another window of the app changed it. The open screen stays as it is.
const prefer = (page, key, value) =>
  page.evaluate(
    ([key, newValue]) => {
      localStorage[key] = newValue;
      dispatchEvent(new StorageEvent("storage", { key, newValue }));
    },
    [key, value],
  );
const failures = [];
const titles = (box, path) =>
  servers[box].boxes.get(path)?.messages.map((m) => m.subject);
async function until(test, what) {
  for (let i = 0; i < 100; i++) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Timed out: " + what);
}
let page;
let checkDownloads = false;
try {
  page = await browser.newPage({
    locale: "es-CO",
    viewport: { width: 1360, height: 860 },
  });
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => failures.push(e.message));
  page.on("dialog", (d) => d.accept());
  const launch = randomBytes(32).toString("hex");
  await page.addInitScript((v) => {
    window.__iclareLaunch = v;
  }, launch);
  await page.context().route("**/*", async (route) => {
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
    if (checkDownloads && url.pathname === "/api/mail/file")
      return route.fulfill({
        json: {
          name: "Agenda marzo.txt",
          data: Buffer.from("Agenda").toString("base64"),
        },
      });
    const res = url.pathname.startsWith("/api/mail/")
      ? await mail.request(req)
      : url.pathname.startsWith("/api/ai/")
        ? await mail.requestAi(req)
        : await worker.fetch(req, env);
    if (checkDownloads && url.pathname === "/api/mail/open" && res.ok)
      return route.fulfill({
        json: {
          ...(await res.json()),
          files: [{ id: "2", name: "Agenda marzo.txt", size: 6 }],
        },
      });
    await route
      .fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      })
      .catch(() => {});
  });
  mkdirSync("screens/folders", { recursive: true });
  const shot = (name) =>
    page.screenshot({
      path: "screens/folders/" + name + ".png",
      animations: "disabled",
    });
  const row = (text) => page.locator(".liveRow", { hasText: text });
  const rail = page.locator(".folderRail");
  const account = (n) => rail.locator(".railAccount").nth(n);
  const open = (n, name) =>
    account(n).getByRole("button", { name }).first().click();
  const tool = (name) =>
    page.locator(".liveReader .mailTools").getByRole("button", { name });

  await page.goto(origin, { timeout: 30000 });
  const picker = page.locator(".accountPicker select");
  const switchTo = async (label) => {
    await picker.selectOption({ label });
    await page.locator(".accountPicker select").evaluate((el) => el.value);
    await page.waitForFunction(
      (expected) =>
        document.querySelector(".accountPicker select")?.selectedOptions[0]
          ?.label === expected,
      label,
    );
    if (await page.locator(".spaceHeading").first().isVisible())
      await page.locator(".spaceHeading").first().click();
  };
  await page.locator(".spacePrompt").waitFor();
  await page.locator(".folderRail .railAccount").first().waitFor();
  assert.equal(await page.locator(".railAccount").count(), 1);
  await page.evaluate(() => document.fonts.ready);
  await shot("workspace");
  await prefer(page, "theme", "dark");
  await shot("workspace-dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("workspace-mobile");
  await page.setViewportSize({ width: 820, height: 900 });
  await shot("workspace-tablet");
  await page.setViewportSize({ width: 1360, height: 860 });
  await prefer(page, "theme", "light");
  await rail.getByText("Ajustes de IA", { exact: true }).click();
  const scope = page.getByLabel("Configurar IA para");
  const separate = page.getByRole("button", {
    name: "Crear perfil propio",
    exact: true,
  });
  const shared = page.getByRole("button", {
    name: "Usar perfil compartido",
    exact: true,
  });
  await separate.click();
  await shared.waitFor();
  await shot("ai-profile");
  await prefer(page, "theme", "dark");
  await shot("ai-profile-dark");
  for (const [width, height] of [
    [390, 844],
    [820, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await shot("ai-profile-" + width);
    assert.ok(
      await page
        .locator(".aiScope")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await page.setViewportSize({ width: 1360, height: 860 });
  await prefer(page, "theme", "light");
  await scope.selectOption({ label: "ventas@example.test · IMAP" });
  await separate.waitFor();
  await scope.selectOption({ label: "alex@example.test · IMAP" });
  await shared.click();
  await separate.waitFor();
  await page.getByRole("button", { name: "Bandeja", exact: true }).click();
  await page.locator(".spacePrompt").waitFor();
  await rail.getByText("Integraciones", { exact: true }).click();
  await page
    .locator(".integrationHub .claraConnect:not(.claraTools)")
    .waitFor();
  await page.getByRole("button", { name: "Volver al correo" }).click();
  await row("Presupuesto").waitFor();
  await page.getByRole("button", { name: "Búsqueda avanzada" }).click();
  await page.locator(".searchDates").getByText("30 días").click();
  assert.ok(await page.locator("input[name=since]").inputValue());
  await shot("date-filter");
  await page.getByRole("button", { name: "Búsqueda avanzada" }).click();
  await rail.getByText("Automatizaciones", { exact: true }).click();
  await page.locator(".flowIdeas:not(.blockList) button").first().click();
  await page.locator(".flowBlock").first().waitFor();
  await shot("studio");
  const studio = page.locator(".spaceStudio");
  const studioButton = (name) =>
    studio.getByRole("button", { name, exact: true }).first();
  await studio
    .locator('.flowLane[aria-label$="Sí"] .flowWire[data-last] button')
    .click();
  await studioButton("Mover a una carpeta").click();
  await studio
    .locator("select option", { hasText: "Clientes › Norte" })
    .waitFor({ state: "attached" });
  await studio.locator(".flowPanel select").selectOption("Clientes/Norte");
  await studio
    .locator(".flowBlock", { hasText: "Mover a Clientes › Norte" })
    .waitFor();
  await shot("finance-folder");
  await studio.getByLabel("Nombre de la automatización").fill("Solo Alex");
  await studioButton("Activar").click();
  await studio.locator(".flowCard").getByText("Solo Alex").waitFor();
  const toggle = studio.locator(".flowCard").getByRole("switch");
  await toggle.click();
  await studio.locator('[role=switch][aria-checked="false"]').waitFor();
  await picker.selectOption({ label: "ventas@example.test" });
  await page.locator(".spacePrompt").waitFor();
  await rail.getByText("Automatizaciones", { exact: true }).click();
  await studio.getByText("ventas@example.test").waitFor();
  assert.equal(await studio.locator(".flowCard").count(), 0);
  await picker.selectOption({ label: "alex@example.test" });
  await page.locator(".spacePrompt").waitFor();
  await rail.getByText("Automatizaciones", { exact: true }).click();
  await studio.locator('[role=switch][aria-checked="false"]').waitFor();
  await studioButton("Quitar").click();
  await studio.locator(".flowCard").waitFor({ state: "detached" });
  await picker.selectOption("*");
  await row("Presupuesto").waitFor();
  // Both accounts show their folders in the unified view.
  await account(0).getByText("Norte").waitFor();
  await account(0).locator("b", { hasText: "4" }).waitFor();
  await shot("unificada");
  if (process.env.WORKSPACE_SHOTS) {
    assert.deepEqual(failures, []);
    console.log("Workspace journey passed");
  } else if (process.env.CORREO_SHOTS) {
    mkdirSync("screens/correo", { recursive: true });
    const snap = async (name) => {
      await page.waitForTimeout(110);
      await page.screenshot({
        path: "screens/correo/" + name + ".png",
        animations: "disabled",
      });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    for (const lang of ["es", "en"]) {
      await prefer(page, "lang", lang);
      for (const theme of ["light", "dark"]) {
        await prefer(page, "theme", theme);
        for (const width of [1360, 1000, 820, 390]) {
          const name = lang + "-" + theme + "-" + width + "-";
          await page.setViewportSize({
            width,
            height: width === 390 ? 844 : 850,
          });
          await page.waitForTimeout(100);
          await snap(name + "bandeja");
          assert.deepEqual(
            await rail
              .locator("button > span")
              .evaluateAll((all) =>
                all
                  .filter(
                    (el) => el.offsetHeight > el.parentElement.offsetHeight,
                  )
                  .map((el) => el.textContent),
              ),
            [],
            "folder names do not overlap",
          );
          await row("Presupuesto").click({ button: "right" });
          await snap(name + "mensaje");
          await page.keyboard.press("Escape");
          await row("Presupuesto").click();
          await page.locator(".liveBody").waitFor();
          await snap(name + "lector");
          await page.keyboard.press("v");
          await page.locator(".destination input").fill("Contabilidad");
          await snap(name + "mover");
          await page.locator(".destination input").fill("");
          await page.keyboard.press("Escape");
          await page.locator(".liveReader .readerMore").click();
          await page.locator(".readerMenu .makeFilter").click();
          await page.locator(".filterLine input").first().waitFor();
          await page.locator(".pickFilterFolder").click();
          await page
            .locator(".destination .pickerList")
            .getByText("Norte", { exact: true })
            .last()
            .click();
          await page.locator(".filterFoot .primary:enabled").waitFor();
          await snap(name + "filtro");
          await page.keyboard.press("Escape");
          if (width <= 1080)
            await page.locator(".liveReader .showFolders").click();
          await account(0)
            .getByText("Norte", { exact: true })
            .click({ button: "right" });
          await snap(name + "carpeta");
          await page.locator(".folderOptions .danger").click();
          await page.locator(".folderOptions .primary").waitFor();
          await snap(name + "rescatar");
          await page.keyboard.press("Escape");
          if (width <= 1080) {
            await page.keyboard.press("Escape");
            await page.locator(".liveBack").first().click();
          } else await rail.getByRole("button").nth(1).click();
          await row("Presupuesto").waitFor();
        }
      }
    }
    console.log("Gallery passed");
  } else {
    {
      const failures = [];
      async function expect(name, loc) {
        if (!(await loc.first().isVisible())) failures.push(name);
      }
      const named = (name) => page.getByRole("button", { name, exact: true });
      await page.setViewportSize({ width: 1234, height: 647 });
      await switchTo("alex@example.test");
      const own = account(0).locator(".myFolders");
      assert.ok(
        await own.evaluate((el) =>
          el.previousElementSibling.textContent.includes("Entrada"),
        ),
      );
      await own.getByText("Mis carpetas").click();
      assert.equal(await own.getByText("Norte").isVisible(), false);
      await own.getByText("Mis carpetas").click();
      await own.getByText("Norte").waitFor();
      await named("Color, logo y sincronización de la cuenta").click();
      await page.locator(".livePrefs input[type=checkbox]").waitFor();
      const prefs = page.locator(".livePrefs");
      await prefs.locator("input[type=color]").fill("#007766");
      await prefs
        .locator("input[type=file]")
        .setInputFiles("public/brand/app-512.png");
      const badge = page.locator(".liveScope .accountMark");
      await badge.waitFor();
      assert.equal(await badge.count(), 1);
      const tint = () =>
        page
          .locator(".folderRail")
          .evaluate((el) => getComputedStyle(el).backgroundImage);
      const bg = await tint();
      await shot("personalizada");
      await page.reload();
      await row("Factura marzo").waitFor();
      await badge.waitFor();
      assert.equal(await badge.count(), 1);
      await switchTo("ventas@example.test");
      assert.notEqual(await tint(), bg);
      await switchTo("alex@example.test");
      await named("Color, logo y sincronización de la cuenta").click();
      assert.equal(await tint(), bg);
      await prefs.locator("input[type=file]").setInputFiles({
        name: "invalid.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from("<svg></svg>"),
      });
      await prefs.locator('[role="alert"]').waitFor();
      assert.ok(await badge.isVisible());
      await named("Quitar logo").click();
      await badge.waitFor({ state: "detached" });
      await named("Color, logo y sincronización de la cuenta").click();
      checkDownloads = true;
      await row("Factura marzo").click();
      const file = page.locator(".liveFile");
      await file.waitFor();
      await page.locator(".mailFiles summary").click();
      assert.equal(await file.isVisible(), false);
      await page.locator(".mailFiles summary").click();
      await page.locator(".claraTop").waitFor();
      await page.locator(".claraBottom").waitFor();
      await page.locator(".claraTop .askToggle").click();
      await page.locator(".claraTop .askHint, .claraTop .askMail").first().waitFor();
      await page.locator(".claraTop .askToggle").click();
      await named("Ocultar carpetas").click();
      assert.equal(await rail.isVisible(), false);
      await named("Ampliar lectura").click();
      assert.equal(await page.locator(".liveIndex").isVisible(), false);
      assert.ok(await named("Sincronizar correo").isVisible());
      await page.keyboard.press("Escape");
      await named("Mostrar carpetas").click();
      await rail.waitFor();
      const download = async () => {
        const ready = page.waitForEvent("download");
        await file.click();
        const d = await ready;
        assert.equal(d.suggestedFilename(), "Agenda marzo.txt");
        assert.equal(await d.failure(), null);
        return d.url();
      };
      const complete = async (url, saved) =>
        page.evaluate(
          (detail) =>
            window.dispatchEvent(
              new CustomEvent("iclare-download", { detail }),
            ),
          {
            url,
            saved,
            path: saved
              ? String.raw`C:\Users\Alex\Downloads\Agenda marzo (1).txt`
              : "",
          },
        );
      await download();
      await page.getByText("Descarga iniciada. Revisa Descargas.").waitFor();
      await named("Cerrar aviso").click();
      await page.evaluate(() => (window.__iclareDownloadEvents = true));
      const a = await download(),
        b = await download();
      await complete("blob:wrong", true);
      assert.equal(await page.locator(".downloadReceipt.saved").count(), 0);
      await complete(b, false);
      await complete(a, true);
      await page.getByText("Descarga interrumpida o cancelada").waitFor();
      await page.getByText("Archivo guardado").waitFor();
      await page.getByText("Agenda marzo (1).txt", { exact: false }).waitFor();
      await shot("descargas");
      await named("Cerrar aviso").first().click();
      await named("Cerrar aviso").click();
      checkDownloads = false;
      await named("Sincronizar correo").click();
      await picker.selectOption("*");
      await row("Pedido 12").waitFor();
      await page.setViewportSize({ width: 1360, height: 860 });
      await expect("Reglas de correo", named("Reglas de correo"));
      await expect("Búsqueda avanzada", named("Búsqueda avanzada"));
      for (const s of [
        "Todos",
        "Sin leer",
        "Destacados",
        "Con adjuntos",
        "Borradores",
      ])
        await expect(s, page.getByText(s, { exact: true }));
      await expect("Comandos", named("Comandos"));
      await expect("Fragmento", row("Contrato").locator(".snippet"));
      await expect("Arrastrar", page.locator(".messageLine[draggable=true]"));
      await row("Contrato").click({ button: "right" });
      await expect("Menú de mensaje", page.locator(".messageMenu"));
      await page.keyboard.press("Escape");
      await row("Contrato").click();
      await page.locator(".liveBody").waitFor();
      await page.locator(".liveReader .readerMore").click();
      await expect("Crear filtro", named("Crear filtro con correos como este"));
      await page.keyboard.press("Escape");
      await page.keyboard.press("v");
      await expect("Buscador de Mover", page.locator(".destination input"));
      await page.keyboard.press("Escape");
      await account(0).getByText("Norte").click({ button: "right" });
      for (const name of [
        "Nueva subcarpeta",
        "Mover carpeta…",
        "Cambiar nombre",
        "Eliminar carpeta",
      ])
        await expect(name, named(name));
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 820, height: 800 });
      await named("Carpetas").waitFor({ state: "visible" });
      assert.deepEqual(failures, []);
      await page.setViewportSize({ width: 1360, height: 860 });
    }

    // Search both server inboxes by text only present inside the message.
    const quick = page.locator(".quickViews");
    await page.locator(".liveFind input").fill("te escribo");
    await page.keyboard.press("Enter");
    await page.getByText("«te escribo»").waitFor();
    assert.equal(await page.locator(".messageLine").count(), 5);
    await row("Pedido 12").click();
    await page.locator(".liveBody", { hasText: "Pedido 12" }).waitFor();
    await quick.getByText("Todos").click();
    await page.locator(".liveFind input").fill("Medidas");
    await page.keyboard.press("Enter");
    await page
      .locator(".moreMatches button")
      .filter({ hasText: "Norte" })
      .click();
    await row("Medidas").waitFor();
    await rail.getByRole("button", { name: "Todas las entradas" }).click();
    await row("Presupuesto").waitFor();
    await quick.getByText("Con adjuntos").click();
    await row("Presupuesto").waitFor({ state: "detached" });
    await row("Factura marzo").getByLabel("Adjunto").waitFor();
    assert.equal(await page.locator(".messageLine").count(), 1);
    await quick.getByText("Todos").click();
    await row("Contrato").waitFor();
    const checks = page.locator(".messageLine input[type=checkbox]");
    await checks.first().click();
    await checks.nth(2).click({ modifiers: ["Shift"] });
    assert.equal(await page.locator(".messageLine input:checked").count(), 3);
    await page
      .locator(".messageLine")
      .first()
      .dragTo(account(0).getByText("Norte"));
    await page.locator(".undoNotice").waitFor();
    assert.equal(titles("alex@example.test", "Clientes/Norte").length, 5);
    assert.equal(
      await page
        .locator(".undoNotice")
        .evaluate((el) => getComputedStyle(el).position),
      "fixed",
    );
    await page.keyboard.press("Control+z");
    await until(
      () => titles("alex@example.test", "INBOX").length === 4,
      "keyboard undo",
    );
    await row("Presupuesto").waitFor();
    await account(1).locator(".railTitle").click();
    await account(1).locator(".railTitle[aria-expanded=false]").waitFor();
    await until(
      () => page.evaluate(() => localStorage["mail.folded"] !== "[]"),
      "folded account",
    );
    await page.reload();
    await row("Presupuesto").waitFor();
    await account(1).locator(".railTitle[aria-expanded=false]").waitFor();
    await account(1).locator(".railTitle").click();
    // A focused message needs two clicks, including creating its destination.
    await row("Presupuesto").click();
    await page.locator(".conversationList summary").click();
    await page.locator(".threadItem", { hasText: "Contrato" }).waitFor();
    await tool("Mover").last().click();
    await page.locator(".destination input").fill("Temporal");
    await page.locator(".newTarget").click();
    await until(
      () => titles("alex@example.test", "Temporal")?.includes("Presupuesto"),
      "create and move",
    );
    await page.locator(".undoNotice").getByText("Deshacer").click();
    await row("Presupuesto").waitFor();
    await row("Presupuesto").click();
    await page.keyboard.press("v");
    await page.locator(".destination").getByText("Recientes").waitFor();
    await page.keyboard.press("Escape");
    await row("Presupuesto").click({ button: "right" });
    await page.locator(".messageMenu").getByText("Archivar").waitFor();
    await page.keyboard.press("Escape");
    await account(0)
      .getByText("Temporal", { exact: true })
      .click({ button: "right" });
    await page.getByRole("button", { name: "Nueva subcarpeta" }).waitFor();
    await page.keyboard.press("Escape");
    // Create a scoped filter from the reader in three clicks, then undo one move.
    await row("Presupuesto").click();
    await page.locator(".liveReader .readerMore").click();
    await page.locator(".readerMenu .makeFilter").click();
    await page.getByText("Coincide con 4 correos").waitFor();
    assert.equal(
      await page.locator(".filterLine input").first().inputValue(),
      "ana@example.test",
    );
    await page.locator(".pickFilterFolder").click();
    await page
      .locator(".destination .pickerList")
      .getByText("Temporal", { exact: true })
      .last()
      .click();
    assert.equal(await page.locator(".filterSamples input").isChecked(), true);
    await page.locator(".filterSamples input").uncheck();
    await page.locator(".filterFoot .primary:enabled").click();
    await page.locator(".filterItem").first().waitFor();
    await page.locator(".filterItem").getByText("Pausar").click();
    await page.locator(".filterItem").getByText("Revisar y reanudar").waitFor();
    await page.keyboard.press("Escape");
    // Actions work from the unified inbox, undo included.
    await row("Contrato").click();
    await page.locator(".liveBody", { hasText: "Contrato" }).waitFor();
    await until(
      () =>
        servers["alex@example.test"].boxes
          .get("INBOX")
          .messages.some((m) => m.flags.has("\\Seen")),
      "auto read",
    );
    await tool("Mover a papelera").click();
    await row("Contrato").waitFor({ state: "detached" });
    await page.getByText("Movido a la papelera").waitFor();
    await until(
      () => titles("alex@example.test", "Papelera").includes("Contrato"),
      "trash",
    );
    await shot("deshacer");
    await page.locator(".undoNotice").getByText("Deshacer").click();
    await row("Contrato").waitFor();
    assert.ok(titles("alex@example.test", "INBOX").includes("Contrato"));

    // Bulk archive across two accounts, one without MOVE or an Archive folder.
    for (const s of ["Factura marzo", "Pedido 12"])
      await page
        .locator(".messageLine", { hasText: s })
        .locator("input")
        .check();
    await shot("seleccion");
    await page
      .locator(".folderHead")
      .getByRole("button", { name: "Archivar" })
      .click();
    await until(
      () =>
        titles("alex@example.test", "Archive")?.includes("Factura marzo") &&
        titles("ventas@example.test", "Archive")?.includes("Pedido 12"),
      "archive",
    );

    // Folders, search on the server and mail moved with the menu.
    await open(0, "Norte");
    await row("Plano").waitFor();
    await page.locator(".liveFind input").fill("medidas");
    await page.keyboard.press("Enter");
    await row("Plano").waitFor({ state: "detached" });
    await row("Medidas").click();
    await page.locator(".liveBody", { hasText: "Medidas" }).waitFor();
    await tool("Mover").last().click();
    await page
      .locator(".destination .pickerList")
      .getByText("Entrada", { exact: true })
      .last()
      .click();
    await until(
      () => titles("alex@example.test", "INBOX").includes("Medidas"),
      "move",
    );
    await open(0, "Norte");
    await row("Plano").waitFor();
    await shot("carpeta");

    // Create, rename and remove.
    await account(0).getByRole("button", { name: "Nueva carpeta" }).click();
    await rail.getByLabel("Nombre de la carpeta").fill("Facturas");
    await rail.getByRole("button", { name: "Guardar" }).click();
    await account(0).getByText("Facturas", { exact: true }).waitFor();
    await account(0).getByLabel("Editar carpeta Facturas").click();
    await page.locator(".folderOptions").getByText("Cambiar nombre").click();
    await shot("editar");
    await rail.getByLabel("Nombre de la carpeta").fill("Pagos");
    await rail.getByRole("button", { name: "Guardar" }).click();
    await account(0).getByLabel("Editar carpeta Pagos").click();
    await rail.getByRole("button", { name: "Eliminar carpeta" }).click();
    await account(0).getByText("Pagos").waitFor({ state: "detached" });

    // Sent shows who received it. Drafts open for editing.
    await open(0, "Enviados");
    await row("Para: alex").waitFor();
    await open(0, "Borradores");
    await row("A medias").click();
    await page.getByRole("button", { name: "Continuar borrador" }).waitFor();
    await shot("borradores");

    // Spam back to the inbox, keyboard delete, then empty the trash.
    await open(0, "Spam");
    await row("Gana ya").click();
    await tool("Eliminar definitivamente").last().click();
    await page.locator(".deleteReview .eraseMail:enabled").waitFor();
    await shot("eliminar-spam");
    await page.locator(".deleteReview").getByText("Cancelar").click();
    assert.ok(titles("alex@example.test", "Spam").includes("Gana ya"));
    await tool("No es spam").click();
    await until(
      () => titles("alex@example.test", "INBOX").includes("Gana ya"),
      "not spam",
    );
    await open(0, "Entrada");
    await row("Gana ya").click();
    await page.keyboard.press("Delete");
    await until(
      () => titles("alex@example.test", "Papelera").includes("Gana ya"),
      "keyboard delete",
    );
    await open(0, "Papelera");
    await row("Viejo").waitFor();
    await page.getByRole("button", { name: "Vaciar" }).click();
    await page.locator(".deleteReview .eraseMail").click();
    await page.getByText("Esta carpeta está vacía").waitFor();
    assert.deepEqual(titles("alex@example.test", "Papelera"), []);
    await page.getByLabel("Modo oscuro").click();
    await open(0, "Entrada");
    await row("Medidas").waitFor();
    await shot("oscuro");
    for (const [width, height] of [
      [1000, 800],
      [390, 850],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await shot("ancho-" + width);
    }
    assert.deepEqual(failures, []);
    console.log("Folder journey passed");
  }
} catch (e) {
  await page?.screenshot({ path: "screens/folders/error.png" });
  console.error(failures);
  throw e;
} finally {
  for (const context of browser.contexts())
    await context.unrouteAll({ behavior: "wait" });
  await browser.close();
  mail.close();
  pool.drain();
  Object.values(servers).forEach((s) => s.close());
}
