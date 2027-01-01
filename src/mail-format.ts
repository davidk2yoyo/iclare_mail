import type { Run } from "./core";
import { pictureType } from "./signature.ts";
/** Pictures inside one message. Together they travel with every copy of it. */
export const imageLimits = { count: 12, each: 1400000, all: 6000000 };
export const imageWidths = { small: 180, medium: 360, large: 600 };
export const choices = {
  font: [
    "Arial",
    "Calibri",
    "Georgia",
    "Times New Roman",
    "Verdana",
    "Courier New",
    // These travel with the app. Whoever does not have them sees Arial.
    "Roboto",
    "Open Sans",
    "Lato",
    "Montserrat",
  ],
  size: ["12", "14", "16", "18", "22", "28", "36"],
  color: ["#17233b", "#185adb", "#087859", "#9436b8", "#c0392b", "#a15a00"],
};
const own = new Set(["Roboto", "Open Sans", "Lato", "Montserrat"]);
export type Format = keyof typeof choices;
export const formats = Object.keys(choices) as Format[];
export function plainLines(text: string): Run[][] {
  return text.split(/\r?\n/).map((text) => (text ? [{ text }] : []));
}
/** Only links a reader can open safely. An address without a scheme gets one. */
export function mailLink(value: string) {
  const source = value.trim();
  if (!source || source.length > 2000 || /[\s\0]/.test(source)) return;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(source)
    ? source
    : /^[^@/]+@[^@/]+\.[^@/]+$/.test(source)
      ? "mailto:" + source
      : "https://" + source;
  try {
    const url = new URL(full);
    if (
      !["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.protocol.startsWith("http") && !/\.|^localhost$/.test(url.hostname))
    )
      return;
    return url.href;
  } catch {
    return;
  }
}
/** Lines that follow each other in the same list or quote go together. */
export function groupLines(lines: Run[][]) {
  const groups: { list?: Run["list"]; quote?: boolean; lines: Run[][] }[] = [];
  for (const line of lines) {
    const list = line[0]?.list,
      quote = line[0]?.quote;
    const last = groups.at(-1);
    if (last && last.list === list && last.quote === quote)
      last.lines.push(line);
    else groups.push({ list, quote, lines: [line] });
  }
  return groups;
}
export const quoteStyle =
  "margin:0;padding-left:12px;border-left:3px solid #c5d0e0";
export const listStyle = "margin:0;padding-left:28px";
export function runStyle(run: Run) {
  return {
    fontFamily: run.font,
    fontSize: run.size ? run.size + "px" : undefined,
    color: run.color,
    fontWeight: run.bold ? 700 : undefined,
    fontStyle: run.italic ? "italic" : undefined,
    textDecoration: run.underline ? "underline" : undefined,
  };
}
function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function invalid(): never {
  throw Error("invalid");
}
function validate(value: unknown, index: number): Run {
  const first = index === 0;
  if (
    !value ||
    typeof value !== "object" ||
    !("text" in value) ||
    typeof value.text !== "string" ||
    // An item of a list can still be empty.
    (!value.text &&
      !("image" in value) &&
      !(first && ("list" in value || "align" in value || "quote" in value))) ||
    /[\r\n\0]/.test(value.text)
  )
    invalid();
  const run: Run = { text: value.text };
  for (const [name, v] of Object.entries(value)) {
    if (name === "text") continue;
    if (name === "bold" || name === "italic" || name === "underline") {
      if (v !== true) invalid();
      run[name] = true;
    } else if (name === "font" || name === "size" || name === "color") {
      if (typeof v !== "string" || !choices[name].includes(v)) invalid();
      run[name] = v;
    } else if (name === "image") {
      if (
        value.text ||
        typeof v !== "string" ||
        v.length > imageLimits.each ||
        !pictureType(v) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(v)
      )
        invalid();
      run.image = v;
    } else if (name === "width") {
      if (
        !("image" in value) ||
        typeof v !== "number" ||
        !Number.isInteger(v) ||
        v < 8 ||
        v > imageWidths.large
      )
        invalid();
      run.width = v;
    } else if (name === "link") {
      if (typeof v !== "string" || mailLink(v) !== v) invalid();
      run.link = v;
    } else if (name === "list" && first) {
      if (v !== "bullet" && v !== "number") invalid();
      run.list = v;
    } else if (name === "align" && first) {
      if (v !== "center" && v !== "right") invalid();
      run.align = v;
    } else if (name === "quote" && first) {
      if (v !== true) invalid();
      run.quote = true;
    } else invalid();
  }
  return run;
}
// The transport only accepts markup generated from these validated runs.
export function formatMail(
  text: string,
  input: unknown,
  signature: string,
  /** Gives the address of a picture that travels inside the message. */
  place?: (picture: string) => string,
) {
  const source = input === undefined ? plainLines(text) : input;
  if (!Array.isArray(source) || !source.length || source.length > 3000)
    invalid();
  let count = 0;
  const lines: Run[][] = source.map((line) => {
    if (!Array.isArray(line) || (count += line.length) > 4000) invalid();
    return line.map(validate);
  });
  const pictures = lines.flat().flatMap((r) => r.image ?? []);
  if (
    pictures.length > imageLimits.count ||
    pictures.reduce((n, p) => n + p.length, 0) > imageLimits.all
  )
    invalid();
  const plain = () =>
    lines.map((line) => line.map((r) => r.text).join("")).join("\n");
  if (plain() !== text.replaceAll("\r\n", "\n")) invalid();
  if (signature) {
    const sig = plainLines(signature);
    if (sig[0][0]) sig[0][0].bold = true;
    lines.push([], ...sig);
  }
  // Mail without design still shows the lists, quotes and links.
  let number = 0;
  const readable = lines
    .map((line) => {
      const { list, quote } = line[0] ?? {};
      number = list === "number" ? number + 1 : 0;
      return (
        (quote ? "> " : "") +
        (list === "bullet" ? "• " : list === "number" ? number + ". " : "") +
        line
          .map((r, i) => {
            if (r.image) return "[image]";
            if (!r.link || line[i + 1]?.link === r.link) return r.text;
            // The address is written unless the words already say all of it.
            let label = r.text;
            for (let j = i - 1; line[j]?.link === r.link; j--)
              label = line[j].text + label;
            const target = r.link.replace(/^(?:mailto|tel):/, "");
            const bare = (s: string) =>
              s
                .trim()
                .replace(/^https?:\/\//i, "")
                .replace(/\/$/, "");
            return bare(label) === bare(target)
              ? r.text
              : r.text + " (" + target + ")";
          })
          .join("")
      );
    })
    .join("\n");
  const inner = (line: Run[]) =>
    line
      .map((run) => {
        if (run.image) {
          const src = place?.(run.image);
          if (!src) return "";
          const img =
            '<img src="' +
            escape(src) +
            '" alt=""' +
            (run.width ? ' width="' + run.width + '"' : "") +
            ' style="max-width:100%;height:auto">';
          return run.link
            ? '<a href="' + escape(run.link) + '">' + img + "</a>"
            : img;
        }
        let chunk = escape(run.text);
        if (run.bold) chunk = "<strong>" + chunk + "</strong>";
        if (run.italic) chunk = "<em>" + chunk + "</em>";
        if (run.underline) chunk = "<u>" + chunk + "</u>";
        const css = [
          run.font &&
            "font-family:" +
              run.font +
              (own.has(run.font) ? ",Arial,sans-serif" : ""),
          run.size && "font-size:" + run.size + "px",
          run.color && "color:" + run.color,
        ]
          .filter(Boolean)
          .join(";");
        if (css) chunk = '<span style="' + css + '">' + chunk + "</span>";
        return run.link
          ? '<a href="' + escape(run.link) + '">' + chunk + "</a>"
          : chunk;
      })
      .join("") || "<br>";
  const html = groupLines(lines)
    .map((group) => {
      const tag = group.list ? "li" : "div";
      const content = group.lines
        .map((line) => {
          const align = line[0]?.align;
          return (
            "<" +
            tag +
            (align ? ' style="text-align:' + align + '"' : "") +
            ">" +
            inner(line) +
            "</" +
            tag +
            ">"
          );
        })
        .join("");
      const list = group.list && (group.list === "number" ? "ol" : "ul");
      const body = list
        ? "<" +
          list +
          ' style="' +
          listStyle +
          '">' +
          content +
          "</" +
          list +
          ">"
        : content;
      return group.quote
        ? '<blockquote style="' + quoteStyle + '">' + body + "</blockquote>"
        : body;
    })
    .join("");
  return {
    lines,
    text: readable,
    html:
      '<div dir="auto" style="font:16px/1.55 Arial,sans-serif;white-space:pre-wrap">' +
      html +
      "</div>",
  };
}
