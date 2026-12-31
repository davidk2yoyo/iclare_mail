// SPDX-License-Identifier: Apache-2.0
// A slow local request must not gate routes that already have data.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { app, closeStage, network, openWindow, origin } from "./mail-stage.mjs";

const failures = [];
const barrier = Promise.withResolvers();
const manual = Promise.withResolvers();
let windowPage;
try {
  const snapshot = await (
    await app.request(
      new Request(origin + "/api/mail/inbox", {
        headers: { "x-iclare": "1" },
      }),
    )
  ).json();
  const [one, two] = snapshot.accounts.filter((a) => a.kind === "imap");
  const { page } = await openWindow("light", failures);
  windowPage = page;
  page.setDefaultTimeout(24000);
  await page.addInitScript(
    ([a, b]) => {
      localStorage.setItem("mail.active", a);
      for (const id of [a, b])
        sessionStorage.setItem("mail.view." + id, "mail");
    },
    [one.id, two.id],
  );
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const row = (text) => page.locator(".liveRow", { hasText: text }).first();
  const folder = (path) =>
    page.locator('.folderEntry button[title="' + path + '"]').first();
  const picker = page.locator(".accountPicker select");
  await page.goto(origin, { timeout: 45000 });
  await row("Presupuesto").waitFor();
  await folder("Enviados").click();
  await row("Avance del proyecto").waitFor();
  await folder("INBOX").click();
  await row("Presupuesto").waitFor();
  const tabs = page.locator(".settingsTabs");
  const ai = tabs.getByRole("button", { name: "IA", exact: true });
  const scope = page.locator(".aiScope select");
  await button("Ajustes").click();
  await ai.click();
  await scope.waitFor();
  await page.waitForFunction(
    () => document.querySelector(".aiScope button")?.disabled === false,
  );
  await button("Bandeja").click();
  await row("Presupuesto").waitFor();
  await folder("Enviados").waitFor();
  await page.locator('.syncMail[aria-busy="false"]').waitFor();

  network.down = true;
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    window.dispatchEvent(new Event("offline"));
  });
  const blocked = new Set();
  await page.route(
    /\/api\/(mail\/(status|inbox|folder)|ai\/profile)$/,
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      blocked.add(path);
      await barrier.promise;
      await route.fallback();
    },
  );
  await folder("Enviados").click();
  await row("Avance del proyecto").waitFor();
  assert.equal(await row("Presupuesto").count(), 0);
  await folder("INBOX").click();
  await row("Presupuesto").waitFor();
  await picker.selectOption(two.id);
  await row("Avance del proyecto").waitFor();
  assert.equal(await row("Presupuesto").count(), 0);
  await picker.selectOption(one.id);
  await row("Presupuesto").waitFor();
  await button("Ajustes").click();
  await page
    .locator(".linkedMail [aria-pressed=true]", { hasText: one.address })
    .waitFor();
  assert.equal(await page.getByText("Cargando conexiones…").count(), 0);
  await ai.click();
  await scope.waitFor();
  assert.equal(await scope.inputValue(), one.id);
  assert.equal(await page.getByText("Cargando…", { exact: true }).count(), 0);
  assert.equal(
    await page.getByText("Cargando perfil…", { exact: true }).count(),
    0,
  );
  mkdirSync("screens/offline", { recursive: true });
  await page.screenshot({ path: "screens/offline/ai.png" });
  await button("Bandeja").click();
  await row("Presupuesto").waitFor();
  assert.equal(await page.locator(".mailSplit > .liveEmpty").count(), 0);
  assert.deepEqual([...blocked].sort(), [
    "/api/ai/profile",
    "/api/mail/folder",
    "/api/mail/inbox",
    "/api/mail/status",
  ]);
  barrier.resolve();
  await page.locator('.syncMail[aria-busy="false"]').waitFor();
  assert.equal(await picker.inputValue(), one.id);
  assert.equal(await row("Avance del proyecto").count(), 0);
  network.down = false;
  const resumed = page.waitForRequest(
    (r) => r.url().endsWith("/api/mail/sync") && r.postDataJSON().id === one.id,
  );
  await page.evaluate(() => {
    delete navigator.onLine;
    window.dispatchEvent(new Event("online"));
  });
  await resumed;
  await row("Presupuesto").waitFor();
  await page.locator('.syncMail[aria-busy="false"]').waitFor();
  assert.equal(await picker.inputValue(), one.id);
  // Manual refresh must not put the whole settings shell in its saving state.
  await button("Ajustes").click();
  const preference = page.locator(".accountSyncPreference input");
  await preference.waitFor();
  const disabled = page.waitForResponse("**/api/mail/sync-preference");
  await preference.click();
  assert.ok((await disabled).ok());
  await page.waitForFunction(
    () =>
      document.querySelector(".accountSyncPreference input")?.checked === false,
  );
  const calls = [];
  await page.route("**/api/mail/sync", async (route) => {
    const id = route.request().postDataJSON().id;
    calls.push(id);
    if (id === one.id) await manual.promise;
    await route.fallback();
  });
  const started = page.waitForRequest("**/api/mail/sync");
  await button("Sincronizar ahora").click();
  await started;
  await ai.click();
  await scope.waitFor();
  await button("Bandeja").click();
  await row("Presupuesto").waitFor();
  await page.locator('.syncMail[aria-busy="false"]').waitFor();
  const second = page.waitForRequest(
    (r) => r.url().endsWith("/api/mail/sync") && r.postDataJSON().id === two.id,
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await second;
  await page.locator('.syncMail[aria-busy="false"]').waitFor();
  assert.deepEqual(calls, [one.id, two.id]);
  manual.resolve();
  await page.unrouteAll({ behavior: "wait" });
  assert.deepEqual(failures, []);
  console.log(
    "Offline navigation, settings, AI, reconnect and manual-only sync passed",
  );
} catch (e) {
  await windowPage
    ?.screenshot({ path: "screens/offline-error.png" })
    .catch(() => {});
  console.error(failures);
  throw e;
} finally {
  manual.resolve();
  barrier.resolve();
  await closeStage();
}
