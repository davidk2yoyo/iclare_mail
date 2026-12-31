import { SignaturePreview } from "./SignaturePreview";
import type { SignatureStyle } from "./signature";
import { WindowFrame, framed } from "./WindowFrame";
import { useOutbox } from "./LiveOutbox";
import { ExternalLink } from "lucide-react";
import { WritingArea, type Writing, type TextRange } from "./RichBody";
import { MessageBody } from "./MessageBody";
import type { Run } from "./core";
import { PenLine, ChevronDown, ChevronUp } from "lucide-react";
import { WritingAssistant } from "./WritingAssistant";
import { Dictation } from "./Dictation";
import { useState, useRef, useEffect } from "react";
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
}: {
  initial: Draft;
  source?: string;
  accounts: Account[];
  tr: Tr;
  local: boolean;
  detached?: boolean;
  native?: boolean;
  popout?: (v: Draft) => void;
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
    [blocked, block] = useState(false);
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
    native,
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
  function cancel() {
    if (busy) return;
    if (out.at) {
      close();
      return;
    }
    if (
      blocked ||
      JSON.stringify(form) === JSON.stringify(initial) ||
      confirm(tr("Discard changes?", "¿Descartar cambios?"))
    ) {
      void out.discard();
      close();
    }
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
        if (!form.text.trim() || form.text.length > 32000) {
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
            : tr("Check your SMTP connection.", "Comprueba la conexión SMTP."),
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
  const title = preview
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
          void out.attach(e.dataTransfer.files);
        }
      }}
      onPasteCapture={(e) => {
        if (native && e.clipboardData.files.length) {
          e.preventDefault();
          e.stopPropagation();
          void out.attach(e.clipboardData.files);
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
                onClick={() => popout(out.value)}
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
        <form
          inert={!!out.at || busy}
          className="liveFields"
          id="mailForm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!preview && !assistant) void submit();
          }}
        >
          <label>
            <span>{tr("From", "De")}</span>
            {preview ? (
              <b>{preview.from}</b>
            ) : (
              <select
                required
                disabled={dictating || assistant}
                value={form.id}
                onChange={(e) => {
                  sign(true);
                  edit({ ...form, id: e.target.value });
                }}
              >
                <option value="">
                  {tr("Choose SMTP account", "Elige cuenta SMTP")}
                </option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.address} · {a.host}
                  </option>
                ))}
              </select>
            )}
          </label>
          {!preview && (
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
              (preview ? !preview.draft[key].length : !copies && !form[key])
            )
              return null;
            const value = preview?.draft[key];
            return (
              <label key={key} className={"header-" + key}>
                <span>{labels[key]}</span>
                {preview ? (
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
          {preview ? (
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
        {native && !preview && !out.at && <div inert={busy}>{out.tools}</div>}
        {error && <p role="alert">{error}</p>}
        {!preview && assistant && (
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
        {out.at ? (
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
