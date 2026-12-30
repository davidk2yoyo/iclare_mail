// Project untrusted HTML onto a bounded, inert tree. Never forward source markup or CSS.
import { Parser } from "htmlparser2";
const tags = new Set(
  "div section article p span strong b em i u s small h1 h2 h3 h4 h5 h6 br hr a ul ol li blockquote pre code table thead tbody tfoot tr td th center".split(
    " ",
  ),
);
const omit = new Set(
  "head script style iframe embed object svg math noscript template form audio video canvas button select textarea".split(
    " ",
  ),
);
const color =
  /^(?:#[\da-f]{3}|#[\da-f]{6}|white|black|navy|blue|green|red|gray|grey|transparent|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
function appearance(attrs, tag) {
  const s = {};
  const rules = (
    "width:" +
    (attrs.width || "") +
    ";vertical-align:" +
    (attrs.valign || "") +
    ";background-color:" +
    (attrs.bgcolor || "") +
    ";text-align:" +
    (attrs.align || "") +
    ";" +
    (attrs.style || "")
  )
    .toLowerCase()
    .split(";");
  for (const rule of rules) {
    const i = rule.indexOf(":");
    if (i < 0) continue;
    const k = rule.slice(0, i).trim(),
      v = rule
        .slice(i + 1)
        .trim()
        .replace(/\s*!important$/, "")
        .trim();
    if (k === "vertical-align" && /^(top|middle|bottom)$/.test(v))
      s.verticalAlign = v;
    if (k === "line-height" && /^\d{2}px$/.test(v))
      s.lineHeight = Math.max(16, Math.min(60, parseInt(v))) + "px";
    if (
      ["table", "img", "td", "th", "div"].includes(tag) &&
      ["width", "max-width"].includes(k)
    ) {
      const percent = /^([1-9]\d?|100)%$/.test(v);
      if (percent || /^\d{1,4}(px)?$/.test(v)) {
        const size = percent ? v : Math.min(900, parseInt(v)) + "px";
        if (k === "max-width" || (tag === "table" && !percent))
          s.maxWidth = "min(100%, " + size + ")";
        else s.width = size;
      }
    }
    if (/^padding-(left|right|top|bottom)$/.test(k) && /^\d{1,3}px$/.test(v))
      s[
        {
          "padding-left": "paddingLeft",
          "padding-right": "paddingRight",
          "padding-top": "paddingTop",
          "padding-bottom": "paddingBottom",
        }[k]
      ] = Math.min(32, parseInt(v)) + "px";
    if (k === "color" && color.test(v)) s.color = v;
    if ((k === "background" || k === "background-color") && color.test(v))
      s.backgroundColor = v;
    if (k === "font-weight" && /^(bold|normal|[4-9]00)$/.test(v))
      s.fontWeight = v;
    if (k === "font-style" && v === "italic") s.fontStyle = v;
    if (k === "text-align" && /^(left|right|center|justify)$/.test(v))
      s.textAlign = v;
    if (k === "text-decoration" && /^(underline|line-through)$/.test(v))
      s.textDecoration = v;
    if (k === "font-size" && /^\d{1,3}px$/.test(v))
      s.fontSize = Math.min(38, Math.max(12, parseInt(v)));
    if (k === "border-radius" && /^\d{1,4}px$/.test(v))
      s.borderRadius = Math.min(40, parseInt(v));
    if (k === "padding" && /^\d{1,3}px(?: \d{1,3}px){0,3}$/.test(v))
      s.padding = v
        .split(" ")
        .map((n) => Math.min(24, parseInt(n)) + "px")
        .join(" ");
    if (k === "display" && /^(inline-block|block)$/.test(v)) s.display = v;
  }
  return s;
}
export function concealed(tag, attrs) {
  return (
    omit.has(tag) ||
    attrs.hidden !== undefined ||
    /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.style || "")
  );
}
export function mailLayout(value) {
  const urls = [];
  const tree = [],
    stack = [{ children: tree }];
  let count = 0,
    blocked = false,
    overflow = false;
  function add(item) {
    if (++count > 6000) {
      overflow = true;
      return;
    }
    stack.at(-1)?.children.push(item);
  }
  const parser = new Parser({
    onopentag(tag, a) {
      if (overflow) return;
      if (stack.length > 48) {
        overflow = true;
        return;
      }
      if (!stack.at(-1) || concealed(tag, a)) {
        stack.push(null);
        return;
      }
      if (tag === "img") {
        if (a.src || a.srcset) blocked = true;
        if (
          a.src?.startsWith("https://") &&
          a.src.length <= 2048 &&
          a.width !== "1" &&
          a.height !== "1" &&
          urls.length < 10
        ) {
          add({
            tag: "remote",
            index: urls.length,
            children: [],
            style: appearance(a, tag),
            alt: a.alt?.trim().slice(0, 140),
          });
          urls.push(a.src);
        } else if (a.alt?.trim() && a.width !== "1" && a.height !== "1")
          add(a.alt.trim().slice(0, 140));
        stack.push(null);
        return;
      }
      if (!tags.has(tag)) {
        stack.push(stack.at(-1));
        return;
      }
      const item = { tag, style: appearance(a, tag), children: [] };
      if (tag === "a" && a.href?.length <= 2048) {
        try {
          const u = new URL(a.href);
          if (u.protocol === "https:" && !u.username && !u.password)
            item.link = u.href;
        } catch {}
      }
      add(item);
      stack.push(item);
    },
    ontext(t) {
      if (!overflow && stack.at(-1) && t) add(t);
    },
    onclosetag() {
      if (!overflow && stack.length > 1) stack.pop();
    },
  });
  parser.end(value);
  const out = { blocked, tree: overflow ? undefined : tree };
  if (urls.length && !overflow)
    Object.defineProperty(out, Symbol.for("iclare.media"), {
      value: urls,
      enumerable: true,
    });
  return out;
}
