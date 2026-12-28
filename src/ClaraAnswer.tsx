// SPDX-License-Identifier: Apache-2.0
import { memo, type ReactNode } from "react";

// Only presentation. Model output is always a React text node, never HTML,
// a link, an image or a command. Drafts use their original plain text.
function inline(text: string) {
  return text
    .split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`)/g)
    .map((part, i) => {
      if (i % 2 === 0) return part;
      if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    });
}

export const ClaraAnswer = memo(function ClaraAnswer({
  text,
}: {
  text: string;
}) {
  const blocks: ReactNode[] = [];
  let items: ReactNode[] = [];
  let start: number | undefined;
  function flush() {
    if (!items.length) return;
    blocks.push(
      start === undefined ? (
        <ul key={blocks.length}>{items}</ul>
      ) : (
        <ol start={start} key={blocks.length}>
          {items}
        </ol>
      ),
    );
    items = [];
    start = undefined;
  }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const item = /^(?:(\d{1,4})[.)]|[-*+•])\s+(.+)$/.exec(line);
    if (item) {
      if ((start === undefined) !== (item[1] === undefined)) flush();
      if (!items.length && item[1]) start = Number(item[1]);
      items.push(<li key={i}>{inline(item[2])}</li>);
      continue;
    }
    if (
      !line &&
      items.length &&
      /^\s*(?:\d{1,4}[.)]|[-*+•])\s/.test(lines[i + 1] ?? "")
    )
      continue;
    flush();
    if (!line) continue;
    const title = /^#{1,6}\s+(.+)$/.exec(line);
    blocks.push(
      title ? (
        <h3 key={blocks.length}>{inline(title[1])}</h3>
      ) : (
        <p key={blocks.length}>{inline(line)}</p>
      ),
    );
  }
  flush();
  return (
    <div dir="auto" className="claraAnswer">
      {blocks}
    </div>
  );
});
