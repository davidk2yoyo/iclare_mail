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
    assert.equal(await p.locator(".providers img").count(), 8);
    const brands = await p
      .locator(".products a")
      .evaluateAll((links) =>
        links.map((link) => [
          link.querySelector("img").alt ||
            link.querySelector("h3").textContent.trim(),
          link.href,
        ]),
      );
    assert.deepEqual(brands, [
      ["Innovaly", "https://innovaly.solutions/"],
      ["iClare 360", "https://www.iclare360.com/"],
      ["iClare Health", "https://innovaly.solutions/productos/iclare-health"],
    ]);
    assert.ok(
      await p
        .locator("use")
        .evaluateAll((nodes) =>
          nodes.every((node) =>
            document.getElementById(node.getAttribute("href").slice(1)),
          ),
        ),
    );
    assert.equal(
      await p.locator(".topbar .gitMark").getAttribute("href"),
      "https://github.com/davidk2yoyo/iclare_mail",
    );
    await click(".get");
    assert.equal(new URL(p.url()).hash, "#downloads");
    assert.equal(await p.locator(".systems a.package").count(), 3);
    assert.equal(
      await p.locator("dialog,[data-open],[data-tour],[download]").count(),
      0,
    );
    assert.doesNotMatch(await p.content(), /demo|#preview/i);
    assert.ok(
      await p
        .locator('a[href^="#"]')
        .evaluateAll((links) =>
          links.every((link) => document.getElementById(link.hash.slice(1))),
        ),
    );
    if (width === 390) await click("#menu");
    await click('nav a[href="#for-you"]');
    await click('[data-view="1"]');
    assert.match(await p.locator(".story:visible").innerText(), /cliente/);
    await click("summary");
    assert.equal(await p.locator("details[open]").count(), 1);
    await click(".lang");
    await p.waitForURL("**/en.html");
    assert.match(await p.locator("h1").innerText(), /Your email/);
    assert.doesNotMatch(await p.content(), /demo|#preview/i);
    await click(".calls a[href='#updates']");
    assert.equal(new URL(p.url()).hash, "#updates");
    assert.deepEqual(errors, []);
    console.log(
      "Bilingual site, brands, navigation, downloads and local assets OK",
      width,
    );
    await p.close();
  }
} finally {
  await browser?.close();
  server.close();
}
