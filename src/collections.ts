import { snapshot, type Mail, type Folder, type Target } from "./core.ts";
import type { Local } from "./provider.ts";
export type Collection = {
  id: `folder:${string}` | `tag:${string}`;
  name: string;
  account: string;
};
export function collection(
  local: Local,
  account: string,
  type: "folder" | "tag",
  name: string,
): Collection {
  name = name.trim();
  if (
    !name ||
    name.length > 40 ||
    (local.collections ?? []).some(
      (c) =>
        c.account === account &&
        c.id.startsWith(type + ":") &&
        c.name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw Error("name");
  return { id: `${type}:${crypto.randomUUID()}`, account, name };
}
export function organize(
  local: Local,
  target: Target,
  folder: Folder,
  tags: string[],
): Local {
  const { id, account, version } = target;
  const m = local.box.mail.find(
    (m) => m.id === id && m.account === account && m.version === version,
  );
  if (!m || (local.active !== "all" && local.active !== account))
    throw Error("scope");
  const allowed = (value: string, type: string) =>
    value.startsWith(type + ":") &&
    local.collections?.some((c) => c.account === account && c.id === value);
  if (
    (folder !== m.folder &&
      (["drafts", "sent", "trash"].includes(m.folder) ||
        (!["inbox", "archive"].includes(folder) &&
          !allowed(folder, "folder")))) ||
    new Set(tags).size !== tags.length ||
    tags.some((t) => !allowed(t, "tag"))
  )
    throw Error("destination");
  const updated: Mail = { ...m, tags, folder, version: version + 1 };
  return {
    ...local,
    box: {
      mail: local.box.mail.map((x) => (x.id === id ? updated : x)),
      log: [
        {
          id: crypto.randomUUID(),
          agent: "you",
          at: Date.now(),
          action: "organize",
          before: [snapshot(m)],
          targets: [{ id, account, version }],
        },
        ...local.box.log,
      ],
    },
  };
}
