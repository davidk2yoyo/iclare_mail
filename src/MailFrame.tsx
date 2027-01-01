// SPDX-License-Identifier: Apache-2.0
// Draws the sender's HTML in a sheet apart from the app. See public/mail-frame.js.
import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { ImageOff, ImagePlus } from "lucide-react";
import type { Tr } from "./AiSession";
import { LinkReview, type Pressed } from "./MailLinks";
import { request } from "./MailConnections";
import { forgetLetters, keepPictures, picturesOf } from "./memory";

/** The browser itself reads it here, so what it checks is what it will draw. */
export function purify(html: string) {
  return DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    ADD_ATTR: ["bgcolor", "background"],
    FORBID_TAGS: [
      "form",
      "input",
      "button",
      "select",
      "textarea",
      "option",
      "svg",
      "math",
      "audio",
      "video",
      "dialog",
      "slot",
      "template",
    ],
    FORBID_ATTR: ["srcset", "action", "formaction", "ping", "poster"],
    // Also reads plain values such as a width, so those must pass.
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel):|data:image\/|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
  }) as string;
}
type Pictures = {
  from?: number;
  list?: string[];
  parts?: Record<string, string>;
};
/** A sheet as tall as what it holds. It never sees the app, nor the network. */
export function Sheet({
  html,
  pictures = [],
  title,
  press,
}: {
  html: string;
  pictures?: Pictures[];
  title: string;
  press?: (link: Pressed) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const clean = useMemo(() => purify(html), [html]);
  const [ready, begin] = useState(0);
  const [height, grow] = useState(0);
  const sent = useRef(0);
  const pressed = useRef(press);
  pressed.current = press;
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      const view = frame.current;
      if (!view || e.source !== view.contentWindow || !e.data) return;
      const { ready, height, link, text, key, press } = e.data;
      if (ready) begin((n) => n + 1);
      if (Number.isFinite(height))
        grow(Math.max(24, Math.min(60000, Math.round(height))));
      if (
        typeof link === "string" &&
        link.length <= 8192 &&
        /^(?:https?:\/\/|mailto:|tel:)/i.test(link)
      )
        pressed.current?.({ url: link, text: String(text ?? "") });
      const dialog = key?.key === "Escape" && view.closest("dialog");
      if (dialog)
        dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      else if (key)
        view.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: String(key.key),
            ctrlKey: !!key.ctrlKey,
            metaKey: !!key.metaKey,
            shiftKey: !!key.shiftKey,
            altKey: !!key.altKey,
            repeat: !!key.repeat,
            bubbles: true,
          }),
        );
      if (press)
        for (const name of ["pointerdown", "mousedown"])
          view.dispatchEvent(new MouseEvent(name, { bubbles: true }));
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);
  useEffect(() => {
    if (!ready) return;
    sent.current = 0;
    // The sheet has no origin to name. It only listens to this window.
    frame.current?.contentWindow?.postMessage({ html: clean }, "*");
  }, [ready, clean]);
  useEffect(() => {
    if (!ready) return;
    for (const some of pictures.slice(sent.current))
      frame.current?.contentWindow?.postMessage({ pictures: some }, "*");
    sent.current = pictures.length;
  }, [ready, clean, pictures]);
  return (
    <iframe
      ref={frame}
      className="mailSheet"
      title={title}
      src="/mail-frame.html"
      // Never together with allow-same-origin: that would open the app to it.
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      style={{ height, visibility: height ? undefined : "hidden" }}
    />
  );
}
const kinds: [string, string][] = [
  ["iVBOR", "png"],
  ["/9j/", "jpeg"],
  ["R0lGOD", "gif"],
  ["UklGR", "webp"],
];
export function MailFrame({
  html,
  blocked,
  count = 0,
  imageKey,
  id,
  trusted,
  inside = [],
  part,
  tr,
}: {
  html: string;
  blocked?: boolean;
  /** How many remote pictures it asks for. */
  count?: number;
  imageKey?: string;
  id?: string;
  trusted?: boolean;
  /** Pictures attached to the message and placed in its text. */
  inside?: { id: string; cid: string }[];
  part?: (id: string) => Promise<string>;
  tr: Tr;
}) {
  const [pictures, add] = useState<Pictures[]>(() => {
    const list = imageKey && picturesOf(imageKey);
    return list ? [{ list }] : [];
  });
  const [allowed, allow] = useState(!!trusted);
  const [state, report] = useState<"" | "loading" | "failed">("");
  const [link, reveal] = useState<Pressed>();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const shown = pictures.some((p) => p.list?.some(Boolean));
  async function load(trust?: boolean) {
    if (state === "loading") return;
    report("loading");
    try {
      const all: string[] = [];
      for (let from = 0; from < Math.max(1, count); from += 12) {
        const list = await request<string[]>("images", {
          id,
          key: imageKey,
          from,
          ...(from ? {} : { trust }),
        });
        if (!from && trust !== undefined) {
          allow(trust);
          if (id) forgetLetters(id);
        }
        if (!alive.current) return;
        if (trust === false) break;
        all.push(...list);
        add((p) => [...p, { from, list }]);
      }
      if (all.some(Boolean) && imageKey) keepPictures(imageKey, all);
      report(trust !== false && !all.some(Boolean) ? "failed" : "");
    } catch {
      if (alive.current) report("failed");
    }
  }
  useEffect(() => {
    if (trusted && imageKey && !shown) void load();
  }, [imageKey]);
  useEffect(() => {
    // They came with the message: showing them tells nobody anything.
    void (async () => {
      for (const file of inside.slice(0, 30)) {
        const data = await part?.(file.id).catch(() => "");
        if (!alive.current) return;
        const kind = kinds.find(([start]) => data?.startsWith(start))?.[1];
        if (kind)
          add((p) => [
            ...p,
            {
              parts: {
                [file.cid]: "data:image/" + kind + ";base64," + data,
              },
            },
          ]);
      }
    })();
  }, [html]);
  return (
    <>
      {blocked && (
        <div className="blockedMedia" data-shown={shown || undefined}>
          {shown ? <ImagePlus size={18} /> : <ImageOff size={18} />}
          <span>
            {shown
              ? tr("Images shown", "Imágenes visibles")
              : tr(
                  "This message has images. They stay blocked because they can tell the sender when you read it.",
                  "Este correo tiene imágenes. Están bloqueadas porque pueden avisar al remitente de cuándo lo lees.",
                )}
            {state === "failed" &&
              " " + tr("Images unavailable.", "Imágenes no disponibles.")}
          </span>
          {imageKey && (
            <>
              {!shown && (
                <button
                  className="primary"
                  disabled={state === "loading"}
                  onClick={() => void load()}
                >
                  {state === "loading"
                    ? tr("Loading images…", "Cargando imágenes…")
                    : tr("Show images", "Mostrar imágenes")}
                </button>
              )}
              <button
                disabled={state === "loading"}
                onClick={() => void load(!allowed)}
              >
                {allowed
                  ? tr("Stop trusting", "Dejar de confiar")
                  : tr("Always for this sender", "Siempre de este remitente")}
              </button>
            </>
          )}
        </div>
      )}
      <LinkReview link={link} close={() => reveal(undefined)} tr={tr} />
      <div className="mailDocument">
        <Sheet
          html={html}
          pictures={pictures}
          press={reveal}
          title={tr("Message", "Mensaje")}
        />
      </div>
    </>
  );
}
