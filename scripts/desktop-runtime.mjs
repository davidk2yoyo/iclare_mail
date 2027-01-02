import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

// Browser libraries are already compiled into the worker. Only the local
// server needs Node packages. Let npm resolve nested and shared dependencies.
const roots = [
  "unpdf",
  "htmlparser2",
  "imapflow",
  "libmime",
  "node-pop3",
  "nodemailer",
  "postal-mime",
];
const libraryDirs = new Set([
  "build",
  "dist",
  "encodings",
  "lib",
  "src",
  "esm",
]);
const entryPoints = new Set([
  "package.json",
  "index.js",
  "pino.js",
  "file.js",
  "safer.js",
  "dangerous.js",
]);

function runtimeFile(path) {
  const [top, ...rest] = path.split("/");
  if (!rest.length)
    return (
      entryPoints.has(top) ||
      /^(license|notice|copying|copyright)(\.[\w.-]+)?$/i.test(top)
    );
  if (
    rest.some((part) =>
      /^(?:benchmarks?|tests?|fixtures?|examples?|node_modules)$/i.test(part),
    )
  )
    return false;
  return libraryDirs.has(top) && /\.(?:[cm]?js|json)$/.test(path);
}

function stageDependencies(runtime) {
  const selector = roots.map((name) => `#${name}, #${name} *`).join(", ");
  // Run through npm so Windows never needs a shell to invoke npm.cmd.
  if (!process.env.npm_execpath) throw Error("Run npm run desktop:stage");
  const packages = JSON.parse(
    execFileSync(
      process.execPath,
      [process.env.npm_execpath, "query", selector, "--offline"],
      {
        encoding: "utf8",
        maxBuffer: 8 << 20,
      },
    ),
  );
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
  for (const name of roots)
    if (!packages.some((p) => p.location === "node_modules/" + name))
      throw Error("Missing desktop dependency: " + name);

  const inventory = [];
  for (const { location, version } of packages) {
    const pkg = lock[location];
    if (
      !pkg ||
      pkg.dev ||
      pkg.version !== version ||
      !pkg.resolved?.startsWith("https://registry.npmjs.org/") ||
      !pkg.integrity?.startsWith("sha512-") ||
      !/^(node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)+$/.test(location + "/") ||
      location.split("/").some((part) => part === "." || part === "..") ||
      !lstatSync(location).isDirectory()
    )
      throw Error("Unreviewed desktop dependency: " + location);
    inventory.push({ location, version, integrity: pkg.integrity });
    for (const file of readdirSync(location, {
      recursive: true,
      withFileTypes: true,
    })) {
      const path = join(file.parentPath, file.name);
      const name = relative(location, path).split(sep).join("/");
      if (name.startsWith("node_modules/")) continue;
      if (file.isSymbolicLink()) throw Error("Unexpected link: " + path);
      if (!file.isFile() || !runtimeFile(name)) continue;
      const target = join(runtime, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(path, target);
    }
  }
  writeFileSync(
    join(runtime, "node-dependencies.json"),
    JSON.stringify(inventory, null, 2),
  );
}

export const serverFiles = [
  "server/local.mjs",
  "server/speech.mjs",
  "server/ai-store.mjs",
  "server/api.ts",
  "server/tasks.ts",
  "server/mail/pdf.mjs",
  "server/mail/workflows.mjs",
  "src/evidence.ts",
  "src/flow.ts",
  "src/agent-contract.ts",
  "server/mail/permissions.mjs",
  "server/mail/chats.mjs",
  "server/ai-stream.ts",
  "server/providers.ts",
  "server/0001_ai.sql",
  "server/mail/cache.mjs",
  "server/mail/store.mjs",
  "server/mail/copy.mjs",
  "server/mail/folders.mjs",
  "src/folder-icons.ts",
  "server/mail/filters.mjs",
  "server/mail/tools.mjs",
  "server/mail/tool-list.mjs",
  "server/mail/mcp.mjs",
  "server/mail/links.mjs",
  "server/mail/watch.mjs",
  "server/mail/updates.mjs",
  "src/desktop-version.ts",
  "server/clara.mjs",
  "server/mail/pool.mjs",
  "server/mail/searches.mjs",
  "server/mail/outgoing.mjs",
  "server/mail/letters.mjs",
  "server/mail/calendar.mjs",
  "server/mail/ics.mjs",
  "server/mail/zones.mjs",
  "src/calendar.ts",
  "src/event-draft.ts",
  "src/date-hints.ts",
  "src/moments.ts",
  "server/mail/outbound.mjs",
  "server/mail/replies.mjs",
  "src/replies.ts",
  "server/mail/media.mjs",
  "server/mail/automations.mjs",
  "server/mail/content.mjs",
  "server/mail/eml.mjs",
  "server/mail/delivery.mjs",
  "server/mail/arrivals.mjs",
  "server/mail/contacts.mjs",
  "server/mail/signature.mjs",
  "src/signature.ts",
  "server/mail/endpoint.mjs",
  "server/mail/gateway.mjs",
  "server/mail/oauth.mjs",
  "server/mail/cloud-calendar.mjs",
  "server/mail/cloud-agenda.mjs",
  "server/mail/readers.mjs",
  "src/assistant.ts",
  "src/mail-format.ts",
  "server/mail/html.mjs",
  "src/inbox-agent.ts",
  "src/ai-contract.ts",
  "site-build/server/index.js",
  "LICENSE",
  "NOTICE",
  "THIRD_PARTY_LICENSES.md",
  "CONEXIONES.md",
  "LICENSE_POLICY.md",
];

export function stageRuntime(runtime) {
  mkdirSync(runtime);
  for (const file of serverFiles) {
    const target = join(runtime, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }
  writeFileSync(
    join(runtime, "package.json"),
    JSON.stringify({ type: "module", private: true }),
  );
  stageDependencies(runtime);
}
