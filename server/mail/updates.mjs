// SPDX-License-Identifier: Apache-2.0
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { version } from "../../src/desktop-version.ts";

const repo = "davidk2yoyo/iclare_mail";
const home = "https://github.com/" + repo;
const catalog =
  "https://api.github.com/repos/" + repo + "/releases?per_page=50";
const files = new Map([
  ["win32-x64", "iClare-Mail-Setup.exe"],
  ["linux-x64", "iClare-Mail-Linux.deb"],
  ["darwin-arm64", "iClare-Mail-macOS.pkg"],
]);
function compare(a, b) {
  const parts = b.split(".");
  for (const [i, n] of a.split(".").entries()) {
    const d = Number(n) - Number(parts[i]);
    if (d) return d;
  }
  return 0;
}
function notes(body) {
  const text =
    typeof body === "string"
      ? body
          .slice(0, 4000)
          .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
          .replaceAll("\r", "")
          .split("\n---")[0]
      : "";
  const [es, en] = text.replace(/^## Español\s*/, "").split("## English");
  return { es: es.trim().slice(0, 900), en: (en ?? es).trim().slice(0, 900) };
}
export function releases(list, channel, system) {
  const file = files.get(system);
  const history = [];
  for (const row of list) {
    const tag = row?.tag_name;
    const match =
      typeof tag === "string" &&
      /^(beta-|v)((?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2})$/.exec(tag);
    if (
      !match ||
      row.draft !== false ||
      row.prerelease !== (match[1] === "beta-") ||
      (channel === "stable" && row.prerelease)
    )
      continue;
    const item = {
      tag,
      version: match[2],
      beta: row.prerelease,
      ...notes(row.body),
    };
    const asset = file && row.assets?.find((a) => a.name === file);
    if (
      asset &&
      asset.state === "uploaded" &&
      asset.browser_download_url ===
        home + "/releases/download/" + tag + "/" + file &&
      Number.isSafeInteger(asset.size) &&
      asset.size > 0 &&
      asset.size <= 512 * 1024 * 1024 &&
      typeof asset.digest === "string" &&
      /^sha256:[0-9a-f]{64}$/.test(asset.digest)
    ) {
      item.package = { file, size: asset.size, digest: asset.digest };
    }
    history.push(item);
  }
  history.sort(
    (a, b) => compare(b.version, a.version) || Number(a.beta) - Number(b.beta),
  );
  const newer = history.filter((r) => compare(r.version, version) > 0);
  return {
    history: history.slice(0, 10),
    offer: newer.find((r) => r.package),
    missing: !!newer.length && !newer.some((r) => r.package),
  };
}

// Construct URLs from constants and validated tags only. Never forward credentials.
async function receive(send, item, dir, signal) {
  const { file, digest, size } = item.package;
  const url = home + "/releases/download/" + item.tag + "/" + file;
  const options = {
    redirect: "manual",
    signal: AbortSignal.any([signal, AbortSignal.timeout(600000)]),
  };
  let response = await send(url, options);
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const target = new URL(response.headers.get("location"));
    if (
      target.origin !== "https://release-assets.githubusercontent.com" ||
      target.username ||
      target.password
    )
      throw Error("redirect");
    response = await send(target.href, { ...options, redirect: "error" });
  }
  if (response.status !== 200 || !response.body) throw Error("download");
  await mkdir(dir, { recursive: true });
  const folder = await mkdtemp(join(dir, "iClare-Mail-" + item.version + "-"));
  const partial = join(folder, "download.part");
  try {
    const hash = createHash("sha256");
    let bytes = 0;
    await pipeline(
      response.body,
      async function* (chunks) {
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > size) throw Error("length");
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(partial, { flags: "wx", mode: 0o600 }),
      { signal: options.signal },
    );
    if (bytes !== size || "sha256:" + hash.digest("hex") !== digest)
      throw Error("integrity");
    // Preserve the operating system's warnings for internet downloads.
    if (process.platform === "win32")
      await writeFile(
        partial + ":Zone.Identifier",
        "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=" + url + "\r\n",
      );
    if (process.platform === "darwin")
      await promisify(execFile)("/usr/bin/xattr", [
        "-w",
        "com.apple.quarantine",
        "0081;" + Math.floor(Date.now() / 1000).toString(16) + ";iClare Mail;",
        partial,
      ]);
    await rename(partial, join(folder, file));
    return folder;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
async function open(target) {
  const command =
    process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "darwin"
        ? "/usr/bin/open"
        : "xdg-open";
  await promisify(execFile)(command, [target], { timeout: 10000 });
}

export function updater({
  send = fetch,
  system = process.platform + "-" + process.arch,
  dir = join(homedir(), "Downloads"),
  launch = open,
} = {}) {
  let folder,
    pending = false,
    approved;
  async function check(channel, signal) {
    const response = await send(catalog, {
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "iClare-Mail",
      },
    });
    if (!response.ok) throw Error("catalog");
    const chunks = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.length;
      if (size > 4 * 1024 * 1024) throw Error("catalog");
      chunks.push(part);
    }
    const list = JSON.parse(Buffer.concat(chunks).toString());
    if (!Array.isArray(list)) throw Error("catalog");
    return releases(list, channel, system);
  }
  return async (body, signal = new AbortController().signal) => {
    const { action, channel } = body;
    if (action === "bug" || action === "idea") {
      await launch(
        home +
          "/issues/new?title=" +
          (action === "bug" ? "%5BBug%5D%20" : "%5BIdea%5D%20"),
      );
      return { opened: true };
    }
    if (action === "folder" && folder) {
      await launch(folder);
      return { opened: true };
    }
    if (
      pending ||
      !["stable", "beta"].includes(channel) ||
      !["check", "download"].includes(action)
    )
      throw Error("invalid");
    pending = true;
    try {
      const result = await check(channel, signal);
      const { offer } = result;
      const target =
        offer && JSON.stringify([channel, offer.tag, offer.package]);
      if (action === "check") {
        approved = target;
        return result;
      }
      if (
        !offer ||
        approved !== target ||
        body.tag !== offer.tag ||
        body.digest !== offer.package.digest ||
        body.size !== offer.package.size
      )
        throw Error("changed");
      folder = await receive(send, offer, dir, signal);
      approved = undefined;
      return { folder: basename(folder) };
    } finally {
      pending = false;
    }
  };
}
