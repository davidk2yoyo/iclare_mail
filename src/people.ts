// SPDX-License-Identifier: Apache-2.0
// A list of people for personalised messages: pasted, CSV or Excel. Nothing is
// guessed. What the list does not say stays empty for the person to complete.
import { parseDocument } from "htmlparser2";
import type { Run } from "./core";

export type Person = {
  to: string;
  name: string;
  company: string;
  /** Other columns of the list, by their normalised title. */
  more: Record<string, string>;
};
export const mostPeople = 50;
const address =
  /[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}/i;
export const isAddress = (s: string) =>
  s.length <= 254 && new RegExp("^" + address.source + "$", "i").test(s);
export const plainKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9ñ]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
const titles: [keyof Person | "surname", RegExp][] = [
  [
    "to",
    /^(e_?mail|correo|mail|email_address|direccion_de_correo|correo_electronico)$/,
  ],
  [
    "name",
    /^(nombre|name|nombre_completo|full_name|contacto|contact|cliente|first_name|nombres)$/,
  ],
  ["surname", /^(apellidos?|last_name|surname)$/],
  [
    "company",
    /^(empresa|company|compania|organizacion|organization|negocio|firma)$/,
  ],
];
const clean = (s: unknown) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
/** Turns rows into people. A row without an address is left out. */
export function readRows(rows: string[][]): Person[] {
  rows = rows.map((r) => r.map(clean)).filter((r) => r.some(Boolean));
  if (!rows.length) return [];
  const first = rows[0].map(plainKey);
  const headed =
    !rows[0].some((c) => address.test(c)) &&
    first.some((k) => titles.some(([, re]) => re.test(k)));
  const people: Person[] = [];
  for (const row of headed ? rows.slice(1) : rows) {
    const at = row.findIndex((c) => address.test(c));
    if (at < 0) continue;
    const p: Person = { to: "", name: "", company: "", more: {} };
    if (headed) {
      let surname = "";
      row.forEach((value, i) => {
        const key = first[i];
        if (!value || !key) return;
        const known = titles.find(([, re]) => re.test(key))?.[0];
        if (known === "surname") surname ||= value;
        else if (known === "to") p.to ||= value.match(address)?.[0] ?? "";
        else if (known === "name" || known === "company") p[known] ||= value;
        else p.more[key] = value;
      });
      if (surname) p.name = (p.name + " " + surname).trim();
      p.to ||= row[at].match(address)![0];
    } else {
      p.to = row[at].match(address)![0];
      const beside = row[at]
        .replace(p.to, "")
        .replace(/[<>()"']/g, " ")
        .trim();
      const others = [beside, ...row.filter((_, i) => i !== at)]
        .map((s) => s.replace(/^[-–•*·:\s]+|[-–:·\s]+$/g, ""))
        .filter(Boolean);
      [p.name = "", p.company = ""] = others;
    }
    people.push(p);
  }
  return people;
}
/** One row per line; quotes may hold the separator or a new line. */
export function splitTable(text: string): string[][] {
  const head = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const mark =
    ["\t", ";", "|", ","]
      .map((m) => [m, head.split(m).length] as const)
      .sort((a, b) => b[1] - a[1])
      .find(([, n]) => n > 1)?.[0] ?? ",";
  const rows: string[][] = [[]];
  let cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === mark) {
      rows.at(-1)!.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.at(-1)!.push(cell);
      cell = "";
      rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((c) => c.trim()));
}
/** Pasted in any of the usual ways, also several addresses in one line. */
export function readPeople(text: string): Person[] {
  const every = new RegExp(address.source, "gi");
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const crowded = lines.some((l) => (l.match(every)?.length ?? 0) > 1);
  if (!crowded) return readRows(splitTable(text));
  return lines.flatMap((l) =>
    (l.match(every)?.length ?? 0) > 1
      ? readRows(
          l
            .split(/[,;]/)
            .filter((c) => address.test(c))
            .map((c) => [c]),
        )
      : readRows(splitTable(l)),
  );
}
/** What is left of a request once the list is taken out. */
export const withoutPeople = (text: string) =>
  text
    .split(/\r?\n/)
    .filter((l) => !address.test(l))
    .join("\n")
    .trim();

async function inflate(data: Uint8Array, most: number) {
  const out: Uint8Array[] = [];
  let size = 0;
  const reader = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > most) {
      await reader.cancel();
      throw Error("size");
    }
    out.push(value);
  }
  return new Uint8Array(await new Blob(out as BlobPart[]).arrayBuffer());
}
/** The few files of a spreadsheet that hold its words. */
async function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw Error("format");
  const files = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  const count = Math.min(view.getUint16(end + 10, true), 2000);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw Error("format");
    const method = view.getUint16(at + 10, true),
      size = view.getUint32(at + 20, true),
      name = view.getUint16(at + 28, true),
      extra = view.getUint16(at + 30, true),
      note = view.getUint16(at + 32, true),
      local = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + name),
    );
    files.set(path, async () => {
      const start =
        local +
        30 +
        view.getUint16(local + 26, true) +
        view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method !== 0 && method !== 8) throw Error("format");
      return new TextDecoder().decode(
        method ? await inflate(data, 30_000_000) : data,
      );
    });
    at += 46 + name + extra + note;
  }
  return files;
}
type Xml = ReturnType<typeof parseDocument>["children"][number];
const inside = (n: Xml | { children: Xml[] }): Xml[] =>
  "children" in n ? (n.children as Xml[]) : [];
function all(node: { children: Xml[] } | Xml, name: string): Xml[] {
  return inside(node).flatMap((n) =>
    n.type === "tag" && n.name.split(":").at(-1) === name ? [n] : all(n, name),
  );
}
const words = (n: Xml): string =>
  n.type === "text" ? n.data : inside(n).map(words).join("");
async function readSheet(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzip(bytes);
  const xml = async (path: string) =>
    parseDocument((await files.get(path)?.()) ?? "", { xmlMode: true });
  const sheet = [...files.keys()]
    .filter((p) => /^xl\/worksheets\/[^/]+\.xml$/.test(p))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))[0];
  if (!sheet) throw Error("format");
  const shared = all(await xml("xl/sharedStrings.xml"), "si").map((si) =>
    all(si, "t").map(words).join(""),
  );
  return all(await xml(sheet), "row")
    .slice(0, 2000)
    .map((row) => {
      const cells: string[] = [];
      for (const c of all(row, "c")) {
        if (c.type !== "tag") continue;
        const letters = /^[A-Z]{1,3}/.exec(c.attribs.r ?? "")?.[0];
        const column = letters
          ? [...letters].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1
          : cells.length;
        if (column > 60) continue;
        const value = all(c, "v").map(words).join("");
        cells[column] =
          c.attribs.t === "s"
            ? (shared[Number(value)] ?? "")
            : c.attribs.t === "inlineStr"
              ? all(c, "t").map(words).join("")
              : value;
      }
      return Array.from(cells, (x) => x ?? "");
    });
}
export async function readFile(file: Blob): Promise<Person[]> {
  if (file.size > 5_000_000) throw Error("size");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    return readRows(await readSheet(bytes));
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel still writes this one on many computers.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  if (text.includes("\0")) throw Error("format");
  return readRows(splitTable(text.replace(/^\ufeff/, "")));
}

const token = /\{\{\s*([^{}]{1,60}?)\s*\}\}/g;
const names: Record<string, "name" | "company" | "first"> = {
  nombre: "name",
  name: "name",
  empresa: "company",
  company: "company",
  primer_nombre: "first",
  first_name: "first",
};
/** Every field the message names, in order. */
export const fieldsIn = (text: string) => [
  ...new Set(
    [...text.matchAll(token)].map((m) => {
      const key = plainKey(m[1]);
      return names[key] ?? key;
    }),
  ),
];
export const valueOf = (p: Person, field: string) =>
  field === "first"
    ? p.name.split(" ")[0]
    : field === "name" || field === "company"
      ? p[field]
      : (p.more[field] ?? "");
/** What the person wrote for those without it. A name also serves as first. */
const other = (instead: Record<string, string>, field: string) =>
  instead[field]?.trim() ||
  (field === "first" ? instead.name?.trim() : "") ||
  "";
/** What this message needs and the list does not say. */
export const gaps = (
  p: Person,
  fields: string[],
  instead: Record<string, string>,
) => fields.filter((f) => !valueOf(p, f) && !other(instead, f));
export function fill(
  text: string,
  p: Person,
  instead: Record<string, string> = {},
) {
  return text.replace(token, (whole, raw) => {
    const key = plainKey(raw),
      field = names[key] ?? key;
    return valueOf(p, field) || other(instead, field) || whole;
  });
}
export const fillLines = (
  lines: Run[][],
  p: Person,
  instead: Record<string, string>,
) =>
  lines.map((line) =>
    line.map((run) =>
      run.text ? { ...run, text: fill(run.text, p, instead) } : run,
    ),
  );
