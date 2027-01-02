// SPDX-License-Identifier: Apache-2.0
// The calendar inside the app: an invitation answered from the mail, a date
// found in a message, Clara, today beside the mail, reminders and the views.
// node scripts/calendar-ui.mjs → screens/calendar-app
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
process.env.STAGE_AI = "1";
process.env.STAGE_CALENDAR = "1";
const { ai, ask, closeStage, openWindow, origin, sent } =
  await import("./mail-stage.mjs");
const failures = [],
  prompts = [];
const day = 86400000;
mkdirSync("screens/calendar-app", { recursive: true });
const ymd = (ms) => {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
};
const turn = (v) => ({ text: JSON.stringify({ answer: "", ...v }) });
ai.script = (task, _, body) => {
  const text = body.messages[0].content;
  prompts.push([task, text]);
  if (/Prepárame «/.test(text))
    return turn({ answer: "Hablasteis del plan. Falta la cifra final." });
  const moving = /Cambia la revisión/.test(text);
  if (task !== "chat") return {};
  if (!moving && !/Calendario del/.test(text))
    return turn({
      agenda: { since: ymd(Date.now()), before: ymd(Date.now() + 7 * day) },
    });
  if (!moving)
    return turn({ answer: "El más próximo es la revisión del plan con Ana." });
  if (!/Calendario del/.test(text))
    return turn({
      agenda: { since: ymd(Date.now()), before: ymd(Date.now() + 7 * day) },
    });
  const code = /(E\d+) \|[^\n\\]*Revisión del plan/.exec(text)?.[1];
  return turn({
    answer: "Te propongo moverla.",
    events: [{ do: "change", code, time: "17:30" }],
  });
};
const list = () =>
  ask("calendar", {
    op: "list",
    from: Date.now() - 2 * day,
    to: Date.now() + 30 * day,
  });
let page, context;
const began = Date.now();
const shot = async (name) => {
  if (process.env.TIMES) console.log(name, Date.now() - began);
  await page.waitForTimeout(250);
  await page.screenshot({
    path: "screens/calendar-app/" + name + ".png",
    animations: "disabled",
  });
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  if (wide > 0) failures.push(name + " overflows " + wide);
};
const rail = (name) =>
  page.locator(".folderRail").getByText(name, { exact: true }).first().click();
const mail = (subject) =>
  page.locator(".liveRow", { hasText: subject }).first().click();
const account = () =>
  page
    .locator(".accountPicker select")
    .selectOption({ label: "alex@example.test" });
try {
  ({ page, context } = await openWindow("light", failures));
  await page.goto(origin);
  await account();
  await rail("Entrada");
  const clara = page.locator("#claraDock");
  if (await clara.isVisible())
    await page.getByRole("button", { name: "Minimizar Clara" }).click();

  // An invitation: one click answers it and tells only the organizer.
  await mail("Invitación: Revisión del plan");
  const card = page.locator(".inviteCard");
  await card.getByText("Organiza Ana Ruiz").waitFor();
  await shot("01-invitacion");
  await card.getByRole("button", { name: "Sí" }).click();
  await card.getByText("En tu calendario.").waitFor();
  let [e] = (await list()).entries;
  assert.deepEqual([e.title, e.answer], ["Revisión del plan", "yes"]);

  // A date in a message: asked, added, and taken back.
  await mail("Presupuesto de la campaña");
  const chip = page.locator(".dateChip");
  await chip.getByText("¿Lo pongo en el calendario?").waitFor();
  await shot("02-fecha");
  await chip.getByRole("button", { name: "Poner en el calendario" }).click();
  await chip.getByText("En tu calendario", { exact: true }).waitFor();
  assert.equal((await list()).entries.length, 2);
  await chip.getByRole("button", { name: "Deshacer" }).click();
  await chip.getByText("Deshecho").waitFor();
  assert.equal((await list()).entries.length, 1);

  // Today beside the mail, and a new event from there.
  await page.getByRole("button", { name: "Agenda de hoy" }).click();
  const dock = page.locator(".agendaDock");
  await dock.waitFor();
  await dock.getByRole("button", { name: "Añadir a este día" }).click();
  const form = page.locator("dialog[open]");
  await form.locator("input").first().fill("Comida con Marta");
  await form.getByLabel("Invitados").fill("marta@example.test, marta");
  await form.getByRole("button", { name: /Guardar|Crear/ }).click();
  await form.getByText("Revisa esta dirección: marta").waitFor();
  await form.getByLabel("Invitados").fill("marta@example.test");
  await shot("03-nuevo");
  await form.getByRole("button", { name: /Guardar|Crear/ }).click();
  // Nobody is told before seeing exactly who and from where.
  const review = page.locator(".agendaAsk");
  await review
    .getByText("marta@example.test · desde alex@example.test")
    .waitFor();
  await shot("03-invitar");
  await review.getByRole("button", { name: "Guardar y enviar" }).click();
  await dock.getByText("Comida con Marta").waitFor();
  await shot("04-junto-al-correo");

  // Clara takes the place of the agenda. A reminder needs no model.
  await page.getByRole("button", { name: "Clara", exact: true }).click();
  await dock.waitFor({ state: "detached" });
  const box = clara.locator(".chatInput textarea");
  const say = async (text) => {
    await box.fill(text);
    await box.press("Enter");
  };
  await say("Recuérdame llamar a Ana mañana a las 9:00");
  const offer = clara.locator(".agendaOffer").last();
  await offer.getByText("Llamar a Ana").waitFor();
  assert.equal(prompts.length, 0);
  await offer.getByRole("button", { name: "Poner en el calendario" }).click();
  await offer.getByText("En tu calendario").waitFor();
  const allow = clara.getByRole("button", { name: "Permitir" });
  await say("¿Y qué tengo esta semana?");
  await clara
    .getByText("El más próximo es la revisión")
    .or(allow)
    .first()
    .waitFor();
  if (await allow.isVisible()) await allow.click();
  await clara.getByText("El más próximo es la revisión").waitFor();
  const seen = prompts.at(-1)[1];
  assert.match(seen, /Revisión del plan/);
  assert.match(seen, /Llamar a Ana/);
  await say("Cambia la revisión del plan a las 17:30");
  await clara.getByText("Te propongo moverla.").waitFor();
  await shot("05-clara");
  await clara
    .locator(".agendaOffer")
    .last()
    .getByRole("button", { name: "Cambiarlo" })
    .click();
  await clara.getByText("Cambiado").waitFor();
  e = (await list()).entries.find((x) => x.title === "Revisión del plan");
  assert.equal(new Date(e.time.start).getHours(), 17);
  assert.equal(new Date(e.time.start).getMinutes(), 30);

  // The whole calendar.
  await page.getByRole("button", { name: "Minimizar Clara" }).click();
  await rail("Calendario");
  const space = page.locator(".agendaSpace");
  await space.getByText("Comida con Marta").first().waitFor();
  await shot("06-semana");
  for (const [name, file] of [
    ["Mes", "07-mes"],
    ["Día", "08-dia"],
    ["Lista", "09-lista"],
  ]) {
    await space.getByRole("button", { name, exact: true }).first().click();
    await shot(file);
  }
  await space.getByText("Llamar a Ana").first().click();
  await shot("10-detalle");
  await page.keyboard.press("Escape");

  // Clara prepares a meeting with what was said before.
  await space.getByText("Revisión del plan").first().click();
  await page.getByRole("button", { name: "Prepararla" }).click();
  await clara.getByText("Falta la cifra final").waitFor();
  assert.match(
    prompts.at(-1)[1],
    /Prepárame «Revisión del plan».*ana@example.test/,
  );
  await shot("10-preparar");
  await page.getByRole("button", { name: "Minimizar Clara" }).click();

  // A reminder whose time has come, marked as done.
  await ask("calendar", {
    op: "save",
    draft: {
      title: "Enviar el informe",
      kind: "reminder",
      time: {
        allDay: false,
        start: Date.now(),
        end: Date.now(),
        zone: "UTC",
      },
      calendar: "mine",
      alerts: [0],
    },
  });
  await page.evaluate(() => window.dispatchEvent(new Event("iclare-agenda")));
  const alerts = page.locator(".agendaAlerts");
  await alerts.getByText("Enviar el informe").waitFor();
  await shot("11-aviso");
  await alerts
    .locator("section", { hasText: "Enviar el informe" })
    .getByRole("button", { name: "Hecho" })
    .click();
  await alerts.getByText("Enviar el informe").waitFor({ state: "detached" });

  // Calendars by link: this computer is never an address.
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("iclare-agenda-open", { detail: { settings: true } }),
    ),
  );
  const setup = page.locator(".agendaSetup");
  await setup.getByText("¿Dónde está ese enlace?").click();
  await setup
    .getByLabel("Enlace del calendario")
    .fill("https://127.0.0.1/privado.ics");
  await setup.getByRole("button", { name: "Añadir" }).click();
  await setup.getByText(/Pega un enlace que empiece/).waitFor();
  await shot("12-ajustes");
  // The organizer got one answer, and nobody else heard anything.
  for (let i = 0; i < 60 && sent.length < 2; i++)
    await page.waitForTimeout(250);
  assert.deepEqual(sent.map((m) => [m.to.join(), m.icalEvent.method]).sort(), [
    ["ana@example.test", "REPLY"],
    ["marta@example.test", "REQUEST"],
  ]);
  await context.close();

  for (const [theme, lang, size] of [
    ["dark", "en", { width: 1360, height: 860 }],
    ["dark", "es", { width: 390, height: 844 }],
  ]) {
    ({ page, context } = await openWindow(theme, failures, { viewport: size }));
    await page.addInitScript((l) => (localStorage.lang = l), lang);
    await page.goto(origin);
    const name = (lang === "en" ? "en-" : "movil-") + theme;
    await account();
    if (size.width > 760) {
      await rail("Inbox");
      await mail("Invitación: Revisión del plan");
      await page.locator(".inviteCard h3").waitFor();
      await shot(name + "-invitacion");
      await rail("Calendar");
    } else
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent("iclare-agenda-open", { detail: {} }),
        ),
      );
    await page.locator(".agendaSpace").waitFor();
    await page.waitForTimeout(600);
    await shot(name + "-calendario");
    await context.close();
  }
  assert.deepEqual(failures, []);
  console.log("calendar ok");
} catch (e) {
  await page
    ?.screenshot({ path: "screens/calendar-app/fallo.png" })
    .catch(() => {});
  throw e;
} finally {
  await closeStage();
}
