import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
const server = spawn(
  "node",
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    "4197",
    "--strictPort",
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
let browser;
try {
  await new Promise((ok, fail) => {
    server.stdout.on("data", (data) => {
      if (data.toString().includes("4197")) ok();
    });
    server.once("exit", fail);
  });
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const p = await browser.newPage({ viewport: { width: 1400, height: 940 } });
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:4197");
  const by = (name) => p.getByRole("button", { name, exact: true });
  await p.locator(".ask textarea").fill("Archive all newsletters");
  await p.keyboard.press("Enter");
  await p.getByRole("checkbox").first().uncheck();
  await by("Approve (2)").click();
  await p.getByRole("status").filter({ hasText: "Completed · 2" }).waitFor();
  await p.reload();
  await p.locator("nav").getByText("Activity").click();
  assert.match(await p.locator(".entry").innerText(), /The Sunday edition/);
  assert.doesNotMatch(
    await p.locator(".entry").innerText(),
    /The week in design/,
  );
  await by("Undo").click();
  await p.keyboard.press("Control+k");
  await p.locator("dialog input").fill("roadmap");
  await p.keyboard.press("Enter");
  await p.locator("article").waitFor();
  await p.locator(".notes input").fill("Private test");
  await by("Add").click();
  await by("Reply").click();
  assert.equal(await p.locator("dialog textarea").inputValue(), "");
  await p.keyboard.press("Escape");
  await p.locator(".resize").focus();
  await p.keyboard.press("ArrowRight");
  assert.equal(await p.locator(".resize").getAttribute("aria-valuenow"), "390");
  await by("Appearance").click();
  await p.reload();
  await p.locator(".dark h1").waitFor();
  for (const width of [1440, 820, 390]) {
    await p.setViewportSize({ width, height: 890 });
    await p.evaluate(() => document.fonts.ready);
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector("main").scrollWidth <=
          document.querySelector("main").clientWidth,
      ),
    );
    const { buttons, top, bottom } = await p.evaluate(() => ({
      buttons: [...document.querySelectorAll("button")].filter(
        (b) => !b.textContent.trim() && !b.ariaLabel,
      ).length,
      top: document.querySelector(".ask").getBoundingClientRect().top,
      bottom: document.querySelector(".cards").getBoundingClientRect().top,
    }));
    assert.equal(buttons, 0);
    assert.ok(top > 150 && top < 410 && bottom > top + 130 && bottom < 690);
  }
  await by("Toggle navigation").click();
  await by("Settings").click();
  await p.locator("dialog select").first().selectOption("1");
  await p.keyboard.press("Escape");
  await p.getByText("Recibidos", { exact: false }).first().click();
  await p.locator(".item button").first().click();
  await by("Volver").click();
  await p.setViewportSize({ width: 1350, height: 890 });
  const switcher = () => p.locator(".accountSwitch").click();
  const switchTo = async (name) => {
    await switcher();
    await p
      .locator(".accountLine")
      .filter({ hasText: name })
      .locator("button")
      .first()
      .click();
  };
  await switchTo("alex@studio.test");
  await p.locator("nav").getByText("Recibidos").click();
  assert.equal(await p.locator(".item").count(), 3);
  assert.doesNotMatch(await p.locator(".messages").innerText(), /Maya Chen/);
  await p.locator("summary").click();
  await p.getByText("Responder", { exact: true }).click();
  assert.equal(
    await p.locator(".editor select").first().inputValue(),
    "studio",
  );
  await by("Firma").click();
  assert.match(
    await p.locator(".editor textarea").inputValue(),
    /Studio North/,
  );
  await by("Guardar borrador").click();
  await p
    .locator("article")
    .getByText("Re: Visual identity · final review")
    .waitFor();
  await switchTo("alex@example.test");
  assert.doesNotMatch(
    await p.locator(".messages").innerText(),
    /Visual identity/,
  );
  await switcher();
  await p
    .locator(".accountLine")
    .filter({ hasText: "alex@studio.test" })
    .locator(".icon")
    .click();
  await p.locator("input[type=file]").setInputFiles("public/brand/app-192.png");
  await p.waitForSelector(".sampleAccount .has-logo");
  await p.locator(".swatches button").nth(3).click();
  await by("Guardar cambios").click();
  await p.locator(".accountSwitch .has-logo").waitFor();
  await p.locator("nav").getByText("Automatizaciones").click();
  await p.locator(".rulePrompt input").fill("Destacar seguimientos");
  await by("Crear").click();
  await by("Guardar regla").click();
  await p.locator(".studio .entry button.link").click();
  assert.match(await p.locator("dialog").innerText(), /Noah Kim/);
  await by("Aprobar (1)").click();
  await p.getByRole("status").filter({ hasText: "Completado · 1" }).waitFor();
  await p.reload();
  await p.locator(".customOrb").waitFor();
  assert.equal(
    await p
      .locator(".app")
      .evaluate((el) => el.style.getPropertyValue("--tint")),
    "#eb577f",
  );
  await switcher();
  await by("Añadir cuenta de prueba").click();
  await p.locator(".personalize input:not([type])").fill("Demo QA");
  await p.locator("input[type=email]").fill("qa@example.test");
  await by("Añadir cuenta de prueba").click();
  await p.getByText("Welcome to iClare Mail").first().waitFor();
  assert.equal(await p.locator(".item").count(), 1);
  await switchTo("Todas las cuentas");
  assert.ok((await p.locator(".item").count()) > 10);
  // Local compose controls in the unified view, with Spanish keyboard navigation.
  await p.locator(".compose").click();
  await by("Guardar borrador").click();
  await p.getByRole("alert").filter({ hasText: "destinatario" }).waitFor();
  await p.locator("#recipient").fill("Clara Stone");
  await p.locator("#subject").fill("Propuesta de diseño");
  await by("Cc").click();
  await p.locator("#cc").fill("review@example.test");
  await by("Cco").click();
  await p.locator("#bcc").fill("copy@example.test");
  await by("Ampliar").click();
  await p.locator("dialog.wide").waitFor();
  await by("Restaurar tamaño").click();
  await by("Firma").click();
  await p.locator("#sender").selectOption("sales");
  await by("Plantillas").click();
  await p.keyboard.press("Escape");
  await p.locator("dialog[open]").waitFor();
  await by("Plantillas").click();
  await p.getByText("Agradecimiento", { exact: true }).click();
  const text = await p.locator(".editor textarea").inputValue();
  assert.ok(text.startsWith("Hola Clara,"));
  assert.ok(text.endsWith("Alex Morgan\nNova"));
  await by("Cerrar").click();
  await by("Seguir editando").click();
  assert.ok(
    await p
      .locator(".editor textarea")
      .evaluate((el) => el === document.activeElement),
  );
  assert.equal(await p.locator(".editor textarea").inputValue(), text);
  await p.keyboard.press("Control+s");
  await p.locator("article").getByText("Propuesta de diseño").waitFor();
  await p.locator("article .outline").click();
  assert.equal(await p.locator("#cc").inputValue(), "review@example.test");
  assert.equal(await p.locator("#bcc").inputValue(), "copy@example.test");
  assert.equal(await p.locator("#sender").inputValue(), "sales");
  for (const width of [320, 390, 474, 820, 1366]) {
    await p.setViewportSize({ width, height: width === 474 ? 521 : 820 });
    assert.ok(
      await p
        .locator("dialog")
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight,
        ),
    );
  }
  await p.keyboard.press("Escape");
  await p.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(errors.length, 0);
  console.log("Browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
