// SPDX-License-Identifier: Apache-2.0
// Encrypted, local transcripts. Restoring a transcript never restores a capability.
export function chatArchive(store, b) {
  const saved = store.feature("chat", b.id) ?? [];
  if (b.op === "list") return { items: saved };
  if (typeof b.key !== "string" || !/^[0-9a-f-]{36}$/.test(b.key))
    throw Error("invalid");
  const rest = saved.filter((c) => c.key !== b.key);
  if (b.op === "save") {
    if (!Array.isArray(b.turns) || !b.turns.length || b.turns.length > 32)
      throw Error("invalid");
    const turns = b.turns.map((x) => {
      if (
        !["user", "ai"].includes(x?.who) ||
        typeof x.text !== "string" ||
        x.text.length > 4000
      )
        throw Error("invalid");
      return { who: x.who, text: x.text };
    });
    rest.unshift({ key: b.key, turns, at: Date.now() });
  } else if (b.op !== "remove") throw Error("invalid");
  store.writeFeature("chat", b.id, rest.slice(0, 20));
  return { ok: true };
}
