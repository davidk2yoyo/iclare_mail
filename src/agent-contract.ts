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
    due:
      /^\d{4}-\d{2}-\d{2}$/.test(due) &&
      Number.isFinite(Date.parse(due)) &&
      new Date(due).toISOString().slice(0, 10) === due
        ? due
        : "",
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
