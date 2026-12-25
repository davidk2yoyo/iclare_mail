// Node 24 + GitHub CLI. Never publish automatically or copy private git history.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  copyFileSync,
  createReadStream,
  lstatSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import config from "./release.json" with { type: "json" };
import app from "../src-tauri/tauri.conf.json" with { type: "json" };

const [mode, input, notes, ...extra] = process.argv.slice(2);
const tag = "v" + app.version;
const repo = config.repository;
const gh = (...args) =>
  execFileSync("gh", args, { encoding: "utf8", stdio: "pipe" }).trim();
const dir = resolve(input || ".");
const names = Object.values(config.packages);
if (mode === "stage" && /^\d+$/.test(input) && !notes) {
  const source = "davidk2yoyo/iclare_mail";
  const run = JSON.parse(gh("api", `repos/${source}/actions/runs/${input}`));
  if (
    run.path !== ".github/workflows/desktop.yml" ||
    run.head_branch !== "main" ||
    run.conclusion !== "success" ||
    !/^[a-f0-9]{40}$/.test(run.head_sha)
  )
    throw Error(
      "Check out the exact successful Desktop main revision before staging.",
    );
  // Permit site and documentation changes after a successful native build.
  execFileSync("git", [
    "diff",
    "--exit-code",
    "--quiet",
    run.head_sha,
    "--",
    ".",
    ":(exclude)website/**",
    ":(exclude)*.md",
  ]);
  const temp = mkdtempSync(resolve(tmpdir(), "iclare-"));
  const dest = resolve(tmpdir(), `iClare-${tag}-${input}`);
  const artifacts = {
    windows: "iClare-Mail-Windows-x64",
    mac: "iclare-macos-latest",
    linux: "iclare-ubuntu-24.04",
  };
  for (const [id, name] of Object.entries(artifacts)) {
    try {
      gh(
        "run",
        "download",
        input,
        "-R",
        source,
        "-n",
        name,
        "-D",
        resolve(temp, id),
      );
    } catch {
      throw Error("Download failed for " + name);
    }
  }
  mkdirSync(dest);
  for (const id of Object.keys(artifacts)) {
    const path = resolve(
      temp,
      id,
      id === "windows" ? "iClare-Mail-Setup.exe" : "iclare-mail.tar.gz",
    );
    if (!lstatSync(path).isFile()) throw Error("Invalid artifact");
    copyFileSync(path, resolve(dest, config.packages[id]));
  }
  console.log("Internal review only:", dest);
} else if (
  (mode === "check" && input && !notes) ||
  (mode === "draft" && input && notes && !extra.length)
) {
  const sums = [];
  for (const name of names) {
    const path = resolve(dir, name);
    const stat = lstatSync(path);
    if (!stat.isFile() || !stat.size) throw Error("Invalid file: " + name);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    sums.push(hash.digest("hex") + "  " + name);
  }
  if (sums[1].slice(0, 64) === sums[2].slice(0, 64))
    throw Error("Duplicate macOS/Linux packages");
  const checksum = resolve(dir, "SHA256SUMS.txt");
  writeFileSync(checksum, sums.join("\n") + "\n");
  console.log(tag, checksum);
  if (mode === "draft") {
    if (!lstatSync(notes).isFile() || !lstatSync(notes).size)
      throw Error("Missing release notes");
    if (
      gh(
        "repo",
        "view",
        repo,
        "--json",
        "visibility",
        "--jq",
        ".visibility",
      ) !== "PUBLIC"
    )
      throw Error("Expected public destination");
    console.log(
      gh(
        "release",
        "create",
        tag,
        "-R",
        repo,
        "--verify-tag",
        "--draft",
        "--title",
        "iClare Mail " + tag,
        "--notes-file",
        resolve(notes),
        ...names.map((name) => resolve(dir, name)),
        checksum,
      ),
    );
  }
} else
  throw Error("Use stage RUN_ID | check DIRECTORY | draft DIRECTORY NOTES.md");
