// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
function check(ok) {
  if (!ok) throw Error("invalid");
}
const clean = (s) =>
  typeof s === "string" &&
  s.length <= 240 &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s);
const date = (v) =>
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export function validateFilters(filters) {
  check(filters && typeof filters === "object" && !Array.isArray(filters));
  for (const [k, v] of Object.entries(filters)) {
    check(
      ["star", "file", "unread"].includes(k)
        ? typeof v === "boolean"
        : ["text", "subject", "body", "person", "since", "before"].includes(
            k,
          ) &&
            clean(v) &&
            (!v || !["since", "before"].includes(k) || date(v)),
    );
  }
  check(!filters.before || !filters.since || filters.since < filters.before);
  return filters;
}
export function savedSearches(store, b) {
  const items = store.feature("searches", b.id) ?? [];
  if (b.op === "list") return items;
  if (b.op === "remove") {
    check(items.some((x) => x.key === b.key));
    const next = items.filter((x) => x.key !== b.key);
    store.writeFeature("searches", b.id, next);
    return next;
  }
  check(
    b.op === "save" &&
      clean(b.name) &&
      b.name.trim() &&
      b.name.length <= 60 &&
      clean(b.folder) &&
      b.folder.trim(),
  );
  const filters = validateFilters(b.filters);
  check(
    Object.values(filters).some((v) => (typeof v === "string" ? v.trim() : v)),
  );
  const name = b.name.trim();
  if (items.some((x) => x.name.toLowerCase() === name.toLowerCase()))
    throw Error("duplicate");
  check(items.length < 100);
  const next = [
    { key: randomUUID(), folder: b.folder, name, filters },
    ...items,
  ];
  store.writeFeature("searches", b.id, next);
  return next;
}
