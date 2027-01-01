// SPDX-License-Identifier: Apache-2.0
import { useMemo } from "react";
import type { Tr } from "./AiSession";
import { Sheet } from "./MailFrame";
import { pictureType, signatureBlock, type SignatureStyle } from "./signature";

/** Drawn like the message someone will receive, away from the styles of the app. */
export function SignaturePreview({
  text,
  style,
  tr,
}: {
  text: string;
  style?: SignatureStyle;
  tr: Tr;
}) {
  const html = useMemo(
    () =>
      style?.html || style?.logo
        ? "<style>body{margin:4px 0;font:16px Arial,sans-serif}</style>" +
          signatureBlock(
            style,
            (picture) => "data:" + pictureType(picture) + ";base64," + picture,
          )
        : "",
    [style?.html, style?.logo, style?.place, style?.width, style?.pictures],
  );
  return (
    <div className="signatureCard" data-sheet={!!html || undefined} dir="auto">
      {html ? (
        <Sheet html={html} title={tr("Signature", "Firma")} />
      ) : (
        <div>{text}</div>
      )}
    </div>
  );
}
