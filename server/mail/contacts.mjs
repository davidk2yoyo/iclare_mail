// SPDX-License-Identifier: Apache-2.0
import { mailbox } from "./delivery.mjs";

const limit = 500;
const fields = ["name", "company", "phone", "group"];
function card(value) {
  const address = mailbox(value?.address?.trim()).toLowerCase();
  const result = { address, favorite: value.favorite === true };
  for (const key of fields) {
    const field = (value[key] ?? "").trim();
    if (field.length > 120 || /[\x00-\x1f\x7f]/.test(field))
      throw Error("invalid");
    result[key] = field;
  }
  return result;
}
export function contactBook(store, accounts, temporary, body) {
  const { op } = body;
  let id = body.id;
  let account = accounts.get(id);
  if (!account) throw Error("scope");
  if (account.kind === "smtp") {
    const address = account.address.toLowerCase();
    const matches = [...accounts].filter(
      ([, a]) => a.kind !== "smtp" && a.address.toLowerCase() === address,
    );
    if (matches.length === 1) [[id, account]] = matches;
  }
  const saved =
    (account.remember ? store.feature("contacts", id) : temporary.get(id)) ??
    [];
  if (op === "list") return saved;
  const all = new Map(saved.map((item) => [item.address, item]));
  if (op === "save") {
    const next = card(body.contact);
    if (body.previous && body.previous !== next.address) {
      if (all.has(next.address)) throw Error("invalid");
      all.delete(mailbox(body.previous).toLowerCase());
    }
    all.set(next.address, next);
  } else if (op === "remove") {
    all.delete(mailbox(body.address).toLowerCase());
  } else if (op === "import") {
    if (!Array.isArray(body.contacts) || body.contacts.length > limit)
      throw Error("invalid");
    for (const raw of body.contacts) {
      const next = card(raw);
      if (!all.has(next.address)) all.set(next.address, next);
    }
  } else throw Error("invalid");
  if (all.size > limit) throw Error("quota");
  const next = [...all.values()];
  if (account.remember) store.writeFeature("contacts", id, next);
  else temporary.set(id, next);
  return next;
}
