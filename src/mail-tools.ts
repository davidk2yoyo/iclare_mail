import type { Header } from "./MailConnections";
import type { FolderColor, FolderIconId } from "./folder-icons";
export function humanDate(
  n: number | null,
  locale: string,
  long = false,
  now = new Date(),
) {
  if (n === null) return "—";
  const d = new Date(n);
  if (long)
    return d.toLocaleString(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(locale, { timeStyle: "short" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString())
    return locale.startsWith("es") ? "Ayer" : "Yesterday";
  return d.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
export function thread<T extends Header>(list: T[], row: T) {
  const keys = (r: T) => [...(r.refs || []), r.messageId].filter(Boolean);
  const ids = new Set(keys(row));
  if (!ids.size) return [];
  let last = 0;
  while (last !== ids.size) {
    last = ids.size;
    for (const r of list)
      if (keys(r).some((id) => ids.has(id)))
        for (const id of keys(r)) ids.add(id);
  }
  return list.filter((r) => r !== row && keys(r).some((id) => ids.has(id)));
}
export type Folder = {
  path: string;
  role: string;
  name?: string;
  parent?: string;
  delimiter?: string;
  closed?: boolean;
  icon?: FolderIconId;
  color?: FolderColor;
};
/**
 * The name a person gave it. Some servers keep every folder inside INBOX and
 * put dots between them: "INBOX.Clientes.Norte" reads "Clientes › Norte".
 */
export function folderLabel(path: string) {
  const inside = /^INBOX([./])(?=.)/i.exec(path);
  const mark = inside?.[1] ?? "/";
  return (inside ? path.slice(6) : path).split(mark).join(" › ");
}
export type Leaf = Folder & { label: string; depth: number };
const order = [
  "inbox",
  "flagged",
  "drafts",
  "sent",
  "archive",
  "junk",
  "trash",
  "all",
];
export const leafName = (f: Folder) => f.name || f.path;
/** Known folders first, then personal ones as a tree with readable names. */
export function folderTree(list: Folder[]) {
  const main = list
    .filter((f) => order.includes(f.role) && !f.closed)
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  const rest = list.filter(
    (f) => !main.includes(f) && !/^\[(gmail|google mail)\]$/i.test(f.path),
  );
  const own: Leaf[] = [];
  function add(f: Folder, depth: number) {
    own.push({ ...f, label: leafName(f), depth });
    rest
      .filter((x) => x.parent === f.path)
      .sort(byName)
      .forEach((x) => add(x, Math.min(depth + 1, 4)));
  }
  const byName = (a: Folder, b: Folder) =>
    leafName(a).localeCompare(leafName(b), undefined, { numeric: true });
  rest
    .filter((f) => !rest.some((x) => x.path === f.parent))
    .sort(byName)
    .forEach((f) => add(f, 0));
  return { main, own };
}
export type Filters = Record<string, string | boolean>;
export type FolderPage = {
  id: string;
  folder: string;
  view: string;
  cursor?: string;
  rows: Header[];
  epoch: string;
  hasMore?: boolean;
  total?: number;
  filters: Filters;
  /** It came from this device. The server has not confirmed it yet. */
  local?: boolean;
  /** Same value while the same list stays on screen. */
  spot?: number;
  older?: boolean;
};
/** Heading for a run of messages, from newest to oldest. */
export function dayGroup(
  at: number | null,
  now: number,
  locale: string,
): "today" | "yesterday" | "week" | string {
  if (!at) return "";
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (at >= +start) return "today";
  start.setDate(start.getDate() - 1);
  if (at >= +start) return "yesterday";
  start.setDate(start.getDate() - 5);
  if (at >= +start) return "week";
  const d = new Date(at),
    same = d.getFullYear() === new Date(now).getFullYear();
  const text = d.toLocaleDateString(locale, {
    month: "long",
    ...(same ? {} : { year: "numeric" }),
  });
  return text[0].toUpperCase() + text.slice(1);
}
export const roleNames: Record<string, [string, string]> = {
  inbox: ["Inbox", "Entrada"],
  sent: ["Sent", "Enviados"],
  drafts: ["Drafts", "Borradores"],
  archive: ["Archive", "Archivo"],
  junk: ["Spam", "Spam"],
  trash: ["Trash", "Papelera"],
  all: ["All mail", "Todos"],
  flagged: ["Starred", "Destacados"],
};
export function quiet(hour: number, start: number, end: number) {
  return start > end
    ? hour >= start || hour < end
    : hour >= start && hour < end;
}
