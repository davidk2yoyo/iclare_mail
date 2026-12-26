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
