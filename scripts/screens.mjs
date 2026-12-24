import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const p = await browser.newPage();
p.on("pageerror", console.error);
await p.goto("http://localhost:3000");
await p.locator(".welcomeIntro .demoLink").click();
await p.waitForSelector("h1", { timeout: 5000 });
await p.evaluate(() => document.fonts.ready);
for (const [name, width, height] of [
  ["desktop", 1440, 940],
  ["tablet", 820, 1060],
  ["mobile", 390, 844],
  ["dark", 1366, 830],
  ["inbox", 1366, 830],
  ["review", 1366, 830],
]) {
  await p.setViewportSize({ width, height });
  if (name === "dark") await p.getByLabel("Appearance").click();
  if (name === "inbox") {
    await p.getByLabel("Appearance").click();
    await p.locator("nav button").nth(1).click();
  }
  if (name === "review") {
    await p.locator(".brand").click();
    await p.getByText("Archive all newsletters").click();
  }
  await p.waitForTimeout(270);
  await p.screenshot({ path: "screens/" + name + ".png" });
}
for (const n of [32, 192, 512]) {
  await p.setViewportSize({ width: n, height: n });
  await p.goto("http://localhost:3000/brand/app.svg");
  await p.screenshot({
    path: "public/brand/app-" + n + ".png",
    omitBackground: true,
  });
}
await browser.close();
