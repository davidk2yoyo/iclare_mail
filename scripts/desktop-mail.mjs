// Test the packaged UI and real SQLite session store with a fictional transport.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import worker from "../site-build/server/index.js";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import { gateway } from "../tests/helpers/gateway.mjs";
import { aiRequest } from "../server/api.ts";

const root = mkdtempSync(join(tmpdir(), "native-ui-"));
const key = randomBytes(32).toString("base64");
const calls = [];
const start = () =>
  mailGateway(
    { ICLARE_DESKTOP: "1" },
    undefined,
    async (account, previous, operation) => {
      assert.equal(operation, undefined);
      assert.equal(account.address, "alex@example.test");
      assert.equal(account.host, account.kind + ".example.test");
      calls.push(account.kind);
      return {
        epoch: "123",
        rows:
          account.kind === "smtp"
            ? []
            : [
                {
                  id: "1",
                  from: "Alex",
                  subject: "Weekly update",
                  date: 1,
                  unread: true,
                },
              ],
      };
    },
    checkpoints(join(root, "sessions.sqlite"), key),
  );
let mail = start();
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    locale: "es-CO",
    viewport: { width: 1260, height: 820 },
  });
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  const { env } = gateway();
  env.localRuntime = true;
  const origin = "http://127.0.0.1:4198";
  const launch = randomBytes(32).toString("hex");
  await page.addInitScript((value) => {
    window.__iclareLaunch = value;
  }, launch);
  await page.route("**/*", async (route) => {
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
        ? await aiRequest(req, env, "native")
        : await worker.fetch(req, env);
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
              ".nativeHeader,.nativeAccounts,.accountSetup,.liveMail",
            ),
          ).every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
    );
    if (process.env.MAIL_SHOTS) {
      mkdirSync("screens", { recursive: true });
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
  await page.locator(".liveRow").waitFor();
  await button("Redactar").click();
  await page.locator(".liveEditor").waitFor();
  await page.keyboard.press("Escape");
  await check("inbox");
  mail.close();
  mail = start();
  await page.reload();
  await page.locator(".liveRow").waitFor();
  assert.deepEqual(calls, ["imap", "smtp", "imap"]);
  await button("Modo claro").click();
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
  await browser.close();
  mail.close();
  rmSync(root, { recursive: true, force: true });
}
