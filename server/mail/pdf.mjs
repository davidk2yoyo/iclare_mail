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
  // The caller ends this thread, which frees the document. An error raised
  // after this line could arrive first and lose the text.
  parentPort.postMessage(text.slice(0, 64000));
}
let readers = 0;
export async function pdfText(file) {
  if (!file.data || file.data.length > 8 * 1024 * 1024) throw Error("size");
  if (readers >= 2) throw Error("busy");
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

// Only decode text as data. No HTML, scripts, formulas or macros are evaluated.
export async function documentText(file) {
  if (!/\.(txt|csv)$/i.test(file.name ?? "")) return pdfText(file);
  if (typeof file.data !== "string" || file.data.length > 350000)
    throw Error("size");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.from(file.data, "base64"),
  );
  if (text.includes("\0") || !text.trim()) throw Error("invalid");
  return text.slice(0, 64000);
}
