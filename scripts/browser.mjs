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
  assert.equal(errors.length, 0);
  console.log("Browser checks passed");
} finally {
  await browser?.close();
  server.kill();
}
