// SPDX-License-Identifier: Apache-2.0
// A link never opens by itself. The person sees where it goes and decides.
import { useState, type ReactNode } from "react";
import { Copy, ExternalLink, TriangleAlert, X } from "lucide-react";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import { mailText } from "./mail-text";

export type Pressed = { url: string; text: string };
const host = (value: string) => {
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
/** The text names one site and the link goes to another. */
export function disguised({ url, text }: Pressed) {
  const said = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,24})(?:[/?#:]\S*)?$/i
    .exec(text.trim())?.[1]
    ?.replace(/^www\./i, "")
    .toLowerCase();
  const real = host(url);
  return (
    !!said && !!real && real !== said && !real.endsWith("." + said) && said
  );
}
export function LinkReview({
  link,
  close,
  tr,
}: {
  link?: Pressed;
  close: () => void;
  tr: Tr;
}) {
  const [note, report] = useState<{ url: string; text: string }>();
  if (!link) return null;
  const web = /^https?:/i.test(link.url);
  const other = disguised(link);
  const say = (text: string) => report({ url: link.url, text });
  return (
    <div
      className="linkReview"
      role="status"
      ref={(node) => {
        node?.scrollIntoView({ block: "nearest" });
      }}
    >
      <span>
        {web && <b>{host(link.url)}</b>}
        <bdi>{link.url.replace(/^(?:mailto|tel):/i, "")}</bdi>
        {other && (
          <em>
            <TriangleAlert size={15} />
            {tr("The text says ", "El texto dice ") +
              other +
              tr(
                ", but the link goes elsewhere.",
                ", pero el enlace va a otro sitio.",
              )}
          </em>
        )}
        {note?.url === link.url && <small>{note.text}</small>}
      </span>
      {web && (
        <button
          className="primary"
          onClick={async () => {
            try {
              await request("browse", { url: link.url });
              close();
            } catch {
              say(
                tr(
                  "Could not open it. Copy the link instead.",
                  "No se pudo abrir. Copia el enlace.",
                ),
              );
            }
          }}
        >
          <ExternalLink size={15} />
          {tr("Open in browser", "Abrir en el navegador")}
        </button>
      )}
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(
              web ? link.url : link.url.replace(/^\w+:/, "").split("?")[0],
            );
            say(tr("Copied", "Copiado"));
          } catch {
            say(tr("Could not copy it.", "No se pudo copiar."));
          }
        }}
      >
        <Copy size={15} />
        {tr("Copy", "Copiar")}
      </button>
      <button aria-label={tr("Close", "Cerrar")} onClick={close}>
        <X size={16} />
      </button>
    </div>
  );
}
/** A long address keeps its site and its beginning. The rest is seen on opening. */
export function shorten(url: string) {
  if (url.length <= 60) return url;
  try {
    const u = new URL(url);
    const path = (u.pathname + u.search).replace(/^\/$/, "");
    const start = u.host + path;
    return start.length <= 60 ? start : start.slice(0, 56) + "…";
  } catch {
    return url;
  }
}
/** Mail without a design: its addresses work, and long ones stop being a wall. */
export function PlainMail({
  runs,
  tr,
}: {
  runs: { text: string; bold?: boolean }[];
  tr: Tr;
}) {
  const [link, reveal] = useState<Pressed>();
  function parts(text: string) {
    const out: ReactNode[] = [];
    let start = 0;
    for (const m of text.matchAll(/https?:\/\/[^\s<>"'`{}|\\^]+/gi)) {
      if (out.length > 4000) break;
      let url = m[0].replace(/[.,;:!?*_]+$/, "");
      // A closing bracket belongs to the text unless it opened in the address.
      while (
        /[)\]]$/.test(url) &&
        !(url.endsWith(")") ? url.includes("(") : url.includes("["))
      )
        url = url.slice(0, -1).replace(/[.,;:!?]+$/, "");
      out.push(
        <span key={"t" + m.index}>
          {mailText(text.slice(start, m.index), tr)}
        </span>,
        <button
          type="button"
          key={m.index}
          className="mailLink"
          title={url}
          onClick={() => reveal({ url, text: url })}
        >
          {shorten(url)}
        </button>,
      );
      start = m.index + url.length;
    }
    return start ? [...out, text.slice(start)] : mailText(text, tr);
  }
  return (
    <>
      <LinkReview link={link} close={() => reveal(undefined)} tr={tr} />
      <div className="liveBody" dir="auto">
        {runs.map((r, i) =>
          r.bold ? (
            <strong key={i}>{parts(r.text)}</strong>
          ) : (
            <span key={i}>{parts(r.text)}</span>
          ),
        )}
      </div>
    </>
  );
}
