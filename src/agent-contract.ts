// SPDX-License-Identifier: Apache-2.0
export const allowedSteps = [
  "classify",
  "summary",
  "extract",
  "label",
  "star",
  "read",
  "move",
  "remind",
  "reply",
  "report",
] as const;
/** Read one JSON object even when a model adds a sentence or a code block. */
export function jsonIn(answer: string): unknown {
  const start = answer.indexOf("{"),
    end = answer.lastIndexOf("}");
  if (start < 0 || end < start) throw Error("json");
  return JSON.parse(answer.slice(start, end + 1));
}
/** Keep only the known fields. Extra keys never reach the app. */
export function pick(v: unknown, keys: readonly string[]) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(
    keys.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]),
  );
}
const unsafe = /[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/;
const realDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
/** Text for the screen: no control or direction-changing characters. */
const plain = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, "")
        .trim()
        .slice(0, max)
    : "";
const ids = (v: unknown, max: number) =>
  Array.isArray(v)
    ? [...new Set(v.map((x) => String(x).trim()))]
        .filter((x) => /^\d{1,6}$/.test(x))
        .slice(0, max)
    : [];
export const groups = ["urgent", "reply", "pay", "info"] as const;
export type Group = (typeof groups)[number];
export type Item = { id: string; group: Group; summary: string; due: string };
/** One line per message of a batch. Broken entries are left out. */
export function readItems(v: unknown): Item[] | undefined {
  const o = pick(v, ["items"]);
  if (!o || !Array.isArray(o.items)) return;
  const seen = new Set<string>();
  const items = o.items.slice(0, 40).flatMap((raw): Item[] => {
    const x = pick(raw, ["id", "group", "summary", "due"]);
    const [id] = ids([x?.id], 1);
    const summary = plain(x?.summary, 400);
    if (!id || !summary || seen.has(id)) return [];
    seen.add(id);
    const due = plain(x?.due, 10);
    return [
      {
        id,
        group: groups.find((g) => g === x?.group) ?? "info",
        summary,
        due: realDate(due) ? due : "",
      },
    ];
  });
  return items.length ? items : undefined;
}
export const ranges = ["today", "unread", "week", "all"] as const;
export type Range = (typeof ranges)[number];
export type Turn = {
  answer: string;
  read: string[];
  show: string[];
  reply: string;
  note: string;
  digest: Range | "";
};
/** What the assistant may ask for: text, and messages by their number. */
export function readTurn(v: unknown): Turn | undefined {
  const o = pick(v, ["answer", "read", "show", "reply", "note", "digest"]);
  if (!o) return;
  const turn: Turn = {
    answer: plain(o.answer, 4000),
    read: ids(o.read, 5),
    show: ids(o.show, 30),
    reply: ids([o.reply], 1)[0] ?? "",
    note: plain(o.note, 1000),
    digest: ranges.find((r) => r === o.digest) ?? "",
  };
  return turn.answer ||
    turn.read.length ||
    turn.show.length ||
    turn.reply ||
    turn.digest
    ? turn
    : undefined;
}
export type Digest = {
  type: string;
  summary: string;
  request: string;
  due: string;
  draft: string;
};
/** What a model may say about one message. It is text, never an action. */
export function readDigest(v: unknown): Digest | undefined {
  const o = pick(v, ["type", "summary", "request", "due", "draft"]);
  if (!o || typeof o.summary !== "string" || !o.summary.trim()) return;
  const text = (k: string, max: number) =>
    typeof o[k] === "string" && !unsafe.test(o[k])
      ? (o[k] as string).trim().slice(0, max)
      : "";
  const due = text("due", 10);
  return {
    type: ["invoice", "meeting", "client", "news", "general"].includes(
      String(o.type),
    )
      ? String(o.type)
      : "general",
    summary: text("summary", 900),
    request: text("request", 400),
    due: realDate(due) ? due : "",
    draft: text("draft", 6000),
  };
}
type Proposal = {
  trigger: string;
  match: string;
  target: string;
  steps: string[];
};
export function validProposal(v: unknown): v is Proposal {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = v as Record<string, unknown>;
  return (
    Object.keys(p).length === 4 &&
    ["match", "target", "trigger"].every(
      (k) =>
        typeof p[k] === "string" &&
        p[k].length <= 120 &&
        !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(p[k]),
    ) &&
    (p.trigger === "arrival" ||
      p.trigger === "friday" ||
      p.trigger === "delay") &&
    Array.isArray(p.steps) &&
    p.steps.length > 0 &&
    p.steps.length <= allowedSteps.length &&
    p.steps.every((x) => allowedSteps.includes(x)) &&
    new Set(p.steps).size === p.steps.length &&
    (!p.steps.some((x) => x === "label" || x === "move") ||
      !!String(p.target).trim())
  );
}
