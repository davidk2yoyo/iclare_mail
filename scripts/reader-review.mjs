// SPDX-License-Identifier: Apache-2.0
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { app, closeStage, openWindow, origin } from "./mail-stage.mjs";
import { mailHtml } from "../server/mail/html.mjs";
const failures = [];
const dir = "screens/reader/" + (process.env.BASELINE ? "before" : "after");
mkdirSync(dir, { recursive: true });
try {
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(18000);
  const shot = async (name) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: dir + "/" + name + ".png",
      animations: "disabled",
    });
  };
  const snap = await (
    await app.request(
      new Request(origin + "/api/mail/inbox", { headers: { "x-iclare": "1" } }),
    )
  ).json();
  const id = snap.accounts[0].id;
  const rows = snap.windows[id].rows;
  for (const [i, row] of rows.slice(0, 5).entries()) {
    row.messageId = "<" + i + "@example.test>";
    row.refs = i ? ["<0@example.test>"] : [];
    row.subject =
      ["", "Re: ", "回复: Re: ", "Re: Re: ", "Re: "][i] +
      "Calendario de lanzamiento";
    row.snippet = [
      "Ya está la versión final del calendario.",
      "¿Reservamos el jueves a las diez?",
      "Adjunto la propuesta de fechas.",
      "El equipo de diseño tiene disponibilidad.",
      "Estos son los hitos del lanzamiento.",
    ][i];
    row.from = [
      "Lucía Rivera",
      "Daniel Torres",
      "Lucía Rivera",
      "Mario Ortiz",
      "Lucía Rivera",
    ][i];
  }
  await page.addInitScript((id) => {
    if (window !== top) return;
    localStorage.setItem("mail.active", id);
    sessionStorage.setItem("mail.view." + id, "mail");
  }, id);
  await page.route("**/api/mail/inbox", (r) => r.fulfill({ json: snap }));
  const html =
    '<table bgcolor="#111827" width="640" align="center"><tr><td style="padding:24px;color:#fff"><img width="112" src="https://example.test/mark.png" alt="Estudio Norte"><h1>Calendario de lanzamiento</h1><p>Hola, Alex. ¿Podemos confirmar la reunión del jueves con el equipo de diseño?</p><table width="100%"><tr><td width="35%" bgcolor="#334155" style="padding:12px">Jueves</td><td bgcolor="#334155" style="padding:12px">10:00 · Revisión final</td></tr></table></td></tr></table>';
  await page.route("**/api/mail/open", (r) =>
    r.fulfill({
      json: {
        files: [],
        reply: "lucia@example.test",
        fromAddress: "lucia@example.test",
        to: ["alex@example.test"],
        runs: [{ text: "¿Podemos confirmar la reunión del jueves?" }],
        ...mailHtml(html),
      },
    }),
  );
  await page.goto(origin);
  await page
    .locator(".liveRow", { hasText: "Calendario de lanzamiento" })
    .first()
    .click();
  await page.locator(".mailDocument").waitFor();
  await shot("reader");
  if (!process.env.BASELINE) {
    await page.locator(".conversationList summary").click();
    await page.locator(".threadItem").first().waitFor();
    assert.equal(await page.locator(".threadItem").count(), 5);
    await page
      .locator(".threadItem", { hasText: "¿Reservamos el jueves" })
      .waitFor();
    await shot("thread");
    await page.locator(".conversationList summary").click();
  }
  await page
    .locator(".claraBottom")
    .evaluate((el) => el.scrollIntoView({ block: "end" }));
  if (!process.env.BASELINE) {
    const reply = page.locator(".claraReply");
    await reply.waitFor();
    assert.equal(
      await reply.evaluate((el) => getComputedStyle(el).color),
      "rgb(255, 255, 255)",
    );
    await page
      .locator(".claraBottom")
      .evaluate((el) => el.scrollIntoView({ block: "end" }));
    assert.ok(
      await page.locator(".claraBottom").evaluate((el) => {
        const r = el.querySelector(".claraReply").getBoundingClientRect();
        const i = el.querySelector(".ideas").getBoundingClientRect();
        return r.top < i.top || (Math.abs(r.top - i.top) <= 8 && r.left < i.left);
      }),
    );
  }
  await shot("clara");
  await page
    .getByRole("button", { name: "Ajustes", exact: true })
    .first()
    .click();
  await page.locator(".linkedMail button").first().waitFor();
  await shot("accounts");
  await page
    .getByRole("button", { name: "Modo oscuro", exact: true })
    .first()
    .click();
  await shot("dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  assert.deepEqual(failures, []);
} finally {
  await closeStage();
}
