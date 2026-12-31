import type { Run } from "./core";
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
function validate(value: unknown): Run {
  if (
    !value ||
    typeof value !== "object" ||
    !("text" in value) ||
    typeof value.text !== "string" ||
    !value.text ||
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
    } else invalid();
  }
  return run;
}
// The transport only accepts markup generated from these validated runs.
export function formatMail(text: string, input: unknown, signature: string) {
  const source = input === undefined ? plainLines(text) : input;
  if (!Array.isArray(source) || !source.length || source.length > 3000)
    invalid();
  let count = 0;
  const lines: Run[][] = source.map((line) => {
    if (!Array.isArray(line) || (count += line.length) > 4000) invalid();
    return line.map(validate);
  });
  const plain = () =>
    lines.map((line) => line.map((r) => r.text).join("")).join("\n");
  if (plain() !== text.replaceAll("\r\n", "\n")) invalid();
  if (signature) {
    const sig = plainLines(signature);
    if (sig[0][0]) sig[0][0].bold = true;
    lines.push([], ...sig);
  }
  const html = lines
    .map(
      (line) =>
        "<div>" +
        (line
          .map((run) => {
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
            return css
              ? '<span style="' + css + '">' + chunk + "</span>"
              : chunk;
          })
          .join("") || "<br>") +
        "</div>",
    )
    .join("");
  return {
    lines,
    text: plain(),
    html:
      '<div dir="auto" style="font:16px/1.55 Arial,sans-serif;white-space:pre-wrap">' +
      html +
      "</div>",
  };
}
