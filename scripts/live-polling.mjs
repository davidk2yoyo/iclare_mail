import { chromium } from "playwright";
import assert from "node:assert/strict";
import { aiRequest } from "../server/api.ts";
import { gateway } from "../tests/helpers/gateway.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  await page.clock.install();
  const { env } = gateway();
  env.localRuntime = true;
  const ids = ["alice", "bob"];
  const inbox = {
    accounts: ids.map((id) => ({
      id,
      kind: "imap",
      address: id + "@example.test",
    })),
    windows: Object.fromEntries(
      ids.map((id) => [
        id,
        {
          epoch: "123",
          at: Date.now(),
          rows: [{ from: id, id: "1", subject: "For " + id, date: Date.now() }],
        },
      ]),
    ),
  };
  const syncs = [];
  await page.route("**/api/**", async (r) => {
    const req = r.request();
    if (req.url().endsWith("/api/ai/profile")) {
      const res = await aiRequest(
        new Request(req.url(), { headers: await req.allHeaders() }),
        env,
        "demo",
      );
      return r.fulfill({
        status: res.status,
        contentType: "application/json",
        body: await res.text(),
      });
    }
    if (req.url().endsWith("/api/mail/sync")) {
      const { id } = req.postDataJSON();
      syncs.push(id);
      inbox.windows[id].rows.unshift({
        id: "2",
        from: id,
        subject: "Delta for " + id,
        date: Date.now(),
      });
      return r.fulfill({ json: {} });
    }
    if (req.url().endsWith("/api/mail/inbox"))
      return r.fulfill({ json: inbox });
    return r.abort();
  });
  await page.goto(process.env.MAIL_URL || "http://127.0.0.1:4202");
  await page.locator(".welcomeIntro .demoLink").click();
  await page.locator("nav").getByText("Unified mail").click();
  await page.locator(".liveScope").getByText("bob@example.test").click();
  const tick = page.locator(".livePrefs input[type=checkbox]");
  await tick.check();
  assert.equal(await page.locator(".liveRow").count(), 1);
  await page.clock.fastForward(110000);
  assert.deepEqual(syncs, []);
  await page.waitForTimeout(300);
  await page.clock.fastForward(12000);
  await page.getByText("Delta for bob").waitFor({ timeout: 5000 });
  assert.deepEqual(syncs, ["bob"]);
  await tick.uncheck();
  await page.clock.fastForward(125000);
  await page.waitForTimeout(250);
  assert.deepEqual(syncs, ["bob"]);
  await page.locator(".liveScope button").first().click();
  assert.equal(await page.locator(".liveRow").count(), 3);
  await page.getByRole("searchbox").fill("alice");
  assert.equal(await page.locator(".liveRow").count(), 1);
  console.log(
    "Two-account isolated polling, cancellation and filtering passed",
  );
} finally {
  await browser.close();
}
