// SPDX-License-Identifier: Apache-2.0
import { parseDocument } from "htmlparser2";

type ChildNode = ReturnType<typeof parseDocument>["children"][number];

export type SignatureStyle = { html: string; logo?: string; revision: string };
export const signatureLimit = 8000;
export const logoLimit = 96000;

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

export function signatureMarkup(source: string) {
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
  const html = parseDocument(source.slice(0, signatureLimit))
    .children.map((node) => render(node, 0))
    .join("");
  return { html, text: text.replace(/\n{3,}/g, "\n\n").trim() };
}

/** The same piece of HTML in the preview and in the message that leaves. */
export function signatureBlock(html: string, logo = "") {
  return (
    (logo
      ? '<div><img src="' +
        logo +
        '" alt="" style="max-width:180px;max-height:90px"></div>'
      : "") +
    "<div>" +
    signatureMarkup(html).html +
    "</div>"
  );
}

export function plainSignatureHTML(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br>");
}
