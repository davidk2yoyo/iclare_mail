// SPDX-License-Identifier: Apache-2.0
const everyone = "*";
/** Requests name their provider first: [provider, model, ...]. */
function providerOf(key) {
  try {
    const first = JSON.parse(key)?.[0];
    return typeof first === "string" ? first : undefined;
  } catch {
    return undefined;
  }
}
/**
 * The person allows a provider once, in Settings, AI. That covers reading and
 * writing in every account. Sending, changes to the mail, connected tools and
 * automations keep their own approval.
 */
export function permission(store, b) {
  const providers = store.feature("permissions", everyone) ?? [];
  const keys = store.feature("permissions", b.id) ?? [];
  if (b.op === "reset") {
    store.writeFeature("permissions", b.id, []);
    if (b.all === true) store.writeFeature("permissions", everyone, []);
    return { allowed: false };
  }
  if (b.provider !== undefined) {
    if (
      typeof b.provider !== "string" ||
      !/^[a-z]{2,32}$/i.test(b.provider) ||
      !["allow", "check"].includes(b.op)
    )
      throw Error("invalid");
    const known = providers.includes(b.provider);
    if (b.op === "allow" && !known)
      store.writeFeature("permissions", everyone, [...providers, b.provider]);
    return { allowed: b.op === "allow" || known };
  }
  if (typeof b.key !== "string" || !b.key || b.key.length > 512)
    throw Error("invalid");
  if (b.op === "allow")
    store.writeFeature(
      "permissions",
      b.id,
      [b.key, ...keys.filter((k) => k !== b.key)].slice(0, 80),
    );
  return {
    allowed:
      b.op === "allow" ||
      keys.includes(b.key) ||
      providers.includes(providerOf(b.key)),
  };
}
