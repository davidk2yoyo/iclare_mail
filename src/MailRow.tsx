// SPDX-License-Identifier: Apache-2.0
import { Archive, Mail, MailOpen, Paperclip, Star, Trash2 } from "lucide-react";
import { Avatar } from "./ui";
import type { Tr } from "./AiSession";
import { perform, type FolderState, type Row } from "./MailFolders";

// Text-only decoding for providers that put numeric HTML entities in snippets.
export function snippetPreview(text: string) {
  return text.replace(
    /&#(x[0-9a-f]{1,6}|[0-9]{1,7});/gi,
    (match, code: string) => {
      const n = Number.parseInt(
        code.replace(/^x/i, ""),
        /^x/i.test(code) ? 16 : 10,
      );
      return n >= 32 &&
        n <= 0x10ffff &&
        !(n >= 0xd800 && n <= 0xdfff) &&
        !/[\p{Cc}\p{Cf}]/u.test(String.fromCodePoint(n))
        ? String.fromCodePoint(n)
        : match;
    },
  );
}
/** One message in the desktop list. Name and date first, then the subject. */
export function MailRow({
  row: r,
  tr,
  color,
  active,
  outgoing,
  hidden,
  owner,
  date,
  open,
}: {
  row: Row;
  tr: Tr;
  color: string;
  active: boolean;
  outgoing: boolean;
  hidden: boolean;
  /** Shown only when the list mixes several accounts. */
  owner: boolean;
  date: (n: number | null, long?: boolean) => string;
  open: () => void;
}) {
  const who = outgoing ? r.to || "—" : r.from || "—";
  const labels = hidden ? [] : (r.automationLabels ?? []);
  return (
    <button
      className={"liveRow mailRow" + (r.unread ? " unread" : "")}
      style={{ "--owner": color } as React.CSSProperties}
      aria-pressed={active}
      onClick={open}
    >
      <span className="rowFace" title={owner ? r.a.address : undefined}>
        <Avatar name={who.replace(/^[^\p{L}\p{N}]+/u, "") || "?"} />
        {owner && <i aria-label={r.a.address} role="img" />}
      </span>
      <b>{outgoing ? tr("To: ", "Para: ") + who : who}</b>
      <time title={date(r.date, true)}>{date(r.date)}</time>
      <span className="rowSubject">
        {hidden
          ? tr("Subject hidden", "Asunto oculto")
          : r.subject || tr("No subject", "Sin asunto")}
      </span>
      <span className="rowMarks">
        {r.flagged && (
          <Star
            size={14}
            fill="currentColor"
            aria-label={tr("Starred", "Destacado")}
          />
        )}
        {r.hasFile && (
          <Paperclip size={14} aria-label={tr("Attachment", "Adjunto")} />
        )}
        {r.unread && <i aria-label={tr("Unread", "No leído")} />}
      </span>
      {!hidden && r.snippet && (
        <small className="snippet">{snippetPreview(r.snippet)}</small>
      )}
      {(r.follow || labels.length > 0) && (
        <small className="rowTags">
          {r.follow && <span>{tr("Follow-up", "Seguimiento")}</span>}
          {labels.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </small>
      )}
    </button>
  );
}
/** Shown over the date with the pointer. The toolbar has the same actions. */
export function RowTools({
  state,
  row,
  tr,
}: {
  state: FolderState;
  row: Row;
  tr: Tr;
}) {
  const items = [
    ["archive", tr("Archive", "Archivar"), Archive],
    [
      "read",
      row.unread
        ? tr("Mark read", "Marcar leído")
        : tr("Mark unread", "Marcar no leído"),
      row.unread ? MailOpen : Mail,
    ],
    ["trash", tr("Move to trash", "Mover a papelera"), Trash2],
  ] as const;
  return (
    <div className="rowTools" aria-hidden>
      {items
        .filter(
          ([k]) => k !== "archive" || ["inbox", "custom"].includes(state.role),
        )
        .map(([k, text, Icon]) => (
          <button
            key={k}
            tabIndex={-1}
            title={text}
            onClick={() => perform(state, [row], k, tr)}
          >
            <Icon size={16} />
          </button>
        ))}
    </div>
  );
}
