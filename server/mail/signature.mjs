// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import {
  logoLimit,
  maxPictures,
  pictureType,
  picturesLimit,
  places,
  signatureBlock,
  signatureLimit,
  signatureMarkup,
} from "../../src/signature.ts";

const valid = (ok) => {
  if (!ok) throw Error("invalid");
};
export function checkPicture(data, limit, side = 1200) {
  valid(
    typeof data === "string" &&
      data.length <= limit &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(data),
  );
  const type = pictureType(data);
  const bytes = Buffer.from(data, "base64");
  valid(type && bytes.length > 32);
  if (type === "image/png") {
    valid(
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        bytes.toString("ascii", 12, 16) === "IHDR",
    );
    for (const at of [16, 20])
      valid(bytes.readUInt32BE(at) > 0 && bytes.readUInt32BE(at) <= side);
  } else valid(bytes.subarray(0, 3).toString("hex") === "ffd8ff");
}
export function saveSignature(input) {
  if (input === undefined || input === null) return undefined;
  const { html, logo, place, width, pictures = [], simple } = input;
  valid(typeof html === "string" && html.length <= signatureLimit);
  valid(Array.isArray(pictures) && pictures.length <= maxPictures);
  valid(place === undefined || places.includes(place));
  valid(
    width === undefined ||
      (Number.isInteger(width) && width >= 32 && width <= 240),
  );
  if (logo !== undefined) checkPicture(logo, logoLimit);
  for (const picture of pictures) checkPicture(picture, picturesLimit);
  valid(
    (logo?.length ?? 0) + pictures.reduce((n, p) => n + p.length, 0) <=
      picturesLimit,
  );
  const safe = signatureMarkup(html, (src) =>
    /^picture:\d$/.test(src) && pictures[Number(src.slice(8))]
      ? src
      : undefined,
  );
  if (!safe.text && !logo && !safe.html.includes("<img")) return undefined;
  valid(safe.html.length <= signatureLimit && safe.text.length <= 1500);
  return {
    html: safe.html,
    logo,
    ...(logo && place ? { place } : {}),
    ...(logo && width ? { width } : {}),
    ...(pictures.length ? { pictures } : {}),
    ...(simple === true ? { simple: true } : {}),
    revision: randomUUID(),
  };
}

export function addSignature(draft, style) {
  const attached = new Map();
  const block = signatureBlock(style, (picture) => {
    const known = attached.get(picture);
    if (known) return "cid:" + known.cid;
    const contentType = pictureType(picture);
    const cid = randomUUID() + "@iclare-mail";
    attached.set(picture, {
      filename:
        (picture === style.logo ? "logo" : "imagen-" + attached.size) +
        (contentType === "image/png" ? ".png" : ".jpg"),
      contentType,
      content: picture,
      encoding: "base64",
      cid,
    });
    return "cid:" + cid;
  });
  if (attached.size)
    draft.attachments = [...(draft.attachments ?? []), ...attached.values()];
  draft.html += '<div style="margin-top:18px">' + block + "</div>";
  return draft;
}
