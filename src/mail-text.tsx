// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from "react";
import type { Tr } from "./AiSession";

// Vercel embeds a long reference in GitHub comments. Collapse only that
// marker during display. Keep surrounding text and the original bytes intact.
export function mailText(text: string, tr: Tr): ReactNode {
  if (!text.includes("[vc]:")) return text;
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(/\[vc\]:\s*#[a-zA-Z0-9_+./=-]{120,}/g)) {
    if (parts.length >= 40) break;
    parts.push(
      text.slice(start, match.index),
      <details className="mailMetadata" key={match.index}>
        <summary>{tr("Vercel metadata", "Metadatos de Vercel")}</summary>
        <code>{match[0]}</code>
      </details>,
    );
    start = match.index + match[0].length;
  }
  if (!start) return text;
  parts.push(text.slice(start));
  return parts;
}
