// SPDX-License-Identifier: Apache-2.0
// Promote an explicitly selected Desktop run. No build code is checked out or executed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdtempSync,
  writeFileSync,
  lstatSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import config from "../website/release.json" with { type: "json" };
import beta from "./beta.json" with { type: "json" };

const { repository: repo, packages } = config;
const { version, run, commit, platforms, es, en } = beta;
const tag = "beta-" + version;
const jobs = {
  windows: ["Windows", ["windows-latest"]],
  linux: ["Linux", ["ubuntu-22.04", "ubuntu-24.04"]],
  mac: ["macOS", ["macos-15"], "sign-mac"],
};
assert.equal(repo, "davidk2yoyo/iclare_mail");
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(commit, /^[a-f0-9]{40}$/);
assert.ok(Number.isSafeInteger(run) && run > 0 && es && en);
assert.ok(platforms.length && new Set(platforms).size === platforms.length);
const cwd = mkdtempSync(join(tmpdir(), "iclare-beta-"));
const call = (cmd, ...args) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 8000000 }).trim();
const gh = (...args) => call("gh", ...args);
const api = (path) => JSON.parse(gh("api", "repos/" + repo + "/" + path));
const base = "actions/runs/" + run;
const source = api(base);
assert.equal(source.repository.full_name, repo);
assert.equal(source.head_repository.full_name, repo);
assert.equal(source.head_sha, commit);
assert.equal(source.path, ".github/workflows/desktop.yml");
assert.equal(source.event, "push");
assert.match(source.head_branch, /^(main|fix\/desktop-[\w.-]+)$/);
const conf = api("contents/src-tauri/tauri.conf.json?ref=" + commit);
assert.equal(
  JSON.parse(Buffer.from(conf.content, "base64").toString()).version,
  version,
);
const checks = api(
  "actions/workflows/verify.yml/runs?head_sha=" + commit + "&event=push",
).workflow_runs;
assert.ok(
  checks.some(
    (check) => check.head_sha === commit && check.conclusion === "success",
  ),
  "Verify has not passed",
);
const native = api(base + "/jobs").jobs;
const assets = api(base + "/artifacts").artifacts;
const digest = async (file) => {
  assert.ok(
    lstatSync(join(cwd, file)).isFile() && lstatSync(join(cwd, file)).size > 0,
  );
  const h = createHash("sha256");
  for await (const chunk of createReadStream(join(cwd, file))) h.update(chunk);
  return h.digest("hex");
};
const sums = new Map();
for (const id of platforms) {
  assert.ok(Object.hasOwn(jobs, id));
  const [os, runners, signer] = jobs[id];
  assert.ok(
    native.some(
      (j) =>
        runners.some((runner) => j.name === "native (" + runner + ")") &&
        j.conclusion === "success",
    ),
    "Missing successful build: " + os,
  );
  assert.ok(
    !signer ||
      native.some((j) => j.name === signer && j.conclusion === "success"),
    "Missing signed build: " + os,
  );
  const matching = assets.filter(
    (a) => a.name === "desktop-" + os && !a.expired,
  );
  assert.equal(matching.length, 1);
  const [artifact] = matching;
  const file = packages[id];
  const zip = id + ".zip";
  execFileSync(
    "bash",
    [
      "-euc",
      'gh api "$1" > "$2"',
      "_",
      "repos/" + repo + "/actions/artifacts/" + artifact.id + "/zip",
      zip,
    ],
    { cwd },
  );
  assert.equal("sha256:" + (await digest(zip)), artifact.digest);
  assert.equal(call("unzip", "-Z1", zip), file);
  call("unzip", "-q", zip, file);
  sums.set(file, await digest(file));
  if (id === "linux")
    assert.equal(call("dpkg-deb", "-f", file, "Version"), version);
  else
    assert.equal(
      call("head", "-c", id === "mac" ? "4" : "2", file),
      id === "mac" ? "xar!" : "MZ",
    );
}
const checksum = "SHA256SUMS.txt";
writeFileSync(
  join(cwd, checksum),
  [...sums].map(([name, sum]) => sum + "  " + name + "\n").join(""),
);
sums.set(checksum, await digest(checksum));
const notes =
  "## Español\n\n" +
  es +
  "\n\n## English\n\n" +
  en +
  "\n\n---\n\n" +
  (platforms.includes("mac")
    ? "Beta de prueba. El instalador de macOS está firmado y notarizado por Apple. Los de Windows y Linux no tienen firma de editor. Verifica SHA256SUMS.txt antes de instalar. No desactives las protecciones de tu sistema.\n\n" +
      "Test build. The macOS installer is signed and notarized by Apple. The Windows and Linux ones have no publisher signature. Check SHA256SUMS.txt before installing. Keep system protections enabled.\n\n"
    : "Beta de prueba sin firma de editor. Verifica SHA256SUMS.txt antes de instalar. No desactives las protecciones de tu sistema.\n\n" +
      "Unsigned test build. Check SHA256SUMS.txt before installing. Keep system protections enabled.\n\n") +
  "https://github.com/" +
  repo +
  "/actions/runs/" +
  run +
  "\n";
writeFileSync(join(cwd, "notes.md"), notes);
const title = "iClare Mail " + version + " · Beta pública";
// A previously created tag could point at a different source tree.
const refs = api("git/matching-refs/tags/" + tag);
assert.ok(
  !refs.some((r) => r.ref === "refs/tags/" + tag && r.object.sha !== commit),
);
const all = api("releases?per_page=100");
let draft = all.find((r) => r.tag_name === tag);
const release = (...args) => gh("release", ...args, "-R", repo);
if (!draft) {
  release(
    "create",
    tag,
    "--draft",
    "--prerelease",
    "--target",
    commit,
    "--title",
    title,
    "--notes-file",
    "notes.md",
  );
  // GitHub can take a few seconds to list a new draft.
  for (let i = 0; i < 10 && !draft; i++) {
    if (i) await new Promise((done) => setTimeout(done, 3000));
    draft = api("releases?per_page=100").find((r) => r.tag_name === tag);
  }
}
assert.ok(
  draft?.draft && draft.prerelease && draft.target_commitish === commit,
  "Only a matching unpublished draft can be updated",
);
for (const a of draft.assets) {
  assert.ok(sums.has(a.name));
  assert.equal(a.digest, "sha256:" + sums.get(a.name));
}
const missing = [...sums.keys()].filter(
  (k) => !draft.assets.some((a) => a.name === k),
);
if (missing.length) release("upload", tag, ...missing);
const checked = api("releases/" + draft.id);
assert.ok(
  checked.draft &&
    checked.prerelease &&
    checked.target_commitish === commit &&
    checked.tag_name === tag,
);
assert.equal(checked.assets.length, sums.size);
for (const a of checked.assets) {
  assert.equal(a.state, "uploaded");
  assert.equal(a.digest, "sha256:" + sums.get(a.name));
}
release(
  "edit",
  tag,
  "--title",
  title,
  "--notes-file",
  "notes.md",
  "--draft=false",
  "--prerelease",
  "--latest=false",
);
for (const [name, hash] of sums) {
  call(
    "curl",
    "--fail",
    "--silent",
    "--show-error",
    "--location",
    "--retry",
    "5",
    "--retry-all-errors",
    "-o",
    "public-" + name,
    "https://github.com/" + repo + "/releases/download/" + tag + "/" + name,
  );
  assert.equal(await digest("public-" + name), hash);
}
console.log(tag, "published and verified");
