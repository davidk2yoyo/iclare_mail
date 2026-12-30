// The picture that is seen when the website is shared.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
const root = new URL("../website/public/assets/", import.meta.url);
const data = (file, type) =>
  `data:${type};base64,${readFileSync(new URL(file, root)).toString("base64")}`;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (process.platform === "win32"
      ? String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`
      : undefined),
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [lang, a, b, c] of [
  [
    "es",
    "Tu correo,",
    "tus agentes.",
    "Automatizaciones que se dibujan. Gratis y de código abierto.",
  ],
  [
    "en",
    "Your email,",
    "your agents.",
    "Automations you draw. Free and open source.",
  ],
]) {
  await page.setContent(`<style>
@font-face { font-family: I; src: url(${data("inter.woff2", "font/woff2")}); font-weight: 100 900 }
@font-face { font-family: S; src: url(${data("serif.woff2", "font/woff2")}); font-style: italic }
* { box-sizing: border-box; margin: 0 }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; padding: 62px 64px; color: #0a1d42;
  font-family: I; letter-spacing: -.03em;
  background: linear-gradient(100deg, #f3f9ff 24%, #ffffff66 60%), url(${data("sky.webp", "image/webp")}) center/cover }
.brand { display: flex; align-items: center; gap: 14px; font-size: 34px; font-weight: 720 } .brand b { color: #1259f5; font-weight: 720; margin-left: -14px }
h1 { font-size: 84px; line-height: 1.02; letter-spacing: -.06em; font-weight: 640; margin: 74px 0 26px }
em { font: italic 400 1.12em/1 S; color: #145ef3; letter-spacing: -.04em; display: block; white-space: nowrap }
p { width: 420px; font-size: 27px; line-height: 1.4; color: #334d70 }
.shot { position: absolute; left: 560px; top: 92px; width: 860px; border-radius: 22px; border: 1px solid #fff; box-shadow: 0 30px 70px #0c3a8a40 }
</style><div class="brand"><img src="${data("mark.svg", "image/svg+xml")}" width="54">iClare<b>Mail</b></div>
<h1>${a}<em>${b}</em></h1><p>${c}</p><img class="shot" src="${data("shot-flow-" + lang + "-light.webp", "image/webp")}">`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: "website/public/assets/og-" + lang + ".jpg",
    type: "jpeg",
    quality: 86,
  });
}
await browser.close();
