// SPDX-License-Identifier: Apache-2.0
import { useState, useRef, useEffect, type ReactNode } from "react";
import { MessagePreview, type AttachedMessage } from "./AttachedMessage";
import { ReplyIdeas } from "./ReplyIdeas";
import { Attention, formatDueBadge, useAttention } from "./Attention";
import { Avatar } from "./ui";
import { SymbolIcon as Icon } from "./Icons";
import { ReadingAssistant } from "./WritingAssistant";
import { request, type Account } from "./MailConnections";
import type { Tr } from "./AiSession";
import { perform, type Row, type useFolders } from "./MailFolders";
import { snippetPreview } from "./MailRow";
import { thread } from "./mail-tools";
import { readMailbox } from "./mail-read";
import {
  Archive,
  Clock,
  Flag,
  FolderInput,
  FunnelPlus,
  Inbox,
  Mail,
  MessagesSquare,
  MoreHorizontal,
  ChevronDown,
  MailOpen,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  ReplyAll,
  Reply,
  Forward,
  FileText,
  PanelsTopLeft,
} from "lucide-react";
import { MailFrame } from "./MailFrame";
import { DateChip, InviteCard } from "./AgendaMail";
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
    /** An invitation to a meeting. */
    calendar?: boolean;
    /** Its name inside the message, when the text shows it. */
    cid?: string;
  }[];
};
const key = (m: Row) => JSON.stringify([m.a.id, m.epoch, m.id]);

export function LiveReader({
  privateList,
  actions,
  canAct = false,
  onSnooze,
  onFilter,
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
  canAct?: boolean;
  onSnooze?: () => void;
  onFilter?: () => void;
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
    [problem, warn] = useState(""),
    [threadText, setThreadText] = useState(""),
    [threadStatus, setThreadStatus] = useState(""),
    [moreMenu, setMoreMenu] = useState<{
      width: number;
    }>();
  const barRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const topClaraRef = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!moreMenu) return;
    requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?.focus({ preventScroll: true });
    });
    const onPointerDown = (e: PointerEvent) => {
      if (!moreWrapRef.current?.contains(e.target as Node))
        setMoreMenu(undefined);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMoreMenu(undefined);
        requestAnimationFrame(() =>
          moreRef.current?.focus({ preventScroll: true }),
        );
        return;
      }
      if (e.key === "Tab") {
        setMoreMenu(undefined);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ) ?? [],
      );
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
              items.length;
      items[next]?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [moreMenu]);
  const bodyText = body
    ? body.runs
        .map((r) => r.text)
        .join("")
        .slice(0, 24000)
    : "";
  const uid = JSON.stringify([folders.folder, selected.epoch, selected.id]);
  const attention = useAttention({
    enabled: restore && !!body,
    id: selected.a.id,
    uid,
    body: attachment?.text || bodyText,
    tr,
  });
  const canArchive = ["inbox", "custom"].includes(folders.role);
  const canInbox = ["junk", "trash", "archive", "all"].includes(folders.role);
  const canJunk = ["inbox", "custom", "archive"].includes(folders.role);
  const forever = ["trash", "junk"].includes(folders.role);
  const canSend = senders.some(
    (s) => s.address.toLowerCase() === selected.a.address.toLowerCase(),
  );
  const isDraftFolder = !!(
    canSend &&
    folders.page &&
    folders.role === "drafts"
  );
  const canReplyAll = !!(
    body?.reply &&
    copies.length > 0 &&
    copies.length < 25
  );
  const starLabel = selected.flagged
    ? tr("Unstar", "Quitar destacado")
    : tr("Star", "Destacar");
  const readLabel = selected.unread
    ? tr("Mark read", "Marcar leído")
    : tr("Mark unread", "Marcar no leído");
  const trashLabel = forever
    ? tr("Delete permanently", "Eliminar definitivamente")
    : tr("Move to trash", "Mover a papelera");
  const inboxLabel =
    folders.role === "junk"
      ? tr("Not spam", "No es spam")
      : tr("Move to inbox", "Mover a entrada");
  const priorityLabel = attention.high
    ? tr("Mark normal", "Marcar normal")
    : tr("Prioritize", "Dar prioridad");
  const filterLabel = tr(
    "Create filter from messages like this",
    "Crear filtro con correos como este",
  );
  const formatLabel = plain
    ? tr("Formatted view", "Ver con formato")
    : tr("Plain text", "Texto plano");
  const closeMenu = (restoreFocus = false) => {
    setMoreMenu(undefined);
    if (restoreFocus)
      requestAnimationFrame(() =>
        moreRef.current?.focus({ preventScroll: true }),
      );
  };
  const openMore = () => {
    if (moreMenu) {
      closeMenu(true);
      return;
    }
    const width =
      barRef.current?.closest(".liveReader")?.clientWidth ?? window.innerWidth;
    setMoreMenu({ width });
  };
  const hasMore =
    canAct ||
    !!body?.html ||
    (canSend && !isDraftFolder) ||
    (restore && !!body);
  const canThread = !!(
    restore &&
    !attachment &&
    !folders.page &&
    selected.a.kind === "imap" &&
    related.length > 0 &&
    body
  );
  async function includeThread() {
    if (!body) return;
    if (threadText) {
      setThreadText("");
      setThreadStatus("");
      return;
    }
    setThreadStatus(tr("Reading conversation…", "Leyendo conversación…"));
    try {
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
          (r.from + " · " + data.runs.map((t) => t.text).join("")).slice(
            0,
            2900,
          ),
        );
      }
      setThreadText(lines.join("\n"));
      setThreadStatus(
        tr(
          "Conversation loaded. Choose Summarize or Ask.",
          "Conversación cargada. Pulsa Resumir o Preguntar.",
        ),
      );
      requestAnimationFrame(() =>
        topClaraRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        }),
      );
    } catch {
      setThreadStatus(
        tr("Couldn't read the thread", "No se pudo leer la conversación"),
      );
    }
  }
  const invite = body?.files.find((f) => f.calendar);
  const place = {
    account: selected.a.id,
    folder: folders.page ? folders.folder : "INBOX",
    epoch: selected.epoch,
    message: selected.id,
    subject: selected.subject,
    sender: selected.sender ?? body?.fromAddress ?? "",
  };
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
      <div className="readerCommands" ref={barRef}>
        <button
          className="liveBack"
          title={tr("Back to list", "Volver a la lista")}
          aria-label={tr("Back to list", "Volver a la lista")}
          onClick={clear}
        >
          <Icon name="chevron-right" />
          <span>{tr("Back", "Volver")}</span>
        </button>
        {isDraftFolder ? (
          <button
            className="primary"
            disabled={!body}
            onClick={() => compose("draft")}
          >
            <FileText size={17} />
            <span>{tr("Continue draft", "Continuar borrador")}</span>
          </button>
        ) : canSend ? (
          <>
            <button
              className="primary"
              disabled={!body}
              onClick={() => compose("reply")}
            >
              <Reply size={17} />
              <span>{tr("Reply", "Responder")}</span>
            </button>
            {canReplyAll && (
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
          <button className="outline setupSend" onClick={setup}>
            <Reply size={17} />
            <span>
              {tr("Set up sending to reply", "Configurar envío para responder")}
            </span>
          </button>
        )}
        {canAct || (restore && body) ? (
          <div className="messageActions mailTools">
            {canAct && canArchive && (
              <button
                title={tr("Archive", "Archivar")}
                aria-label={tr("Archive", "Archivar")}
                onClick={() => perform(folders, [selected], "archive", tr)}
              >
                <Archive size={16} />
              </button>
            )}
            {canAct && canInbox && (
              <button
                title={inboxLabel}
                aria-label={inboxLabel}
                onClick={() => perform(folders, [selected], "inbox", tr)}
              >
                {folders.role === "junk" ? (
                  <ShieldCheck size={16} />
                ) : (
                  <Inbox size={16} />
                )}
              </button>
            )}
            {canAct && (
              <button
                title={trashLabel}
                aria-label={trashLabel}
                onClick={() => perform(folders, [selected], "trash", tr)}
              >
                <Trash2 size={16} />
              </button>
            )}
            {canAct && (
              <button
                title={readLabel}
                aria-label={readLabel}
                onClick={() => perform(folders, [selected], "read", tr)}
              >
                {selected.unread ? <MailOpen size={16} /> : <Mail size={16} />}
              </button>
            )}
            {canAct && (
              <button
                className="barStar"
                title={starLabel}
                aria-label={starLabel}
                aria-pressed={!!selected.flagged}
                onClick={() => perform(folders, [selected], "star", tr)}
              >
                <Star
                  size={16}
                  fill={selected.flagged ? "currentColor" : "none"}
                />
              </button>
            )}
            {restore && body && (
              <button
                className="barPriority"
                title={priorityLabel}
                aria-label={priorityLabel}
                aria-pressed={attention.high}
                onClick={attention.togglePriority}
              >
                <Flag
                  size={16}
                  fill={attention.high ? "currentColor" : "none"}
                />
              </button>
            )}
            {canAct && (
              <button
                className="barMove"
                title={tr("Move to… (V)", "Mover a… (V)")}
                aria-label={tr("Move to…", "Mover a…")}
                onClick={() => folders.move([selected])}
              >
                <FolderInput size={16} />
              </button>
            )}
          </div>
        ) : (
          actions
        )}
        <div className="readerEnd">
          {hasMore && (
            <div className="readerMoreWrap" ref={moreWrapRef}>
              <button
                ref={moreRef}
                type="button"
                className="readerMore"
                title={tr("More actions", "Más acciones")}
                aria-label={tr("More actions", "Más acciones")}
                aria-haspopup="menu"
                aria-expanded={!!moreMenu}
                onClick={openMore}
              >
                <MoreHorizontal size={17} />
              </button>
              {moreMenu && (
                <div
                  ref={menuRef}
                  role="group"
                  className="readerMenu"
                  aria-label={tr("More actions", "Más acciones")}
                >
                  {moreMenu.width <= 560 && canSend && !isDraftFolder && (
                    <>
                      {canReplyAll && (
                        <button
                          type="button"
                          onClick={() => {
                            closeMenu();
                            compose("all");
                          }}
                        >
                          <ReplyAll size={16} />
                          <span>{tr("Reply all", "Responder a todos")}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!body}
                        onClick={() => {
                          closeMenu();
                          compose("forward");
                        }}
                      >
                        <Forward size={16} />
                        <span>{tr("Forward", "Reenviar")}</span>
                      </button>
                    </>
                  )}
                  {moreMenu.width <= 480 && canAct && (
                    <button
                      type="button"
                      onClick={() => {
                        closeMenu();
                        folders.move([selected]);
                      }}
                    >
                      <FolderInput size={16} />
                      <span>{tr("Move to…", "Mover a…")}</span>
                    </button>
                  )}
                  {moreMenu.width <= 440 && canAct && (
                    <button
                      type="button"
                      aria-pressed={!!selected.flagged}
                      onClick={() => {
                        closeMenu();
                        perform(folders, [selected], "star", tr);
                      }}
                    >
                      <Star
                        size={16}
                        fill={selected.flagged ? "currentColor" : "none"}
                      />
                      <span>{starLabel}</span>
                    </button>
                  )}
                  {moreMenu.width <= 440 && restore && body && (
                    <button
                      type="button"
                      aria-pressed={attention.high}
                      onClick={() => {
                        closeMenu();
                        attention.togglePriority();
                      }}
                    >
                      <Flag
                        size={16}
                        fill={attention.high ? "currentColor" : "none"}
                      />
                      <span>{priorityLabel}</span>
                    </button>
                  )}
                  {canAct && onSnooze && folders.role === "inbox" && (
                    <button
                      type="button"
                      onClick={() => {
                        closeMenu();
                        onSnooze();
                      }}
                    >
                      <Clock size={16} />
                      <span>{tr("Snooze", "Posponer")}</span>
                    </button>
                  )}
                  {canAct && canJunk && (
                    <button
                      type="button"
                      onClick={() => {
                        closeMenu();
                        perform(folders, [selected], "junk", tr);
                      }}
                    >
                      <ShieldAlert size={16} />
                      <span>{tr("Mark as spam", "Marcar como spam")}</span>
                    </button>
                  )}
                  {canAct && onFilter && (
                    <button
                      type="button"
                      className="makeFilter"
                      onClick={() => {
                        closeMenu();
                        onFilter();
                      }}
                    >
                      <FunnelPlus size={16} />
                      <span>{filterLabel}</span>
                    </button>
                  )}
                  {body?.html && (
                    <button
                      type="button"
                      className="layoutToggle"
                      onClick={() => {
                        closeMenu();
                        plainView(!plain);
                      }}
                    >
                      {plain ? (
                        <PanelsTopLeft size={16} />
                      ) : (
                        <FileText size={16} />
                      )}
                      <span>{formatLabel}</span>
                    </button>
                  )}
                  {canThread && (
                    <button
                      type="button"
                      onClick={() => {
                        closeMenu();
                        void includeThread();
                      }}
                    >
                      <MessagesSquare size={16} />
                      <span>
                        {threadText
                          ? tr("Use only this email", "Usar solo este correo")
                          : tr(
                              "Include thread in Clara",
                              "Incluir conversación en Clara",
                            )}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {viewButton}
        </div>
      </div>
      {inline && composer}
      <div className="mailHeader">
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
        <h2 dir="auto">{selected.subject || tr("No subject", "Sin asunto")}</h2>
        <div className="liveMeta">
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
      </div>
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
          <div className="claraTopWrap" ref={topClaraRef}>
            <ReadingAssistant
              mode="top"
              live={!restore}
              key={JSON.stringify([
                "top",
                active,
                attachment?.id ?? "",
                threadText ? "thread" : "single",
              ])}
              inbox={restore ? selected.a.id : undefined}
              source={
                attachment ? "document" : threadText ? "thread" : "message"
              }
              tr={tr}
              due={
                attention.proof?.due
                  ? formatDueBadge(attention.proof.due, tr)
                  : undefined
              }
              contextBadge={
                attachment ? (
                  <span className="claraContext">
                    <b>{attachment.name}</b>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        generation.current++;
                        extract(undefined);
                        warn("");
                      }}
                    >
                      {tr("Back to email", "Volver al correo")}
                    </button>
                  </span>
                ) : threadText ? (
                  <span className="claraContext">
                    <b>{tr("Conversation", "Conversación")}</b>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setThreadText("");
                        setThreadStatus("");
                      }}
                    >
                      {tr("This email only", "Solo este correo")}
                    </button>
                  </span>
                ) : canThread ? (
                  <span className="claraContext">
                    <button
                      type="button"
                      className="link"
                      onClick={() => void includeThread()}
                    >
                      {tr(
                        "Use the whole conversation",
                        "Usar toda la conversación",
                      )}{" "}
                      ({Math.min(8, related.length + 1)})
                    </button>
                  </span>
                ) : undefined
              }
              message={{
                from: selected.from,
                subject: selected.subject,
                body: attachment?.text || threadText || bodyText,
              }}
              reply={(text) => compose("reply", text)}
            />
            {(threadStatus || attention.msg) && (
              <p className="claraStatus" role="status">
                {threadStatus || attention.msg}
              </p>
            )}
            {restore && (
              <Attention from={selected.from} proof={attention.proof} tr={tr} />
            )}
          </div>
          {restore &&
            (invite ? (
              <InviteCard tr={tr} place={place} part={invite.id} />
            ) : (
              <DateChip
                tr={tr}
                place={place}
                text={bodyText}
                date={selected.date}
              />
            ))}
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
            body.files.some((f) => /\.(pdf|txt|csv)$/i.test(f.name)) && (
              <div className="reviewDocs">
                {body.files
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
                            setThreadText("");
                            setThreadStatus("");
                            extract({
                              id: f.id,
                              name: f.name,
                              text: result.text,
                            });
                            requestAnimationFrame(() =>
                              topClaraRef.current?.scrollIntoView({
                                behavior: "smooth",
                                block: "nearest",
                              }),
                            );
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
              </div>
            )}
          <div className="claraBottomWrap">
            <ReadingAssistant
              mode="bottom"
              live={!restore}
              key={"bottom-" + active}
              inbox={restore ? selected.a.id : undefined}
              source="message"
              tr={tr}
              message={{
                from: selected.from,
                subject: selected.subject,
                body: bodyText,
              }}
              reply={(text) => compose("reply", text)}
            >
              {restore && (
                <ReplyIdeas
                  key={"idea" + active}
                  row={selected}
                  sent={
                    !!folders.page && ["sent", "drafts"].includes(folders.role)
                  }
                  body={bodyText}
                  tr={tr}
                  reply={(text, p) => compose("reply", text, p)}
                />
              )}
            </ReadingAssistant>
          </div>
        </>
      )}
    </>
  );
}
