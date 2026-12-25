import { createHash } from "node:crypto";
import { createReadStream, lstatSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import config from "./release.json" with { type: "json" };

if (process.argv.length !== 3) throw Error("Expected a package directory");
const dir = resolve(process.argv[2]);
const names = Object.values(config.packages);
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
