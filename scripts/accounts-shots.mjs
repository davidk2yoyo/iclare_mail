import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  p.setDefaultTimeout(5000);
  p.on("pageerror", console.error);
  await p.goto("http://localhost:3000");
  await p.locator(".welcomeIntro .demoLink").click();
  await p.waitForSelector(".accountSwitch");
  await p.evaluate(() => document.fonts.ready);
  async function snap(file) {
    await p.mouse.move(1, 1);
    await p.waitForTimeout(250);
    await p.screenshot({ path: "screens/" + file + ".png" });
  }
  const accounts = () => p.locator(".accountSwitch").click();
  const choose = (n) =>
    p.locator(".accountLine button:first-child").nth(n).click();
  const nav = (k) =>
    p.locator("nav").getByText(k, { exact: false }).first().click();
  await snap("unified");
  await accounts();
  await snap("accounts");
  await p.locator(".accountLine .icon").nth(2).click();
  await p.locator("input[type=file]").setInputFiles("public/brand/app-192.png");
  await p.waitForSelector(".sampleAccount .has-logo");
  await snap("customize");
  await p.getByText("Save changes").click();
  await accounts();
  await choose(2);
  await snap("studio");
  await nav("Inbox");
  await p.locator("summary").click();
  await snap("thread");
  await p.locator(".outline").click();
  await snap("compose");
  await p.keyboard.press("Escape");
  await nav("Automations");
  await snap("rules");
  await p.locator(".brand").click();
  await p.getByLabel("Appearance").click();
  await p.setViewportSize({ width: 820, height: 1050 });
  await snap("tablet-accounts");
  await p.setViewportSize({ width: 390, height: 844 });
  await snap("phone");
  await accounts();
  await snap("phone-switch");
  await p.locator(".accountLine .icon").nth(2).click();
  await snap("phone-settings");
} finally {
  await browser.close();
}
