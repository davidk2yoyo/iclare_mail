// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { closeStage, openWindow, origin } from "./mail-stage.mjs";
const failures = [];
mkdirSync("screens/updates", { recursive: true });
try {
  const { page, context } = await openWindow("light", failures);
  page.setDefaultTimeout(20000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin,
  });
  const calls = [];
  const offer = {
    tag: "beta-0.43.1",
    version: "0.43.1",
    beta: true,
    es: "Actualización simulada para verificar el aviso y la descarga.",
    en: "Simulated release to test the download.",
    package: {
      file: "iClare-Mail-Setup.exe",
      size: 157505000,
      digest: "sha256:" + "0".repeat(64),
    },
  };
  await page.route("**/api/mail/updates", async (route) => {
    const data = route.request().postDataJSON();
    if (data.action === "diagnose") return route.fallback();
    calls.push(data);
    if (data.action === "check")
      return route.fulfill({
        json:
          data.channel === "stable"
            ? { history: [], missing: false }
            : { history: [offer], offer, missing: false },
      });
    if (data.action === "download")
      return route.fulfill({ json: { folder: "iClare-Mail-0.43.1-test" } });
    return route.fulfill({ json: { opened: true } });
  });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const shot = async (name) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            ".updatesPage,.updatesBody,.updateGroup,.releaseCard",
          ),
        ).every((n) => n.scrollWidth <= n.clientWidth + 1),
      ),
    );
    await page.screenshot({
      path: "screens/updates/" + name + ".png",
      animations: "disabled",
    });
  };
  await page.goto(origin);
  await button("Ajustes").click();
  await button("Actualizaciones").click();
  assert.equal(calls.length, 0);
  await shot("desktop");
  await button("Revisar").click();
  const text = await page.locator(".diagnostic pre").innerText();
  assert.doesNotMatch(text, /@|\.test|fictional|password|http/);
  assert.match(text, /SMTP · 1/);
  await button("Copiar resumen").click();
  await button("Copiado").waitFor();
  // Windows gives its own line endings back.
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied.replaceAll("\r\n", "\n"), text);
  await button("Reportar un error").click();
  await button("Proponer una idea").click();
  await page.locator(".updatesPage select").selectOption("stable");
  await button("Buscar actualizaciones").click();
  await page.getByText("No hay una versión más reciente").waitFor();
  await page.locator(".updatesPage select").selectOption("beta");
  await page.getByRole("switch").check();
  await button("Bandeja").click();
  await button("Ver novedades").waitFor();
  await button("Recordarme mañana").click();
  await page.locator(".releaseToast").waitFor({ state: "detached" });
  await page.reload();
  await button("Ajustes").click();
  await button("Actualizaciones").click();
  assert.ok(await page.getByRole("switch").isChecked());
  await button("Buscar actualizaciones").click();
  await page.locator(".releaseInfo").waitFor();
  await button("Bandeja").click();
  assert.equal(await page.locator(".releaseToast").count(), 0);
  await page.evaluate(() => {
    localStorage.removeItem("updateLater");
    localStorage.removeItem("lastCheck-beta");
  });
  await page.reload();
  await button("Ver novedades").click();
  await button("Modo oscuro").click();
  await shot("dark");
  await page.setViewportSize({ width: 768, height: 960 });
  await shot("tablet");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const tab = document
      .querySelector('.settingsTabs [aria-pressed="true"]')
      .getBoundingClientRect();
    return tab.left >= 0 && tab.right <= innerWidth;
  });
  await shot("mobile");
  await page.locator(".updatesPage summary").click();
  await page.locator(".releaseItem").waitFor();
  await page.locator(".releaseCard button").click();
  await button("Abrir carpeta").waitFor();
  assert.deepEqual(
    calls.filter((c) => c.action === "download"),
    [
      {
        action: "download",
        channel: "beta",
        tag: offer.tag,
        digest: offer.package.digest,
        size: offer.package.size,
      },
    ],
  );
  assert.deepEqual(calls.slice(0, 2), [{ action: "bug" }, { action: "idea" }]);
  await page.locator(".nativeHeader select").selectOption("en");
  await button("Open folder").waitFor();
  assert.deepEqual(failures, []);
  console.log("Desktop updates, diagnostics and privacy passed");
} finally {
  await closeStage();
}
