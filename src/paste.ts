// SPDX-License-Identifier: Apache-2.0
import { parseDocument } from "htmlparser2";
import type { Run } from "./core";
import { mailLink } from "./mail-format.ts";

type ChildNode = ReturnType<typeof parseDocument>["children"][number];
type Look = Omit<Run, "text">;
const blocks = new Set(
  "p div h1 h2 h3 h4 h5 h6 ul ol li blockquote table tr pre section article header footer hr".split(
    " ",
  ),
);
const skip = new Set(
  "script style head title template noscript svg math iframe object".split(" "),
);
const headings: Record<string, string> = { h1: "22", h2: "18", h3: "16" };

/** Larger than this, the plain copy is used whole instead of a piece. */
export const pasteLimit = 400000;
/**
 * Turns copied HTML into the runs of the editor. Keeps lists, links, bold,
 * italics, underline, headings, quotes and alignment. Fonts, colors, pictures
 * and everything that could load or run stay out.
 */
export function pastedLines(html: string): Run[][] {
  const lines: Run[][] = [];
  let line: Run[] = [],
    block: Look = {},
    open = false,
    gap = false;
  function end(force = false) {
    const last = line.at(-1);
    if (last) last.text = last.text.trimEnd();
    line = line.filter((r) => r.text);
    if (line.length || force) {
      if (gap && lines.at(-1)?.length && line.length && !block.list)
        lines.push([]);
      gap = false;
      if (line.length) Object.assign(line[0], block);
      lines.push(line);
    }
    line = [];
    open = false;
  }
  function walk(node: ChildNode, look: Look, around: Look, pre: boolean) {
    if (node.type === "text") {
      let text = node.data.replaceAll("\u00a0", " ").replaceAll("\0", "");
      if (pre) {
        text.split(/\r?\n/).forEach((part, i) => {
          if (i) end(true);
          if (part) line.push({ ...look, text: part });
        });
        return;
      }
      text = text.replace(/\s+/g, " ");
      if (!line.length || line.at(-1)!.text.endsWith(" "))
        text = text.trimStart();
      if (!text) return;
      if (!open) {
        block = around;
        open = true;
      }
      line.push({ ...look, text });
      return;
    }
    if (node.type !== "tag" || skip.has(node.name)) return;
    const { name, attribs } = node;
    if (name === "br") {
      end(true);
      return;
    }
    const css = (attribs.style ?? "").toLowerCase();
    const next = { ...look },
      box = { ...around };
    const weight = /(?:^|;)\s*font-weight:\s*(\w+)/.exec(css)?.[1];
    if (weight) {
      if (weight === "bold" || Number(weight) >= 600) next.bold = true;
      else delete next.bold;
    } else if (/^(?:b|strong|th|h[1-6])$/.test(name)) next.bold = true;
    if (/^(?:i|em)$/.test(name) || /font-style:\s*italic/.test(css))
      next.italic = true;
    if (name === "u" || /text-decoration(?:-line)?:[^;]*underline/.test(css))
      next.underline = true;
    if (headings[name]) next.size = headings[name];
    if (name === "a") {
      const link = mailLink(attribs.href ?? "");
      if (link) {
        next.link = link;
        delete next.underline;
      }
    }
    if (name === "li")
      box.list =
        node.parent && "name" in node.parent && node.parent.name === "ol"
          ? "number"
          : "bullet";
    if (name === "blockquote") box.quote = true;
    const align =
      /(?:^|;)\s*text-align:\s*(center|right)/.exec(css)?.[1] ??
      attribs.align?.toLowerCase();
    if (align === "center" || align === "right") box.align = align;
    const isBlock = blocks.has(name);
    if (isBlock) end();
    if ((name === "td" || name === "th") && line.length)
      line.push({ ...look, text: " " });
    for (const child of node.children)
      walk(child, next, box, pre || name === "pre");
    if (isBlock) {
      end();
      if (
        /^(?:p|h[1-6])$/.test(name) &&
        !box.list &&
        !/margin(?:-bottom)?:\s*0(?:[a-z%]*)?\s*(?:;|$)/.test(css)
      )
        gap = true;
    }
  }
  for (const node of parseDocument(html).children) walk(node, {}, {}, false);
  end();
  while (lines.length && !lines.at(-1)!.length) lines.pop();
  return lines;
}
