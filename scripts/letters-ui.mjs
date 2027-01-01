// SPDX-License-Identifier: Apache-2.0
// A list pasted to Clara becomes one message for each person, read and
// approved once. node scripts/letters-ui.mjs → screens/letters
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
process.env.STAGE_AI = "1";
const { ai, closeStage, openWindow, origin, sent } =
  await import("./mail-stage.mjs");
const failures = [],
  prompts = [];
mkdirSync("screens/letters", { recursive: true });
ai.script = (task, _, body) => {
  prompts.push(body.messages[0].content);
  return {};
};
let page;
try {
  ({ page } = await openWindow("light", failures));
  const shot = async (name) => {
    await page.waitForTimeout(250);
    await page.screenshot({
      path: "screens/letters/" + name + ".png",
      animations: "disabled",
    });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (wide > 0) failures.push(name + " overflows " + wide);
  };
  await page.goto(origin);
  await page
    .locator(".accountPicker select")
    .selectOption({ label: "alex@example.test" });
  await page
    .locator(".folderRail")
    .getByText("Entrada", { exact: true })
    .click();
  const dock = page.locator("#claraDock");
  await page.locator(".liveRow").first().waitFor();
  if (!(await dock.isVisible()))
    await page
      .getByRole("button", { name: "Clara", exact: true })
      .first()
      .click();
  await dock
    .locator(".chatInput textarea")
    .fill(
      "Escribe un mensaje de Navidad para estos clientes\nMarta Gil, Norte SL, marta@example.test\nLuis Paz, , luis@example.test\nsolo@example.test\nmarta@example.test",
    );
  await page.keyboard.press("Enter");
  const box = page.locator("dialog.letters[open]");
  await box.waitFor();
  const tap = (name, exact = true) =>
    box.getByRole("button", { name, exact }).click();
  assert.equal(await box.locator(".letterPeople li").count(), 3);
  assert.equal(
    await box.getByLabel("Dile a Clara qué escribir").inputValue(),
    "Escribe un mensaje de Navidad para estos clientes",
  );
  await tap("Escribirlo");
  const allow = page.getByRole("button", { name: "Permitir", exact: true });
  const subject = box.getByLabel("Asunto", { exact: true });
  await Promise.race([
    allow.waitFor().then(() => allow.click()),
    page.waitForFunction(
      () =>
        document
          .querySelector(".letters .ProseMirror")
          ?.textContent.includes("Navidad") ||
        document
          .querySelector(".letters .ProseMirror")
          ?.textContent.includes("fiestas"),
    ),
  ]);
  await box.locator(".ProseMirror", { hasText: "felices fiestas" }).waitFor();
  assert.match(await subject.inputValue(), /Feliz Navidad/);
  // The AI never saw the list.
  assert.ok(prompts.length);
  for (const p of prompts) assert.doesNotMatch(p, /Marta|Luis|Norte|@example/);
  // Missing data is named and stops the review until the person decides.
  const review = box.getByRole("button", { name: /^Revisar/ });
  assert.ok(await review.isDisabled());
  await box.getByText(/2 sin empresa/).waitFor();
  await shot("01-lista");
  await box.getByLabel(/sin empresa/).fill("tu equipo");
  await box.getByLabel("Nombre 3", { exact: true }).fill("Sole Mar");
  assert.ok(await review.isEnabled());
  await box.getByLabel("Nombre para guardarlo").fill("Navidad");
  await tap("Guardar");
  await box.getByText("Guardado para volver a usarlo.").waitFor();
  await box.locator(".letterModels").getByText("Navidad").waitFor();
  await review.click();
  const paper = box.locator("article");
  await paper.getByText("Hola Marta Gil:").waitFor();
  await paper.getByText(/a ti y a Norte SL/).waitFor();
  await tap("Siguiente");
  await paper.getByText("Hola Luis Paz:").waitFor();
  await paper.getByText(/a ti y a tu equipo/).waitFor();
  assert.equal(await paper.locator("h3").innerText(), "Feliz Navidad, Luis");
  await shot("02-revision");
  await page.evaluate(() =>
    document.querySelector(".app").classList.add("dark"),
  );
  await shot("03-oscuro");
  await page.setViewportSize({ width: 390, height: 840 });
  await shot("04-estrecho");
  await tap("Volver a editar");
  await shot("05-estrecho-lista");
  await page.setViewportSize({ width: 1360, height: 860 });
  await review.click();
  assert.equal(sent.length, 0);
  await tap("Aprobar y enviar 3");
  await box.getByText(/Van saliendo uno a uno/).waitFor();
  const run = box.locator(".letterRun");
  await run.getByText("0 de 3 enviados").waitFor();
  await shot("06-saliendo");
  // The first leaves alone. The rest are stopped and stay stopped.
  for (let i = 0; i < 60 && !sent.length; i++) await page.waitForTimeout(500);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ["marta@example.test"]);
  assert.match(sent[0].text, /Hola Marta Gil:/);
  assert.doesNotMatch(sent[0].text, /\{\{/);
  await run.locator("summary").click();
  await run.getByRole("button", { name: "Detener los que faltan" }).click();
  await run.getByText(/1 de 3 enviados · 2 detenidos/).waitFor();
  await shot("07-detenidos");
  await page.waitForTimeout(21000);
  assert.equal(sent.length, 1);
  await box.getByRole("button", { name: "Cerrar", exact: true }).click();
  await box.waitFor({ state: "detached" });
  // From Compose, with what was already written.
  await page.getByRole("button", { name: "Redactar", exact: true }).click();
  await page.getByLabel("Asunto", { exact: true }).fill("Nuevo horario");
  await page.locator(".ProseMirror").click();
  await page.keyboard.type("Abrimos a las 8.");
  await shot("09-redactar");
  await page.getByRole("button", { name: "Uno para cada persona" }).click();
  await box.locator(".ProseMirror", { hasText: "Abrimos a las 8." }).waitFor();
  assert.equal(await subject.inputValue(), "Nuevo horario");
  await box.locator('input[type="file"][accept*="csv"]').setInputFiles({
    name: "clientes.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Nombre;Correo;Ciudad\nEva;eva@example.test;Cali"),
  });
  assert.equal(
    await box.getByLabel("Nombre 1", { exact: true }).inputValue(),
    "Eva",
  );
  await box.getByRole("button", { name: "ciudad", exact: true }).waitFor();
  await shot("08-desde-redactar");
  assert.deepEqual(failures, []);
  console.log("Letters journey passed: list, model, review, approval and stop");
} catch (e) {
  await page?.screenshot({ path: "screens/letters/failure.png" });
  console.error(failures);
  throw e;
} finally {
  await closeStage();
}
