// Windows CI builds the local helper from pinned sources.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, mkdtempSync, copyFileSync } from "node:fs";
import assert from "node:assert/strict";
const dest = resolve("desktop-out/runtime/voice");
const root = mkdtempSync(join(tmpdir(), "iclare-voice-"));
const [source, model] = JSON.parse(
  readFileSync("licenses/voice.cdx.json", "utf8"),
).components;
function download(part, file) {
  execFileSync("curl.exe", [
    "--fail",
    "--location",
    "--proto",
    "=https",
    "--retry",
    "3",
    // A truncated model (curl 18) is not retried by --retry alone.
    // curl rewrites the output file on retry. The pinned hash below is mandatory.
    "--retry-all-errors",
    "--retry-max-time",
    "720",
    "--silent",
    "--show-error",
    "--max-time",
    "360",
    "-o",
    file,
    part.externalReferences[0].url,
  ]);
  assert.equal(
    createHash("sha256").update(readFileSync(file)).digest("hex"),
    part.hashes[0].content,
  );
}
mkdirSync(dest);
const archive = join(root, "whisper.tgz");
download(source, archive);
execFileSync("tar", ["-xf", "whisper.tgz"], { cwd: root });
const src = join(root, "whisper.cpp-" + source.version);
const build = join(root, "build");
execFileSync(
  "cmake",
  [
    "-S",
    "native-voice",
    "-B",
    build,
    "-A",
    "x64",
    "-DWHISPER_SOURCE=" + src.replaceAll("\\", "/"),
  ],
  { stdio: "inherit" },
);
execFileSync(
  "cmake",
  [
    "--build",
    build,
    "--config",
    "Release",
    "--target",
    "iclare-voice",
    "--parallel",
    "3",
  ],
  { stdio: "inherit" },
);
const exe = join(dest, "iclare-voice.exe");
copyFileSync(join(build, "out/iclare-voice.exe"), exe);
download(model, join(dest, "ggml-base.bin"));
for (const file of [
  "openai-whisper-MIT.txt",
  "whisper-cpp-MIT.txt",
  "voice.cdx.json",
])
  copyFileSync("licenses/" + file, join(dest, file));
// Reference fixture stays in the build directory.
const wav = readFileSync(join(src, "samples/jfk.wav"));
const start = wav.indexOf("data");
assert.ok(
  start >= 12 && wav.readUInt32LE(24) === 16000 && wav.readUInt16LE(22) === 1,
);
const text = execFileSync(exe, ["en"], {
  input: wav.subarray(start + 8, start + 8 + wav.readUInt32LE(start + 4)),
  cwd: dest,
  timeout: 120000,
  encoding: "utf8",
});
assert.match(text, /country/i);
console.log("Offline speech recognition passed on reference audio");
if (process.env.GITHUB_ENV)
  appendFileSync(
    process.env.GITHUB_ENV,
    "ICLARE_VOICE_FIXTURE=" + join(src, "samples/jfk.wav") + "\n",
  );
