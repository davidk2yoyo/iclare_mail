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
  const directory = dirname(manifest_path);
  const reviewedMpl = [
    "cssparser@0.38.0",
    "cssparser-macros@0.7.1",
    "dtoa-short@0.3.5",
    "option-ext@0.2.0",
    "selectors@0.41.0",
  ];
  if (license === "MPL-2.0" && reviewedMpl.includes(name + "@" + version)) {
    cpSync(directory, out + "mpl-source/" + name + "-" + version, {
      recursive: true,
    });
  } else if (
    !license ||
    !license
      .replace(/[()]/g, "")
      .split(" AND ")
      .every((group) =>
        group
          .split(/ OR |\//)
          .some((term) =>
            [
              "MIT",
              "Apache-2.0",
              "Apache-2.0 WITH LLVM-exception",
              "BSD-3-Clause",
              "ISC",
              "Unicode-3.0",
              "Zlib",
            ].includes(term.trim()),
          ),
      )
  ) {
    throw Error(name + " review " + license);
  }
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
  "src/inbox-agent.ts",
  "src/ai-contract.ts",
  "site-build/server/index.js",
  "package.json",
  "package-lock.json",
  "LICENSE",
  "NOTICE",
  "THIRD_PARTY_LICENSES.md",
  "CONEXIONES.md",
  "LICENSE_POLICY.md",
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
