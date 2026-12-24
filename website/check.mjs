import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import assert from "node:assert/strict";
const server = createServer(async (req, res) => {
  const path = req.url.slice("/iclare_mail/".length);
  if (
    !req.url.startsWith("/iclare_mail/") ||
    !/^([\w-]+\/)?[\w.-]+$/.test(path) ||
    path.includes("..")
  )
    return res.writeHead(404).end();
  try {
    const buffer = await readFile(new URL("public/" + path, import.meta.url));
    res
      .writeHead(200, {
        "content-type":
          {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css",
            ".js": "text/javascript",
            ".svg": "image/svg+xml",
            ".webp": "image/webp",
            ".woff2": "font/woff2",
          }[extname(path)] || "text/plain",
      })
      .end(buffer);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const root = "http://127.0.0.1:" + server.address().port + "/iclare_mail/";
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  for (const width of [1366, 390]) {
    const p = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: "reduce",
      colorScheme: width === 390 ? "dark" : "light",
    });
    const errors = [];
    p.setDefaultTimeout(6500);
    p.on("pageerror", (err) => errors.push(err.message));
    p.on("request", (r) => {
      if (!r.url().startsWith(root)) errors.push(r.url());
    });
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    await p.goto(root + "index.html");
    const click = (s) => p.locator(s).first().click();
    await p.evaluate(() => document.fonts.ready);
    assert.ok(
      await p.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          Array.from(document.images).every((i) => i.naturalWidth),
      ),
    );
    assert.equal(
      await p
        .locator("button:visible")
        .evaluateAll(
          (btn) =>
            btn.filter((b) => !b.textContent.trim() && !b.ariaLabel).length,
        ),
      0,
    );
    await click("[data-tour]");
    await click("[data-action=next]");
    await p.locator(".plan input").first().uncheck();
    await click("[data-action=approve]");
    assert.equal(await p.locator(".msg").count(), 5);
    await click("[data-action=undo]");
    assert.equal(await p.locator(".msg").count(), 6);
    await click("[data-action=next]");
    await p.locator("#draft textarea").fill('<img src=x onerror="alert()">');
    await click("#draft button");
    assert.equal(await p.locator(".msg img").count(), 0);
    assert.match(await p.locator(".msg").innerText(), /<img/);
    await p.keyboard.press("Escape");
    await click(".calls [data-open]");
    await p.locator("#query").fill("Valentina");
    assert.equal(await p.locator(".msg").count(), 1);
    await click(".openMail");
    await click("[data-action=reply]");
    await click("[data-action=back]");
    await p.locator("#query").fill("");
    await p.selectOption(".filterBtn select", "priority");
    assert.equal(await p.locator(".msg").count(), 3);
    await click("#exit");
    if (width === 390) await click("#menu");
    await click('nav a[href="#for-you"]');
    await click('[data-view="1"]');
    assert.match(await p.locator(".story:visible").innerText(), /cliente/);
    await click("summary");
    assert.equal(await p.locator("details[open]").count(), 1);
    await click(".lang");
    await p.waitForURL("**/en.html");
    assert.match(await p.locator("h1").innerText(), /Your email/);
    await click(".calls [data-open]");
    await click("#exit");
    assert.deepEqual(errors, []);
    console.log(
      "Bilingual site, viewport, local assets, modal, safe draft, search, filter and approval/undo OK",
      width,
    );
    await p.close();
  }
} finally {
  await browser?.close();
  server.close();
}
