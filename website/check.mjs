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
// What search engines and assistants read, without running any script.
const site = "https://iclaremail-public.vercel.app/";
const file = (name) => readFile(new URL("public/" + name, import.meta.url));
for (const [name, lang, url] of [
  ["index.html", "es", site],
  ["en.html", "en", site + "en.html"],
]) {
  const html = String(await file(name));
  const one = (re) => {
    const all = [...html.matchAll(re)];
    assert.equal(all.length, 1, name + " " + re);
    return all[0][1];
  };
  assert.ok(one(/<title>([^<]+)</g).length <= 65);
  const about = one(/<meta name="description" content="([^"]+)"/g);
  assert.ok(
    about.length >= 70 && about.length <= 160,
    about.length + " " + name,
  );
  assert.equal(one(/<link rel="canonical" href="([^"]+)"/g), url);
  one(/<(h1)>/g);
  for (const l of ["es", "en", "x-default"])
    assert.ok(html.includes(`hreflang="${l}" href="${site}`));
  const card = one(/<meta property="og:image" content="([^"]+)"/g);
  assert.ok((await file(card.slice(site.length))).length < 300000);
  const data = JSON.parse(
    one(/<script type="application\/ld\+json">([^]*?)<\/script>/g),
  )["@graph"];
  const app = data.find((x) => x["@type"] === "SoftwareApplication");
  for (const x of app.screenshot) await file(x.slice(site.length));
  // An answer that is not on the page must not be announced.
  const visible = html.replace(/<script[^]*?<\/script>/g, "");
  const questions = data.find((x) => x["@type"] === "FAQPage").mainEntity;
  assert.ok(questions.length > 5);
  for (const q of questions) {
    assert.ok(visible.includes(q.name), q.name);
    assert.ok(visible.includes(q.acceptedAnswer.text), q.name);
  }
  assert.ok(String(await file("sitemap.xml")).includes(`<loc>${url}</loc>`));
  assert.ok(
    String(await file("llms.txt")).includes(questions[0].acceptedAnswer.text),
  );
  assert.equal(app.inLanguage, lang);
}
assert.match(String(await file("robots.txt")), /Sitemap: https:.*sitemap\.xml/);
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
    const repo = "https://github.com/davidk2yoyo/iclare_mail";
    const api =
      "https://api.github.com/repos/davidk2yoyo/iclare_mail/releases?per_page=30";
    const files = [
      "iClare-Mail-Setup.exe",
      "iClare-Mail-macOS.pkg",
      "iClare-Mail-Linux.deb",
    ];
    const release = {
      tag_name: "beta-0.34.0",
      published_at: "2026-12-29T10:00:00Z",
      body: "## Español\n\nRetoma las conversaciones de Clara.\n\n## English\n\nResume your Clara conversations.",
      draft: false,
      prerelease: true,
      assets: files.map((name) => ({
        name,
        state: "uploaded",
        size: 15500000,
      })),
    };
    release.assets.push({
      name: "SHA256SUMS.txt",
      state: "uploaded",
      size: 240,
    });
    let payload = [
      { ...release, tag_name: "beta-0.9.0" },
      release,
      { ...release, tag_name: "beta-0.35.0", draft: true },
      { ...release, tag_name: "beta-9.0.0", assets: [] },
      { ...release, tag_name: "beta-5.0.0/../" },
    ];
    let status = 200;
    await p.route(
      (url) => url.href === api,
      (route) => route.fulfill({ status, json: payload }),
    );
    const external = (url) => !url.startsWith(api);
    p.setDefaultTimeout(15000);
    p.on("pageerror", (err) => errors.push(err.message));
    p.on("request", (r) => {
      if (!r.url().startsWith(root) && r.url() !== api) errors.push(r.url());
    });
    p.on("response", (r) => {
      if (external(r.url()) && r.status() >= 400) errors.push(r.url());
    });
    await p.goto(root + "index.html");
    const click = (s) => p.locator(s).first().click();
    await p.evaluate(() => document.fonts.ready);
    // The pictures of the app load as they come near.
    await p.evaluate(async () => {
      for (const i of document.images) {
        i.loading = "eager";
        await i.decode();
      }
    });
    assert.equal(await p.locator(".automations picture img[alt]").count(), 3);
    assert.match(
      await p.locator(".shot img").evaluate((i) => i.currentSrc),
      width === 390 ? /flow-small-es-dark/ : /shot-flow-es-light/,
    );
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
      repo,
    );
    await click(".get");
    assert.equal(new URL(p.url()).hash, "#downloads");
    await p.waitForSelector(".package[href]");
    assert.deepEqual(
      await p.locator(".package").evaluateAll((a) => a.map((x) => x.href)),
      files.map((name) => repo + "/releases/download/beta-0.34.0/" + name),
    );
    assert.equal(await p.locator(".releaseBadge").innerText(), "Beta 0.34.0");
    assert.equal(
      await p.locator(".overline strong").innerText(),
      "Beta 0.34.0",
    );
    assert.equal(
      await p.locator("#checksums").getAttribute("href"),
      repo + "/releases/download/beta-0.34.0/SHA256SUMS.txt",
    );
    assert.match(await p.locator(".entries p").first().innerText(), /Retoma/);
    assert.ok(await p.locator("#testWarning").isVisible());
    const linux = p.locator("[data-system=linux]");
    assert.equal(
      await linux.locator(".packageFormat").innerText(),
      "Ubuntu 24.04 x64 · .deb",
    );
    assert.match(
      await linux.locator(".requirements").innerText(),
      /Requiere Node.js 24/,
    );
    if (process.env.SCREENSHOTS)
      await p
        .locator("#downloads")
        .screenshot({ path: "/tmp/release-" + width + ".png" });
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
    release.assets = release.assets.filter((a) => a.name !== files[1]);
    await click(".lang");
    await p.waitForURL("**/en.html");
    assert.match(await p.locator("h1").innerText(), /Your email/);
    assert.doesNotMatch(await p.content(), /demo|#preview/i);
    await click(".calls a[href='#updates']");
    assert.equal(new URL(p.url()).hash, "#updates");
    await p.waitForSelector(".package[href]");
    assert.equal(await p.locator(".package[href]").count(), 2);
    assert.equal(
      await p.locator("[data-system=mac] .action").innerText(),
      "Unavailable",
    );
    assert.match(await p.locator(".entries p").first().innerText(), /Resume/);
    assert.equal(
      await p.locator("[data-system=mac] .package").getAttribute("href"),
      null,
    );
    const stable = {
      ...release,
      tag_name: "v0.34.0",
      prerelease: false,
      body: "<img src=x onerror=alert(1)>",
    };
    payload = [release, stable];
    await p.reload();
    await p.waitForSelector(".releaseBadge:text-is('v0.34.0')");
    assert.equal(await p.locator("#testWarning").isVisible(), false);
    assert.equal(await p.locator(".entries img").count(), 0);
    assert.equal(
      await p.locator(".package").first().getAttribute("href"),
      repo + "/releases/download/v0.34.0/" + files[0],
    );
    for (const invalid of [
      { draft: true },
      { prerelease: false },
      { assets: [{ name: files[0], state: "uploaded", size: 0 }] },
      { assets: [{ name: "test.exe", state: "uploaded", size: 11 }] },
    ]) {
      payload = [{ ...release, ...invalid }];
      await p.reload();
      await p.waitForSelector(".action:text-is('Unavailable')");
      assert.equal(await p.locator(".package[href]").count(), 0);
      assert.equal(
        await p.locator("#releaseNotes").getAttribute("href"),
        repo + "/releases",
      );
    }
    status = 403;
    await p.reload();
    await p.waitForSelector("#releaseStatus button");
    assert.equal(await p.locator(".package[href]").count(), 0);
    status = 200;
    payload = [{ ...release, tag_name: "beta-0.43.1" }];
    await click("#releaseStatus button");
    await p.waitForSelector(".package[href]");
    assert.equal(await p.locator(".releaseBadge").innerText(), "Beta 0.43.1");
    assert.equal(
      await linux.locator(".packageFormat").innerText(),
      "Ubuntu 22.04 / 24.04 x64 · .deb",
    );
    assert.match(
      await linux.locator(".requirements").innerText(),
      /Includes Node.js 24/,
    );
    assert.equal(
      await p.locator(".package").first().getAttribute("href"),
      repo + "/releases/download/beta-0.43.1/" + files[0],
    );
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
