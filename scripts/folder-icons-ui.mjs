// SPDX-License-Identifier: Apache-2.0
// Browser verification and screenshots for D-1 (per-folder icon and color).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ImapFlow } from "imapflow";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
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
    body: "Hola Alex, mensaje de prueba sobre " + subject + ".",
  }));

const server = await imapServer({
  folders: {
    INBOX: {
      messages: letters("ana", ["Factura marzo", "Contrato Norte", "Vuelo Madrid"]),
    },
    Borradores: { use: "\\Drafts" },
    Enviados: { use: "\\Sent", messages: letters("alex", ["Propuesta"]) },
    Papelera: { use: "\\Trash" },
    Spam: { use: "\\Junk" },
    Archivo: { use: "\\Archive" },
    Facturas: { messages: letters("ana", ["Factura 2041"]) },
    Clientes: { messages: letters("luis", ["Alta cliente"]) },
    "Clientes/Norte": { messages: letters("luis", ["Plano Norte"]) },
    Viajes: {},
    Proyectos: {},
  },
});

const pool = connectionPool(3000);
const socket = async (a, previous, op, size) =>
  a.kind === "smtp"
    ? { epoch: "verify", rows: [] }
    : pool.use(
        a.address,
        async () => {
          const client = new ImapFlow({
            host: "127.0.0.1",
            port: server.port,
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

const tempDir = mkdtempSync(join(tmpdir(), "iclare-folder-icons-ui-"));
const secret = randomBytes(32).toString("base64");
const { env, send } = gateway();
env.localRuntime = true;
const mail = mailGateway(
  { ICLARE_DESKTOP: "1" },
  undefined,
  socket,
  checkpoints(join(tempDir, "vault.sqlite"), secret),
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
    remember: true,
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
await connect("imap", "alex@example.test");
await connect("smtp", "alex@example.test");

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
});

const prefer = (page, key, value) =>
  page.evaluate(
    ([k, newValue]) => {
      localStorage[k] = newValue;
      dispatchEvent(new StorageEvent("storage", { key: k, newValue }));
    },
    [key, value],
  );

const failures = [];
try {
  const page = await browser.newPage({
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
    const r = route.request();
    const url = new URL(r.url());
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
      ? await mail.request(req)
      : url.pathname.startsWith("/api/ai/")
        ? await mail.requestAi(req)
        : await worker.fetch(req, env);
    await route
      .fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      })
      .catch(() => {});
  });

  mkdirSync("screens/folder-icons", { recursive: true });
  const shot = (name) =>
    page.screenshot({
      path: "screens/folder-icons/" + name + ".png",
      animations: "disabled",
    });

  await page.goto(origin, { timeout: 30000 });
  await page.locator(".folderRail .ownTree").waitFor();
  await page.evaluate(() => document.fonts.ready);

  const rail = page.locator(".folderRail");
  const entryBtn = (name) =>
    rail.locator(".folderEntry > button:first-child").filter({ hasText: name }).first();

  // 1. Standard folders (Entrada, Enviados, Papelera) must NOT offer "Cambiar icono".
  for (const standard of ["Entrada", "Enviados", "Papelera"]) {
    await entryBtn(standard).click({ button: "right" });
    const menu = page.locator("dialog.folderOptions[open]");
    await menu.waitFor();
    assert.equal(
      await menu.getByRole("button", { name: "Cambiar icono" }).count(),
      0,
      standard + " must not offer Cambiar icono",
    );
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  }

  // 2. Normal click still opens the folder (does not open picker).
  await entryBtn("Facturas").click();
  await page.locator(".liveRow", { hasText: "Factura 2041" }).waitFor();
  assert.equal(await page.locator("dialog.folderStyleDialog[open]").count(), 0);

  // 3. Right-click custom folder -> "Cambiar icono" opens dialog with suggestion NOT auto-applied.
  await entryBtn("Facturas").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
  const dlg = page.locator("dialog.folderStyleDialog[open]");
  await dlg.waitFor();
  assert.ok(await dlg.locator(".folderPreviewMeta", { hasText: "Icono normal" }).isVisible());
  assert.ok(await dlg.locator(".folderSuggestion", { hasText: "Facturas" }).isVisible());
  // Swatches must be compact circular dots, not full-width bars, and Save must be visible.
  const swatchBox = await dlg.locator(".folderSwatch").first().boundingBox();
  assert.ok(swatchBox && swatchBox.width <= 34 && swatchBox.height <= 34, "Swatch size: " + JSON.stringify(swatchBox));
  const saveBox = await dlg.getByRole("button", { name: "Guardar" }).boundingBox();
  assert.ok(saveBox && saveBox.y + saveBox.height <= 860, "Save button must fit in viewport");
  await shot("picker-light-es");

  // 4. Search works in Spanish & English; Escape clears search before closing.
  const search = dlg.locator("input.folderIconSearch");
  await search.fill("vuelos");
  assert.equal(await dlg.locator(".folderIconOption").count(), 1);
  await search.fill("zzzz");
  await dlg.locator(".folderIconEmpty").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await search.inputValue(), "");
  assert.ok(await dlg.isVisible(), "First Escape clears search without closing dialog");
  assert.equal(await dlg.locator(".folderIconGroup").count(), 9);

  // 5. Clicking "Usar sugerencia" selects receipt + green; test keyboard arrow on color radiogroup.
  await dlg.getByRole("button", { name: "Usar sugerencia" }).click();
  assert.equal(await dlg.locator(".folderSuggestion").count(), 0);
  const greenRadio = dlg.getByRole("radio", { name: "Verde" });
  assert.equal(await greenRadio.getAttribute("aria-checked"), "true");
  await greenRadio.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await dlg.getByRole("radio", { name: "Naranja" }).getAttribute("aria-checked"),
    "true",
  );
  await page.keyboard.press("ArrowLeft");
  assert.equal(await greenRadio.getAttribute("aria-checked"), "true");

  // Save Facturas -> receipt + green.
  await dlg.getByRole("button", { name: "Guardar" }).click();
  await dlg.waitFor({ state: "hidden" });

  // Style Clientes (users + blue), Clientes/Norte (map-pin + teal), Viajes (plane + orange).
  async function styleFolder(folderName, iconLabel, colorLabel) {
    await entryBtn(folderName).click({ button: "right" });
    await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
    await dlg.waitFor();
    await dlg.getByRole("button", { name: iconLabel, exact: true }).click();
    if (colorLabel) await dlg.getByRole("radio", { name: colorLabel }).click();
    await dlg.getByRole("button", { name: "Guardar" }).click();
    await dlg.waitFor({ state: "hidden" });
  }
  await styleFolder("Clientes", "Clientes", "Azul");
  await styleFolder("Norte", "Destinos", "Turquesa");
  await styleFolder("Viajes", "Vuelos", "Naranja");

  // Verify icons & colors in FolderRail.
  assert.equal(
    await entryBtn("Facturas").locator("svg").getAttribute("data-folder-icon"),
    "receipt",
  );
  assert.equal(
    await entryBtn("Facturas").locator("svg").getAttribute("data-folder-color"),
    "green",
  );
  assert.equal(
    await entryBtn("Norte").locator("svg").getAttribute("data-folder-icon"),
    "map-pin",
  );
  assert.equal(
    await entryBtn("Norte").locator("svg").getAttribute("data-folder-color"),
    "teal",
  );
  await shot("rail-light-es");

  // 6. Verify custom icons & colors in FolderPicker (Move to…).
  await entryBtn("Entrada").click();
  await page.locator(".liveRow", { hasText: "Factura marzo" }).click();
  await page
    .locator(".liveReader .mailTools")
    .getByRole("button", { name: "Mover a…", exact: true })
    .click();
  const moveDlg = page.locator("dialog.destination[open]");
  await moveDlg.waitFor();
  assert.equal(
    await moveDlg
      .locator(".pickerList button", { hasText: "Facturas" })
      .locator("svg")
      .getAttribute("data-folder-icon"),
    "receipt",
  );
  assert.equal(
    await moveDlg
      .locator(".pickerList button", { hasText: "Facturas" })
      .locator("svg")
      .getAttribute("data-folder-color"),
    "green",
  );
  await shot("folder-picker-light-es");
  await page.keyboard.press("Escape");
  await moveDlg.waitFor({ state: "hidden" });

  // 7. Reload page and verify encrypted persistence.
  await page.reload({ timeout: 30000 });
  await page.locator(".folderRail .ownTree").waitFor();
  assert.equal(
    await entryBtn("Facturas").locator("svg").getAttribute("data-folder-icon"),
    "receipt",
  );
  assert.equal(
    await entryBtn("Facturas").locator("svg").getAttribute("data-folder-color"),
    "green",
  );

  // 8. Rename Clientes -> Socios and verify BOTH Socios and Norte keep their icons & colors!
  await entryBtn("Clientes").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar nombre" }).click();
  const renameInput = page.locator("dialog.folderOptions[open] input");
  await renameInput.fill("Socios");
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Guardar" }).click();
  await page.locator("dialog.folderOptions[open]").waitFor({ state: "hidden" });
  assert.equal(
    await entryBtn("Socios").locator("svg").getAttribute("data-folder-icon"),
    "users",
  );
  assert.equal(
    await entryBtn("Socios").locator("svg").getAttribute("data-folder-color"),
    "blue",
  );
  assert.equal(
    await entryBtn("Norte").locator("svg").getAttribute("data-folder-icon"),
    "map-pin",
  );
  assert.equal(
    await entryBtn("Norte").locator("svg").getAttribute("data-folder-color"),
    "teal",
  );

  // 9. Reset Viajes ("Volver al normal").
  await entryBtn("Viajes").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
  await dlg.waitFor();
  await dlg.getByRole("button", { name: "Volver al normal" }).click();
  await dlg.waitFor({ state: "hidden" });
  assert.equal(
    await entryBtn("Viajes").locator("svg").getAttribute("data-folder-icon"),
    null,
  );
  assert.equal(
    await entryBtn("Viajes").locator("svg").getAttribute("data-folder-color"),
    null,
  );

  // 10. Dark theme desktop screenshots (rail + picker).
  await prefer(page, "theme", "dark");
  await entryBtn("Viajes").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
  await dlg.waitFor();
  await shot("picker-dark-es");
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "hidden" });

  // 11. English mode verification + screenshot.
  await prefer(page, "theme", "light");
  await prefer(page, "lang", "en");
  await entryBtn("Facturas").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Change icon" }).click();
  await dlg.waitFor();
  assert.ok(await dlg.getByRole("button", { name: "Reset to default" }).isVisible());
  assert.ok(await dlg.getByRole("button", { name: "Save" }).isVisible());
  await shot("picker-light-en");
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "hidden" });

  // 12. prefers-reduced-motion check.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await prefer(page, "lang", "es");
  await entryBtn("Facturas").click({ button: "right" });
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
  await dlg.waitFor();
  const dur = await dlg
    .locator(".folderSwatch")
    .first()
    .evaluate((el) => getComputedStyle(el).transitionDuration);
  assert.equal(dur, "0s", "prefers-reduced-motion must disable transitions");
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // 13. Mobile 390px (Light & Dark), verify zero horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Carpetas" }).click();
  const drawer = page.locator("dialog.folderDrawer[open]");
  await drawer.waitFor();
  await shot("mobile-rail-390");
  await drawer.locator(".folderMore").first().click();
  await page.locator("dialog.folderOptions[open]").getByRole("button", { name: "Cambiar icono" }).click();
  await dlg.waitFor();
  const overflow = await dlg.evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(overflow <= 1, "Mobile 390px picker overflow: " + overflow);
  await shot("picker-mobile-390-light");
  await prefer(page, "theme", "dark");
  await shot("picker-mobile-390-dark");
  await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "hidden" });

  assert.deepEqual(failures, [], "Page errors: " + failures.join("; "));
  console.log("Folder icons UI checks passed.");
} finally {
  await browser.close();
  mail.close();
  pool.drain();
  server.close();
  rmSync(tempDir, { recursive: true, force: true });
}
