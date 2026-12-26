// SPDX-License-Identifier: Apache-2.0
export function permission(store, b) {
  const keys = store.feature("permissions", b.id) ?? [];
  if (b.op === "reset") {
    store.writeFeature("permissions", b.id, []);
    return { allowed: false };
  }
  if (typeof b.key !== "string" || !b.key || b.key.length > 512)
    throw Error("invalid");
  if (b.op === "allow")
    store.writeFeature(
      "permissions",
      b.id,
      [b.key, ...keys.filter((k) => k !== b.key)].slice(0, 80),
    );
  return { allowed: b.op === "allow" || keys.includes(b.key) };
}
