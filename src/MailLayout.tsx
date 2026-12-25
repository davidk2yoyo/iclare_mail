import {
  createElement,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { Tr } from "./AiSession";
import { Copy, X, ShieldCheck } from "lucide-react";
export type MailNode =
  | string
  | { tag: string; style: CSSProperties; link?: string; children: MailNode[] };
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
export function MailLayout({
  tree,
  blocked,
  tr,
}: {
  tree: MailNode[];
  blocked?: boolean;
  tr: Tr;
}) {
  const [link, reveal] = useState("");
  const [copied, report] = useState(false);
  function render(item: MailNode, key: number): ReactNode {
    if (typeof item === "string") return item;
    const { tag, children, style } = item;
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
          {tr(
            "Remote images blocked to protect your privacy.",
            "Imágenes remotas bloqueadas para proteger tu privacidad.",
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
