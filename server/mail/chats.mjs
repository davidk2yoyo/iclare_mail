// SPDX-License-Identifier: Apache-2.0
// Encrypted, local conversations. Restoring one never restores a capability.
// Each conversation is its own row, so there is no limit to how many are kept.
// A light index lists them without opening any.
const valid = (ok) => {
  if (!ok) throw Error("invalid");
};
const uuid = /^[0-9a-f-]{36}$/;
const words = 100000;
const clean = (value, max) =>
  value
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .trim()
    .slice(0, max);
const row = (key) => "chat:" + key;
const titleOf = (turns) =>
  clean((turns.find((t) => t.who === "user") ?? turns[0]).text, 80);
const plain = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function readIndex(store, id) {
  const index = store.feature("chats", id) ?? [];
  // Up to 0.44 the last twenty lived together in one record.
  const old = store.feature("chat", id);
  if (!old?.length) return index;
  for (const c of old) {
    if (!c.turns?.length || index.some((i) => i.key === c.key)) continue;
    store.writeFeature(row(c.key), id, c.turns);
    index.push({
      key: c.key,
      title: titleOf(c.turns),
      at: c.at,
      count: c.turns.length,
      rev: 1,
    });
  }
  index.sort((a, b) => b.at - a.at);
  store.writeFeature("chats", id, index);
  store.dropFeature("chat", id);
  return index;
}
/** The text and the index change together. */
export const chatArchive = (store, b) => store.together(() => run(store, b));
function run(store, b) {
  const { id, op, key } = b;
  const index = readIndex(store, id);
  const keep = () => store.writeFeature("chats", id, index);
  if (op === "list") return { items: index };
  if (op === "search") {
    valid(typeof b.query === "string" && b.query.length <= 200);
    const query = plain(b.query.trim());
    valid(query);
    const found = [];
    for (const item of index) {
      if (found.length === 50) break;
      if (plain(item.title).includes(query)) {
        found.push({ key: item.key });
        continue;
      }
      const turn = (store.feature(row(item.key), id) ?? []).find((t) =>
        plain(t.text).includes(query),
      );
      if (!turn) continue;
      const at = Math.max(0, plain(turn.text).indexOf(query) - 30);
      found.push({ key: item.key, text: clean(turn.text.slice(at), 120) });
    }
    return { found };
  }
  valid(typeof key === "string" && uuid.test(key));
  const item = index.find((c) => c.key === key);
  if (op === "save") {
    const { turns, from = 0, rev = 0 } = b;
    valid(Number.isSafeInteger(rev) && rev >= 0);
    valid(Array.isArray(turns) && turns.length && turns.length <= 64);
    const kept = item && from ? (store.feature(row(key), id) ?? []) : [];
    valid(Number.isSafeInteger(from) && from >= 0);
    // Zero creates. Anything else must be the version the writer last saw, so
    // another window is never overwritten and a deleted one never comes back.
    if (rev !== (item?.rev ?? 0) || from > kept.length) throw Error("changed");
    let fresh = turns.map((x) => {
      valid(
        ["user", "ai"].includes(x?.who) &&
          typeof x.text === "string" &&
          x.text.length <= words,
      );
      return { who: x.who, text: x.text };
    });
    // A long one arrives in parts. What was stored stays until the last.
    const { batch, skip = 0, more = false } = b;
    if (more || skip) {
      valid(
        typeof batch === "string" &&
          uuid.test(batch) &&
          Number.isSafeInteger(skip) &&
          skip >= 0 &&
          typeof more === "boolean",
      );
      const part = "chat-part:" + batch;
      const held = skip ? store.feature(part, id) : { key, turns: [] };
      valid(held?.key === key && held.turns.length === skip);
      fresh = [...held.turns, ...fresh];
      if (more) {
        store.writeFeature(part, id, { key, turns: fresh }, 3600000);
        return { ok: true, rev };
      }
      store.dropFeature(part, id);
    }
    const all = [...kept.slice(0, from), ...fresh];
    store.writeFeature(row(key), id, all);
    const next = {
      ...item,
      key,
      title: item?.named ? item.title : titleOf(all),
      at: Date.now(),
      count: all.length,
      rev: rev + 1,
    };
    if (item) index.splice(index.indexOf(item), 1);
    index.unshift(next);
    keep();
    return { ok: true, rev: next.rev };
  }
  if (op === "remove") {
    if (item) {
      // Something was added in another window that this one has not seen.
      if (b.rev !== item.rev) throw Error("changed");
      index.splice(index.indexOf(item), 1);
      keep();
    }
    store.dropFeature(row(key), id);
    return { ok: true };
  }
  if (!item) throw Error("changed");
  if (op === "get")
    return { turns: store.feature(row(key), id) ?? [], rev: item.rev };
  if (op === "rename") {
    valid(typeof b.title === "string" && b.title.length <= 200);
    const title = clean(b.title, 80);
    valid(title);
    item.title = title;
    item.named = true;
  } else if (op === "pin") {
    valid(typeof b.on === "boolean");
    if (b.on) item.pinned = true;
    else delete item.pinned;
  } else throw Error("invalid");
  keep();
  return { ok: true };
}
