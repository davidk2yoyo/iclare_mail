// SPDX-License-Identifier: Apache-2.0
import PostalMime from "postal-mime";
import { attachedPictures, mailHtml } from "./html.mjs";
import { safeBody } from "./content.mjs";

// Nested attachments never leave this parser. In particular, do not bind the
// enclosed message to an account's remote-image permissions or AI context.
export async function previewMessage(file) {
  if (
    (!file?.eml && !/\.eml$/i.test(file?.name)) ||
    typeof file?.data !== "string"
  )
    throw Error("invalid");
  const raw = Buffer.from(file.data, "base64");
  if (raw.length > 8 * 1024 * 1024) throw Error("size");
  try {
    const m = await PostalMime.parse(raw, {
      forceRfc822Attachments: true,
      maxNestingDepth: 32,
      maxPartCount: 300,
      maxHeadersSize: 128 * 1024,
    });
    if (!m.from && !m.subject && !m.to?.length && !m.date)
      throw Error("invalid");
    const clean = (text) =>
      String(text ?? "")
        .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
        .trim()
        .slice(0, 500);
    const html = m.html || "";
    // Its own pictures are already here. Nothing else is ever loaded.
    const inside = attachedPictures(m.attachments);
    const { html: view, blocked } = html ? mailHtml(html, inside) : {};
    const text =
      m.text ||
      safeBody(html, true)
        .map((r) => r.text)
        .join("");
    return {
      subject: clean(m.subject),
      from: [clean(m.from?.name), clean(m.from?.address)]
        .filter(Boolean)
        .join(" · "),
      to: (m.to || [])
        .slice(0, 50)
        .map((a) => clean(a.address))
        .filter(Boolean),
      date: Number.isFinite(Date.parse(m.date)) ? Date.parse(m.date) : null,
      html: view,
      blocked,
      text,
      attachments: m.attachments.length,
    };
  } catch {
    throw Error("eml");
  }
}
