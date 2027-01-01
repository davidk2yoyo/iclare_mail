// SPDX-License-Identifier: Apache-2.0
import { isProvider } from "../../src/ai-contract.ts";
const everyone = "*",
  off = "*off";
const granted = (store) => store.feature("permissions", everyone) ?? [];
/**
 * The person allows a provider once, in Settings, AI, or the first time it is
 * used. That covers reading and writing in every account. Sending, changes to
 * the mail, connected tools and automations keep their own approval.
 * Permissions for one account and task, from older versions, no longer count.
 */
export function permission(store, b) {
  if (b.op === "reset") {
    store.writeFeature("permissions", everyone, []);
    store.writeFeature("permissions", off, true);
    return { allowed: false };
  }
  if (!isProvider(b.provider) || !["allow", "check"].includes(b.op))
    throw Error("invalid");
  const providers = granted(store);
  const known = providers.includes(b.provider);
  if (b.op === "allow" && !known)
    store.writeFeature("permissions", everyone, [...providers, b.provider]);
  return { allowed: b.op === "allow" || known };
}
/**
 * Asked by the AI service before each request leaves, also when it repairs an
 * answer. An automation approved by an older version keeps working until the
 * person takes the permission back.
 */
export const mayUse = (store) => (provider, automatic) =>
  granted(store).includes(provider) ||
  (automatic && store.feature("permissions", off) !== true);
