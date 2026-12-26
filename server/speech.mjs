// SPDX-License-Identifier: Apache-2.0
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ServiceError } from "./providers.ts";

const dir = fileURLToPath(new URL("../voice/", import.meta.url));
const helper = join(dir, "iclare-voice.exe");
let running = false;
export function localSpeech() {
  if (
    process.platform !== "win32" ||
    !existsSync(helper) ||
    !existsSync(join(dir, "ggml-base.bin"))
  )
    return;
  return async function recognize(pcm, lang, signal) {
    if (running) throw new ServiceError("voiceBusy");
    if (signal.aborted || !["es", "en"].includes(lang))
      throw new ServiceError("invalid");
    running = true;
    try {
      const text = await new Promise((resolve, reject) => {
        const child = spawn(helper, [lang], {
          cwd: dir,
          windowsHide: true,
          shell: false,
          stdio: ["pipe", "pipe", "ignore"],
          timeout: 120000,
          signal,
          env: { SystemRoot: process.env.SystemRoot },
        });
        let value = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
          value += chunk;
          if (value.length > 16000) child.kill();
        });
        const fail = () => reject(new ServiceError("speech"));
        child.on("error", fail);
        child.stdin.on("error", () => child.kill());
        child.on("close", (code) =>
          code === 0 && !signal.aborted ? resolve(value.trim()) : fail(),
        );
        child.stdin.end(pcm);
      });
      if (!text) throw new ServiceError("silence");
      return text;
    } finally {
      running = false;
    }
  };
}
