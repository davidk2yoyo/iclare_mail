// SPDX-License-Identifier: Apache-2.0
import { useMemo } from "react";
import type { Tr } from "./AiSession";
import { Sheet } from "./MailFrame";
import { signatureBlock, type SignatureStyle } from "./signature";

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
            style.html,
            style.logo && "data:image/png;base64," + style.logo,
          )
        : "",
    [style?.html, style?.logo],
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
