// SPDX-License-Identifier: Apache-2.0
// Prepares the sender's own HTML for the isolated frame of the reader. The whole
// design stays. Programs, forms and every address that would load something are
// taken out here. DOMPurify looks again in the window, and the frame itself has
// no network. Remote images become numbers that only this service can resolve.
import { Parser } from "htmlparser2";
import { media } from "./media.mjs";
const list = (s) => new Set(s.split(" "));
// Gone together with everything inside.
const omit = list(
  "script iframe frame frameset noframes object embed applet svg math noscript template audio video canvas title select textarea xml",
);
// The plain text for reading aloud, searching and Clara also skips these.
const silent = new Set([...omit, "head", "style", "form", "button"]);
const tags = list(
  "html body a abbr address area article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main map mark nav ol p pre q s samp section small span strike strong sub summary sup table tbody td tfoot th thead time tr tt u ul var wbr",
);
const empty = list("br hr img col area wbr");
const plain = list(
  "class id dir lang align valign bgcolor border cellpadding cellspacing colspan rowspan span color face size title start type nowrap hspace vspace shape coords usemap name role alt width height",
);
const limits = { out: 3_000_000, tags: 60000, urls: 150, data: 2_000_000 };
const picture = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const esc = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function concealed(tag, attrs) {
  return (
    silent.has(tag) ||
    attrs.hidden !== undefined ||
    /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.style || "")
  );
}
const remote = (value) => {
  try {
    const u = new URL(value.trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return;
    u.protocol = "https:";
    if (!u.port && u.href.length <= 4096) return u.href;
  } catch {}
};
/** What the sender wrote, without anything that loads, covers or asks. */
export function mailCss(source, use = () => "") {
  return (
    source
      .replace(/\/\*[\s\S]*?\*\/|<!--|-->/g, "")
      // "u\72l(" is another way to write "url(". Symbols and accents stay.
      .replace(
        /\\([0-9a-f]{1,6})[ \t\r\n\f]?|\\([a-z])/gi,
        (all, code, letter) => {
          const c =
            letter ?? String.fromCodePoint(Math.min(parseInt(code, 16), 127));
          return /^[a-z:@]$/i.test(c) ? c : all;
        },
      )
      .replace(/@(?:import|charset|namespace)[^;{}]*;?/gi, "")
      .replace(/@font-face\s*\{[^}]*\}/gi, "")
      .replace(
        /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi,
        (_all, a, b, c) => "url(" + use((a ?? b ?? c ?? "").trim()) + ")",
      )
      .replace(/expression\s*\(|behaviou?r\s*:|-moz-binding\s*:/gi, "x-off:")
      .replace(/position\s*:\s*(?:fixed|sticky)/gi, "position:relative")
      // The frame grows with its content, so its own height means nothing here.
      .replace(
        /(\d*\.?\d+)[dsl]?vh\b/gi,
        (_all, n) => Math.round(Number(n) * 8) + "px",
      )
      // The sheet is always light, whatever the rest of the computer uses.
      .replace(/prefers-color-scheme\s*:\s*dark/gi, "max-width:0")
      .replace(/prefers-color-scheme\s*:\s*light/gi, "min-width:0")
      .replaceAll("<", "")
  );
}
export function mailHtml(value, attached = new Map()) {
  const urls = [],
    out = [],
    stack = [];
  let size = 0,
    count = 0,
    data = 0,
    blocked = false,
    full = false,
    seen = false,
    skip = 0,
    style;
  const write = (s) => {
    size += s.length;
    if (size > limits.out) full = true;
    else out.push(s);
  };
  function load(source) {
    const url = remote(source);
    if (!url) return;
    blocked = true;
    const old = urls.indexOf(url);
    if (old >= 0) return old;
    if (urls.length < limits.urls) return urls.push(url) - 1;
  }
  const own = (source) => {
    const found = /^cid:/i.test(source)
      ? attached.get(cid(source.slice(4)))
      : source;
    if (!found || !picture.test(found)) return;
    data += found.length;
    return data > limits.data * 4 ? undefined : found.replace(/\s+/g, "");
  };
  // An empty address with a number. The frame puts the picture in its place.
  const inCss = (source) => {
    const kept = own(source);
    if (kept) return kept;
    const i = load(source);
    return "data:," + (i === undefined ? "" : "m-" + i + "-");
  };
  function image(a) {
    const tiny = (v) => /^\s*[01](?:px)?\s*$/.test(v ?? "");
    // One dot that tells the sender when it was read.
    if (
      tiny(a.width) ||
      tiny(a.height) ||
      /(?:^|;)\s*(?:max-)?(?:width|height)\s*:\s*[01](?:px)?\s*(?:;|!|$)/i.test(
        a.style ?? "",
      )
    )
      return;
    const src = a.src ?? "";
    const kept = own(src);
    if (kept) return ' src="' + kept + '"';
    if (/^cid:/i.test(src)) return ' data-c="' + esc(cid(src.slice(4))) + '"';
    const i = load(src);
    return i === undefined ? "" : ' data-m="' + i + '"';
  }
  function attributes(tag, a) {
    let s = "",
      css = a.style ? mailCss(a.style, inCss) : "";
    if (a.background) {
      const back = inCss(a.background);
      if (back !== "data:,") css = "background-image:url(" + back + ");" + css;
    }
    for (const [name, v] of Object.entries(a)) {
      if (!plain.has(name) || v.length > 2000) continue;
      if (
        (name === "width" || name === "height") &&
        !/^\s*\d{1,5}(?:\.\d+)?(?:px|%)?\s*$/i.test(v)
      )
        continue;
      s += " " + name + '="' + esc(v) + '"';
    }
    if (css.trim()) s += ' style="' + esc(css) + '"';
    if (tag === "a" || tag === "area") {
      const href = (a.href ?? "").trim();
      if (/^(?:https?:\/\/|mailto:|tel:)/i.test(href) && href.length <= 8192)
        s += ' href="' + esc(href) + '"';
    }
    return s;
  }
  const parser = new Parser({
    onopentag(tag, a) {
      if (full) return;
      if (++count > limits.tags) {
        full = true;
        return;
      }
      let end = "";
      if (skip || omit.has(tag)) {
        skip++;
        stack.push(null);
        return;
      }
      if (tag === "style") style = "";
      else if (tag === "img") {
        const from = image(a);
        if (from || (from !== undefined && a.alt?.trim())) {
          write("<img" + from + attributes(tag, a) + ">");
          seen = true;
        }
      } else if (tags.has(tag)) {
        write("<" + tag + attributes(tag, a) + ">");
        if (!empty.has(tag)) end = "</" + tag + ">";
      }
      stack.push(end);
    },
    ontext(t) {
      if (full || skip) return;
      if (style !== undefined) style += t;
      else {
        if (t.trim()) seen = true;
        write(esc(t));
      }
    },
    onclosetag(tag) {
      if (full || !stack.length) return;
      const end = stack.pop();
      if (end === null) skip--;
      else if (tag === "style" && style !== undefined) {
        write("<style>" + mailCss(style, inCss) + "</style>");
        style = undefined;
      } else if (end) write(end);
    },
  });
  parser.end(value);
  // Too large to show, or nothing to show: the reader uses the plain text.
  if (full || !seen) return { blocked };
  const result = { blocked, html: out.join("") };
  if (urls.length) {
    result.pictures = urls.length;
    Object.defineProperty(result, media, { value: urls, enumerable: true });
  }
  return result;
}
/** Pictures that came with the message, ready to be placed in its text. */
export const attachedPictures = (files) =>
  new Map(
    files
      .filter(
        (a) =>
          cid(a.contentId) &&
          /^image\/(?:png|jpe?g|gif|webp)$/i.test(a.mimeType),
      )
      .map((a) => [
        cid(a.contentId),
        "data:" +
          a.mimeType.toLowerCase() +
          ";base64," +
          Buffer.from(a.content).toString("base64"),
      ]),
  );
/** The name an attached picture has inside the message. */
export function cid(value) {
  let s = String(value ?? "").trim();
  try {
    s = decodeURIComponent(s);
  } catch {}
  s = s.replace(/^<|>$/g, "");
  return /^[\x21-\x7e]{1,250}$/.test(s) ? s : "";
}
