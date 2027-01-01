export type Folder =
  `folder:${string}` | "inbox" | "archive" | "trash" | "sent" | "drafts";
export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: string;
  size?: string;
  color?: string;
  link?: string;
  // The three below describe the whole line. Only its first run has them.
  list?: "bullet" | "number";
  align?: "center" | "right";
  quote?: boolean;
  /** A picture in the text: PNG or JPEG in base64, and the width it is drawn. */
  image?: string;
  width?: number;
};
export type LocalFile = {
  id: string;
  name: string;
  size: number;
  url: string;
  inline: boolean;
};
export type Content = {
  body: string;
  lines?: Run[][];
  signature?: { text: string; logo: string };
  files?: LocalFile[];
  replyTo?: string;
};
export type Mail = Content & {
  cc?: string;
  bcc?: string;
  account: string;
  history?: { name: string; text: string }[];
  id: string;
  from: string;
  subject: string;
  date: number;
  folder: Folder;
  star: boolean;
  unread: boolean;
  tags?: string[];
  label: string;
  version: number;
};
export type Action =
  "organize" | Folder | "read" | "unread" | "star" | "unstar";
export type Target = Pick<Mail, "id" | "version" | "account">;
export type Plan = {
  id: string;
  action: Action;
  targets: Target[];
  agent: string;
};
export type Event = Plan & {
  at: number;
  before: (Target & Pick<Mail, "folder" | "star" | "unread" | "tags">)[];
  undone?: boolean;
  undoOf?: string;
};
export type Box = { mail: Mail[]; log: Event[] };
export const tools = {
  archive: ["folder", "archive"],
  trash: ["folder", "trash"],
  inbox: ["folder", "inbox"],
  read: ["unread", false],
  unread: ["unread", true],
  star: ["star", true],
  unstar: ["star", false],
} as const;
export type Operation = keyof typeof tools;
export function propose(action: Operation, mail: Mail[], agent: string): Plan {
  return {
    id: crypto.randomUUID(),
    action,
    targets: mail.map(({ id, version, account }) => ({ id, version, account })),
    agent,
  };
}
export function snapshot({
  account,
  id,
  version,
  folder,
  unread,
  star,
  tags,
}: Mail) {
  return { account, id, version, folder, unread, star, tags };
}
export function execute(
  state: Box,
  plan: Plan,
  ids: string[],
  scope = "all",
): Box {
  if (state.log.some((e) => e.id === plan.id)) return state;
  if (
    !Object.hasOwn(tools, plan.action) ||
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.length > 100
  )
    throw Error("invalid");
  const [field, value] = tools[plan.action as Operation];
  const before = ids.map((id) => {
    const m = state.mail.find((m) => m.id === id);
    if (
      !m ||
      (scope !== "all" && m.account !== scope) ||
      !plan.targets.some(
        (t) =>
          t.account === m.account && t.id === id && t.version === m.version,
      )
    )
      throw Error("stale");
    // Undo restores metadata. Keep large files out of the audit trail.
    return snapshot(m);
  });
  return {
    mail: state.mail.map((m) =>
      ids.includes(m.id) ? { ...m, [field]: value, version: m.version + 1 } : m,
    ),
    log: [
      {
        ...plan,
        targets: plan.targets.filter((t) => ids.includes(t.id)),
        at: Date.now(),
        before,
      },
      ...state.log,
    ],
  };
}
export function reversible(state: Box, e: Event) {
  return (
    !e.undone &&
    !e.undoOf &&
    e.before.length > 0 &&
    e.before.every((b) =>
      state.mail.some(
        (m) =>
          m.id === b.id &&
          m.account === b.account &&
          m.version === b.version + 1,
      ),
    )
  );
}
export function undo(state: Box, id: string, scope = "all"): Box {
  const e = state.log.find((x) => x.id === id);
  if (
    !e ||
    (scope !== "all" && e.targets.some((t) => t.account !== scope)) ||
    !reversible(state, e)
  )
    throw Error("stale");
  return {
    mail: state.mail.map((m) => {
      const old = e.before.find((b) => b.id === m.id);
      return old ? { ...m, ...old, version: m.version + 1 } : m;
    }),
    log: [
      {
        ...e,
        at: Date.now(),
        id: crypto.randomUUID(),
        undoOf: id,
        agent: "you",
        before: [],
      },
      ...state.log.map((x) => (x.id === id ? { ...x, undone: true } : x)),
    ],
  };
}
export const prompts = [
  ["Archive all newsletters", "Archivar todos los boletines"],
  ["Show unpaid invoices", "Mostrar facturas pendientes"],
  ["Find follow-ups", "Buscar seguimientos"],
  ["Summarize priority emails", "Resumir correos prioritarios"],
  ["Mark unread emails as read", "Marcar los correos no leídos como leídos"],
  ["Star all invoices", "Destacar todas las facturas"],
];
export function interpret(text: string, mail: Mail[]) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "");
  const rows = mail.filter((m) => m.folder === "inbox");
  const i = prompts.findIndex((a) => a.some((s) => q === s.toLowerCase()));
  if (i === 4)
    return { action: "read" as const, rows: rows.filter((m) => m.unread) };
  const parts =
    /^(archive|archivar|show|mostrar|find|buscar|star|destacar|summarize|resumir) (?:all |todos los |todas las |my |the )?(newsletters?|boletines|invoices?|facturas|unpaid invoices|facturas pendientes|follow-ups|seguimientos|priority emails|correos prioritarios|unread emails|emails from [\p{L} .'-]+|correos de [\p{L} .'-]+)$/u.exec(
      q,
    );
  if (!parts) return null;
  const [, verb, scope] = parts;
  const action: Operation | null = /^arch/.test(verb)
    ? "archive"
    : /star|destacar/.test(verb)
      ? "star"
      : null;
  return {
    action,
    rows: rows.filter((m) =>
      /^(emails from|correos de)/.test(scope)
        ? m.from.toLowerCase() ===
          scope.replace(/^(emails from|correos de) /, "")
        : /^news|boletines/.test(scope)
          ? m.label === "news"
          : /invoic|factur/.test(scope)
            ? m.label === "finance" &&
              (!/unpaid|pendientes/.test(scope) || m.body.includes("unpaid"))
            : /follow|segui/.test(scope)
              ? m.label === "follow"
              : scope === "unread emails"
                ? m.unread
                : m.star,
    ),
  };
}
