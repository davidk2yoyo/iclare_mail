// Pictures of the automations for the website, from the real window.
// node scripts/web-shots.mjs → website/public/assets/shot-*.webp and og-*.jpg
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
if (!process.env.WEB_LANG) {
  // Each language has its own mailbox and process.
  const all = ["es", "en"].map(
    (WEB_LANG) =>
      new Promise((done) =>
        spawn(process.execPath, [fileURLToPath(import.meta.url)], {
          env: { ...process.env, WEB_LANG },
          stdio: "inherit",
        }).on("exit", done),
      ),
  );
  assert.deepEqual(await Promise.all(all), [0, 0]);
  await import("./web-card.mjs");
  process.exit();
}
const lang = process.env.WEB_LANG;
const { ask, closeStage, openWindow, origin, servers } =
  await import("./mail-stage.mjs");
const { arrivals, words } = await import("./web-scene.mjs");
const w = words[lang],
  t = (es, en) => (lang === "en" ? en : es);
const out = new URL("../website/public/assets/", import.meta.url);
const failures = [];
const { context, page } = await openWindow("light", failures, {
  viewport: { width: 1440, height: 2000 },
  deviceScaleFactor: 2,
});
const flows = page.locator(".flows");
const button = (name) =>
  flows.getByRole("button", { name, exact: true }).first();
const lane = (side, n = 0) =>
  flows
    .locator(`.flowLane:has(> .flowSide[data-side=${side}])`)
    .nth(n)
    .locator(":scope > .flowWire[data-last] button");
const palette = (name) =>
  flows.locator(".flowOptionsPanel").getByRole("button", { name });
/** Both themes, as WebP and no wider than what the page shows. */
async function shot(name, place, width) {
  await page.mouse.move(0, 0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((newValue) => {
      localStorage.theme = newValue;
      dispatchEvent(new StorageEvent("storage", { key: "theme", newValue }));
    }, theme);
    await page.waitForTimeout(350);
    const png = await place.screenshot({ animations: "disabled" });
    const made = await context.newPage();
    const [data, w2, h2] = await made.evaluate(
      async ([src, width]) => {
        const img = await createImageBitmap(
          await (await fetch("data:image/png;base64," + src)).blob(),
        );
        const c = document.createElement("canvas");
        c.width = Math.min(width, img.width);
        c.height = Math.round((img.height * c.width) / img.width);
        const x = c.getContext("2d");
        x.imageSmoothingQuality = "high";
        x.drawImage(img, 0, 0, c.width, c.height);
        return [
          c.toDataURL("image/webp", 0.86).split(",")[1],
          c.width,
          c.height,
        ];
      },
      [png.toString("base64"), width],
    );
    await made.close();
    const bytes = Buffer.from(data, "base64");
    writeFileSync(
      new URL(["shot", name, lang, theme].join("-") + ".webp", out),
      bytes,
    );
    console.log(name, lang, theme, w2 + "×" + h2, bytes.length);
  }
}
try {
  await page.goto(origin);
  const picker = page.locator(".accountPicker select");
  await picker.selectOption({ label: "alex@example.test" });
  const id = await picker.inputValue();
  const home = () =>
    page
      .locator(".folderRail")
      .getByText(t("Automatizaciones", "Automations"), { exact: true })
      .click();
  await home();
  // An invoice has its way. A newsletter has another one.
  await flows.locator(".flowIdeas:not(.blockList) button").first().click();
  // One word is enough to follow the picture.
  await flows.locator(".flowBlock").nth(1).click();
  await button(t("Quitar invoice", "Remove factura")).click();
  await lane("yes").click();
  await palette(t("Mover a una carpeta", "Move to a folder")).click();
  await flows.locator(".flowOptionsPanel option", { hasText: w.pay }).waitFor({
    state: "attached",
  });
  await flows.locator(".flowOptionsPanel select").selectOption(w.pay);
  await lane("no").click();
  await palette(t("Preguntar algo", "Ask something")).click();
  const say = flows.locator(".flowWords input").first();
  await say.fill(w.ask);
  await say.press("Enter");
  await lane("yes", 1).click();
  await palette(t("Archivarlo", "Archive it")).click();
  await flows.locator(".flowPanelHead button").click();
  await button(t("Probar con un correo", "Test with a message")).click();
  const option = flows.locator(".flowTry option", { hasText: w.invoice });
  await flows
    .locator(".flowTry select")
    .selectOption(await option.first().getAttribute("value"));
  await button(t("Probar", "Test")).click();
  await flows.locator(".flowResult").waitFor();
  await flows.locator(".flowBlock", { hasText: "3" }).first().click();
  await shot("flow", flows.locator(".flowSpace"), 1640);
  await flows.locator(".flowPanelHead button").click();
  await page.setViewportSize({ width: 430, height: 2000 });
  await shot("flow-small", flows.locator(".flowSpace"), 780);
  await page.setViewportSize({ width: 1440, height: 2000 });
  await button(t("Activar", "Turn on")).click();
  await flows.locator(".flowCard").waitFor();
  // Two more, and then the mail arrives.
  await flows.locator(".flowIdeas:not(.blockList) button").nth(1).click();
  await say.fill(w.client);
  await say.press("Enter");
  await button(t("Activar", "Turn on")).click();
  await flows.locator(".flowCard").nth(1).waitFor();
  await flows.locator(".flowAsk input").fill(w.weekly);
  await flows.locator(".flowAsk .primary").click();
  await button(t("Activar", "Turn on")).click();
  await flows.locator(".flowCard").nth(2).waitFor();
  const inbox = servers["alex@example.test"].boxes.get("INBOX");
  for (const m of arrivals(lang))
    inbox.messages.push({ ...m, uid: inbox.next++ });
  await ask("sync", { id });
  await flows
    .getByText(t(/^Hoy: /, /^Today: /))
    .first()
    .waitFor();
  await page.setViewportSize({ width: 700, height: 1150 });
  await shot("list", flows.locator(".flowList"), 1200);
  await flows.locator(".flowViews button").nth(2).click();
  // The notice of the last change leaves by itself.
  await page.waitForFunction(
    () => !document.querySelector(".flowInfo")?.textContent,
    undefined,
    { timeout: 15000 },
  );
  await shot(
    "activity",
    flows.locator(".flowTask", { hasText: w.invoice }).first(),
    1200,
  );
} catch (e) {
  await page.screenshot({ path: "screens/web-" + lang + ".png" });
  throw e;
} finally {
  await closeStage();
}
assert.deepEqual(failures, []);
