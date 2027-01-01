// SPDX-License-Identifier: Apache-2.0
// Difficult fictional messages in the real window, compared with how a browser
// draws the original, and one that tries everything to get out of its sheet.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { app, closeStage, openWindow, origin } from "./mail-stage.mjs";
import { attachedPictures, mailHtml } from "../server/mail/html.mjs";
import { media } from "../server/mail/media.mjs";
mkdirSync("screens/mails", { recursive: true });
const failures = [];
const read = (name) => readFileSync("tests/mails/" + name + ".html", "utf8");
const base = readFileSync("public/mail-frame.html", "utf8").match(
  /<style>([\s\S]*?)<\/style>/,
)[1];
try {
  const { page } = await openWindow("light", failures);
  page.setDefaultTimeout(8000);
  const outside = [];
  // What the policy of the sheet stops never gets here.
  await page.context().route(
    (u) => u.origin !== origin && /^https?:$/.test(u.protocol),
    (r) => {
      outside.push(r.request().url());
      return r.abort();
    },
  );
  const snap = await (
    await app.request(
      new Request(origin + "/api/mail/inbox", { headers: { "x-iclare": "1" } }),
    )
  ).json();
  const id = snap.accounts[0].id;
  await page.addInitScript((id) => {
    // The sheet of a message has no storage of its own.
    if (window !== top) return;
    localStorage.setItem("mail.active", id);
    sessionStorage.setItem("mail.view." + id, "mail");
  }, id);
  await page.route("**/api/mail/inbox", (r) => r.fulfill({ json: snap }));
  const paint = (w, h, color) =>
    page.evaluate(
      ([w, h, color]) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const x = c.getContext("2d");
        x.fillStyle = color;
        x.fillRect(0, 0, w, h);
        return c.toDataURL("image/png");
      },
      [w, h, color],
    );
  let next, asked, opened;
  const answer = (path, make) =>
    page.route("**/api/mail/" + path, (r) =>
      r.fulfill({ json: make(r.request().postDataJSON()) }),
    );
  await page.goto(origin);
  const wide = await paint(536, 160, "#0ea5e9"),
    plan = await paint(240, 80, "#f59e0b");
  await answer("open", () => next);
  await answer("images", (b) => {
    asked.push(b);
    return next.urls.slice(b.from, b.from + 12).map(() => wide);
  });
  await answer("file", (b) => {
    asked.push(b);
    return { name: "plano.png", data: plan.split(",")[1] };
  });
  await answer("browse", (b) => {
    opened.push(b.url);
    return { opened: true };
  });
  const message = (value, more = {}) => {
    const body = mailHtml(value);
    return {
      files: [],
      reply: "ana@example.test",
      fromAddress: "ana@example.test",
      to: ["alex@example.test"],
      runs: [{ text: "Texto" }],
      imageKey: body[media] && "k" + Math.random(),
      urls: body[media] ?? [],
      ...body,
      ...more,
    };
  };
  const sheet = () => page.frameLocator(".mailDocument iframe");
  async function show(value) {
    next = value;
    asked = [];
    opened = [];
    await page.reload();
    await page.locator(".liveRow").first().click();
    await page.locator(".mailDocument iframe").waitFor();
    await sheet().locator("body *").first().waitFor({ state: "attached" });
    await page.waitForTimeout(350);
  }
  const frame = () =>
    page.frames().find((f) => f.url().endsWith("/mail-frame.html"));
  // Where every piece of text is, and how it looks.
  const measure = () => {
    const zoom = Number(document.body.style.zoom) || 1;
    return [...document.body.querySelectorAll("*")]
      .filter((e) =>
        [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()),
      )
      .map((e) => {
        const r = e.getBoundingClientRect(),
          s = getComputedStyle(e);
        return {
          text: e.textContent.trim().slice(0, 30),
          at: [r.x, r.y, r.width, r.height].map((n) => Math.round(n / zoom)),
          look: [
            s.color,
            s.backgroundColor,
            s.fontFamily,
            s.fontSize,
            s.fontWeight,
            s.borderLeftWidth,
            s.borderRadius,
            s.letterSpacing,
            s.textDecorationLine,
          ].join("|"),
        };
      });
  };
  const other = await page.context().newPage();
  await other.route("**/*", (r) =>
    r.request().url().startsWith(origin) ? r.fallback() : r.abort(),
  );
  for (const name of ["tienda", "factura", "reserva", "persona"]) {
    const source = read(name);
    await show(
      message(source, {
        files:
          name === "persona"
            ? [
                {
                  id: "2",
                  name: "plano.png",
                  size: 900,
                  cid: "plano@example.test",
                },
                { id: "3", name: "notas.pdf", size: 900 },
              ]
            : [],
      }),
    );
    // A design wider than the pane is drawn whole and then made smaller.
    const width = await frame().evaluate(() =>
      Math.round(innerWidth / (Number(document.body.style.zoom) || 1)),
    );
    await other.setViewportSize({ width, height: 900 });
    await other.goto(origin + "/licenses.txt");
    await other.setContent(
      "<!doctype html><style>" +
        base +
        "</style>" +
        source
          .replace(/<!doctype[^>]*>/i, "")
          .replace("cid:plano%40example.test", plan),
      { waitUntil: "domcontentloaded" },
    );
    await other.waitForTimeout(250);
    const wanted = await other.evaluate(measure),
      drawn = await frame().evaluate(measure);
    assert.deepEqual(
      drawn.map((d) => [d.text, d.look]),
      wanted.map((d) => [d.text, d.look]),
      name + " looks like the original",
    );
    drawn.forEach((d, i) =>
      d.at.forEach((n, k) =>
        assert.ok(
          Math.abs(n - wanted[i].at[k]) <= 2,
          name + " · " + d.text + " " + d.at + " / " + wanted[i].at,
        ),
      ),
    );
    if (name === "persona") {
      await sheet().locator("img[src^='data:image/png']").waitFor();
      assert.deepEqual(
        asked.map((b) => b.part),
        ["2"],
      );
      await page.getByText("notas.pdf").first().waitFor();
      assert.equal(await page.getByText("plano.png").count(), 0);
      assert.equal(await page.locator(".blockedMedia").count(), 0);
    } else if (next.urls.length) {
      // Nothing is asked until the person wants the pictures.
      assert.deepEqual(asked, []);
      assert.ok(!next.urls.some((u) => u.includes("open.gif")));
      await page.screenshot({ path: "screens/mails/" + name + "-blocked.png" });
      await page.getByRole("button", { name: "Mostrar imágenes" }).click();
      await page.getByText("Imágenes visibles").waitFor();
      if (name === "tienda")
        await sheet().locator("img[src^='data:image/png']").waitFor();
      else
        assert.match(
          await sheet()
            .locator("td[style*='background-image']")
            .evaluate((e) => getComputedStyle(e).backgroundImage),
          /^url\("data:image\/png/,
        );
    }
    // The sheet is as tall as its content: nothing cut and no second scroll.
    const [inner, outer] = await Promise.all([
      frame().evaluate(() => document.documentElement.scrollHeight),
      page
        .locator(".mailDocument iframe")
        .evaluate((e) => e.getBoundingClientRect().height),
    ]);
    assert.ok(Math.abs(inner - outer) <= 2, name + " " + inner + "/" + outer);
    await page.screenshot({ path: "screens/mails/" + name + ".png" });
  }

  // The comparison ends here. In the background a page draws its frames late.
  await other.close();
  await page.bringToFront();

  // A design wider than the window is made smaller instead of cut.
  await show(message(read("ancho")));
  assert.ok(
    await frame().evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await sheet().getByText("Columna derecha").waitFor();

  // Links show where they go before leaving, and say when the text lies.
  await show(message(read("reserva")));
  await sheet().getByText("www.otro-banco.test").click();
  await page
    .locator(".linkReview")
    .getByText("hotel.example.test", { exact: true })
    .waitFor();
  await page.getByText("pero el enlace va a otro sitio").waitFor();
  await page.screenshot({ path: "screens/mails/enlace.png" });
  assert.deepEqual(opened, []);
  await page.getByRole("button", { name: "Abrir en el navegador" }).click();
  await page.locator(".linkReview").waitFor({ state: "detached" });
  assert.deepEqual(opened, ["https://hotel.example.test/r/88"]);

  // Plain mail: addresses work and a wall of characters becomes one line.
  const long =
    "https://u24.sendgrid.example.test/wf/unsubscribe?upn=u001." +
    "jy77hnIAJebc4lj5Jtuj".repeat(20);
  await show({
    ...message("<p></p>"),
    runs: [
      { text: "Tu plaza (https://hub.example.test/seat/61). Baja: " + long },
    ],
  }).catch((e) => {
    if (!/mailDocument/.test(e.message)) throw e;
  });
  const links = page.locator(".liveBody .mailLink");
  assert.deepEqual(await links.allTextContents(), [
    "https://hub.example.test/seat/61",
    "u24.sendgrid.example.test/wf/unsubscribe?upn=u001.jy77hn…",
  ]);
  await links.last().click();
  await page.getByRole("button", { name: "Abrir en el navegador" }).click();
  await page.locator(".linkReview").waitFor({ state: "detached" });
  assert.deepEqual(opened, [long]);
  await page.screenshot({ path: "screens/mails/texto.png" });

  // Three walls, each tested without the ones before it.
  const attack = read("ataque");
  // The counter itself works: a page without walls does get there.
  const open = await page.context().newPage();
  await open.evaluate(() =>
    fetch("https://evil.example.test/control").catch(() => {}),
  );
  assert.deepEqual(outside, ["https://evil.example.test/control"]);
  await open.close();
  for (const [wall, value] of [
    ["service", message(attack)],
    ["window", { ...message("<p>x</p>"), html: attack }],
    ["sheet", message("<p>Aviso importante</p>")],
  ]) {
    outside.length = 0;
    await show(value);
    if (wall === "sheet") {
      // Even the raw message, without any cleaning, stays inside.
      await page.evaluate(
        (html) =>
          document
            .querySelector(".mailDocument iframe")
            .contentWindow.postMessage({ html }, "*"),
        attack.replace(/<meta[^>]*>/, ""),
      );
      await page.waitForTimeout(500);
    }
    await sheet().getByText("Aviso importante").waitFor();
    assert.equal(await page.locator(".linkReview").count(), 0, wall);
    // With the keyboard: without cleaning, a layer covers the whole sheet.
    await sheet().locator("#js").press("Enter");
    await page.waitForTimeout(150);
    assert.equal(await page.locator(".linkReview").count(), 0, wall);
    await sheet().locator("#top").press("Enter");
    await page
      .locator(".linkReview")
      .getByText("evil.example.test", { exact: true })
      .waitFor();
    if (wall !== "sheet") {
      assert.equal(
        await sheet()
          .locator("body :is(form,input,button,iframe,svg,script)")
          .count(),
        0,
        wall,
      );
      assert.equal(
        await sheet()
          .locator("*")
          .evaluateAll(
            (all) =>
              all
                .flatMap((e) => e.getAttributeNames())
                .filter((n) => n.startsWith("on")).length,
          ),
        0,
        wall,
      );
    }
    await page.waitForTimeout(300);
    assert.deepEqual(outside, [], wall);
    assert.equal(page.url().split("?")[0].replace(/\/$/, ""), origin, wall);
    await page.locator(".liveRow").first().waitFor();
    // Its own origin: it cannot read the app.
    assert.equal(await frame().evaluate(() => self.origin), "null");
  }
  assert.deepEqual(
    failures.filter(
      (f) => !/Content.Security.Policy|Refused|Blocked|ERR_/i.test(f),
    ),
    [],
  );
  console.log(
    "Mail gallery like the original, links, pictures and isolation passed",
  );
} finally {
  await closeStage();
}
