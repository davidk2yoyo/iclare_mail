// SPDX-License-Identifier: Apache-2.0
// Writes a reply, opens another message and checks that no word is lost. The
// reply goes on in its own window, like a new message. Nothing is really sent.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import {
  app,
  ask,
  closeStage,
  openWindow,
  origin,
  sent,
} from "./mail-stage.mjs";

const failures = [];
mkdirSync("screens/reply", { recursive: true });
const words = "Texto que no quiero perder";
try {
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(9000);
  page
    .context()
    .on("page", (p) =>
      p.on("pageerror", (e) => failures.push("window " + e.message)),
    );
  // The installed app on Windows says whether it opens its own windows.
  await page.context().addInitScript((secret) => {
    window.__iclareWindows = false;
    window.__iclareLaunch = secret;
  }, "ab".repeat(32));
  await page.goto(origin);
  await page.locator(".accountPicker select").selectOption("*");
  const row = (text) => page.locator(".liveRow", { hasText: text }).first();
  const open = page.locator(".liveEditor[open]");
  const named = (where, name) =>
    where.getByRole("button", { name, exact: true }).first();
  const windows = () => page.context().pages().length;
  async function reply(to, text) {
    await row(to).click();
    await page.locator(".liveReader h2", { hasText: to }).waitFor();
    await named(page.locator(".liveReader"), "Responder").click();
    await open.waitFor();
    if (!text) return;
    await open.locator(".ProseMirror").click();
    await page.keyboard.type(text);
  }
  async function aside(action) {
    const next = page.waitForEvent("popup");
    await action();
    const win = await next;
    win.setDefaultTimeout(9000);
    await win.locator(".detached .ProseMirror").waitFor();
    await open.waitFor({ state: "detached" });
    return win;
  }
  const body = (win) => win.locator(".ProseMirror").innerText();
  const gone = (win) => (win.isClosed() ? 0 : win.waitForEvent("close"));

  // At once, before anything was saved, and with a time and a file chosen.
  await reply("Presupuesto de la", words);
  await open.locator(".composeTools input[type=file]").setInputFiles({
    name: "nota.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("ejemplo"),
  });
  await open.locator(".filePill").waitFor();
  await open.locator(".composeTools summary").click();
  await open.getByLabel("Programar").fill("2099-01-02T10:30");
  // Asking to reply again keeps the same one.
  await named(page.locator(".liveReader"), "Responder").click();
  assert.equal((await body(open)).trim(), words);
  const one = await aside(() => row("Notas de la reunión").click());
  assert.equal((await body(one)).trim(), words);
  await one.locator(".filePill", { hasText: "nota.txt" }).waitFor();
  await one.locator(".composeTools", { hasText: "2099-01-02" }).waitFor();
  assert.match(
    await one.getByLabel("Asunto", { exact: true }).inputValue(),
    /Presupuesto de la/,
  );
  // The app is free: the other message can be read and answered.
  await page.locator(".liveReader h2", { hasText: "Notas de la" }).waitFor();
  await page.screenshot({ path: "screens/reply/app.png" });
  await one.screenshot({ path: "screens/reply/ventana.png" });
  await reply("Notas de la reunión", "Otra respuesta");
  assert.equal((await body(one)).trim(), words);
  // Leaving for Settings is leaving the message too.
  const two = await aside(() => named(page, "Ajustes").click());
  assert.equal((await body(two)).trim(), "Otra respuesta");

  // Closing without more changes asks. Nothing is thrown away in silence.
  const shut = (win) =>
    win.evaluate(() => window.dispatchEvent(new Event("iclare-close")));
  await shut(one);
  let closed = gone(one);
  await named(one, "Guardar borrador").click();
  await closed;
  await shut(two);
  closed = gone(two);
  await named(two, "Descartar").click();
  await closed;
  const inbox = await app.request(
    new Request(origin + "/api/mail/inbox", { headers: { "x-iclare": "1" } }),
  );
  const { accounts } = await inbox.json();
  const { id } = accounts.find((a) => a.kind === "smtp");
  const kept = async () => {
    const { items } = await ask("outgoing", { id, op: "list" });
    const forms = [];
    for (const { key } of items)
      forms.push(await ask("outgoing", { id, op: "get", composeId: key }));
    return forms.map((v) => v.text.trim());
  };
  assert.deepEqual(await kept(), [words]);

  // A reply with nothing written leaves no window and no draft behind.
  await page.goto(origin);
  await page.locator(".accountPicker select").selectOption("*");
  await reply("Factura 2041");
  await page.waitForTimeout(900);
  const before = windows();
  await row("Confirmamos la visita").click();
  await open.waitFor({ state: "detached" });
  await page.waitForTimeout(600);
  assert.equal(windows(), before);
  assert.deepEqual(await kept(), [words]);

  // Accepting an idea from Clara moves the first reply, with its words.
  await reply("Factura 2041", "La primera");
  const first = page.waitForEvent("popup");
  await page.locator(".claraBottom").getByText("Confirmar").first().click();
  const three = await first;
  await three.locator(".detached .ProseMirror").waitFor();
  assert.equal((await body(three)).trim(), "La primera");
  await open.waitFor();
  assert.notEqual((await body(open)).trim(), "La primera");
  await shut(three);
  closed = gone(three);
  await named(three, "Descartar").click();
  await closed;
  await named(open, "Cerrar").click();
  await open.waitFor({ state: "detached" });

  // When no window can open, the words stay in front of the person.
  await page.evaluate(() => (window.open = () => null));
  await reply("Factura 2041", "Sin ventana");
  await row("Notas de la reunión").click();
  await page.locator(".liveEditor:modal").waitFor();
  assert.equal((await body(open)).trim(), "Sin ventana");
  await page.keyboard.press("Escape");
  await named(open, "Descartar").click();
  await open.waitFor({ state: "detached" });
  assert.deepEqual(await kept(), [words]);
  assert.equal(sent.length, 0);

  // Leaving while it can still be undone neither stops it nor sends it twice.
  await page.evaluate(() => (localStorage.undoSeconds = "3"));
  await reply("Factura 2041", "Ya va de camino");
  await named(open, "Enviar").click();
  await open.getByText("Deshacer", { exact: true }).waitFor();
  await row("Notas de la reunión").click();
  await open.waitFor({ state: "detached" });
  await page.getByText("El envío continúa", { exact: false }).waitFor();
  for (let i = 0; i < 40 && !sent.length; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(1500);
  assert.deepEqual(
    sent.map((m) => m.text.trim().split("\n")[0]),
    ["Ya va de camino"],
  );
  assert.deepEqual(failures, []);
  console.log("Reply journey passed: nothing written is lost");
} finally {
  await closeStage();
}
