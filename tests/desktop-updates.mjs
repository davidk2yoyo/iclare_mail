// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { updater, releases } from "../server/mail/updates.mjs";
import { mailGateway } from "../server/mail/gateway.mjs";
import { version } from "../src/desktop-version.ts";
import config from "../website/release.json" with { type: "json" };
import tauri from "../src-tauri/tauri.conf.json" with { type: "json" };

const bytes = Buffer.from("test package");
const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
const tag = "beta-8.10.0";
const file = config.packages.windows;
function release(id = tag, name = file) {
  return {
    tag_name: id,
    prerelease: id.startsWith("beta-"),
    draft: false,
    body: "## Español\nNovedades\n\n## English\nNews\n---\nmore",
    assets: [
      {
        name,
        digest,
        size: bytes.length,
        state: "uploaded",
        browser_download_url:
          "https://github.com/" +
          config.repository +
          "/releases/download/" +
          id +
          "/" +
          name,
      },
    ],
  };
}
test("release selection respects semantic versions, platform, channel and complete asset identity", () => {
  assert.equal(version, tauri.version);
  const rows = [
    release("v8.9.0"),
    release("v0.0.1"),
    release(),
    { ...release("v9.0.0"), draft: true },
    release("v9.1.0", config.packages.mac),
    release("v8.9.9", config.packages.linux),
    release("beta-9.0.0.extra"),
  ];
  const catalog = releases(rows, "beta", "win32-x64");
  assert.equal(catalog.offer.tag, tag);
  assert.equal(catalog.offer.es, "Novedades");
  assert.equal(catalog.offer.en, "News");
  assert.equal(releases(rows, "stable", "win32-x64").offer.tag, "v8.9.0");
  assert.equal(releases(rows, "stable", "linux-x64").offer.tag, "v8.9.9");
  assert.equal(releases(rows, "beta", "darwin-arm64").offer.tag, "v9.1.0");
  assert.equal(releases(rows, "beta", "darwin-x64").missing, true);
  assert.equal(
    releases([release("v" + version), release("v0.0.1")], "beta", "win32-x64")
      .offer,
    undefined,
  );
  for (const patch of [
    { digest: null },
    { state: "new" },
    { size: 2 ** 32 },
    { browser_download_url: "https://example.test/asset" },
  ]) {
    const r = release();
    Object.assign(r.assets[0], patch);
    assert.equal(releases([r], "beta", "win32-x64").missing, true);
  }
});
test("a verified download requires the reviewed target, is streamed once and never executed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "updater-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let record = release(),
    redirect = "https://release-assets.githubusercontent.com/file",
    payload = bytes;
  const opened = [];
  const check = { action: "check", channel: "beta" };
  const download = {
    action: "download",
    channel: "beta",
    tag,
    digest,
    size: bytes.length,
  };
  const run = updater({
    system: "win32-x64",
    dir,
    launch: (target) => opened.push(target),
    send: async (url, opts) => {
      assert.equal(opts.headers?.Authorization, undefined);
      if (
        url ===
        "https://api.github.com/repos/" +
          config.repository +
          "/releases?per_page=50"
      )
        return Response.json([record]);
      if (url === record.assets[0].browser_download_url) {
        assert.equal(opts.redirect, "manual");
        return Response.redirect(redirect);
      }
      assert.equal(url, redirect);
      assert.equal(opts.redirect, "error");
      return new Response(payload);
    },
  });
  await assert.rejects(run(download));
  await run(check);
  await assert.rejects(run({ ...download, digest: "incorrect" }));
  record.assets[0].size++;
  await assert.rejects(run(download));
  record = release();
  const good = redirect;
  redirect = "https://untrusted.example.test/file";
  await assert.rejects(run(download));
  redirect = good;
  for (payload of [
    Buffer.alloc(bytes.length),
    Buffer.alloc(bytes.length + 1),
    Buffer.alloc(1),
  ]) {
    await assert.rejects(run(download));
    assert.deepEqual(await readdir(dir), []);
  }
  payload = bytes;
  const { folder } = await run(download);
  assert.deepEqual(await readFile(join(dir, folder, file)), bytes);
  assert.deepEqual(opened, []);
  await assert.rejects(run(download));
  await run({ action: "folder", url: "file:///etc" });
  assert.deepEqual(opened, [join(dir, folder)]);
  await run({ action: "idea", text: "private" });
  assert.equal(
    opened[1],
    "https://github.com/" +
      config.repository +
      "/issues/new?title=%5BIdea%5D%20",
  );
});
test("desktop diagnostics require local approval and return only aggregate state", async (t) => {
  const post = async (desktop, approve) => {
    const mail = mailGateway(
      { ICLARE_DESKTOP: desktop, ICLARE_MAIL_HOSTS: "private.example.test" },
      () => assert.fail("unexpected network"),
    );
    t.after(() => mail.close());
    const body = JSON.stringify({ action: "diagnose" });
    const origin = "http://127.0.0.1:4198";
    return mail.request(
      new Request(origin + "/api/mail/updates", {
        method: "POST",
        body,
        headers: {
          origin,
          "x-iclare": "1",
          "content-length": String(body.length),
          "content-type": "application/json",
          "x-iclare-approve": approve,
        },
      }),
    );
  };
  assert.equal((await post("0", "once")).ok, false);
  assert.equal((await post("1", "no")).ok, false);
  assert.deepEqual(await (await post("1", "once")).json(), {
    system: process.platform + "-" + process.arch,
    readers: 0,
    smtp: 0,
    synced: 0,
    busy: 0,
    vault: false,
  });
});
