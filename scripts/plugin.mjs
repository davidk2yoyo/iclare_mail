import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "iclare-plugin-"));
const out = resolve("public/iclare-mail-plugin.zip");
try {
  mkdirSync(join(dir, "plugins"));
  cpSync("plugins/iclare-mail", join(dir, "plugins", "iclare-mail"), {
    recursive: true,
  });
  cpSync("plugins/.agents", join(dir, ".agents"), { recursive: true });
  for (const file of ["LICENSE", "NOTICE", "plugins/README.md"])
    copyFileSync(file, join(dir, file.split("/").pop()));
  const file = join(dir, "package.zip");
  execFileSync(
    "zip",
    ["-Xqr", file, ".agents", "plugins", "LICENSE", "NOTICE", "README.md"],
    { cwd: dir },
  );
  copyFileSync(file, out);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
