import {
  readFileSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  cpSync,
  chmodSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
const out = "desktop-out/";
const runtime = out + "runtime/";
const crates = JSON.parse(readFileSync("src-tauri/metadata.json")).packages;
const inventory = [];
for (const { name, version, license, manifest_path } of crates) {
  if (
    !license ||
    !/(?:^|\s|\()(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|Unicode-3\.0|Zlib|0BSD|BSL-1\.0)(?:$|\s|\))/.test(
      license,
    ) ||
    license.includes(" AND ")
  )
    throw Error(name + " review " + license);
  const directory = dirname(manifest_path);
  inventory.push({ name, version, license });
  if (name !== "iclare-mail") {
    const { readdirSync } = await import("node:fs");
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      if (
        file.isFile() &&
        /^(license|copying|notice|copyright)/i.test(file.name)
      ) {
        const dest = out + "licenses/" + name + "-" + version;
        mkdirSync(dest, { recursive: true });
        copyFileSync(directory + "/" + file.name, dest + "/" + file.name);
      }
    }
  }
}
writeFileSync(
  out + "rust-dependencies.json",
  JSON.stringify(inventory, null, 2),
);
for (const file of [
  "server/local.mjs",
  "server/api.ts",
  "server/providers.ts",
  "server/0001_ai.sql",
  "src/assistant.ts",
  "src/ai-contract.ts",
  "site-build/server/index.js",
  "package.json",
  "package-lock.json",
  "LICENSE",
  "NOTICE",
  "THIRD_PARTY_LICENSES.md",
  "CONEXIONES.md",
]) {
  mkdirSync(dirname(runtime + file), { recursive: true });
  copyFileSync(file, runtime + file);
}
cpSync("server/mail", runtime + "server/mail", { recursive: true });
execFileSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["ci", "--omit=dev", "--ignore-scripts", "--no-audit"],
  { cwd: runtime, stdio: "inherit", shell: process.platform === "win32" },
);
const exe = "iclare-mail" + (process.platform === "win32" ? ".exe" : "");
copyFileSync("src-tauri/target/release/" + exe, out + exe);
chmodSync(out + exe, 0o755);
