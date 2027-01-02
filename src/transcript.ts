// SPDX-License-Identifier: Apache-2.0
// The words of a conversation as they were seen, for the history. It holds no
// permission, no action to press and no identifier of a message or a draft.
import type { Plan, Said } from "./mail-chat";
import type { Tr } from "./AiSession";
import { whenText } from "./agenda-words.ts";

export const longest = 100000;
type Words = {
  tr: Tr;
  /** One line about a message, or nothing if it is no longer at hand. */
  mail: (key: string) => string | undefined;
  /** Name of the group a message was put in, for an overview. */
  group: (key: string) => string | undefined;
  verbs: Record<string, string>;
};
/** A message can leave the inbox later. What was seen stays written. */
const seen = new WeakMap<Said, Map<string, string>>();

function planWords(plan: Plan, { tr, verbs }: Words) {
  const state = {
    ask: tr("Proposed, not done", "Propuesto, sin hacer"),
    doing: tr("In progress", "En curso"),
    done: tr("Done", "Hecho"),
    part: tr("Partly done", "Hecho en parte"),
    no: tr("Not done", "No se hizo"),
    undone: tr("Undone", "Deshecho"),
  }[plan.state];
  return [
    state + ":",
    ...plan.steps
      .filter((s) => !s.off)
      .flatMap((s) => {
        const mails = s.mails.filter((m) => !m.out);
        const filter = [
          s.from && tr("From ", "De ") + s.from,
          s.subject && tr("subject contains ", "asunto contiene ") + s.subject,
          s.contains && tr("contains ", "contiene ") + s.contains,
        ];
        return [
          "- " +
            [
              (verbs[s.do] ?? "") +
                (["move", "folder", "filter"].includes(s.do) ? s.folder : ""),
              mails.length &&
                mails.length +
                  (mails.length === 1
                    ? tr(" message", " correo")
                    : tr(" messages", " correos")),
              ...(s.do === "filter" ? filter : []),
            ]
              .filter(Boolean)
              .join(" · "),
          ...mails.map((m) => "- " + [m.from, m.subject].join(" · ")),
        ];
      }),
    plan.note ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function spoken(s: Said, words: Words) {
  const { tr } = words;
  let lines = seen.get(s);
  if (!lines) seen.set(s, (lines = new Map()));
  const line = (key: string) => {
    const now = words.mail(key);
    if (now) lines.set(key, now);
    return (
      "- " +
      (lines.get(key) ??
        tr("No longer in the inbox", "Ya no está en la bandeja"))
    );
  };
  const grouped = new Map<string, string[]>();
  for (const key of s.digest?.keys ?? []) {
    const name = words.group(key) ?? "";
    grouped.set(name, [...(grouped.get(name) ?? []), line(key)]);
  }
  return [
    s.text,
    s.draft?.text,
    s.mail &&
      [
        tr("To ", "Para ") + [s.mail.to, s.mail.cc].filter(Boolean).join(", "),
        s.mail.subject,
        s.mail.text,
      ]
        .filter(Boolean)
        .join("\n"),
    s.pick?.people
      .map((p) => "- " + [p.name, p.address].filter(Boolean).join(" · "))
      .join("\n"),
    s.draft ? "" : s.mails?.map(line).join("\n"),
    ...[...grouped].map(([name, all]) =>
      [name, ...all].filter(Boolean).join("\n"),
    ),
    s.plan && planWords(s.plan, words),
    s.events
      ?.map(
        (o) =>
          ({
            ask: tr("Proposed, not done", "Propuesto, sin hacer"),
            doing: tr("In progress", "En curso"),
            done: tr("Done", "Hecho"),
            no: tr("Not done", "No se hizo"),
            undone: tr("Undone", "Deshecho"),
            failed: tr("It failed", "No se pudo"),
          })[o.state] +
          ": " +
          {
            add: tr("Add to the calendar", "Poner en el calendario"),
            change: tr("Change in the calendar", "Cambiar en el calendario"),
            remove: tr("Remove from the calendar", "Quitar del calendario"),
            done: tr("Mark as done", "Marcar como hecho"),
          }[o.do] +
          " · " +
          o.draft.title +
          " · " +
          whenText(o.draft.time, tr),
      )
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, longest);
}
