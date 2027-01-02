// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ImapFlow } from "imapflow";
import { imapServer } from "./helpers/imap.mjs";
import { connectionPool } from "../server/mail/pool.mjs";
import { imapWork } from "../server/mail/readers.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { checkpoints } from "../server/mail/cache.mjs";
import {
  decorateFolders,
  folderColors,
  folderGroups,
  folderIcons,
  parseFolderStyle,
  renameFolderStyles,
  searchFolderIcons,
  suggestFolderStyle,
} from "../src/folder-icons.ts";

async function setup(t, options = {}) {
  const accounts = options.accounts ?? {
    "alex@example.test": options.folders ?? {
      INBOX: {},
      Enviados: { use: "\\Sent" },
      Borradores: { use: "\\Drafts" },
      Papelera: { use: "\\Trash" },
      Spam: { use: "\\Junk" },
      Archivo: { use: "\\Archive" },
      Facturas: {},
      Proyectos: {},
      Clientes: {},
      "Clientes/Norte": {},
      "Clientes/Norte/2026": {},
      Clientes2: {},
      SoloContenedor: { noselect: true },
      "SoloContenedor/Hija": {},
    },
  };
  const servers = {};
  for (const [address, folders] of Object.entries(accounts))
    servers[address] = await imapServer({
      delimiter: options.delimiter ?? "/",
      folders,
    });
  const pool = connectionPool(2000);
  const socket = (a, previous, op, size) =>
    pool.use(
      a.address,
      async () => {
        const client = new ImapFlow({
          host: "127.0.0.1",
          port: servers[a.address].port,
          secure: false,
          doSTARTTLS: false,
          auth: { user: a.address, pass: a.password },
          logger: false,
          disableAutoIdle: true,
        });
        client.on("error", () => client.close());
        await client.connect();
        return client;
      },
      (client) => imapWork(client, previous, op, size),
    );
  const dir = options.saved
    ? mkdtempSync(join(tmpdir(), "mail-folder-icons-"))
    : undefined;
  const secret = randomBytes(32).toString("base64");
  const vaultPath = dir ? join(dir, "vault.sqlite") : undefined;
  const make = () =>
    mailGateway(
      { ICLARE_DESKTOP: "1" },
      undefined,
      socket,
      vaultPath ? checkpoints(vaultPath, secret) : undefined,
    );
  let mail = make();
  t.after(() => {
    mail.close();
    pool.drain();
    for (const s of Object.values(servers)) s.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  async function call(route, body) {
    const text = JSON.stringify(body);
    const r = await mail.request(
      new Request("http://127.0.0.1:4198/api/mail/" + route, {
        method: "POST",
        headers: {
          origin: "http://127.0.0.1:4198",
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(text)),
          "x-iclare": "1",
          "x-iclare-approve": "once",
        },
        body: text,
      }),
    );
    const value = await r.json();
    if (!r.ok) throw Error(value.error);
    return value;
  }
  async function connect(address, remember = !!options.saved) {
    const { selected } = await call("sync", {
      kind: "imap",
      host: "imap.example.test",
      approvedHost: "imap.example.test:993",
      address,
      password: "fictional",
      remember,
    });
    return selected;
  }
  const ids = {};
  if (!options.manualConnect) {
    for (const address of Object.keys(accounts))
      ids[address] = await connect(address, !!options.saved);
  }
  const firstId = () => ids[Object.keys(accounts)[0]];
  return {
    ids,
    vaultPath,
    connect,
    call,
    folder: (body, id = firstId()) => call("folder", { id, ...body }),
    restart: () => {
      mail.close();
      mail = make();
    },
  };
}

test("Folder icon catalog covers all 9 groups with ~40 unique local icons, search and name suggestions", () => {
  assert.equal(folderGroups.length, 9);
  assert.ok(folderIcons.length >= 40 && folderIcons.length <= 50);
  assert.equal(new Set(folderIcons.map((i) => i.id)).size, folderIcons.length);
  for (const g of folderGroups) {
    assert.ok(g.en && g.es);
    assert.ok(
      folderIcons.some((i) => i.group === g.id),
      "group has icons: " + g.id,
    );
  }
  assert.equal(folderColors.length, 8);
  assert.ok(
    searchFolderIcons("facturas").some((i) => i.id === "receipt"),
  );
  assert.ok(
    searchFolderIcons("invoices").some((i) => i.id === "receipt"),
  );
  assert.ok(
    searchFolderIcons("codigo").some((i) => i.id === "code"),
  );
  assert.ok(
    searchFolderIcons("médico").some((i) => i.id === "stethoscope"),
  );
  assert.equal(searchFolderIcons("zzzz-inexistente").length, 0);

  assert.deepEqual(suggestFolderStyle("Facturas 2026"), {
    icon: "receipt",
    color: "green",
  });
  assert.deepEqual(suggestFolderStyle("Clients VIP"), {
    icon: "users",
    color: "blue",
  });
  assert.deepEqual(suggestFolderStyle("Viajes de verano"), {
    icon: "plane",
    color: "teal",
  });
  assert.deepEqual(suggestFolderStyle("Salud y seguro"), {
    icon: "heart-pulse",
    color: "red",
  });
  assert.equal(suggestFolderStyle("Carpeta 1"), undefined);
  assert.equal(suggestFolderStyle("Varios"), undefined);
});

test("Style validation, decoration and rename helpers enforce strict allowlists", () => {
  assert.deepEqual(parseFolderStyle({ icon: "receipt", color: "green" }), {
    icon: "receipt",
    color: "green",
  });
  assert.deepEqual(parseFolderStyle({ icon: "plane" }), { icon: "plane" });
  assert.deepEqual(parseFolderStyle({ color: "purple" }), { color: "purple" });
  assert.equal(parseFolderStyle({ icon: "", color: "" }), null);
  assert.equal(parseFolderStyle({}), null);
  for (const bad of [
    { icon: "not-an-icon" },
    { icon: "<svg>" },
    { color: "#3478ed" },
    { color: "blue;color:red" },
    { icon: 123 },
    { color: ["blue"] },
  ])
    assert.throws(() => parseFolderStyle(bad), /invalid/);

  const decorated = decorateFolders(
    [
      { path: "INBOX", role: "inbox" },
      { path: "Papelera", role: "trash" },
      { path: "SoloContenedor", role: "custom", closed: true },
      { path: "Facturas", role: "custom" },
    ],
    {
      INBOX: { icon: "receipt", color: "green" },
      Papelera: { icon: "home", color: "red" },
      SoloContenedor: { icon: "users", color: "blue" },
      Facturas: { icon: "receipt", color: "green" },
    },
  );
  assert.equal(decorated[0].icon, undefined);
  assert.equal(decorated[1].icon, undefined);
  assert.equal(decorated[2].icon, undefined);
  assert.equal(decorated[3].icon, "receipt");
  assert.equal(decorated[3].color, "green");

  const moved = renameFolderStyles(
    {
      Clientes: { icon: "users", color: "blue" },
      "Clientes/Norte": { icon: "map-pin", color: "teal" },
      Clientes2: { icon: "award", color: "orange" },
    },
    "Clientes",
    "Proyectos/Socios",
    "/",
  );
  assert.deepEqual(moved, {
    "Proyectos/Socios": { icon: "users", color: "blue" },
    "Proyectos/Socios/Norte": { icon: "map-pin", color: "teal" },
    Clientes2: { icon: "award", color: "orange" },
  });
});

test("Icon and color persist encrypted per account and reject standard or invalid targets", async (t) => {
  const s = await setup(t, {
    saved: true,
    accounts: {
      "alex@example.test": {
        INBOX: {},
        Enviados: { use: "\\Sent" },
        Papelera: { use: "\\Trash" },
        Facturas: {},
        SoloContenedor: { noselect: true },
        "SoloContenedor/Hija": {},
      },
      "ventas@example.test": {
        INBOX: {},
        Facturas: {},
      },
    },
  });
  const alex = s.ids["alex@example.test"];
  const ventas = s.ids["ventas@example.test"];

  // Standard and non-selectable folders cannot be styled.
  for (const target of ["INBOX", "Enviados", "Papelera", "SoloContenedor", "NoExiste"])
    await assert.rejects(
      s.folder({ kind: "style", folder: target, icon: "receipt", color: "green" }, alex),
      /invalid/,
    );
  await assert.rejects(
    s.folder({ kind: "style", folder: "Facturas", icon: "evil", color: "green" }, alex),
    /invalid/,
  );
  await assert.rejects(
    s.folder({ kind: "style", folder: "Facturas", icon: "receipt", color: "#000000" }, alex),
    /invalid/,
  );

  // Set distinct styles for the same folder name across two accounts.
  const a1 = await s.folder(
    { kind: "style", folder: "Facturas", icon: "receipt", color: "green" },
    alex,
  );
  assert.equal(a1.folders.find((f) => f.path === "Facturas")?.icon, "receipt");
  assert.equal(a1.folders.find((f) => f.path === "Facturas")?.color, "green");
  const v1 = await s.folder(
    { kind: "style", folder: "Facturas", icon: "wallet", color: "orange" },
    ventas,
  );
  assert.equal(v1.folders.find((f) => f.path === "Facturas")?.icon, "wallet");
  assert.equal(v1.folders.find((f) => f.path === "Facturas")?.color, "orange");

  // Vault stores styles encrypted (no plaintext folder name or style values on disk).
  s.restart();
  const rawVault = readFileSync(s.vaultPath);
  assert.ok(!rawVault.includes("Facturas"));
  assert.ok(!rawVault.includes("receipt"));
  assert.ok(!rawVault.includes("wallet"));

  // Styles survive restart and stay isolated by account.
  const alexAfter = await s.folder({ kind: "folders" }, alex);
  assert.equal(alexAfter.folders.find((f) => f.path === "Facturas")?.icon, "receipt");
  assert.equal(alexAfter.folders.find((f) => f.path === "Facturas")?.color, "green");
  const ventasAfter = await s.folder({ kind: "folders" }, ventas);
  assert.equal(ventasAfter.folders.find((f) => f.path === "Facturas")?.icon, "wallet");
  assert.equal(ventasAfter.folders.find((f) => f.path === "Facturas")?.color, "orange");

  // Local offline cache returns decorated folders too.
  const near = await s.folder({ kind: "folders", local: true }, alex);
  assert.equal(near.folders.find((f) => f.path === "Facturas")?.icon, "receipt");
  assert.equal(near.folders.find((f) => f.path === "Facturas")?.color, "green");

  // Reset ("Volver al normal") clears icon and color.
  const cleared = await s.folder(
    { kind: "style", folder: "Facturas", icon: "", color: "" },
    alex,
  );
  assert.equal(cleared.folders.find((f) => f.path === "Facturas")?.icon, undefined);
  assert.equal(cleared.folders.find((f) => f.path === "Facturas")?.color, undefined);
});

test("Icon and color follow folders and nested subfolders on rename and move with / and . delimiters", async (t) => {
  for (const delimiter of ["/", "."]) {
    const p = (...parts) => parts.join(delimiter);
    const s = await setup(t, {
      saved: true,
      delimiter,
      folders: {
        INBOX: {},
        Proyectos: {},
        Clientes: {},
        [p("Clientes", "Norte")]: {},
        [p("Clientes", "Norte", "2026")]: {},
        Clientes2: {},
        Temporal: {},
        Rescate: {
          messages: [{ from: "ana@example.test", to: "alex@example.test", subject: "Uno" }],
        },
      },
    });
    await s.folder({ kind: "folders" });
    await s.folder({ kind: "style", folder: "Clientes", icon: "users", color: "blue" });
    await s.folder({
      kind: "style",
      folder: p("Clientes", "Norte"),
      icon: "map-pin",
      color: "teal",
    });
    await s.folder({
      kind: "style",
      folder: p("Clientes", "Norte", "2026"),
      icon: "calendar",
      color: "purple",
    });
    await s.folder({ kind: "style", folder: "Clientes2", icon: "award", color: "orange" });
    await s.folder({ kind: "style", folder: "Temporal", icon: "gift", color: "pink" });
    await s.folder({ kind: "style", folder: "Rescate", icon: "package", color: "red" });

    // Rename parent folder: parent and nested subfolders follow; sibling Clientes2 untouched.
    const renamed = await s.folder({
      kind: "rename",
      folder: "Clientes",
      name: "Socios",
    });
    const by = (list, path) => list.find((f) => f.path === path);
    assert.equal(by(renamed.folders, "Socios")?.icon, "users");
    assert.equal(by(renamed.folders, "Socios")?.color, "blue");
    assert.equal(by(renamed.folders, p("Socios", "Norte"))?.icon, "map-pin");
    assert.equal(by(renamed.folders, p("Socios", "Norte"))?.color, "teal");
    assert.equal(by(renamed.folders, p("Socios", "Norte", "2026"))?.icon, "calendar");
    assert.equal(by(renamed.folders, p("Socios", "Norte", "2026"))?.color, "purple");
    assert.equal(by(renamed.folders, "Clientes2")?.icon, "award");
    assert.equal(by(renamed.folders, "Clientes2")?.color, "orange");

    // Move folder under another parent: parent and subfolders follow.
    const moved = await s.folder({
      kind: "rename",
      folder: "Socios",
      name: "Socios",
      parent: "Proyectos",
    });
    assert.equal(by(moved.folders, p("Proyectos", "Socios"))?.icon, "users");
    assert.equal(by(moved.folders, p("Proyectos", "Socios", "Norte"))?.icon, "map-pin");
    assert.equal(by(moved.folders, p("Proyectos", "Socios", "Norte", "2026"))?.icon, "calendar");

    // Move nested subfolder back to top level: subfolder and its child follow.
    const lifted = await s.folder({
      kind: "rename",
      folder: p("Proyectos", "Socios", "Norte"),
      name: "Norte",
      parent: "",
    });
    assert.equal(by(lifted.folders, "Norte")?.icon, "map-pin");
    assert.equal(by(lifted.folders, "Norte")?.color, "teal");
    assert.equal(by(lifted.folders, p("Norte", "2026"))?.icon, "calendar");
    assert.equal(by(lifted.folders, p("Norte", "2026"))?.color, "purple");

    // Survives restart after rename + move.
    s.restart();
    const after = await s.folder({ kind: "folders" });
    assert.equal(by(after.folders, p("Proyectos", "Socios"))?.icon, "users");
    assert.equal(by(after.folders, "Norte")?.icon, "map-pin");
    assert.equal(by(after.folders, p("Norte", "2026"))?.icon, "calendar");

    // Deleting a folder (remove and rescue) clears its saved style.
    await s.folder({ kind: "remove", folder: "Temporal" });
    const recreated = await s.folder({ kind: "create", name: "Temporal" });
    assert.equal(by(recreated.folders, "Temporal")?.icon, undefined);

    const check = await s.folder({ kind: "inspect", folder: "Rescate" });
    await s.folder({
      kind: "rescue",
      folder: "Rescate",
      target: "Proyectos",
      ticket: check.ticket,
    });
    const recreatedRescue = await s.folder({ kind: "create", name: "Rescate" });
    assert.equal(by(recreatedRescue.folders, "Rescate")?.icon, undefined);
  }
});

test("Session-only accounts keep styles out of disk until kept, and disconnect erases them", async (t) => {
  const s = await setup(t, {
    saved: true,
    manualConnect: true,
    folders: { INBOX: {}, Facturas: {} },
  });
  const id = await s.connect("alex@example.test", false);
  await s.folder({ kind: "style", folder: "Facturas", icon: "receipt", color: "green" }, id);

  // Not written to disk while session-only.
  s.restart();
  const reconnected = await s.connect("alex@example.test", false);
  assert.equal(reconnected, id);
  const fresh = await s.folder({ kind: "folders" }, id);
  assert.equal(fresh.folders.find((f) => f.path === "Facturas")?.icon, undefined);

  // Set again, then keep account -> migrates to encrypted vault.
  await s.folder({ kind: "style", folder: "Facturas", icon: "receipt", color: "green" }, id);
  await s.call("keep", { id, keep: true });
  s.restart();
  const persisted = await s.folder({ kind: "folders" }, id);
  assert.equal(persisted.folders.find((f) => f.path === "Facturas")?.icon, "receipt");
  assert.equal(persisted.folders.find((f) => f.path === "Facturas")?.color, "green");

  // Disconnect clears saved styles permanently.
  await s.call("disconnect", { id });
  await s.connect("alex@example.test", true);
  const afterDisconnect = await s.folder({ kind: "folders" }, id);
  assert.equal(afterDisconnect.folders.find((f) => f.path === "Facturas")?.icon, undefined);
});
