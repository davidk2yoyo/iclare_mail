// SPDX-License-Identifier: Apache-2.0
import { picturesLimit, pictureType } from "./signature.ts";

export const pictureUrl = (data: string) =>
  "data:" + (pictureType(data) ?? "image/png") + ";base64," + data;

const image =
  /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
/** Every picture the code names, with its whole tag. */
export const picturesIn = (html: string) =>
  [...html.matchAll(image)].map((m) => ({
    tag: m[0],
    src: (m[1] ?? m[2] ?? m[3] ?? "").replaceAll("&amp;", "&").trim(),
  }));
export type Picture = { data: string; width: number };
/**
 * Redraws a picture as small as it needs to be, without what the camera wrote
 * inside. A photo becomes JPEG, and one with transparency stays PNG.
 */
export async function shrink(
  file: Blob,
  { max = 480, limit = picturesLimit, round = false } = {},
): Promise<Picture> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const [w, h] = round ? [side, side] : [bitmap.width, bitmap.height];
    let scale = Math.min(1, max / Math.max(w, h));
    for (let i = 0; i < 12; i++, scale *= 0.8) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const draw = canvas.getContext("2d")!;
      if (round) {
        draw.arc(canvas.width / 2, canvas.height / 2, canvas.width / 2, 0, 7);
        draw.clip();
      }
      draw.drawImage(
        bitmap,
        (bitmap.width - w) / 2,
        (bitmap.height - h) / 2,
        w,
        h,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const { data } = draw.getImageData(0, 0, canvas.width, canvas.height);
      let clear = false;
      for (let at = 3; at < data.length && !clear; at += 4)
        clear = data[at] < 250;
      const options = [canvas.toDataURL("image/png")];
      if (!clear) options.push(canvas.toDataURL("image/jpeg", 0.88));
      const best = options
        .map((url) => url.split(",")[1])
        .sort((a, b) => a.length - b.length)[0];
      if (best && best.length <= limit) return { data: best, width: w };
    }
    throw Error("size");
  } finally {
    bitmap.close();
  }
}
/** Enough detail for the size it is drawn at, also on a sharp screen. */
export function neededWidth(tag: string) {
  const width = Number(
    /\bwidth\s*[=:]\s*["']?\s*(\d{1,4})(?![\d%])/i.exec(tag)?.[1],
  );
  return width ? Math.min(480, Math.max(48, width * 3)) : 480;
}
/** Points a tag to a stored picture, with the size it was meant to have. */
export function adopt(tag: string, index: number, width: number) {
  const next = tag.replace(
    /\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
    'src="picture:' + index + '"',
  );
  return /\bwidth\s*[=:]/i.test(next)
    ? next
    : next.replace(/^<img\b/i, '<img width="' + Math.min(width, 480) + '"');
}
/** Forgets the pictures the code no longer uses. */
export function tidy(html: string, pictures: string[]) {
  const used: string[] = [];
  // Only inside a picture. The same words in the text are just words.
  const next = html.replace(image, (tag, a, b, c) => {
    const index = /^picture:(\d)$/.exec((a ?? b ?? c ?? "").trim())?.[1];
    const data = index && pictures[Number(index)];
    if (!data) return tag;
    let at = used.indexOf(data);
    if (at < 0) at = used.push(data) - 1;
    return tag.replace(
      /(?<![\w-])(src\s*=\s*["']?\s*)picture:\d/i,
      "$1picture:" + at,
    );
  });
  return { html: next, pictures: used };
}
