import fs from "node:fs";
import { createHash } from "node:crypto";
const asset = (f) => new URL("./public/" + f, import.meta.url);
const read = (f) => fs.readFileSync(asset(f), "utf8");
const uri = (f) =>
  "data:" +
  {
    png: "image/png",
    webp: "image/webp",
    svg: "image/svg+xml",
    woff2: "font/woff2",
    txt: "text/plain",
  }[f.split(".").pop()] +
  ";base64," +
  fs.readFileSync(asset(f)).toString("base64");
const css = read("style.css")
  .replaceAll("url(assets/sky.webp)", "var(--clouds)")
  .replace(/url\((assets\/[^)]+)\)/g, (_, f) => "url(" + uri(f) + ")");
const sizes = (s) =>
  s
    .replaceAll('<svg class="icon"', '<svg width="18" height="18" class="icon"')
    .replaceAll(
      '<svg class="sprite"',
      '<svg width="0" height="0" class="sprite"',
    )
    .replaceAll(
      '<svg viewBox="0 0 400 180"',
      '<svg width="0" viewBox="0 0 400 180"',
    );
const body = (f) =>
  sizes(
    read(f)
      .replace(
        /<a href="iClare-Mail-Demo.html".*?<\/a>/,
        '<button class="button blue" data-open>' +
          (f === "en.html" ? "Open demo" : "Abrir demo") +
          "</button>",
      )
      .split('<body id="top">')[1]
      .split("</body>")[0]
      .replace(/src="(assets\/[^"]+)"/g, (_, f) => 'src="' + uri(f) + '"')
      .replace(
        /href="([^"]+\.txt)"/g,
        (_, f) => 'download="' + f + '" href="' + uri(f) + '"',
      )
      .replaceAll('href="en.html"', 'href="#en"')
      .replaceAll('href="index.html"', 'href="#es"'),
  );
const js = `(() => {
const es = document.createDocumentFragment();
for (const node of document.body.children) if (!['SCRIPT','TEMPLATE'].includes(node.tagName)) es.append(node.cloneNode(true));
const en = document.querySelector('template').content;
let scope;
function mount(language) {
  scope?.abort();
  scope = new AbortController();
  document.documentElement.lang = language;
  document.body.replaceChildren((language === 'es' ? es : en).cloneNode(true));
  document.querySelector('.lang').onclick = event => {
    event.preventDefault();
    mount(language === 'es' ? 'en' : 'es');
    document.querySelector('.lang').focus();
  };
  const listen = (target, type, fn) => target.addEventListener(type, fn, {signal: scope.signal});
  ${sizes(read("site.js")).replace(/(document|phone|compact)\.addEventListener\(/g, "listen($1, ")}
}
mount('es');
})();`;
const hash = (s) =>
  "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
const out = `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:;font-src data:;style-src 'unsafe-inline';script-src ${hash(js)};connect-src 'none';object-src 'none';base-uri 'none';form-action 'none'">
<title>iClare Mail</title>
<link rel="icon" href="${uri("assets/mark.svg")}">
<style>:root{--clouds:url(${uri("assets/sky.webp")})}</style>
<style>${css}</style>
</head><body id="top">${body("index.html")}<template>${body("en.html")}</template><script>${js}</script></body></html>`;
fs.writeFileSync(asset("iClare-Mail-Demo.html"), out);
