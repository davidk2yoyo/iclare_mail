import type { Local } from "./provider.ts";
import type { Mail } from "./core.ts";

// A finite per-account stream. The demo server has only these new arrivals.
const stream = [
  [
    "Maya Chen",
    "Launch checklist · Friday",
    "I’ve added the owner for each task. Can you review the last two milestones before Friday?",
    "work",
  ],
  [
    "Oliver Reed",
    "Pilot dates confirmed",
    "Our team can start the pilot on Tuesday. Could you send the onboarding materials?",
    "follow",
  ],
  [
    "Studio North",
    "Invoice #1080",
    "The new invoice for $720 is unpaid. The due date is next Friday.",
    "finance",
  ],
] as const;
export function demoDelta(account: string, cursor: number, now = Date.now()) {
  if (!Number.isInteger(cursor) || cursor < 0 || cursor > stream.length)
    throw Error("cursor");
  const items = stream
    .slice(cursor, cursor + 1)
    .map(([from, subject, body, label]): Mail => ({
      id: "demo:" + account + ":" + cursor,
      account,
      from,
      subject,
      body,
      label,
      folder: "inbox",
      unread: true,
      star: false,
      version: 0,
      date: now,
    }));
  return { account, cursor, items, next: cursor + items.length };
}
export function applyDelta(
  local: Local,
  page: ReturnType<typeof demoDelta>,
): Local {
  const { account, cursor, items, next } = page;
  if (
    account === "all" ||
    !local.accounts.some((a) => a.id === account) ||
    (local.active !== "all" && local.active !== account)
  )
    throw Error("scope");
  if (
    next !== cursor + items.length ||
    items.length > 1 ||
    items.some(
      (m) => m.account !== account || m.id !== "demo:" + account + ":" + cursor,
    )
  )
    throw Error("page");
  const offset = local.cursors?.[account] ?? 0;
  if (next <= offset) return local;
  if (offset !== cursor) throw Error("gap");
  const incoming = items.filter(
    (m) => !local.box.mail.some((x) => x.id === m.id),
  );
  return {
    ...local,
    cursors: { ...local.cursors, [account]: next },
    box: { ...local.box, mail: [...incoming, ...local.box.mail] },
  };
}
export function syncDemo(local: Local) {
  let result = local;
  for (const a of local.accounts) {
    if (a.id === "all" || (local.active !== "all" && local.active !== a.id))
      continue;
    const offset = local.cursors?.[a.id] ?? 0;
    // A bad cursor starts a bounded replay. Existing local changes take priority.
    if (!Number.isInteger(offset) || offset < 0 || offset > stream.length) {
      result = { ...result, cursors: { ...result.cursors, [a.id]: 0 } };
    }
    result = applyDelta(result, demoDelta(a.id, result.cursors?.[a.id] ?? 0));
  }
  return result;
}
