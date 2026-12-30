// SPDX-License-Identifier: Apache-2.0
// Two stale IMAP accounts. Hold each server reply until its UI is inspected.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { app, closeStage, openWindow, origin } from "./mail-stage.mjs";

const failures = [];
const first = Promise.withResolvers();
const second = Promise.withResolvers();
try {
  const snapshot = await (
    await app.request(
      new Request(origin + "/api/mail/inbox", {
        headers: { "x-iclare": "1" },
      }),
    )
  ).json();
  const [other, selected] = snapshot.accounts.filter((a) => a.kind === "imap");
  for (const w of Object.values(snapshot.windows)) w.at = 0;
  const stored = snapshot.windows[selected.id].rows[0];
  stored.subject = "Propuesta de colaboración";
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(20000);
  await page.addInitScript((id) => {
    localStorage.setItem("mail.active", id);
    sessionStorage.setItem("mail.view." + id, "mail");
  }, selected.id);
  const calls = [];
  const started = [Promise.withResolvers(), Promise.withResolvers()];
  await page.route("**/api/mail/inbox", (route) =>
    route.fulfill({ json: snapshot }),
  );
  await page.route("**/api/mail/sync", async (route) => {
    const { id } = route.request().postDataJSON();
    calls.push(id);
    started[calls.length - 1]?.resolve();
    await (id === selected.id ? first.promise : second.promise);
    if (id === selected.id)
      stored.subject = "Propuesta de colaboración aprobada";
    await route.fulfill({ json: {} });
  });
  const syncing = page.waitForRequest("**/api/mail/sync");
  await page.goto(origin);
  await syncing;
  await started[0].promise;
  assert.deepEqual(calls, [selected.id]);
  await page
    .getByText("Propuesta de colaboración", { exact: true })
    .first()
    .waitFor();
  assert.equal(
    await page.locator(".liveRow", { hasText: "Presupuesto" }).count(),
    0,
  );
  assert.equal(
    await page.locator(".accountPicker select").inputValue(),
    selected.id,
  );
  mkdirSync("screens/restore", { recursive: true });
  await page.screenshot({
    path: "screens/restore/inbox.png",
    animations: "disabled",
  });
  const next = page.waitForRequest("**/api/mail/sync");
  first.resolve();
  await next;
  await started[1].promise;
  assert.deepEqual(calls, [selected.id, other.id]);
  await page
    .getByText("Propuesta de colaboración aprobada", { exact: true })
    .first()
    .waitFor();
  second.resolve();
  await page.unrouteAll({ behavior: "wait" });
  assert.deepEqual(failures, []);
  console.log(
    "Stored headers and active account refresh visible before secondary sync",
  );
} finally {
  first.resolve();
  second.resolve();
  await closeStage();
}
