// SPDX-License-Identifier: Apache-2.0
import { parseDocument } from "htmlparser2";

type ChildNode = ReturnType<typeof parseDocument>["children"][number];

export const places = ["left", "right", "top"] as const;
export type SignatureStyle = {
  html: string;
  /** The photo or logo, as base64. */
  logo?: string;
  place?: (typeof places)[number];
  width?: number;
  /** The pictures inside the HTML, which names them picture:0, picture:1… */
  pictures?: string[];
  /** Written as plain text, so it is edited as plain text again. */
  simple?: boolean;
  revision: string;
};
export const signatureLimit = 30000;
/** What is read of a copied design. Larger copies are refused, never cut. */
export const markupLimit = 400000;
/** All the pictures of one signature together travel in every message. */
export const logoLimit = 96000;
export const picturesLimit = 160000;
export const maxPictures = 8;
/** What a picture is, by its first bytes. Only these two are sent. */
export const pictureType = (data: string) =>
  data.startsWith("iVBORw0KGgo")
    ? "image/png"
    : data.startsWith("/9j/")
      ? "image/jpeg"
      : undefined;
/** Its own pictures keep their name. Anything else would load from outside. */
const own = (src: string) => (/^picture:\d$/.test(src) ? src : undefined);
/** While editing, pictures on the web stay in the code until they are brought. */
export const webPicture = (src: string) =>
  own(src) ?? (/^https?:\/\//i.test(src) ? src : undefined);

const looks = new Set(
  "color background-color font font-family font-size font-weight font-style line-height letter-spacing text-align text-decoration text-transform vertical-align white-space display width min-width max-width height padding padding-top padding-right padding-bottom padding-left margin margin-top margin-right margin-bottom margin-left border border-top border-right border-bottom border-left border-color border-style border-width border-radius border-collapse border-spacing table-layout".split(
    " ",
  ),
);
const size = /^\d{1,4}(?:px|%)?$/;
const sizes: Record<string, RegExp> = {
  width: size,
  height: size,
  border: size,
  cellpadding: size,
  cellspacing: size,
  colspan: /^\d{1,2}$/,
  rowspan: /^\d{1,2}$/,
  size: /^[+-]?\d$/,
  align: /^(?:left|right|center|justify)$/i,
  valign: /^(?:top|middle|bottom|baseline)$/i,
  bgcolor: /^#?[a-z0-9]{3,20}$/i,
  color: /^#?[a-z0-9]{3,20}$/i,
  face: /^[\w\s,'-]{1,120}$/,
  dir: /^(?:ltr|rtl|auto)$/i,
};
/** Everything about how it looks, and nothing that loads, hides or covers. */
export function signatureCss(source: string) {
  const out: string[] = [];
  for (const rule of source.split(";")) {
    const i = rule.indexOf(":");
    const name = rule.slice(0, i).trim().toLowerCase(),
      value = rule.slice(i + 1).trim();
    if (i < 0 || !looks.has(name) || !value || value.length > 200) continue;
    // Colors are the only functions a signature needs.
    if (
      !/^[\w\s#%.,'"+!()-]+$/.test(value) ||
      /\b(?!(?:rgba?|hsla?)\()[\w-]+\(/i.test(value)
    )
      continue;
    if (name === "display" && !/^(?:inline|block|inline-block)$/i.test(value))
      continue;
    out.push(name + ":" + value);
  }
  return out.join(";");
}

export function signatureMarkup(source: string, picture = own) {
  const tags = new Set(
    "div p br hr strong b em i u s span a small big sub sup font center h1 h2 h3 h4 ul ol li table thead tbody tfoot tr td th".split(
      " ",
    ),
  );
  const block = new Set([
    "div",
    "p",
    "br",
    "tr",
    "hr",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
  ]);
  const omit = new Set([
    "script",
    "style",
    "svg",
    "math",
    "iframe",
    "object",
    "template",
    "form",
    "title",
  ]);
  const escape = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  let text = "";
  function render(node: ChildNode, depth: number): string {
    if (depth > 20) return "";
    if (node.type === "text") {
      text += node.data;
      return escape(node.data);
    }
    if (node.type !== "tag" || omit.has(node.name)) return "";
    if (block.has(node.name) && text && !text.endsWith("\n")) text += "\n";
    const children = node.children
      .map((child) => render(child, depth + 1))
      .join("");
    if (block.has(node.name) && text && !text.endsWith("\n")) text += "\n";
    if (node.name === "img") {
      const src = picture((node.attribs.src ?? "").trim());
      if (!src) return "";
      let attrs = ' src="' + escape(src) + '"';
      attrs += ' alt="' + escape((node.attribs.alt ?? "").slice(0, 120)) + '"';
      for (const name of ["width", "height", "border", "align"])
        if (sizes[name].test((node.attribs[name] ?? "").trim()))
          attrs += " " + name + '="' + escape(node.attribs[name].trim()) + '"';
      const look = signatureCss(node.attribs.style ?? "");
      if (look) attrs += ' style="' + escape(look) + '"';
      return "<img" + attrs + ">";
    }
    if (!tags.has(node.name)) return children;
    if (node.name === "br") return "<br>";
    if (node.name === "hr" && !node.attribs.style) return "<hr>";
    const style = signatureCss(node.attribs.style ?? "");
    let attrs = "";
    for (const [name, value] of Object.entries(node.attribs))
      if (sizes[name]?.test(value.trim()))
        attrs += " " + name + '="' + escape(value.trim()) + '"';
    if (style) attrs += ' style="' + escape(style) + '"';
    if (node.name === "a") {
      try {
        const url = new URL(node.attribs.href);
        if (
          ["https:", "mailto:", "tel:"].includes(url.protocol) &&
          !url.username &&
          !url.password
        )
          attrs += ' href="' + escape(url.href) + '"';
      } catch {
        /* Keep the link text. */
      }
    }
    if (node.name === "hr") return "<hr" + attrs + ">";
    return "<" + node.name + attrs + ">" + children + "</" + node.name + ">";
  }
  const html = parseDocument(source.slice(0, markupLimit))
    .children.map((node) => render(node, 0))
    .join("");
  return { html, text: text.replace(/\n{3,}/g, "\n\n").trim() };
}

/**
 * The same piece of HTML in the preview and in the message that leaves.
 * `address` says where each picture is: inside the page or attached.
 */
export function signatureBlock(
  style: Omit<SignatureStyle, "revision">,
  address: (picture: string) => string,
) {
  const { html, logo, width, place = "top", pictures = [] } = style;
  const words =
    "<div>" +
    signatureMarkup(html, (src) => {
      const data = own(src) && pictures[Number(src.slice(8))];
      return data ? address(data) : undefined;
    }).html +
    "</div>";
  if (!logo) return words;
  const image =
    '<img src="' +
    address(logo) +
    '" alt=""' +
    (width
      ? ' width="' +
        width +
        '" style="display:block;width:' +
        width +
        'px;height:auto">'
      : ' style="max-width:180px;max-height:90px">');
  if (place === "top")
    return (
      '<div style="margin-bottom:' +
      (width ? 10 : 0) +
      'px">' +
      image +
      "</div>" +
      words
    );
  // A table is what every mail app places side by side.
  const cell = (content: string, gap = "") =>
    '<td style="vertical-align:middle' + gap + '">' + content + "</td>";
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
    (place === "left"
      ? cell(image, ";padding-right:16px") + cell(words)
      : cell(words, ";padding-right:16px") + cell(image)) +
    "</tr></table>"
  );
}

const common =
  "table|tbody|thead|tr|td|th|div|p|br|hr|span|a|b|i|u|s|em|strong|font|img|ul|ol|li|h[1-6]|center|small|big|html|body|meta|style|!--";
/** Real HTML, not a name followed by its address between angle brackets. */
export const looksLikeCode = (text: string) =>
  new RegExp("</?(?:" + common + ")(?:\\s[^<>]*|/)?>|<!--", "i").test(text);
/** Puts copied code where the cursor was, keeping the words on both sides. */
export function codeBetween(
  text: string,
  from: number,
  to: number,
  code: string,
) {
  const words = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\n", "<br>");
  return words(text.slice(0, from)) + code + words(text.slice(to));
}

/** Turns a few lines into a tidy signature: the name stands out, links work. */
export function plainSignatureHTML(text: string) {
  const [name, ...rest] = text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .split("\n")
    .map((line, i) =>
      i
        ? line.replace(
            /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|((?:https:\/\/|www\.)[^\s<]+[\w/])/gi,
            (all, mail) =>
              '<a href="' +
              (mail ? "mailto:" : /^https/i.test(all) ? "" : "https://") +
              all +
              '" style="color:#2563eb;text-decoration:none">' +
              all +
              "</a>",
          )
        : line,
    );
  if (!rest.length) return name;
  return (
    '<strong style="font-size:17px;color:#0f172a">' +
    name +
    '</strong><div style="font-size:14px;line-height:1.5;color:#475569">' +
    rest.join("<br>") +
    "</div>"
  );
}
