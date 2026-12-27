// SPDX-License-Identifier: Apache-2.0
// Conversation about the inbox. No network here: the screen decides what is sent.
import type { Item, Range } from "./agent-contract.ts";
export type Mail = {
  id: string;
  from: string;
  sender?: string;
  subject: string;
  date?: number | null;
  unread?: boolean;
  epoch: string;
  a: { id: string; address: string; kind: string };
};
export type Said = {
  who: "user" | "ai";
  text?: string;
  /** Message keys, in the order shown. */
  mails?: string[];
  draft?: { key: string; text: string; cut?: boolean };
  digest?: { range: Range; keys: string[]; more: number };
};
export type Talk = {
  said: Said[];
  /** Numbers stay the same during a conversation even if new mail arrives. */
  numbers: Map<string, number>;
  read: Map<string, Omit<Item, "id">>;
  allowed?: string;
};
export const newTalk = (): Talk => ({
  said: [],
  numbers: new Map(),
  read: new Map(),
});
export const mailKey = (m: Mail) => JSON.stringify([m.a.id, m.epoch, m.id]);
export function numberOf(talk: Talk, key: string) {
  let n = talk.numbers.get(key);
  if (!n) talk.numbers.set(key, (n = talk.numbers.size + 1));
  return n;
}
/** Only numbers that were in the list lead to a message. */
export function byNumbers<M extends Mail>(
  talk: Talk,
  rows: M[],
  wanted: string[],
) {
  const found = new Map(
    rows.map((m) => [String(talk.numbers.get(mailKey(m))), m]),
  );
  return wanted.flatMap((n) => found.get(n) ?? []);
}
const day = (n?: number | null) => {
  if (!n) return "";
  const d = new Date(n);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
const line = (s: string, max: number) =>
  s.replace(/\s+/g, " ").trim().slice(0, max);
/** Newest first, as many as fit. */
export function mailList(talk: Talk, rows: Mail[], max: number, es: boolean) {
  const lines: string[] = [];
  let size = 0;
  for (const m of rows) {
    const known = talk.read.get(mailKey(m));
    const text = [
      numberOf(talk, mailKey(m)),
      day(m.date),
      line(m.a.address, 60),
      line(m.from || m.sender || "", 60),
      line(m.subject, 120),
      m.unread ? (es ? "sin leer" : "unread") : "",
      known ? known.group + ": " + line(known.summary, 200) : "",
      known?.due ? (es ? "límite " : "due ") + known.due : "",
    ]
      .filter(Boolean)
      .join(" | ");
    if (size + text.length + 1 > max) break;
    size += text.length + 1;
    lines.push(text);
  }
  return { text: lines.join("\n"), count: lines.length };
}
/** The latest turns that fit, oldest first. */
export function history(talk: Talk, es: boolean, max = 7000) {
  const parts: string[] = [];
  let size = 0;
  for (const s of [...talk.said].reverse()) {
    const text = [
      (s.who === "user"
        ? es
          ? "Usuario: "
          : "User: "
        : es
          ? "Asistente: "
          : "Assistant: ") + (s.text ?? "").slice(0, 1500),
      (s.mails ?? s.digest?.keys)?.length
        ? (es ? "Mostrados en orden: " : "Shown in order: ") +
          (s.mails ?? s.digest!.keys)
            .slice(0, 40)
            .map((k) => numberOf(talk, k))
            .join(", ")
        : "",
      s.draft
        ? (es ? "Respuesta preparada para " : "Reply prepared for ") +
          numberOf(talk, s.draft.key) +
          ": " +
          s.draft.text.slice(0, 1500)
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (size + text.length > max) break;
    size += text.length + 1;
    parts.unshift(text);
  }
  return parts.join("\n");
}
export function inRange(rows: Mail[], range: Range, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === "week") start.setDate(start.getDate() - 6);
  return rows.filter(
    (m) =>
      range === "all" ||
      (range === "unread" ? m.unread : (m.date ?? 0) >= start.getTime()),
  );
}
/** What the person wrote, without the quoted thread or endless links. */
export function excerpt(text: string, max: number) {
  const cut = text.search(
    /^(?:El .{4,120} escribió:|On .{4,120} wrote:|-{2,} ?(?:Mensaje original|Original Message))/im,
  );
  return (cut > 40 ? text.slice(0, cut) : text)
    .split("\n")
    .filter((l) => !/^\s*>/.test(l))
    .join("\n")
    .replace(/https?:\/\/\S{40,}/g, "[…]")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, max);
}
export function batches<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
/** Run jobs two at a time. `stop` prevents new ones from starting. */
export async function pairs<T>(
  list: T[],
  work: (item: T) => Promise<void>,
  stop: () => boolean,
) {
  const queue = [...list];
  await Promise.all(
    [0, 1].map(async () => {
      while (queue.length && !stop()) await work(queue.shift()!);
    }),
  );
}
