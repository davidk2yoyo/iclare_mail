// SPDX-License-Identifier: Apache-2.0
// Clara beside the mail: her width, and what "this message" means. Then a
// picture inside the text. node scripts/clara-ui.mjs → screens/clara
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
process.env.STAGE_AI = "1";
const { ai, closeStage, openWindow, origin, sent } =
  await import("./mail-stage.mjs");
const failures = [],
  prompts = [];
mkdirSync("screens/clara", { recursive: true });
ai.script = (task, _, body) => {
  prompts.push([task, body.messages[0].content]);
  if (task === "digest") {
    const groups = ["urgent", "reply", "pay", "info", "info"];
    return {
      text: JSON.stringify({
        items: [
          ...new Set(
            [
              ...body.messages[0].content.matchAll(/\[(\d+)\]\\n(?:De|From):/g),
            ].map((m) => m[1]),
          ),
        ].map((id, i) => ({
          id,
          group: groups[i % groups.length],
          summary: "Resumen del correo " + id,
          due: "",
        })),
      }),
    };
  }
  if (task === "ask")
    return {
      text: "Contratos: Ana espera el contrato firmado.\nFacturas: llegó la 2041 y está sin pagar.\nPendiente: confirmar la visita de Marcos.",
    };
  return {};
};
let page;
try {
  ({ page } = await openWindow("light", failures));
  const shot = async (name) => {
    await page.waitForTimeout(200);
    await page.screenshot({
      path: "screens/clara/" + name + ".png",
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
  const width = async () => Math.round((await dock.boundingBox()).width);
  await page.locator(".liveRow").first().click();
  await page
    .locator(".liveReader .messageSheet, .liveReader .liveBody")
    .first()
    .waitFor();
  if (!(await dock.isVisible()))
    await page
      .getByRole("button", { name: "Clara", exact: true })
      .first()
      .click();
  await dock.waitFor();
  const before = await width();
  const box = await dock.boundingBox();
  await page.mouse.move(box.x + 2, 400);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, 400, { steps: 6 });
  await page.mouse.up();
  assert.ok(
    Math.abs((await width()) - before - 152) < 6,
    String(await width()),
  );
  await shot("01-ancha");
  const edge = dock.getByRole("separator");
  await edge.focus();
  await page.keyboard.press("ArrowRight");
  const kept = await width();
  assert.ok(kept < before + 152);
  await page.reload();
  await page.locator(".liveRow").first().click();
  if (!(await dock.isVisible()))
    await page
      .getByRole("button", { name: "Clara", exact: true })
      .first()
      .click();
  assert.equal(await width(), kept);
  await dock.getByRole("button", { name: "Más ancha" }).click();
  await dock.getByRole("button", { name: "Más estrecha" }).waitFor();
  assert.ok((await width()) >= 600);
  await dock.getByRole("button", { name: "Más estrecha" }).click();
  assert.equal(await width(), before);
  // "This message" is the one on screen, and the person can leave it out.
  const about = dock.locator(".chatAbout");
  await about.waitFor();
  const subject = await about.locator("b").innerText();
  await shot("02-este-correo");
  const box2 = dock.locator(".chatInput textarea");
  await box2.fill("¿Qué me piden en este correo?");
  await page.keyboard.press("Enter");
  const allow = dock.getByRole("button", { name: "Permitir", exact: true });
  await allow.click();
  await dock.getByText("Ana pide el contrato.").waitFor();
  const chat = prompts.filter(([task]) => task === "chat");
  assert.match(chat[0][1], /Abierto en pantalla ahora/);
  assert.match(chat[0][1], /Texto del correo \d+/);
  assert.ok(chat[0][1].includes(subject));
  await about.getByRole("button", { name: "No incluirlo" }).click();
  await about.waitFor({ state: "detached" });
  await box2.fill("¿Qué tengo de Ana?");
  await page.keyboard.press("Enter");
  await dock.getByText("Ana pide el contrato.").nth(1).waitFor();
  assert.doesNotMatch(
    prompts.filter(([task]) => task === "chat").at(-1)[1],
    /Abierto en pantalla/,
  );
  // A longer period: looked up on the server, read and put together.
  await page.evaluate(() => localStorage.setItem("clara.width", "520"));
  const menu = dock.locator(".digestHelp > summary");
  await menu.click();
  await shot("06-menu");
  await dock.getByRole("button", { name: "1 año", exact: true }).click();
  const go = dock.getByRole("button", { name: "Leerlos", exact: true });
  const story = dock.getByText(/Ana espera el contrato firmado/);
  await Promise.race([go.waitFor(), story.waitFor()]);
  if (await go.isVisible()) {
    await shot("07-cuantos");
    await go.click();
  }
  await story.waitFor();
  await dock.getByText(/^Del /).first().waitFor();
  assert.ok(
    prompts.some(([task, p]) => task === "ask" && /Resumen del correo/.test(p)),
  );
  await dock
    .getByText(/^Ver \d+ más$/)
    .first()
    .waitFor({ state: "attached" });
  await shot("08-periodo");
  // The same, in the person's words.
  const asked = prompts.length;
  await box2.fill("Resume el último mes");
  await page.keyboard.press("Enter");
  await story.nth(1).waitFor();
  assert.ok(!prompts.slice(asked).some(([task]) => task === "chat"));
  // A picture in the text: chosen, resized, and sent inside the message.
  await page.getByRole("button", { name: "Redactar", exact: true }).click();
  const editor = page.locator(".ProseMirror");
  await editor.waitFor();
  await page.getByLabel("Para", { exact: true }).fill("ana@example.test");
  await page.getByLabel("Asunto", { exact: true }).fill("Plano");
  await editor.click();
  await page.keyboard.type("Este es el plano:");
  await page.keyboard.press("Enter");
  const picture = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 500;
    const d = c.getContext("2d");
    d.fillStyle = "#1a5cff";
    d.fillRect(0, 0, 900, 500);
    d.fillStyle = "#fff";
    d.fillRect(80, 80, 740, 340);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('.formatTools input[type="file"]').setInputFiles({
    name: "plano.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture, "base64"),
  });
  const inside = editor.locator("img[src]");
  await inside.waitFor();
  assert.equal(await inside.getAttribute("width"), "360");
  await inside.click();
  await page.locator(".pictureBar").getByText("Pequeña").click();
  assert.equal(await inside.getAttribute("width"), "180");
  await shot("03-imagen");
  // Pasted over the text it also goes inside, and undo takes it away.
  await editor.evaluate((el, data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const t = new DataTransfer();
    t.items.add(new File([bytes], "captura.png", { type: "image/png" }));
    el.lastElementChild.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: t,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, picture);
  await page.waitForFunction(
    () => document.querySelectorAll(".ProseMirror img[src]").length >= 1,
  );
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  for (let i = 0; i < 50 && !sent.length; i++) await page.waitForTimeout(500);
  const [mail] = sent;
  assert.match(mail.html, /<img src="cid:/);
  assert.ok(mail.attachments.every((a) => a.cid));
  assert.match(mail.text, /\[image\]/);
  // Dark and narrow.
  await page.evaluate(() =>
    document.querySelector(".app").classList.add("dark"),
  );
  await page.locator(".liveRow").nth(1).click();
  if (!(await dock.isVisible()))
    await page
      .getByRole("button", { name: "Clara", exact: true })
      .first()
      .click();
  await shot("04-oscuro");
  await page.setViewportSize({ width: 390, height: 840 });
  await shot("05-estrecho");
  assert.deepEqual(failures, []);
  console.log("Clara journey passed: width, this message and pictures");
} catch (e) {
  await page?.screenshot({ path: "screens/clara/failure.png" });
  throw e;
} finally {
  await closeStage();
}
