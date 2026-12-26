import { validProposal } from "../src/agent-contract.ts";
// SPDX-License-Identifier: Apache-2.0
export function cleanAnswer(s: string) {
  return s
    .replace(/<(think|thinking|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi, "")
    .trim()
    .replace(/^```(?:json|text|markdown)?\s*([\s\S]*?)\s*```$/i, "$1")
    .trim();
}
export function structured(task: string) {
  return (answer: string) => {
    try {
      const o: unknown = JSON.parse(answer);
      if (!o || typeof o !== "object" || Array.isArray(o)) return false;
      const v = o as Record<string, unknown>;
      if (task === "workflow")
        return !Object.keys(v).length || validProposal(v);
      const keys =
        task === "plan" ? ["command"] : ["from", "subject", "action", "target"];
      return (
        !Object.keys(v).length ||
        (Object.keys(v).length === keys.length &&
          keys.every(
            (k) =>
              typeof v[k] === "string" &&
              v[k].length <= (task === "plan" ? 600 : 120) &&
              !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(v[k]),
          ) &&
          (task === "plan"
            ? !!String(v.command).trim()
            : ["follow", "label", "star", "read", "move"].includes(
                String(v.action),
              ) && !!String(v.from || v.subject).trim()))
      );
    } catch {
      return false;
    }
  };
}
export async function runTask({
  task,
  input,
  schema,
  budget,
  generate,
}: {
  task: string;
  input: string;
  schema?: (answer: string) => boolean;
  budget: () => Promise<void>;
  generate: (input: string) => Promise<string>;
}) {
  const raw = cleanAnswer(await generate(input));
  if (!schema || schema(raw)) return raw;
  await budget();
  const repaired = cleanAnswer(
    await generate(
      "Return valid JSON only for this " +
        task +
        ". Follow the required schema exactly.\n" +
        input,
    ),
  );
  if (!schema(repaired)) throw Error("invalid");
  return repaired;
}
