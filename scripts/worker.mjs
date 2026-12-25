import { build } from "vite";
import {
  readFile,
  writeFile,
  mkdir,
  readdir,
  copyFile,
} from "node:fs/promises";
import { extname } from "node:path";
const media = {
  ".zip": "application/zip",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
};
const assets = {};
for (const f of await readdir("dist", {
  recursive: true,
  withFileTypes: true,
})) {
  if (!f.isFile()) continue;
  const file = f.parentPath.replaceAll("\\", "/") + "/" + f.name;
  if (process.argv.includes("--desktop") && file.endsWith(".zip")) continue;
  const type = media[extname(file)];
  if (!type) throw Error(file);
  assets[file.slice("dist".length)] = [
    type,
    (await readFile(file)).toString("base64"),
  ];
}
if (!assets["/index.html"]) throw Error("Missing client build");
const out = await build({
  configFile: false,
  publicDir: false,
  build: {
    ssr: "server/worker.ts",
    write: false,
    minify: false,
    rollupOptions: { output: { format: "es" } },
  },
});
const source = out.output[0].code;
if (out.output.length !== 1 || out.output[0].imports.length)
  throw Error("Expected standalone Worker");
await mkdir("site-build/server", { recursive: true });
await mkdir("site-build/drizzle", { recursive: true });
await writeFile(
  "site-build/server/index.js",
  "const SITE_ASSETS=" + JSON.stringify(assets) + ";\n" + source,
);
await copyFile("server/0001_ai.sql", "site-build/drizzle/0001_ai.sql");
const { default: worker } = await import("../site-build/server/index.js?check");
for (const path of Object.keys(assets)) {
  const res = await worker.fetch(
    new Request("https://example.test" + path),
    {},
  );
  if (
    !res.ok ||
    Buffer.from(await res.arrayBuffer()).toString("base64") !== assets[path][1]
  )
    throw Error(path);
}
console.log("Verified Worker assets", Object.keys(assets).length);
