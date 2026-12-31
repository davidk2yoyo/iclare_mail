// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import {
  logoLimit,
  signatureLimit,
  signatureMarkup,
} from "../../src/signature.ts";

export function saveSignature(input) {
  if (input === undefined || input === null) return undefined;
  const { html, logo } = input;
  if (typeof html !== "string" || html.length > signatureLimit)
    throw Error("invalid");
  if (logo !== undefined) {
    if (
      typeof logo !== "string" ||
      logo.length > logoLimit ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(logo)
    )
      throw Error("invalid");
    const png = Buffer.from(logo, "base64");
    if (
      png.length < 33 ||
      png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      png.toString("ascii", 12, 16) !== "IHDR" ||
      !png.readUInt32BE(16) ||
      png.readUInt32BE(16) > 360 ||
      !png.readUInt32BE(20) ||
      png.readUInt32BE(20) > 180
    )
      throw Error("invalid");
  }
  const safe = signatureMarkup(html);
  if (!safe.text && !logo) return undefined;
  if (safe.html.length > signatureLimit || safe.text.length > 1500)
    throw Error("invalid");
  return { html: safe.html, logo, revision: randomUUID() };
}

export function addSignature(draft, style) {
  if (style.logo) {
    const cid = randomUUID() + "@iclare-mail";
    draft.attachments = [
      {
        filename: "logo.png",
        contentType: "image/png",
        content: style.logo,
        encoding: "base64",
        cid,
      },
    ];
    draft.html +=
      '<div><img src="cid:' +
      cid +
      '" alt="" style="max-width:180px;max-height:90px"></div>';
  }
  draft.html += "<div>" + signatureMarkup(style.html).html + "</div>";
  return draft;
}
