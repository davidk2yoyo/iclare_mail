// SPDX-License-Identifier: Apache-2.0
// The browser gives this window six connections. Checking every account with a
// slow mail server could take them all, and a click would wait for its turn.
// Work nobody is waiting for shares three. One more listens for new mail.
const room = 3;
let busy = 0;
const queue: (() => void)[] = [];
/** How soon a request can go: at once, or when there is room. */
export function urgency(route: string, body?: unknown) {
  const v = (body ?? {}) as { id?: string; kind?: string; local?: boolean };
  // With only an account it checks for mail. With a password someone waits.
  if (route === "sync") return Object.keys(v).length === 1 ? "later" : "now";
  // Pictures of the web can take seconds. A click must not wait for them.
  if (route === "images") return "next";
  if (route !== "folder" || v.local) return "now";
  if (v.kind === "view") return "next";
  return v.kind === "folders" || v.kind === "counts" ? "later" : "now";
}
export async function inTurn<T>(
  when: ReturnType<typeof urgency>,
  work: () => Promise<T>,
) {
  if (when === "now") return work();
  if (busy >= room)
    await new Promise<void>((go) =>
      when === "next" ? queue.unshift(go) : queue.push(go),
    );
  else busy++;
  try {
    return await work();
  } finally {
    // The place goes straight to the next one.
    const next = queue.shift();
    if (next) next();
    else busy--;
  }
}
