// SPDX-License-Identifier: Apache-2.0
import { useState, useRef, useEffect, type ReactNode } from "react";
import { MessagePreview, type AttachedMessage } from "./AttachedMessage";
import { ReplyIdeas } from "./ReplyIdeas";
import { Attention } from "./Attention";
import { Avatar } from "./ui";
import { SymbolIcon as Icon } from "./Icons";
import { ReadingAssistant } from "./WritingAssistant";
import { request, type Account } from "./MailConnections";
import type { Tr } from "./AiSession";
import type { Row, useFolders } from "./MailFolders";
import { snippetPreview } from "./MailRow";
import { thread } from "./mail-tools";
import { readMailbox } from "./mail-read";
import {
  MessagesSquare,
  ChevronDown,
  MailOpen,
  Sparkles,
  ReplyAll,
  Reply,
  Forward,
  FileText,
  PanelsTopLeft,
} from "lucide-react";
import { MailFrame } from "./MailFrame";
import { PlainMail } from "./MailLinks";
export type Content = {
  imageKey?: string;
  trusted?: boolean;
  /** The sender's design, already cleaned by the service. */
  html?: string;
  blocked?: boolean;
  pictures?: number;
  reply: string;
  to?: string[];
  cc?: string[];
  fromAddress?: string;
  messageId?: string;
  runs: { text: string; bold?: boolean }[];
  files: {
    name: string;
    id: string;
    size: number;
    eml?: boolean;
    /** Its name inside the message, when the text shows it. */
    cid?: string;
  }[];
};
const key = (m: Row) => JSON.stringify([m.a.id, m.epoch, m.id]);

export function LiveReader({
  privateList,
  actions,
  viewButton,
  visible,
  selected,
  load,
  previewFile,
  previewImage,
  part,
  date,
  clear,
  senders,
  body,
  compose,
  copies,
  setup,
  inline,
  composer,
  color,
  loading,
  issue,
  restore,
  folders,
  tr,
  active,
}: {
  /** Star, archive, move and the rest, in the same bar as the replies. */
  privateList: boolean;
  actions?: ReactNode;
  viewButton: ReactNode;
  visible: Row[];
  selected: Row;
  load: (r: Row, part?: string) => void;
  previewImage?: (part: string) => void;
  /** The content of an attached picture, for the text that shows it. */
  part?: (part: string) => Promise<string>;
  previewFile?: (
    part: string,
    onOpen: (value: AttachedMessage) => void,
  ) => void;
  date: (n: number | null, long?: boolean) => string;
  clear: () => void;
  senders: Account[];
  body?: Content;
  compose: (
    mode?: "reply" | "all" | "forward" | "draft",
    text?: string,
    profile?: string,
  ) => void;
  copies: string[];
  setup: () => void;
  inline: boolean;
  composer: ReactNode;
  color: (a: Account) => string;
  loading: boolean;
  issue: string;
  restore: boolean;
  folders: ReturnType<typeof useFolders>;
  tr: Tr;
  active: string;
}) {
  const related = thread(
    visible.filter((r) => r.a.id === selected.a.id && key(r) !== key(selected)),
    selected,
  );
  function contextLine(m: Row) {
    if (m === selected) return tr("Reading now", "En lectura");
    if (privateList) return tr("Preview hidden", "Vista previa oculta");
    const title = (subject: string) =>
      subject
        .replace(/^(?:(?:re|fw|fwd|回复|答复|自动答复|rv)\s*[:：]\s*)+/i, "")
        .trim();
    const topic = title(m.subject);
    if (topic === title(selected.subject) && m.snippet?.trim())
      return snippetPreview(m.snippet);
    return topic || tr("No subject", "Sin asunto");
  }
  const [eml, openEml] = useState<AttachedMessage>();
  const [plain, plainView] = useState(false),
    [attachment, extract] = useState<{
      id: string;
      name: string;
      text: string;
    }>(),
    [problem, warn] = useState("");
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const designed = !plain && !!body?.html;
  // A picture that the text already shows is not listed again below.
  const inside = (body?.files ?? []).filter(
    (f): f is typeof f & { cid: string } =>
      designed &&
      !!part &&
      !!f.cid &&
      !!body?.html?.includes('data-c="' + f.cid.replaceAll("&", "&amp;") + '"'),
  );
  const files = (body?.files ?? []).filter(
    (f) => !inside.some((i) => i.id === f.id),
  );
  return (
    <>
      {eml && (
        <MessagePreview
          value={eml}
          date={date}
          close={() => openEml(undefined)}
          tr={tr}
        />
      )}
      {problem && <p role="alert">{problem}</p>}{" "}
      <div className="readerCommands">
        <button className="liveBack" onClick={clear}>
          <Icon name="chevron-right" />
          {tr("Back", "Volver")}
        </button>
        {senders.length && folders.page && folders.role === "drafts" ? (
          <button
            className="primary"
            disabled={!body}
            onClick={() => compose("draft")}
          >
            <FileText size={17} />
            {tr("Continue draft", "Continuar borrador")}
          </button>
        ) : senders.length ? (
          <>
            <button
              className="primary"
              disabled={!body}
              onClick={() => compose("reply")}
            >
              <Reply size={17} />
              {tr("Reply", "Responder")}
            </button>
            {body?.reply && copies.length > 0 && copies.length < 25 && (
              <button
                className="outline replyGroup"
                aria-label={tr("Reply all", "Responder a todos")}
                title={tr("Reply all", "Responder a todos")}
                onClick={() => compose("all")}
              >
                <ReplyAll size={17} />
                <span>{tr("Reply all", "Responder a todos")}</span>
              </button>
            )}
            <button
              className="outline forwardOne"
              aria-label={tr("Forward", "Reenviar")}
              title={tr("Forward", "Reenviar")}
              disabled={!body}
              onClick={() => compose("forward")}
            >
              <Forward size={17} />
              <span>{tr("Forward", "Reenviar")}</span>
            </button>
          </>
        ) : (
          <button className="outline" onClick={setup}>
            <Reply size={17} />
            {tr("Set up sending to reply", "Configurar envío para responder")}
          </button>
        )}
        {actions}
        {body?.html ? (
          <button
            className="layoutToggle"
            title={
              plain
                ? tr("Formatted view", "Ver con formato")
                : tr("Plain text", "Texto plano")
            }
            onClick={() => plainView(!plain)}
            aria-label={
              plain
                ? tr("Formatted view", "Ver con formato")
                : tr("Plain text", "Texto plano")
            }
          >
            {plain ? <PanelsTopLeft size={17} /> : <FileText size={17} />}
            <span>
              {plain
                ? tr("Formatted view", "Ver con formato")
                : tr("Plain text", "Texto plano")}
            </span>
          </button>
        ) : null}
        {viewButton}
      </div>
      {inline && composer}
      {restore && (
        <h2 dir="auto">{selected.subject || tr("No subject", "Sin asunto")}</h2>
      )}
      <div className="liveMeta">
        <small>
          <i style={{ background: color(selected.a) }} />
          {selected.a.address}
        </small>
        <small
          title={tr("Remote images blocked", "Imágenes remotas bloqueadas")}
        >
          <Icon name="shield-check" />
          {tr("Protected view", "Vista protegida")}
        </small>
      </div>
      {!restore && (
        <h2 dir="auto">{selected.subject || tr("No subject", "Sin asunto")}</h2>
      )}
      {!!related.length && (
        <details className="conversationList">
          <summary>
            <MessagesSquare size={16} />
            {tr("Conversation", "Conversación")}
            <span>
              {related.length + 1} {tr("messages", "mensajes")}
            </span>
            <ChevronDown size={16} />
          </summary>
          {[selected, ...related]
            .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
            .map((m) => (
              <button
                key={key(m)}
                className="threadItem"
                aria-current={m === selected ? "true" : undefined}
                disabled={m === selected}
                onClick={() => load(m)}
              >
                <Avatar name={m.from || "?"} />
                <span>
                  <b dir="auto">{m.from}</b>
                  <small dir="auto">{contextLine(m)}</small>
                </span>
                <time title={date(m.date, true)}>{date(m.date)}</time>
              </button>
            ))}
        </details>
      )}
      <div className="liveSender">
        <Avatar name={selected.from || "?"} />
        <div>
          <b dir="auto">{selected.from}</b>
          {body?.fromAddress && !selected.from.includes(body.fromAddress) && (
            <small dir="auto">{body.fromAddress}</small>
          )}
          {body?.reply && body.reply !== body.fromAddress && (
            <small>
              {tr("Reply to ", "Responder a ")}
              {body.reply}
            </small>
          )}
        </div>
        <time>{date(selected.date, true)}</time>
      </div>
      {!!body?.to?.length && (
        <details className="recipientInfo">
          <summary>
            {tr("Recipients", "Destinatarios")} ·{" "}
            {body.to.length + (body.cc?.length ?? 0)}
          </summary>
          <p>
            {tr("To", "Para")} · {body.to.join(", ")}
          </p>
          {!!body.cc?.length && <p>Cc · {body.cc.join(", ")}</p>}
        </details>
      )}
      {loading && (
        <p role="status" className="lateWait">
          {tr("Loading…", "Cargando…")}
        </p>
      )}
      {issue && (
        <p role="alert">
          {issue}{" "}
          {!body && (
            <button className="outline" onClick={() => load(selected)}>
              {tr("Retry", "Reintentar")}
            </button>
          )}
        </p>
      )}
      {body && (
        <>
          {designed ? (
            <MailFrame
              html={body.html!}
              key={key(selected)}
              id={selected.a.id}
              imageKey={body.imageKey}
              trusted={body.trusted}
              blocked={body.blocked}
              count={body.pictures}
              inside={inside}
              part={part}
              tr={tr}
            />
          ) : (
            <PlainMail runs={body.runs} key={key(selected)} tr={tr} />
          )}
          {files.length > 0 && (
            <details className="mailFiles" open>
              <summary>
                <span>
                  {tr("Attachments", "Adjuntos")} ({files.length})
                </span>
              </summary>
              <div>
                {files.map((f) =>
                  previewFile && (f.eml || /\.eml$/i.test(f.name)) ? (
                    <div className="emlFile" key={f.id}>
                      <button
                        disabled={loading}
                        onClick={() => previewFile(f.id, openEml)}
                        title={f.name}
                      >
                        <MailOpen size={20} />
                        <span>
                          <bdi>{f.name}</bdi>
                          <small>
                            {tr("View email", "Ver correo")} ·{" "}
                            {(f.size / 1024).toLocaleString(tr("en", "es"), {
                              maximumFractionDigits: 1,
                            })}{" "}
                            KB
                          </small>
                        </span>
                      </button>
                      <button
                        disabled={loading}
                        aria-label={tr("Download ", "Descargar ") + f.name}
                        title={tr("Download ", "Descargar ") + f.name}
                        onClick={() => load(selected, f.id)}
                      >
                        <Icon name="download" />
                      </button>
                    </div>
                  ) : previewImage && /\.(png|jpe?g|webp)$/i.test(f.name) ? (
                    <div className="emlFile" key={f.id}>
                      <button
                        disabled={loading}
                        onClick={() => previewImage(f.id)}
                        title={f.name}
                      >
                        <Icon name="file-text" />
                        <span>
                          <bdi>{f.name}</bdi>
                          <small>{tr("Preview image", "Ver imagen")}</small>
                        </span>
                      </button>
                      <button
                        disabled={loading}
                        onClick={() => load(selected, f.id)}
                        aria-label={tr("Download ", "Descargar ") + f.name}
                      >
                        <Icon name="download" />
                      </button>
                    </div>
                  ) : (
                    <button
                      className="liveFile"
                      title={tr("Download ", "Descargar ") + f.name}
                      disabled={loading}
                      key={f.id}
                      onClick={() => load(selected, f.id)}
                    >
                      <Icon name="file-text" />
                      <span>
                        <bdi>{f.name}</bdi>
                        <small>
                          {f.size < 1024
                            ? f.size + " B"
                            : (f.size / 1024).toLocaleString(tr("en", "es"), {
                                maximumFractionDigits: 1,
                              }) + " KB"}
                        </small>
                      </span>
                      <Icon name="download" />
                    </button>
                  ),
                )}
              </div>
            </details>
          )}
          {restore &&
            selected.a.kind === "imap" &&
            body.files
              .filter((f) => /\.(pdf|txt|csv)$/i.test(f.name))
              .map((f) => (
                <button
                  className="outline"
                  key={"pdf" + f.id}
                  onClick={async () => {
                    const seq = ++generation.current;
                    warn("");
                    try {
                      const result = await request<{ text: string }>(
                        folders.page ? "folder" : "file",
                        {
                          ...(folders.page
                            ? {
                                view: folders.page.view,
                                folder: folders.folder,
                                kind: "body",
                              }
                            : {}),
                          id: selected.a.id,
                          message: selected.id,
                          epoch: selected.epoch,
                          part: f.id,
                          extract: true,
                        },
                      );
                      if (seq === generation.current) {
                        if (!result.text.trim()) throw Error();
                        extract({ id: f.id, name: f.name, text: result.text });
                      }
                    } catch {
                      if (seq === generation.current)
                        warn(
                          tr(
                            "Use a text PDF or a UTF-8 text file.",
                            "Usa un PDF con texto o un archivo de texto UTF-8.",
                          ),
                        );
                    }
                  }}
                >
                  {tr("Review", "Revisar")} · {f.name}
                </button>
              ))}
          {attachment && (
            <p className="sourceBar">
              <b>{attachment.name}</b>{" "}
              <button
                className="outline"
                onClick={() => {
                  generation.current++;
                  extract(undefined);
                  warn("");
                }}
              >
                {tr("Back to email", "Volver al correo")}
              </button>
            </p>
          )}
          <details key={attachment?.id} className="readerExtras" open>
            <summary>
              <Sparkles size={17} aria-hidden /> Clara{" "}
              <span>
                {attachment
                  ? tr("Selected document", "Documento seleccionado")
                  : tr("This email", "Este correo")}
              </span>
              <ChevronDown size={16} />
            </summary>{" "}
            {restore ? (
              <Attention
                key={JSON.stringify([active, attachment?.id])}
                document={!!attachment}
                tr={tr}
                id={selected.a.id}
                uid={JSON.stringify([
                  folders.folder,
                  selected.epoch,
                  selected.id,
                ])}
                from={selected.from}
                body={
                  attachment?.text ||
                  body.runs
                    .map((r) => r.text)
                    .join("")
                    .slice(0, 24000)
                }
                reply={(text) => compose("reply", text)}
                conversation={
                  !attachment &&
                  !folders.page &&
                  selected.a.kind === "imap" &&
                  related.length
                    ? async () => {
                        const items = [selected, ...related.slice(0, 7)].sort(
                          (a, b) => (a.date ?? 0) - (b.date ?? 0),
                        );
                        const lines: string[] = [];
                        for (const r of items) {
                          const data =
                            r === selected
                              ? body
                              : await readMailbox<Content>("open", {
                                  id: r.a.id,
                                  message: r.id,
                                  epoch: r.epoch,
                                });
                          lines.push(
                            (
                              r.from +
                              " · " +
                              data.runs.map((t) => t.text).join("")
                            ).slice(0, 2900),
                          );
                        }
                        return lines.join("\n");
                      }
                    : undefined
                }
              />
            ) : (
              <ReadingAssistant
                live
                key={active}
                tr={tr}
                message={{
                  from: selected.from,
                  body: body.runs.map((r) => r.text).join(""),
                }}
                reply={(text) => compose("reply", text)}
              />
            )}
            {restore && (
              <ReplyIdeas
                key={"idea" + active}
                row={selected}
                sent={
                  !!folders.page && ["sent", "drafts"].includes(folders.role)
                }
                body={body.runs.map((r) => r.text).join("")}
                tr={tr}
                reply={(text, p) => compose("reply", text, p)}
              />
            )}
          </details>
        </>
      )}
    </>
  );
}
