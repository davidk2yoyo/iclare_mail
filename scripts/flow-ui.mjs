// Automations as a person uses them: choose, draw, test, switch on, approve.
// node scripts/flow-ui.mjs → screens/flow
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { closeStage, openWindow, origin, servers } from "./mail-stage.mjs";
const failures = [];
mkdirSync("screens/flow", { recursive: true });
async function journey(theme, act) {
  const { context, page } = await openWindow(theme, failures);
  page.setDefaultTimeout(18000);
  const shot = async (name) => {
    await page.waitForTimeout(140);
    await page.screenshot({
      path: "screens/flow/" + theme + "-" + name + ".png",
      animations: "disabled",
      timeout: 30000,
    });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    if (wide > 0) failures.push(theme + " " + name + " overflows " + wide);
  };
  await page.goto(origin, { timeout: 30000 });
  const picker = page.locator(".accountPicker select");
  await picker.selectOption({ label: "alex@example.test" });
  await page.locator(".spacePrompt").waitFor();
  const flows = page.locator(".flows");
  const button = (name, inside = flows) =>
    inside.getByRole("button", { name, exact: true }).first();
  const block = (name) =>
    flows.locator(".flowBlock", { hasText: name }).first();
  try {
    await act({ page, shot, flows, button, block });
  } catch (e) {
    await shot("failure");
    throw e;
  }
  await context.close();
}
const light = async ({ page, shot, flows, button, block }) => {
  const rail = page.locator(".folderRail");
  await shot("01-inicio");
  assert.equal(await rail.getByText("Agentes", { exact: true }).count(), 0);
  await rail.getByText("Automatizaciones", { exact: true }).click();
  await flows.locator(".flowIdeas:not(.blockList)").waitFor();
  await shot("02-vacia");
  // An idea opens as a drawing. Every block is changed with buttons.
  await button(/Que no se me pase una factura/).click();
  await block("¿Dice factura o invoice?").waitFor();
  await shot("03-factura");
  await block("Avisarme 3 días antes").click();
  await button("Más").click();
  await block("Avisarme 4 días antes").waitFor();
  // A folder that does not exist blocks it until it is created right there.
  await flows
    .locator('.flowLane[aria-label$="Sí"] .flowWire[data-last] button')
    .click();
  await shot("04-paleta");
  await flows
    .locator(".flowPanel")
    .getByRole("button", { name: "Mover a una carpeta" })
    .click();
  assert.ok(await button("Activar").isDisabled());
  await flows.locator(".flowPanel select").selectOption("+");
  await flows.getByLabel("Carpeta nueva").fill("Pagos");
  await button("Crear").click();
  await block("Mover a Pagos").waitFor();
  // The other way does something too.
  await flows
    .locator('.flowLane[aria-label$="No"] .flowWire[data-last] button')
    .click();
  await flows
    .locator(".flowPanel")
    .getByRole("button", { name: "Preguntar algo" })
    .click();
  await shot("05-pregunta");
  const words = flows.getByLabel("Alguna de estas palabras");
  await words.fill("visita");
  await words.press("Enter");
  await flows
    .locator('.flowLane[aria-label$="visita? Sí"] .flowWire[data-last] button')
    .click();
  await flows
    .locator(".flowPanel")
    .getByRole("button", { name: "Destacarlo" })
    .click();
  await shot("06-dos-caminos");
  // Taking a step away and bringing it back.
  await button("Quitar paso").click();
  await block("Destacarlo").waitFor({ state: "detached" });
  await button("Deshacer cambio").click();
  await block("Destacarlo").waitFor();
  // The test follows a real message and touches nothing.
  await button("Probar con un correo").click();
  await button("Probar").click();
  await flows.getByText("Esto es lo que pasaría").waitFor();
  assert.equal(await block("Mover a Pagos").getAttribute("data-way"), "on");
  assert.equal(await block("Destacarlo").getAttribute("data-way"), "off");
  await shot("07-prueba");
  const option = await flows
    .locator(".flowTry option", { hasText: "visita" })
    .getAttribute("value");
  await flows.locator(".flowTry select").selectOption(option);
  await button("Probar").click();
  await flows.getByText("Esto es lo que pasaría").waitFor();
  assert.equal(await block("Destacarlo").getAttribute("data-way"), "on");
  await shot("08-otro-camino");
  // Once, on this message, and then for good.
  await button("Hacerlo ya con este correo").click();
  await button(/^Aprobar: Destacarlo/).waitFor();
  await shot("09-actividad");
  await button(/^Aprobar: Destacarlo/).click();
  await button("Deshacer").waitFor();
  await button("Mis automatizaciones").click();
  await button(/Que no se me pase una factura/).click();
  await button("Activar").click();
  const card = flows.locator(".flowCard");
  await card.waitFor();
  assert.match(await card.innerText(), /si dice factura o invoice/);
  await shot("10-lista");
  const toggle = card.getByRole("switch");
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  await toggle.click();
  await card.getByText("En pausa").waitFor();
  await toggle.click();
  await card.getByText(/Hoy/).waitFor();
  // Without AI a sentence keeps its day and hour.
  await flows
    .getByLabel("¿Qué quieres que se haga solo?")
    .fill("Cada lunes a las 8 hazme un resumen");
  await button("Dibujarlo").click();
  await block("Cada lunes a las 08:00").waitFor();
  await block("Hacerme un resumen").waitFor();
  await button("Guardar en pausa").click();
  await card.nth(1).waitFor();
  assert.equal(
    await card.nth(1).getByRole("switch").getAttribute("aria-checked"),
    "false",
  );
  // What is not said is asked, and it never means every message.
  await flows
    .getByLabel("¿Qué quieres que se haga solo?")
    .fill("Destaca los correos de mis clientes");
  await button("Dibujarlo").click();
  await flows.getByText("¿Para qué correos es?").waitFor();
  assert.ok(await button("Activar").isDisabled());
  await shot("11-falta");
  await button("Automatizaciones").click();
  await card.first().getByRole("button", { name: "Quitar" }).click();
  await card.nth(1).waitFor({ state: "detached" });
};
const dark = async ({ page, shot, flows, button, block }) => {
  await page.getByRole("button", { name: /Mis clientes, primero/ }).click();
  await flows.getByText("Di qué correos").waitFor();
  await shot("01-clientes");
  const who = flows.getByLabel("Nombre o dirección");
  await who.fill("luc");
  await button("lucia@example.test").click();
  await block("¿Es de lucia@example.test?").waitFor();
  await shot("02-remitente");
  await block("Cuando llegue un correo").click();
  await button("Un día y una hora").click();
  await button("lunes").click();
  await block("Cada lunes y viernes a las 09:00").waitFor();
  await shot("03-cuando");
  // The same drawing in a narrow window, and from the side panel.
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("04-estrecha");
  await block("Preparar una respuesta").click();
  await flows.getByLabel(/¿Qué debe decir/).waitFor();
  await shot("05-estrecha-opciones");
  await page.setViewportSize({ width: 1360, height: 860 });
  await button("Automatizaciones").click();
  await shot("06-ideas");
};
await Promise.all([journey("light", light), journey("dark", dark)]);
await closeStage();
assert.deepEqual(failures, []);
console.log("Automation journey passed · screens/flow");
