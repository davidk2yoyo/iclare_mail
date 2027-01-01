// SPDX-License-Identifier: Apache-2.0
import {
  deeds,
  groups,
  ranges,
  jsonIn,
  pick,
  readDigest,
  readItems,
  readTurn,
} from "../src/agent-contract.ts";
import { deedsOf, looks, readBlock, readProposal } from "../src/flow.ts";
import { cleanAnswer } from "../src/assistant.ts";
const text = { type: "string" };
const object = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const steps = {
  type: "array",
  items: object({
    do: { type: "string", enum: [...deedsOf] },
    to: text,
    days: { type: "integer" },
    note: text,
  }),
};
/** Shapes requested from providers that support structured output. */
export const schemas: Record<string, object> = {
  plan: object({ command: text }),
  rule: object({
    from: text,
    subject: text,
    action: {
      type: "string",
      enum: ["follow", "label", "star", "read", "move"],
    },
    target: text,
  }),
  workflow: object({
    name: text,
    when: { type: "string", enum: ["arrival", "delay", "schedule"] },
    days: { type: "integer" },
    weekdays: { type: "array", items: { type: "integer" } },
    time: text,
    look: { type: "string", enum: [...looks] },
    words: { type: "array", items: text },
    except: { type: "array", items: text },
    question: text,
    steps,
    otherwise: steps,
    missing: text,
  }),
  block: object({
    name: text,
    ways: { type: "array", items: object({ name: text, hint: text, steps }) },
  }),
  letter: object({ subject: text, text }),
  agent: object({
    type: {
      type: "string",
      enum: ["invoice", "meeting", "client", "news", "general"],
    },
    summary: text,
    request: text,
    due: text,
    draft: text,
    folder: text,
    yes: { type: "array", items: text },
  }),
  digest: object({
    items: {
      type: "array",
      items: object({
        id: text,
        group: { type: "string", enum: [...groups] },
        summary: text,
        due: text,
      }),
    },
  }),
  chat: object({
    answer: text,
    read: { type: "array", items: text },
    show: { type: "array", items: text },
    reply: text,
    note: text,
    digest: { type: "string", enum: [...ranges, ""] },
    search: object({
      text,
      from: text,
      subject: text,
      since: text,
      before: text,
      folder: text,
      unread: { type: "boolean" },
    }),
    write: object({ to: text, cc: text, subject: text, text }),
    // The data goes as JSON text: every tool has its own shape.
    tool: object({ name: text, input: text }),
    actions: {
      type: "array",
      items: object({
        do: { type: "string", enum: [...deeds] },
        mails: { type: "array", items: text },
        folder: text,
        from: text,
        subject: text,
        contains: text,
      }),
    },
  }),
};
const fields: Record<string, string[]> = {
  plan: ["command"],
  rule: ["from", "subject", "action", "target"],
};
const unsafe = /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/;
/** Returns the accepted object as JSON, or nothing. Unknown keys are dropped. */
export function structured(task: string) {
  return (answer: string): string | undefined => {
    try {
      const raw = jsonIn(answer);
      if (task === "agent") {
        const digest = readDigest(raw);
        return digest && JSON.stringify(digest);
      }
      if (task === "digest") {
        const items = readItems(raw);
        return items && JSON.stringify({ items });
      }
      if (task === "chat") {
        const turn = readTurn(raw);
        return turn && JSON.stringify(turn);
      }
      if (raw && typeof raw === "object" && !Object.keys(raw).length)
        return "{}";
      if (task === "workflow") {
        const plan = readProposal(raw);
        return plan && JSON.stringify(plan);
      }
      if (task === "block") {
        const block = readBlock(raw);
        return block && JSON.stringify(block);
      }
      if (task === "letter") {
        const { subject, text } = raw as Record<string, unknown>;
        if (typeof subject !== "string" || typeof text !== "string") return;
        const title = subject.replace(/\s+/g, " ").trim(),
          body = text.replace(/\r\n?/g, "\n").trim();
        return title &&
          body &&
          title.length <= 300 &&
          body.length <= 12000 &&
          !/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/.test(
            title + body,
          )
          ? JSON.stringify({ subject: title, text: body })
          : undefined;
      }
      const v = pick(raw, fields[task]);
      if (!v || Object.keys(v).length !== fields[task].length) return;
      const ok =
        fields[task].every((k) => {
          const s = v[k];
          return (
            typeof s === "string" &&
            s.length <= (task === "plan" ? 600 : 120) &&
            !unsafe.test(s)
          );
        }) &&
        (task === "plan"
          ? !!String(v.command).trim()
          : ["follow", "label", "star", "read", "move"].includes(
              String(v.action),
            ) && !!String(v.from || v.subject).trim());
      return ok ? JSON.stringify(v) : undefined;
    } catch {
      return;
    }
  };
}
// Only a poor answer is worth asking again. Keys, balance and limits are not.
const poor = ["space", "unusable", "empty"];
/** One request, plus at most one more when the answer cannot be used. */
export async function runTask({
  task,
  input,
  schema,
  budget,
  generate,
}: {
  task: string;
  input: string;
  schema?: (answer: string) => string | undefined;
  budget: () => Promise<void>;
  generate: (input: string, attempt: number) => Promise<string>;
}): Promise<string> {
  let first: unknown = Error("invalid");
  try {
    const raw = cleanAnswer(await generate(input, 0));
    if (!schema) return raw;
    const value = schema(raw);
    if (value !== undefined) return value;
  } catch (e) {
    if (!(e instanceof Error) || !poor.includes(e.message)) throw e;
    first = e;
  }
  try {
    await budget();
  } catch (e) {
    throw poor.includes((first as Error).message) ? first : e;
  }
  const again = cleanAnswer(
    await generate(
      schema
        ? "Return valid JSON only for this " +
            task +
            ". Follow the required schema exactly.\n" +
            input
        : input,
      1,
    ),
  );
  if (!schema) return again;
  const value = schema(again);
  if (value === undefined) throw Error("invalid");
  return value;
}
