// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { checkpoints } from "../server/mail/cache.mjs";
import { savedSearches, validateFilters } from "../server/mail/searches.mjs";
test("Saved searches survive restart encrypted, keep folders separate and disappear on disconnect", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "search-test-"));
  const file = join(dir, "mail.sqlite"),
    secret = randomBytes(32).toString("base64");
  let db = checkpoints(file, secret);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const query = {
    op: "save",
    id: "one",
    folder: "Invoices",
    name: "confidential-filter",
    filters: {
      body: "private-reference",
      unread: true,
      file: true,
      since: "2024-02-29",
    },
  };
  const [item] = savedSearches(db, query);
  assert.throws(() => savedSearches(db, query));
  db.close();
  for (const term of [query.name, query.filters.body])
    assert.ok(!readFileSync(file).includes(term));
  db = checkpoints(file, secret);
  const list = (id) => savedSearches(db, { id, op: "list" });
  assert.deepEqual(list("one"), [item]);
  assert.deepEqual(list("two"), []);
  assert.throws(() =>
    savedSearches(db, { id: "two", op: "remove", key: item.key }),
  );
  savedSearches(db, { ...query, id: "two" });
  db.clearFeatures("one");
  assert.deepEqual(list("one"), []);
  assert.equal(list("two").length, 1);
  for (const q of [
    { foo: 1 },
    { person: "bad\nsubject" },
    { since: "2026-02-30" },
    { star: 1 },
    { since: "2026-12-03", before: "2026-12-02" },
  ])
    assert.throws(() => validateFilters(q));
});
