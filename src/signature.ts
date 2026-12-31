// SPDX-License-Identifier: Apache-2.0
import { parseDocument } from "htmlparser2";

type ChildNode = ReturnType<typeof parseDocument>["children"][number];

export type SignatureStyle = { html: string; logo?: string; revision: string };
export const signatureLimit = 8000;
export const logoLimit = 96000;

export function signatureMarkup(source: string) {
  const tags = new Set([
    "div",
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "span",
    "a",
    "small",
    "table",
    "tbody",
    "tr",
    "td",
  ]);
  const block = new Set(["div", "p", "br", "tr"]);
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
    const color =
      /(?:^|;)\s*color:\s*(#[a-f0-9]{3}(?:[a-f0-9]{3})?)\s*(?:;|$)/i.exec(
        node.attribs.style ?? "",
      )?.[1];
    let attrs = color ? ' style="color:' + color + '"' : "";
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
    return "<" + node.name + attrs + ">" + children + "</" + node.name + ">";
  }
  const html = parseDocument(source.slice(0, signatureLimit))
    .children.map((node) => render(node, 0))
    .join("");
  return { html, text: text.replace(/\n{3,}/g, "\n\n").trim() };
}

export function plainSignatureHTML(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br>");
}
