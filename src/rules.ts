import type { Mail } from "./core.ts";
export type Rule = {
  id: string;
  account: string;
  label: string;
  action: "star" | "archive" | "read";
  sender: string;
  enabled: boolean;
};
export function matches(rule: Rule, mail: Mail[]) {
  return mail.filter(
    (m) =>
      m.account === rule.account &&
      m.folder === "inbox" &&
      (!rule.label || m.label === rule.label) &&
      m.from.toLowerCase().includes(rule.sender.trim().toLowerCase()) &&
      (rule.action === "archive" ||
        (rule.action === "star" ? !m.star : m.unread)),
  );
}

// Explicit phrases compile to an editable preview. No action runs on text input.
export function parseRule(text: string, account: string): Rule | null {
  const phrase = text
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, "");
  const match =
    /^(archive|star|mark as read|archivar|destacar|marcar como leído) (?:all |todos los |las )?(newsletters|boletines|finance|finanzas|work|trabajo|follow-ups|seguimientos)$/.exec(
      phrase,
    );
  if (!match) return null;
  const [, verb, scope] = match;
  return {
    id: crypto.randomUUID(),
    account,
    sender: "",
    enabled: true,
    action: verb.startsWith("arch")
      ? "archive"
      : verb.startsWith("mar")
        ? "read"
        : "star",
    label: /news|bolet/.test(scope)
      ? "news"
      : /finan/.test(scope)
        ? "finance"
        : /work|trab/.test(scope)
          ? "work"
          : "follow",
  };
}
