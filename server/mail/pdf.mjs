// SPDX-License-Identifier: Apache-2.0
import {
  Worker,
  workerData,
  isMainThread,
  parentPort,
} from "node:worker_threads";
if (!isMainThread && workerData?.readInvoice) {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(workerData.readInvoice), {
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: true,
  });
  if (doc.numPages > 30) throw Error("size");
  const { text } = await extractText(doc, { mergePages: true });
  parentPort.postMessage(text.slice(0, 64000));
  await doc.destroy();
}
let readers = 0;
export async function pdfText(file) {
  if (readers >= 2 || !file.data || file.data.length > 8 * 1024 * 1024)
    throw Error("size");
  const bytes = Buffer.from(file.data, "base64");
  if (bytes.subarray(0, 5).toString() !== "%PDF-") throw Error("invalid");
  const w = new Worker(new URL(import.meta.url), {
    workerData: { readInvoice: bytes },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 128 },
    stdout: true,
    stderr: true,
  });
  readers++;
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error("timeout")), 12000);
      w.once("message", resolve);
      w.once("error", () => reject(Error("invalid")));
      w.once("exit", () => reject(Error("invalid")));
    });
  } finally {
    clearTimeout(timer);
    await w.terminate();
    readers--;
  }
}
