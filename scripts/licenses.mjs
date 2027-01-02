import { readFileSync, writeFileSync } from "node:fs";
const lock = JSON.parse(readFileSync("package-lock.json"));
const lines = [
  "# Dependency inventory",
  "",
  "Package | Version | License | Scope",
  "---|---|---|---",
];
let text =
  "# Third-party notices\n\nProduction dependencies and type peers follow. See DEPENDENCIES.md for build and test tools.\n";
for (const [path, p] of Object.entries(lock.packages)) {
  if (!path) continue;
  const name = path.split("node_modules/").pop();
  if (
    !["MIT", "Apache-2.0", "ISC", "BSD-2-Clause", "BSD-3-Clause"].includes(
      p.license,
    ) &&
    !(["nodemailer", "postal-mime"].includes(name) && p.license === "MIT-0") &&
    !(name === "@zone-eu/mailsplit" && p.license === "(MIT OR EUPL-1.1+)") &&
    !(
      /^@fontsource(?:-variable\/(?:inter|roboto|open-sans|montserrat)|\/lato)$/.test(
        name,
      ) && p.license === "OFL-1.1"
    ) &&
    // Used under its Apache-2.0 option.
    !(name === "dompurify" && p.license === "(MPL-2.0 OR Apache-2.0)") &&
    !(p.dev && /^lightningcss(?:-|$)/.test(name) && p.license === "MPL-2.0")
  )
    throw Error("Review required: " + name);
  lines.push(
    [name, p.version, p.license, p.dev ? "Development" : "Runtime / peer"].join(
      " | ",
    ),
  );
  if (!p.dev)
    text +=
      "\n## " +
      name +
      " " +
      p.version +
      "\n\n```\n" +
      readFileSync(
        path +
          "/" +
          ({
            imapflow: "LICENSE.txt",
            "postal-mime": "LICENSE.txt",
            "node-pop3": "LICENSE-MIT.txt",
            "@zone-eu/mailsplit": "LICENSE.MIT",
            "real-require": "LICENSE.md",
          }[name] ??
            (name.startsWith("@iconify/") ? "license.txt" : "LICENSE")),
        "utf8",
      ).replace(/[ \t]+$/gm, "") +
      "\n```\n";
}
text +=
  "\n## Tabler Icons via Iconify (bundled SVG subset)\n\n```\n" +
  readFileSync("licenses/tabler-MIT.txt", "utf8") +
  "\n```\n";
for (const c of JSON.parse(readFileSync("licenses/providers.cdx.json"))
  .components) {
  lines.push(
    [
      c.group + "/" + c.name,
      c.version,
      c.licenses[0].license.id,
      "Bundled provider marks",
    ].join(" | "),
  );
}
text +=
  "\n## PDF.js 6.5.438 (bundled in unpdf)\n\nCopyright Mozilla Foundation. Apache License 2.0\n\n" +
  readFileSync("LICENSE", "utf8").trimEnd() +
  "\n";
text +=
  "\n## Provider marks\n\n```\n" +
  readFileSync("licenses/provider-marks.txt", "utf8") +
  "\n```\n";
text +=
  "\n## Unicode CLDR (names of Windows time zones, server/mail/zones.mjs)\n\n```\n" +
  readFileSync("licenses/unicode-3.0.txt", "utf8")
    .replace(/\r\n/g, "\n")
    .trimEnd() +
  "\n```\n";
writeFileSync("DEPENDENCIES.md", lines.join("\n") + "\n");
writeFileSync("THIRD_PARTY_LICENSES.md", text);
writeFileSync("public/licenses.txt", text);
