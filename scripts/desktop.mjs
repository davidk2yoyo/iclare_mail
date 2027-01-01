import {
  readFileSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  cpSync,
  chmodSync,
} from "node:fs";
import { stageRuntime } from "./desktop-runtime.mjs";
import { dirname } from "node:path";
const out = "desktop-out/";
const crates = JSON.parse(readFileSync("src-tauri/metadata.json")).packages;
// Never mix files from a previous release into a new archive.
mkdirSync(out);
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
stageRuntime(out + "runtime");
if (process.platform === "win32") {
  if (process.arch !== "x64" || process.versions.node.split(".")[0] !== "24")
    throw Error("Windows setup requires the official Node 24 x64 distribution");
  copyFileSync(process.execPath, out + "runtime/node.exe");
  copyFileSync(
    dirname(process.execPath) + "/LICENSE",
    out + "runtime/NODE-LICENSE.txt",
  );
  writeFileSync(out + "runtime/node-version.txt", process.version + "\n");
}
if (process.platform === "darwin" || process.platform === "linux") {
  // Use the official distribution and retain its complete license.
  const arch = process.platform === "darwin" ? "arm64" : "x64";
  if (process.arch !== arch || process.versions.node.split(".")[0] !== "24")
    throw Error(
      `Use the official Node.js 24 ${process.platform} ${arch} distribution`,
    );
  copyFileSync(process.execPath, out + "runtime/node");
  chmodSync(out + "runtime/node", 0o755);
  copyFileSync(
    dirname(process.execPath) + "/../LICENSE",
    out + "runtime/NODE-LICENSE.txt",
  );
  writeFileSync(out + "runtime/node-version.txt", process.version + "\n");
}
const exe = "iclare-mail" + (process.platform === "win32" ? ".exe" : "");
copyFileSync("src-tauri/target/release/" + exe, out + exe);
chmodSync(out + exe, 0o755);
