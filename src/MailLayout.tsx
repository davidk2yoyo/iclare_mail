import {
  createElement,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { mailText } from "./mail-text";
import { request } from "./MailConnections";
import type { Tr } from "./AiSession";
import { Copy, X, ShieldCheck } from "lucide-react";
export type MailNode =
  | string
  | {
      tag: string;
      index?: number;
      alt?: string;
      style: CSSProperties;
      link?: string;
      children: MailNode[];
    };
const supported = new Set(
  "div section article p span strong b em i u s small h1 h2 h3 h4 h5 h6 br hr ul ol li blockquote pre code".split(
    " ",
  ),
);
const cells: Record<string, string> = {
  table: "table",
  thead: "table-header-group",
  tfoot: "table-footer-group",
  tbody: "table-row-group",
  tr: "table-row",
  td: "table-cell",
  th: "table-cell",
};
import { forgetLetters } from "./memory";
export function MailLayout({
  tree,
  blocked,
  imageKey,
  id,
  trusted,
  tr,
}: {
  tree: MailNode[];
  blocked?: boolean;
  imageKey?: string;
  id?: string;
  trusted?: boolean;
  tr: Tr;
}) {
  const [images, display] = useState<string[]>([]),
    [allowed, allow] = useState(!!trusted),
    [failed, fail] = useState(false);
  async function load(trust?: boolean) {
    try {
      const list = await request<string[]>("images", {
        id,
        key: imageKey,
        trust,
      });
      display(list);
      if (trust !== undefined) {
        allow(trust);
        if (id) forgetLetters(id);
      }
      fail(trust !== false && !list.some(Boolean));
    } catch {
      fail(true);
    }
  }
  useEffect(() => {
    if (trusted && imageKey) void load();
  }, [imageKey]);
  const [link, reveal] = useState("");
  const [copied, report] = useState(false);
  function render(item: MailNode, key: number): ReactNode {
    if (typeof item === "string") return mailText(item, tr);
    const { tag, children, style } = item;
    if (tag === "remote") {
      const src = images[item.index ?? -1];
      return src ? (
        <img
          key={key}
          src={src}
          alt={item.alt || ""}
          style={{
            ...style,
            height: "auto",
            maxWidth: style.maxWidth || "100%",
          }}
        />
      ) : item.alt ? (
        <span className="imageLabel" key={key}>
          {item.alt}
        </span>
      ) : null;
    }
    if (tag === "br" || tag === "hr") return createElement(tag, { key });
    const content = children.map(render);
    if (tag === "a" && item.link) {
      const url = item.link;
      return (
        <span
          role="button"
          tabIndex={0}
          className="mailLink"
          title={url}
          key={key}
          style={style}
          onClick={() => {
            report(false);
            reveal(url);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              report(false);
              reveal(url);
            }
          }}
        >
          {content}
        </span>
      );
    }
    if (Object.hasOwn(cells, tag))
      return (
        <div
          key={key}
          style={{ ...style, display: cells[tag] }}
          className={"mail-" + tag}
        >
          {content}
        </div>
      );
    return createElement(
      supported.has(tag) ? tag : "div",
      {
        key,
        style: tag === "center" ? { ...style, textAlign: "center" } : style,
      },
      content,
    );
  }
  return (
    <>
      {blocked && (
        <div className="blockedMedia">
          <ShieldCheck size={16} />
          {images.some(Boolean)
            ? tr("Remote images shown", "Imágenes visibles")
            : tr(
                "Remote images blocked to protect your privacy.",
                "Imágenes remotas bloqueadas para proteger tu privacidad.",
              )}
          {imageKey && (
            <>
              {!images.some(Boolean) && (
                <button onClick={() => void load()}>
                  {tr("Show once", "Mostrar esta vez")}
                </button>
              )}
              <button onClick={() => void load(!allowed)}>
                {allowed
                  ? tr("Stop trusting", "Dejar de confiar")
                  : tr("Trust this sender", "Confiar en este remitente")}
              </button>
              {failed && tr("Images unavailable", "Imágenes no disponibles")}
            </>
          )}
        </div>
      )}
      {link && (
        <div
          className="linkReview"
          ref={(node) => {
            node?.scrollIntoView({ block: "nearest" });
          }}
          role="status"
        >
          <span>{link}</span>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                report(true);
              } catch {
                report(false);
              }
            }}
          >
            <Copy size={15} />
            {copied
              ? tr("Copied", "Copiado")
              : tr("Copy link", "Copiar enlace")}
          </button>
          <button aria-label={tr("Close", "Cerrar")} onClick={() => reveal("")}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className="mailDocument" dir="auto">
        {tree.map(render)}
      </div>
    </>
  );
}
