// SPDX-License-Identifier: Apache-2.0
export const instructions = [
  "summary",
  "classify",
  "reply",
  "write",
  "extract",
  "rule",
] as const;
export const types = [
  "general",
  "client",
  "invoice",
  "meeting",
  "news",
] as const;
export type MailType = (typeof types)[number];
export type Style = {
  name: string;
  target: string;
  match: string;
  tone: string;
  length: string;
  address: string;
  lang: string;
  hello: string;
  bye: string;
  signature: string;
  emoji: string;
  always: string;
  never: string;
  facts: string;
  learned: string;
};
export type Quick = {
  name: string;
  shortcut: string;
  group: string;
  text: string;
};
export type Preferences = {
  profiles: Style[];
  quick: Quick[];
  rules: Record<string, string>;
  levels: Record<string, string>;
  away: { start: string; end: string; text: string; active: boolean };
};
export const baseStyle: Style = {
  name: "General",
  match: "general",
  target: "",
  tone: "",
  length: "",
  address: "",
  lang: "",
  hello: "",
  bye: "",
  signature: "",
  emoji: "",
  always: "",
  never: "",
  facts: "",
  learned: "",
};
export const empty: Preferences = {
  profiles: [baseStyle],
  quick: [],
  levels: {},
  rules: {},
  away: { active: false, start: "", end: "", text: "" },
};
export function category(text: string): MailType {
  if (/factura|invoice|payment due|vencimiento/i.test(text)) return "invoice";
  if (/reuni[oó]n|meeting|agenda|appointment|cita\b/i.test(text))
    return "meeting";
  if (/newsletter|bolet[ií]n|unsubscribe/i.test(text)) return "news";
  if (/cotizaci[oó]n|precio|servicio|quote|price|cliente|customer/i.test(text))
    return "client";
  return "general";
}
export function choose(
  profiles: Style[],
  sender: string,
  type: string,
  account: string,
  manual?: string,
) {
  const match: Record<string, string> = {
    contact: sender,
    domain: sender.split("@")[1] ?? "",
    type,
    account,
  };
  return (
    profiles.find((p) => p.name === manual) ??
    Object.keys(match)
      .map((k) =>
        profiles.find(
          (p) =>
            p.match === k &&
            p.target &&
            p.target.trim().toLowerCase() === match[k].toLowerCase(),
        ),
      )
      .find(Boolean) ??
    profiles[0] ??
    baseStyle
  );
}
export function expand(text: string, values: Record<string, string>) {
  return text.replace(/\{\{\s*([\p{L}_]+)\s*\}\}/gu, (all, k) =>
    Object.hasOwn(values, k) && values[k].trim() ? values[k].trim() : all,
  );
}
export function renderReply(style: Style, text: string, es: boolean) {
  const formal = /usted|formal/i.test(style.address + " " + style.tone);
  const start =
    style.hello ||
    (es
      ? formal
        ? "Buen día,"
        : "Hola,"
      : formal
        ? "Dear recipient,"
        : "Hi,");
  return [
    start,
    text + (style.emoji === "yes" ? " 🙂" : ""),
    style.bye || (es ? "Saludos," : "Regards,"),
    style.signature,
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function stylePrompt(p: Style, rule = "", es = true) {
  return [
    rule,
    p.tone,
    p.length,
    p.address,
    p.lang || (es ? "Usa el idioma del remitente" : "Match sender language"),
    p.hello,
    p.bye,
    p.signature,
    p.emoji,
    p.always,
    p.never && (es ? "Nunca digas: " : "Never: ") + p.never,
    p.learned,
    es
      ? "Usa solo datos verificados. Escribe [PENDIENTE] cuando falte información."
      : "Only use verified facts. Leave [PENDING] for unknown details.",
    p.facts,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3500);
}
export function canReply(
  away: Preferences["away"],
  row: { sender?: string; robot?: boolean; from: string; subject: string },
  own: string[],
  last: number,
  now = Date.now(),
) {
  const sender = (row.sender ?? row.from).toLowerCase();
  return !!(
    away.active &&
    away.text.trim() &&
    !/\{\{|\[(?:PENDIENTE|PENDING|MISSING)/i.test(away.text) &&
    +new Date(away.start) <= now &&
    now < +new Date(away.end) &&
    now - last >= 345600000 &&
    !row.robot &&
    /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(sender) &&
    !own.some((x) => x.toLowerCase() === sender) &&
    !/no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounce|notification|listserv/i.test(
      sender,
    ) &&
    !/undeliver|delivery status|auto.?reply|fuera de la oficina/i.test(
      row.subject,
    )
  );
}
export function validPreferences(v: Preferences) {
  const strings = (o: Record<string, string>) =>
    o &&
    Object.values(o).every((x) => typeof x === "string" && x.length <= 4000);
  return (
    !!v &&
    Array.isArray(v.profiles) &&
    v.profiles.length >= 1 &&
    v.profiles.length <= 30 &&
    v.profiles.every(
      (p) =>
        p &&
        strings(p) &&
        Object.keys(baseStyle).every((k) => Object.hasOwn(p, k)) &&
        p.name.trim(),
    ) &&
    new Set(v.profiles.map((p) => p.name)).size === v.profiles.length &&
    Array.isArray(v.quick) &&
    v.quick.length <= 200 &&
    v.quick.every(
      (q) =>
        q &&
        strings(q) &&
        ["name", "text", "group", "shortcut"].every((k) => Object.hasOwn(q, k)),
    ) &&
    strings(v.rules) &&
    strings(v.levels) &&
    v.away &&
    typeof v.away.active === "boolean" &&
    typeof v.away.text === "string" &&
    v.away.text.length <= 4000 &&
    typeof v.away.start === "string" &&
    typeof v.away.end === "string" &&
    (!v.away.active ||
      (!!v.away.text.trim() && +new Date(v.away.start) < +new Date(v.away.end)))
  );
}
