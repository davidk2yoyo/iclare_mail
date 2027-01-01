import { Users } from "lucide-react";
import { readPeople } from "./people";
import type { LetterStart } from "./Letters";
import { SignaturePreview } from "./SignaturePreview";
import type { SignatureStyle } from "./signature";
import { WindowFrame, framed } from "./WindowFrame";
import { useOutbox } from "./LiveOutbox";
import { ExternalLink } from "lucide-react";
import {
  onlyPictures,
  WritingArea,
  type Writing,
  type TextRange,
} from "./RichBody";
import { MessageBody } from "./MessageBody";
import type { Run } from "./core";
import { PenLine, ChevronDown, ChevronUp } from "lucide-react";
import { WritingAssistant } from "./WritingAssistant";
import { Dictation } from "./Dictation";
import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { request, type Account } from "./MailConnections";
import { SymbolIcon as Icon } from "./Icons";
import { MailboxAi, type Tr } from "./AiSession";

import { ProfileTools } from "./ReplyIdeas";
export type Draft = {
  inbox?: string;
  account?: string;
  contact?: string;
  profile?: string;
  guide?: string;
  personalSignature?: string;
  composeId?: string;
  draftSource?: string;
  readOnly?: boolean;
  /** It was already saved when it was opened. Closing it must not delete it. */
  stored?: boolean;
  /** It came from another window with words in it. Closing it must ask. */
  written?: boolean;
  /** The time chosen in Send later. */
  later?: string;
  quote?: string;
  refs?: string[];
  mismatch?: boolean;
  attachments?: { name: string; data: string }[];
  includeSignature?: boolean;
  mode?: "reply" | "forward" | "all";
  inReplyTo?: string;
  lines?: Run[][];
  id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
};
type Preview = {
  signaturePreview?: { text: string; style: SignatureStyle };
  lines?: Run[][];
  ticket: string;
  from: string;
  draft: {
    to: string[];
    cc: string[];
    bcc: string[];
    subject: string;
    text: string;
  };
};
/** What the composer holds right now, for whoever has to move it. */
export type Held = {
  value: Draft;
  leaving: () => boolean;
  discard: () => Promise<void>;
  save: () => Promise<boolean>;
};
export function LiveComposer({
  initial,
  source,
  accounts,
  tr,
  local,
  close,
  detached = false,
  native = detached,
  popout,
  many,
  hold,
}: {
  initial: Draft;
  source?: string;
  accounts: Account[];
  tr: Tr;
  local: boolean;
  detached?: boolean;
  native?: boolean;
  popout?: () => void;
  /** Turns this message into one for each person of a list. */
  many?: (start: LetterStart) => void;
  hold?: (v: Held) => void;
  close: (status?: string) => void;
}) {
  const [composeId] = useState(
    () => initial.composeId ?? crypto.randomUUID().replaceAll("-", ""),
  );
  const [dictating, record] = useState(false);
  const [range, selectRange] = useState<TextRange>();
  const [assistant, assist] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const [form, edit] = useState(initial),
    [preview, review] = useState<Preview>(),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [blocked, block] = useState(false),
    [closing, askClose] = useState(false),
    [copied, setCopied] = useState(false);
  const readOnly = !!initial.readOnly;
  const writer = useRef<Writing>(null);
  const [copies, showCopies] = useState(!!(initial.cc || initial.bcc));
  const [include, sign] = useState(initial.includeSignature ?? true);
  const aiInbox = native
    ? (form.inbox ?? accounts.find((a) => a.id === form.id)?.aiInbox)
    : undefined;
  const signature =
    form.personalSignature || accounts.find((a) => a.id === form.id)?.signature;
  const signatureStyle = form.personalSignature
    ? undefined
    : accounts.find((a) => a.id === form.id)?.signatureStyle;
  const out = useOutbox(
    native && !readOnly,
    form,
    edit,
    composeId,
    tr,
    fail,
    close,
    include,
    signature,
    signatureStyle?.revision,
  );
  const touched =
    !!initial.written || JSON.stringify(form) !== JSON.stringify(initial);
  // Opening another message can take this editor off the screen at any time.
  useLayoutEffect(() => {
    hold?.({
      value: { ...out.value, written: touched || undefined },
      leaving: out.leaving,
      discard: out.discard,
      save: out.saveNow,
    });
  });
  /** Pictures left on the text go inside it. Anything else is attached. */
  function bring(files: FileList, target: EventTarget) {
    if (
      writer.current &&
      onlyPictures(files) &&
      target instanceof Element &&
      target.closest(".writing")
    )
      void writer.current.picture([...files]);
    else void out.attach(files);
  }
  const allowedAccounts = form.draftSource
    ? accounts.filter(
        (a) =>
          !form.account ||
          a.address.toLowerCase() === form.account.toLowerCase(),
      )
    : accounts;
  const labels = {
    to: tr("To", "Para"),
    cc: "Cc",
    bcc: tr("Bcc", "Cco"),
    subject: tr("Subject", "Asunto"),
  };
  const fields = Object.keys(labels) as (keyof typeof labels)[];
  useEffect(() => {
    if (popout) {
      ref.current?.show();
      ref.current?.scrollIntoView({ block: "nearest" });
    } else ref.current?.showModal();
  }, []);
  useEffect(() => {
    if (!detached) return;
    document.title =
      (form.subject || tr("New message", "Nuevo mensaje")) + " · iClare Mail";
    window.addEventListener("iclare-close", cancel);
    return () => window.removeEventListener("iclare-close", cancel);
  });
  /** Closing the window first would leave the draft behind. */
  async function discard() {
    lock(true);
    await Promise.race([
      out.discard(),
      new Promise((done) => setTimeout(done, 5000)),
    ]);
    close();
  }
  function cancel() {
    if (busy) return;
    if (closing) {
      askClose(false);
      return;
    }
    if (readOnly || out.at) {
      close();
      return;
    }
    const same = JSON.stringify(form) === JSON.stringify(initial);
    if (blocked || (same && (initial.stored || !initial.written))) {
      if (blocked || !initial.stored) void discard();
      else close();
      return;
    }
    if (native) {
      askClose(true);
      return;
    }
    if (confirm(tr("Discard changes?", "¿Descartar cambios?"))) void discard();
  }
  async function submit() {
    if (busy || blocked || dictating) return;
    lock(true);
    fail("");
    try {
      if (native) {
        await out.send();
        return;
      }
      if (!preview) {
        if (
          (!form.text.trim() &&
            !form.lines?.some((l) => l.some((r) => r.image))) ||
          form.text.length > 32000
        ) {
          fail(
            tr(
              "Write a message of up to 32,000 characters.",
              "Escribe un mensaje de hasta 32.000 caracteres.",
            ),
          );
          return;
        }
        if (local)
          review(
            await request<Preview>("prepare", {
              ...form,
              composeId,
              includeSignature: !!(signature || signatureStyle) && include,
              expectedSignatureRevision: include
                ? signatureStyle?.revision
                : undefined,
              expectedSignature: include ? signature : undefined,
            }),
          );
        else {
          const { to, cc, bcc, subject, text } = form;
          const list = (s: string) =>
            s ? s.split(",").map((x) => x.trim()) : [];
          const all = [...list(to), ...list(cc), ...list(bcc)];
          if (
            !subject.trim() ||
            !text.trim() ||
            !all.length ||
            all.length > 25 ||
            all.some((x) => !/^\S+@\S+\.\S+$/.test(x)) ||
            new Set(all.map((x) => x.toLowerCase())).size !== all.length
          )
            throw Error("invalid");
          review({
            ticket: "demo",
            lines: form.lines,
            from: accounts.find((a) => a.id === form.id)!.address,
            draft: {
              to: list(to),
              cc: list(cc),
              bcc: list(bcc),
              subject,
              text,
            },
          });
        }
        return;
      }
      if (!local) {
        close(
          tr(
            "Simulation complete. Nothing was sent.",
            "Simulación completada. No se envió nada.",
          ),
        );
        return;
      }
      const result = await request<{ accepted: string[]; rejected: string[] }>(
        "deliver",
        { id: form.id, ticket: preview.ticket },
      );
      if (result.rejected.length) {
        block(true);
        fail(
          tr(
            "Partial delivery. Rejected addresses: ",
            "Envío parcial. Direcciones rechazadas: ",
          ) + result.rejected.join(", "),
        );
        return;
      }
      close(tr("Message accepted by SMTP", "Mensaje aceptado por SMTP"));
    } catch (e) {
      if (!preview)
        fail(
          e instanceof Error && e.message === "invalid"
            ? tr(
                "Check the addresses and content. Use up to 25 unique addresses, separated by commas.",
                "Revisa direcciones y contenido. Usa hasta 25 direcciones únicas separadas por comas.",
              )
            : tr(
                "Could not connect to the sending server.",
                "No se pudo conectar con el servidor de envío.",
              ),
        );
      else if (e instanceof Error && e.message === "expired") {
        review(undefined);
        fail(
          tr(
            "Review expired. Check your connection and review again.",
            "La revisión caducó. Comprueba la conexión y revisa otra vez.",
          ),
        );
      } else {
        block(true);
        fail(
          tr(
            "Delivery uncertain. Check with the provider before resending.",
            "Resultado incierto. Consulta al proveedor antes de reenviar.",
          ),
        );
      }
    } finally {
      lock(false);
    }
  }
  const title = readOnly
    ? tr("Verify delivery", "Verificar entrega")
    : preview
      ? tr("Review message", "Revisar mensaje")
      : initial.mode === "all"
        ? tr("Reply all", "Responder a todos")
        : initial.mode === "reply"
          ? tr("Reply", "Responder")
          : initial.mode === "forward"
            ? tr("Forward", "Reenviar")
            : tr("New message", "Nuevo mensaje");
  return (
    <dialog
      onDragOver={(e) => {
        if (native) e.preventDefault();
      }}
      onDropCapture={(e) => {
        if (native && e.dataTransfer.files.length) {
          e.preventDefault();
          e.stopPropagation();
          bring(e.dataTransfer.files, e.target);
        }
      }}
      onPasteCapture={(e) => {
        if (native && e.clipboardData.files.length) {
          e.preventDefault();
          e.stopPropagation();
          bring(e.clipboardData.files, e.target);
        }
      }}
      className={
        popout
          ? "liveEditor inlineReply"
          : detached
            ? "liveEditor detached"
            : "liveEditor"
      }
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <div className="liveForm">
        {detached && framed ? (
          <WindowFrame tr={tr} title={title} close={cancel} busy={busy} />
        ) : (
          <div className="liveHead">
            <img src="/brand/envelope.svg" width="30" alt="" />
            <h2>{title}</h2>
            {popout && !out.at && (
              <button
                type="button"
                aria-label={tr("Open in window", "Abrir en ventana")}
                onClick={() => popout()}
              >
                <ExternalLink size={17} />
              </button>
            )}
            <button
              type="button"
              aria-label={tr("Close", "Cerrar")}
              disabled={busy}
              onClick={cancel}
            >
              <Icon name="x" />
            </button>
          </div>
        )}
        {readOnly && (
          <p className="readOnlyNotice" role="status">
            {tr(
              "Delivery could not be confirmed. Check Sent before sending again. You can copy your text below.",
              "No pudimos confirmar si se envió. Revisa tu carpeta Enviados antes de volver a enviarlo. Puedes copiar el texto abajo.",
            )}
          </p>
        )}
        <form
          inert={!!out.at || busy || closing}
          className="liveFields"
          id="mailForm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!readOnly && !preview && !assistant) void submit();
          }}
        >
          <label>
            <span>{tr("From", "De")}</span>
            {readOnly ? (
              <b>
                {accounts.find((a) => a.id === form.id)?.address ||
                  form.account ||
                  "—"}
              </b>
            ) : preview ? (
              <b>{preview.from}</b>
            ) : (
              <select
                required
                disabled={
                  dictating ||
                  assistant ||
                  (!!form.draftSource && allowedAccounts.length <= 1)
                }
                value={form.id}
                onChange={(e) => {
                  sign(true);
                  edit({ ...form, id: e.target.value });
                }}
              >
                <option value="">
                  {tr("Choose sending account", "Elige cuenta de envío")}
                </option>
                {allowedAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.address}
                  </option>
                ))}
              </select>
            )}
          </label>
          {!readOnly && !preview && !form.id && form.account && (
            <p className="sendMissing" role="status">
              {tr(
                "Sending is not set up for " +
                  form.account +
                  ". Configure it in Settings → Accounts or pick another account.",
                "Falta configurar el envío para " +
                  form.account +
                  " en Ajustes → Cuentas, o elige otra cuenta.",
              )}
            </p>
          )}
          {!readOnly && !preview && (
            <button
              type="button"
              className="copyToggle"
              aria-expanded={copies}
              onClick={() => showCopies(!copies)}
            >
              Cc · {labels.bcc}
              {copies ? <ChevronUp /> : <ChevronDown />}
            </button>
          )}
          {fields.map((key) => {
            if (
              (key === "cc" || key === "bcc") &&
              (readOnly
                ? !form[key]
                : preview
                  ? !preview.draft[key].length
                  : !copies && !form[key])
            )
              return null;
            const value = readOnly ? form[key] : preview?.draft[key];
            return (
              <label key={key} className={"header-" + key}>
                <span>{labels[key]}</span>
                {readOnly || preview ? (
                  <b dir="auto">
                    {(Array.isArray(value) ? value.join(", ") : value) || "—"}
                  </b>
                ) : (
                  <input
                    dir="auto"
                    required={key === "to" || key === "subject"}
                    type={key === "subject" ? "text" : "email"}
                    multiple={key !== "subject"}
                    maxLength={key === "subject" ? 300 : 6400}
                    placeholder={
                      key === "to"
                        ? tr(
                            "Separate addresses with commas",
                            "Separa las direcciones con comas",
                          )
                        : ""
                    }
                    list={
                      native && key !== "subject"
                        ? "people" + composeId
                        : undefined
                    }
                    value={form[key]}
                    onChange={(e) => edit({ ...form, [key]: e.target.value })}
                  />
                )}
              </label>
            );
          })}
          {readOnly ? (
            <>
              <div className="liveBody outgoingPreview" dir="auto">
                <MessageBody
                  value={{ lines: form.lines, body: form.text }}
                  tr={tr}
                />
              </div>
              {!!form.attachments?.length && (
                <div className="outFiles composeTools">
                  {form.attachments.map((f, i) => (
                    <span key={i} className="filePill">
                      {f.name}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : preview ? (
            <div className="liveBody outgoingPreview" dir="auto">
              <MessageBody
                value={{ lines: preview.lines, body: preview.draft.text }}
                tr={tr}
              />
              {preview.signaturePreview && (
                <SignaturePreview {...preview.signaturePreview} tr={tr} />
              )}
            </div>
          ) : (
            <>
              {native && (
                <ProfileTools
                  form={form}
                  tr={tr}
                  writer={writer}
                  change={(profile, guide, personalSignature) =>
                    edit((old) => ({
                      ...old,
                      guide,
                      profile,
                      personalSignature,
                    }))
                  }
                />
              )}
              <WritingArea
                ref={writer}
                value={{ body: form.text, lines: form.lines }}
                tr={tr}
                update={(v) => {
                  if (range) {
                    selectRange(undefined);
                    assist(false);
                  }
                  edit((f) => ({ ...f, lines: v.lines, text: v.body }));
                }}
              />
              {native && out.fields}
              {(signature || signatureStyle) && (
                <div className="signaturePreview">
                  <button
                    type="button"
                    aria-pressed={include}
                    onClick={() => sign(!include)}
                  >
                    <PenLine size={16} />
                    {include
                      ? tr("Remove signature", "Quitar firma")
                      : tr("Insert signature", "Insertar firma")}
                  </button>
                  {include && (
                    <SignaturePreview
                      text={signature ?? ""}
                      style={signatureStyle}
                      tr={tr}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </form>
        {native && !readOnly && !preview && !out.at && (
          <div inert={busy || closing}>
            {out.tools(
              many && !form.attachments?.length && (
                <button
                  type="button"
                  className="sendMany"
                  onClick={() => {
                    void out.discard();
                    many({
                      subject: form.subject,
                      text: form.text,
                      lines: form.lines,
                      people: readPeople(form.to),
                    });
                  }}
                >
                  <Users size={15} />
                  {tr("One for each person", "Uno para cada persona")}
                </button>
              ),
            )}
          </div>
        )}
        {closing && (
          <div
            className="closeChoice"
            role="alertdialog"
            aria-label={tr("Close this message?", "¿Cerrar este mensaje?")}
          >
            <strong>
              {tr("Close this message?", "¿Cerrar este mensaje?")}
            </strong>
            <div>
              {form.id && (
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    lock(true);
                    const ok = await out.saveNow();
                    lock(false);
                    if (ok) close(tr("Draft saved", "Borrador guardado"));
                    else askClose(false);
                  }}
                >
                  {tr("Save draft", "Guardar borrador")}
                </button>
              )}
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => void discard()}
              >
                {tr("Discard", "Descartar")}
              </button>
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={() => askClose(false)}
              >
                {tr("Keep writing", "Seguir")}
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {!readOnly && !preview && assistant && (
          <MailboxAi mailbox={aiInbox}>
            <WritingAssistant
              inbox={aiInbox ?? form.inbox}
              guide={form.guide}
              body={range?.text ?? form.text}
              selected={!!range}
              reply={range ? undefined : source}
              tr={tr}
              first={form.contact ?? ""}
              subject={form.subject}
              to={form.to}
              close={() => {
                selectRange(undefined);
                assist(false);
              }}
              apply={(value, subject) =>
                subject
                  ? edit({ ...form, subject: value })
                  : range
                    ? range.apply(value)
                    : writer.current?.replace(value)
              }
            />
          </MailboxAi>
        )}
        {readOnly ? (
          <div className="liveFoot">
            <button
              type="button"
              className="outline"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(form.text)
                  .then(() => setCopied(true))
                  .catch(() => {});
              }}
            >
              {copied
                ? tr("Text copied", "Texto copiado")
                : tr("Copy text", "Copiar texto")}
            </button>
            <button type="button" className="primary" onClick={() => close()}>
              {tr("Close", "Cerrar")}
            </button>
          </div>
        ) : out.at ? (
          out.undo
        ) : (
          <div className="liveFoot">
            {!preview && (
              <>
                <button
                  disabled={busy || dictating}
                  aria-expanded={assistant}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    selectRange(
                      assistant ? undefined : writer.current?.selection(),
                    );
                    assist(!assistant);
                  }}
                  className="agentLaunch"
                >
                  <Icon name="sparkles" />
                  {tr("Write with AI", "Escribir con IA")}
                </button>
                <MailboxAi mailbox={aiInbox}>
                  <Dictation
                    tr={tr}
                    label={tr("Dictate message", "Dictar mensaje")}
                    onActive={record}
                    insert={(text) => writer.current?.insert(text)}
                  />
                </MailboxAi>
              </>
            )}
            <small>
              {native
                ? null
                : local
                  ? tr("Review before sending", "Revisa antes de enviar")
                  : tr("Demo · No delivery", "Demo · Sin envío")}
            </small>
            {preview && !blocked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => review(undefined)}
              >
                {tr("Edit", "Editar")}
              </button>
            )}
            {!blocked && (
              <button
                form="mailForm"
                type={preview ? "button" : "submit"}
                onClick={preview ? () => void submit() : undefined}
                key={String(!!preview)}
                className="primary"
                disabled={busy || assistant || dictating}
                title={
                  assistant
                    ? tr(
                        "Use the text or close the assistant to send",
                        "Usa el texto o cierra el asistente para enviar",
                      )
                    : undefined
                }
              >
                <Icon name={native || preview ? "send" : "eye"} />
                {busy
                  ? "…"
                  : native
                    ? out.label
                    : !preview
                      ? tr("Review", "Revisar")
                      : local
                        ? tr("Confirm and send", "Confirmar y enviar")
                        : tr("Simulate send", "Simular envío")}
              </button>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
