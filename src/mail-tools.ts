import type { Header } from "./MailConnections";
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
export type Folder = { path: string; role: string };
export type Filters = Record<string, string | boolean>;
export type FolderPage = {
  id: string;
  folder: string;
  view: string;
  cursor?: string;
  rows: Header[];
  epoch: string;
  hasMore?: boolean;
  filters: Filters;
};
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
