// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { desktopMemory, preferred } from "../src/desktop-memory.ts";

const first = {
  id: "a",
  address: "a@example.test",
  kind: "imap",
  remember: true,
};
const second = { ...first, id: "b", address: "b@example.test" };
const status = {
  desktop: true,
  accounts: [first, second],
  hosts: [],
  oauth: [],
  persistent: true,
};
const snapshot = {
  ...status,
  windows: { a: { epoch: "123", rows: [] }, b: { epoch: "456", rows: [] } },
};
const folder = (id, path = "Sent") => ({
  id,
  folder: path,
  filters: {},
  rows: [{ subject: id }],
});
function initial() {
  const data = desktopMemory();
  data.accept(snapshot, 1, 0);
  for (const { id } of status.accounts) {
    data.savePage(folder(id), 0);
    data.saveTree(id, [{ path: "Sent" }], 0);
    data.saveProfile({ mailbox: id, keys: ["nebius"] }, 0);
    data.saveSettings(id, "contacts", [{ name: id }], 0, 1);
  }
  data.saveCopy({ available: true }, 0);
  return data;
}
test("desktop snapshots never cross accounts or window boundaries", () => {
  const data = initial(),
    other = desktopMemory();
  other.accept({ ...snapshot, desktop: false }, 1, 0);
  assert.equal(other.current(), undefined);
  assert.equal(other.inbox(), undefined);
  assert.equal(preferred(status.accounts, "b"), second);
  assert.equal(preferred(status.accounts, "removed"), first);
  for (const { id } of status.accounts) {
    assert.equal(data.page(id, "Sent").rows[0].subject, id);
    assert.equal(data.page(id, "Sent").local, true);
    assert.equal(data.profile(id).mailbox, id);
    assert.equal(data.settings(id).contacts[0].name, id);
  }
  assert.equal(data.profile(), undefined);
  data.clearProfiles();
  data.saveProfile({ mailbox: "a" }, 0);
  assert.equal(data.profile("a"), undefined);
});
test("expiry, disconnect and session replacement evict mailbox data and fence late reads", () => {
  for (const accounts of [
    [second],
    [{ ...first, until: 1 }, second],
    [{ ...first, remember: false }, second],
  ]) {
    const data = initial();
    data.accept({ ...status, accounts }, 3, 0, true);
    const late = data.accept(snapshot, 2, 0);
    data.savePage(folder("a"), 0);
    data.saveProfile({ mailbox: "a" }, 0);
    data.saveSettings("a", "contacts", [{ name: "old" }], 0, 2);
    assert.equal(late.windows.a, undefined);
    assert.equal(data.tree("a"), undefined);
    assert.equal(data.page("a", "Sent"), undefined);
    assert.equal(data.settings("a"), undefined);
    assert.equal(data.profile("a"), undefined);
    assert.equal(data.copy(), undefined);
    assert.equal(data.inbox().windows.b.epoch, "456");
    assert.equal(data.profile("b").mailbox, "b");
  }
});
test("delayed local reads cannot undo newer headers or saved preferences", () => {
  const data = initial();
  data.accept({ ...snapshot, windows: { a: { epoch: "new" } } }, 3, 0);
  assert.equal(data.accept(snapshot, 2, 0).windows.a.epoch, "new");
  data.accept(
    { ...status, accounts: [{ ...first, backgroundSync: false }, second] },
    5,
    0,
    true,
  );
  assert.equal(data.accept(status, 4, 0).accounts[0].backgroundSync, false);
  assert.equal(data.inbox().accounts[0].backgroundSync, false);
});
test("only eight unfiltered first pages retained and deleting a copy drops cached folders", () => {
  const data = initial();
  for (let i = 0; i < 8; i++) data.savePage(folder("a", String(i)), 0);
  data.savePage({ ...folder("a", "old"), older: true }, 0);
  data.savePage({ ...folder("a", "query"), filters: { text: "secret" } }, 0);
  for (const key of ["Sent", "query", "old"])
    assert.equal(data.page("a", key), undefined);
  assert.ok(data.page("a", "0"));
  data.clearCopy();
  data.savePage(folder("a", "0"), 0);
  assert.equal(data.page("a", "0"), undefined);
  assert.equal(data.tree("a"), undefined);
  assert.equal(data.copy(), undefined);
});

test("delayed reads cannot restore deleted contacts or overwrite saved settings", () => {
  const data = initial();
  data.saveSettings("a", "contacts", [], 0, 3);
  assert.deepEqual(
    data.saveSettings("a", "contacts", [{ name: "removed" }], 0, 2),
    [],
  );
  assert.deepEqual(data.settings("a").contacts, []);
  assert.equal(data.settings("b").contacts[0].name, "b");
  data.saveSettings("a", "replies", { revision: "updated" }, 0, 5);
  data.saveSettings("a", "replies", { revision: "old" }, 0, 4);
  assert.equal(data.settings("a").replies.revision, "updated");
});
