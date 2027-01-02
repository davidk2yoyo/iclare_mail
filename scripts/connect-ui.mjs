// SPDX-License-Identifier: Apache-2.0
// A temporary browser context over the app and its real encrypted in-memory
// store. All HTTP, mail and consent callbacks stay inside this process.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
process.env.STAGE_CONNECT = "1";
const { provider, app, ask, openWindow, closeStage, origin, sent } =
  await import("./mail-stage.mjs");
const folder = "screens/connect";
mkdirSync(folder, { recursive: true });
const failures = [],
  writes = [],
  consents = [];
const google = {
  kind: "gmail",
  name: "Google",
  address: "sol@example.test",
  id: "12345-fiction.apps.googleusercontent.com",
  secret: "example-only-no-value",
};
const microsoft = {
  kind: "microsoft",
  name: "Microsoft",
  address: "luna@example.test",
  id: "16a53555-54fa-46c9-a0a1-a4a10ba8451d",
};
const guest = "ana@example.test";
const hidden = [google.id, google.secret, microsoft.id];
const events = new Map();
let revision = 0;
provider.open = async (url) => {
  const { searchParams: q, hostname } = new URL(url);

  const p = hostname === "accounts.google.com" ? google : microsoft;
  assert.equal(q.get("client_id"), p.id);
  const callback = new URL(q.get("redirect_uri"));
  assert.equal(callback.origin, origin);
  consents.push([p.kind, /calendar/i.test(q.get("scope"))]);
  callback.searchParams.set("code", "demo");
  callback.searchParams.set("state", q.get("state"));
  const r = await app.request(new Request(callback));
  assert.equal(r.status, 200);
};
provider.send = async (url, { method = "GET", body, headers }) => {
  const { hostname, pathname, searchParams } = new URL(url);

  const p = hostname.endsWith(".googleapis.com") ? google : microsoft;
  const g = p === google;
  if (body instanceof URLSearchParams) {
    assert.equal(body.get("client_id"), p.id);
    if (g) assert.equal(body.get("client_secret"), p.secret);
    return Response.json({
      access_token: "test-only",
      refresh_token: "test-refresh",
      expires_in: 3600,
    });
  }
  if (pathname.endsWith("/profile") || pathname.endsWith("/me"))
    return Response.json({ emailAddress: p.address, mail: p.address });
  const rows = (data) => Response.json(g ? { items: data } : { value: data });
  if (/\/(calendarList|calendars)$/.test(pathname))
    return rows([
      {
        id: "primary",
        name: p.name,
        summary: p.name,
        accessRole: "owner",
        canEdit: true,
      },
    ]);
  const previous = events.get(p);
  if (method === "GET") {
    if (/\/(events|calendarView)$/.test(pathname))
      return rows(previous ? [previous] : []);
    if (previous && pathname.endsWith("/events/" + previous.id))
      return Response.json(previous);
    throw Error("unexpected read");
  }
  const change = body ? JSON.parse(body) : {};
  if (g) assert.equal(searchParams.get("sendUpdates"), "all");
  if (method !== "POST") {
    assert.ok(pathname.endsWith("/events/" + previous.id));
    assert.equal(headers["If-Match"], previous.etag);
  }
  const event = {
    ...previous,
    ...change,
    id: change.id ?? previous?.id ?? "demo",
    etag: "version" + ++revision,
    organizer: g
      ? { email: p.address }
      : { emailAddress: { address: p.address } },
  };
  const people = event.attendees.map((x) => x.email ?? x.emailAddress.address);
  writes.push([p.name, method, people, event.summary ?? event.subject]);
  if (method === "DELETE") {
    events.delete(p);
    return new Response(null, { status: 204 });
  }
  if (!g)
    for (const field of ["start", "end"])
      event[field] = {
        dateTime: new Date(event[field].dateTime).toISOString(),
        timeZone: "UTC",
      };
  events.set(p, event);
  return Response.json(event);
};
let page, context, lang;
const tr = (es, en) => (lang === "es" ? es : en);
const button = (name, root = page) =>
  root.getByRole("button", { name, exact: true }).first();
const checkPrivate = (text) =>
  assert.ok(
    hidden.every((value) => !text.includes(value)),
    "registration returned to window",
  );
async function status() {
  const r = await app.request(
    new Request(origin + "/api/mail/status", { headers: { "x-iclare": "1" } }),
  );
  const text = await r.text();
  checkPrivate(text);
  return JSON.parse(text);
}
async function shot(key) {
  await page.screenshot({
    path: folder + "/" + key + ".png",
    animations: "disabled",
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
    0,
    key,
  );
  checkPrivate(
    await page.evaluate(
      () =>
        document.body.outerHTML +
        Array.from(document.querySelectorAll("input"), (x) => x.value).join(
          " ",
        ),
    ),
  );
}
async function settings() {
  await page.goto(origin);
  await button(tr("Ajustes", "Settings")).click();
  await page.locator(".mailConnect").waitFor();
}
async function signIn(p) {
  await settings();
  await page.locator(".addMailbox").click();
  await page.locator(".mailTabs button", { hasText: p.name }).click();
  const sign = page.locator(".providerSign");
  await button(
    tr("Usar contraseña de aplicación", "Use an app password"),
    sign,
  ).waitFor();
  await shot(lang + "-password");
  await button(
    tr("Usar contraseña de aplicación", "Use an app password"),
    sign,
  ).click();
  await page.locator("form.accountSetup").waitFor();
  await page.locator(".mailTabs button", { hasText: p.name }).click();
  if (
    await page
      .locator(".mailIntro")
      .getByText(/solo lectura|Read-only/)
      .count()
  )
    failures.push("Desktop claims read-only access");
  await sign.locator("summary").click();
  await sign.locator("[name=id]").fill(p.id);
  if (p.secret) await sign.locator("[name=secret]").fill(p.secret);
  await button(
    tr("Guardar en este equipo", "Save on this device"),
    sign,
  ).click();
  await sign.getByText(/Guardado cifrado|Saved encrypted/).waitFor();
  assert.ok((await status()).oauthOwn.includes(p.kind));
  await shot(lang + "-saved");
  await button(tr("Entrar con ", "Sign in with ") + p.name, sign).click();
  const access = page.locator(".providerAccess");
  const add = button(tr("Añadir su calendario", "Add its calendar"), access);
  await add.waitFor();
  await page
    .locator(".linkedMail button", { hasText: p.address })
    .first()
    .waitFor();
  await shot(lang + "-add");
  assert.equal(
    await button(tr("Actualizar contraseña", "Update password")).count(),
    0,
  );
  const find = async () =>
    (await status()).accounts.find(
      (a) => a.kind === "imap" && a.address === p.address,
    );
  const a = await find();
  assert.equal(a.calendar, false);
  await add.click();
  const connected = access.getByText(/Su calendario está|Its calendar is/);
  await connected.waitFor();
  assert.equal((await find()).calendar, true);
  provider.reject = p.address;
  await assert.rejects(ask("sync", { id: a.id }), /reauth/);
  provider.reject = undefined;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const again = button(tr("Volver a entrar", "Sign in again"), access);
  await again.waitFor();
  await shot(lang + "-reauth");
  await again.click();
  await connected.waitFor();
  const renewed = await find();
  assert.equal(renewed.id, a.id);
  assert.equal(renewed.calendar, true);
  assert.ok(!renewed.reauth);
  assert.deepEqual(consents.splice(0), [
    [p.kind, false],
    [p.kind, true],
    [p.kind, true],
  ]);
  await ask("calendar", { op: "refresh" });
}
async function meeting(p, mobile = false) {
  const title = tr("Reunión de prueba", "Trial meeting") + " " + p.name;
  const edited = title + " II";
  await page.goto(origin);
  if (mobile) {
    await page.locator(".liveMail").waitFor();
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("iclare-agenda-open", { detail: {} }),
      ),
    );
  } else {
    await page
      .locator(".folderRail")
      .getByText(tr("Calendario", "Calendar"), { exact: true })
      .first()
      .click();
  }
  const space = page.locator(".agendaSpace");
  const form = page.locator(".eventDialog[open]");
  const dialog = page.locator(".agendaAsk");
  const card = page.locator(".eventCard");
  const name = mobile ? "mobile" : lang;
  const review = async (method, label) => {
    const remove = method === "DELETE";
    if (!remove) await button(tr("Guardar", "Save"), form).click();
    await dialog.waitFor();
    const detail = await dialog.locator("p").first().innerText();
    await shot(name + "-" + method);
    assert.equal(detail, guest + tr(" · desde ", " · from ") + p.address);
    const silent = remove
      ? tr("Quitar sin avisar", "Remove without telling")
      : tr("Solo guardar", "Save only");
    assert.equal(await button(silent, dialog).count(), p === google ? 1 : 0);
    assert.equal(writes.length, 0, "change before confirmation");
    await button(
      remove
        ? tr("Quitar y avisar", "Remove and tell them")
        : tr("Guardar y enviar", "Save and send"),
      dialog,
    ).click();
    await space
      .locator(".agendaNote")
      .getByText(remove ? tr("Quitado", "Removed") : tr("Guardado", "Saved"), {
        exact: true,
      })
      .first()
      .waitFor();
    if (remove)
      await space
        .getByText(label, { exact: true })
        .first()
        .waitFor({ state: "detached" });
    else await space.getByText(label, { exact: true }).first().waitFor();
    assert.deepEqual(writes.splice(0), [[p.name, method, [guest], label]]);
  };
  await button(tr("Nuevo evento", "New event"), space).click();
  await form.locator(".efTitleInput").fill(title);
  await form.locator('select[id$="-cal"]').selectOption({ label: p.name });
  await form.getByLabel(tr("Invitados", "Guests")).fill(guest);
  await review("POST", title);
  await space.getByText(title, { exact: true }).first().click();
  await button(tr("Editar", "Edit"), card).click();
  await form.locator(".efTitleInput").fill(edited);
  await review("PATCH", edited);
  await space.getByText(edited, { exact: true }).first().click();
  await button(tr("Eliminar", "Delete"), card).click();
  await review("DELETE", edited);
  assert.equal(events.size, 0);
}
async function open(language, theme, width = 1360) {
  lang = language;
  ({ page, context } = await openWindow(theme, failures, {
    viewport: { width, height: 844 },
  }));
  await page.addInitScript((l) => {
    localStorage.lang = l;
    localStorage.agendaView = "list";
  }, lang);
}
try {
  await open("es", "light");
  await signIn(google);
  await meeting(google);
  await context.close();
  await open("en", "dark");
  await signIn(microsoft);
  await meeting(microsoft);
  await context.close();
  await open("es", "dark", 390);
  await settings();
  await page.locator(".addMailbox").click();
  await page.locator(".mailTabs button", { hasText: "Google" }).click();
  await page.locator(".providerSign summary").click();
  await page.getByText(/Guardado cifrado/).waitFor();
  await shot("mobile-saved");
  await meeting(microsoft, true);
  await settings();
  await page.locator(".addMailbox").click();
  await page.locator(".mailTabs button", { hasText: "Google" }).click();
  const sign = page.locator(".providerSign");
  await sign.locator("summary").click();
  await button("Quitarlo", sign).click();
  await button("Usar contraseña de aplicación", sign).waitFor();
  assert.deepEqual((await status()).oauthOwn, ["microsoft"]);
  assert.equal(await sign.locator("[name=id]").inputValue(), "");
  assert.equal(await sign.locator("[name=secret]").inputValue(), "");
  await shot("mobile-cleared");
  await context.close();
  assert.deepEqual(failures, []);
  assert.deepEqual(sent, []);
  console.log("connect ok");
} catch (e) {
  await page?.screenshot({ path: folder + "/failure.png" }).catch(() => {});
  throw e;
} finally {
  await closeStage();
}
