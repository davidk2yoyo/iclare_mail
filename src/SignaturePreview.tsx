// SPDX-License-Identifier: Apache-2.0
import {
  plainSignatureHTML,
  signatureMarkup,
  type SignatureStyle,
} from "./signature";

export function SignaturePreview({
  text,
  style,
}: {
  text: string;
  style?: SignatureStyle;
}) {
  const html = style?.html
    ? signatureMarkup(style.html).html
    : plainSignatureHTML(text);
  return (
    <div className="signatureCard" dir="auto">
      {style?.logo && (
        <img src={"data:image/png;base64," + style.logo} alt="" />
      )}
      <div
        dangerouslySetInnerHTML={{ __html: html.replace(/ href="[^"]*"/g, "") }}
      />
    </div>
  );
}
