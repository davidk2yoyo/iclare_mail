import { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  Sparkles,
  Monitor,
  Maximize2,
  Minimize2,
  X,
  PanelsTopLeft,
  Signature,
  Save,
  Send,
  ArrowLeft,
  Check,
  RefreshCw,
  CalendarDays,
  FileText,
} from "lucide-react";
import { WritingAssistant } from "./WritingAssistant";
import { Dictation } from "./Dictation";
import { Badge } from "./AccountsPanel";
import { IconButton } from "./ui";

import type { Identity } from "./accounts";
import { WritingArea, type Writing } from "./RichBody";
import { SignatureBlock, Files, MessageBody } from "./MessageBody";
import { prepare, validRecipients, type Draft } from "./outbox";
import type { Mail } from "./core";
import { addFiles, imageTypes, fileTypes } from "./localFiles";
type Props = {
  draft: Draft;
  edit: (d: Draft) => void;
  save: (message: Mail) => boolean;
  reply?: string;
  contacts: { name: string; address: string }[];
  close: () => void;
  accounts: Identity[];
  t: (s: string) => string;
  tr: (a: string, b: string) => string;
};
export default function DraftEditor({
  draft,
  edit,
  save,
  close,
  accounts,
  contacts,
  reply,
  t,
  tr,
}: Props) {
  const sender = accounts.find((a) => a.id === draft.account)!;
  const first = draft.from.split(/[ ,@]/)[0];
  const greeting = tr("Hi", "Hola") + (first ? " " + first : "") + ",\n\n";
  const templates = [
    tr(
      "Thanks for your message. I’ll review the details and get back to you shortly.",
      "Gracias por tu mensaje. Revisaré los detalles y te responderé pronto.",
    ),
    tr(
      "Following up on our last conversation. Could you share an update when you have a moment?",
      "Retomo nuestra conversación. ¿Podrías compartir una actualización cuando tengas un momento?",
    ),
    tr(
      "Could we schedule a short call this week? Please let me know what time works for you.",
      "¿Podemos agendar una llamada esta semana? Dime qué horario te conviene.",
    ),
  ];
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<Writing>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, review] = useState<Mail>();
  const [loading, load] = useState(false);
  const current = useRef(draft);
  current.current = draft;
  const locked = !!draft.id || !!draft.replyTo;
  const signatureFor = (a: Identity) =>
    a.signature ? { text: a.signature, logo: a.logo } : undefined;
  function attach(inline: boolean) {
    const el = fileInput.current!;
    el.accept = inline ? imageTypes : fileTypes;
    el.click();
  }
  async function readFiles(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;
    load(true);
    warn("");
    try {
      const next = await addFiles(
        draft.files ?? [],
        files,
        input.accept === imageTypes,
      );
      edit({ ...current.current, files: next });
    } catch {
      warn(
        tr(
          "Choose up to 6 files (1 MB total). Use PNG, JPG or WebP up to 16 MP, PDF or TXT.",
          "Elige hasta 6 archivos (1 MB en total). Usa PNG, JPG o WebP hasta 16 MP, PDF o TXT.",
        ),
      );
    } finally {
      load(false);
    }
  }

  const to = useRef<HTMLInputElement>(null);
  const subject = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const original = useRef(draft);
  const [assistant, assist] = useState(false);
  const [wide, expand] = useState(false);
  const [picker, showPicker] = useState(false);
  const [confirm, ask] = useState(false);
  const [error, warn] = useState("");
  const [copies, show] = useState({ cc: !!draft.cc, bcc: !!draft.bcc });
  const title = tr("New message", "Nuevo mensaje");
  const signed = !!draft.signature;
  const back = () => {
    review(undefined);
    warn("");
    requestAnimationFrame(() => body.current?.focus());
  };
  const names = [
    tr("Thank you", "Agradecimiento"),
    t("follow"),
    tr("Meeting", "Reunión"),
  ];
  const copyLabel = { cc: "Cc", bcc: tr("Bcc", "Cco") };
  const copiesKeys = ["cc", "bcc"] as const;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    if (draft.from) body.current?.focus();
    else to.current?.focus();
    return () => el.close();
  }, []);
  function dismiss() {
    if (pending) {
      back();
      return;
    }
    if (loading) return;
    if (picker) {
      showPicker(false);
      chooser.current?.focus();
      return;
    }
    if (assistant) {
      assist(false);
      body.current?.focus();
      return;
    }
    if (confirm) {
      ask(false);
      body.current?.focus();
      return;
    }
    const changed = (
      [
        "account",
        "from",
        "subject",
        "body",
        "cc",
        "bcc",
        "lines",
        "files",
        "signature",
      ] as const
    ).some((k) => (draft[k] ?? "") !== (original.current[k] ?? ""));
    if (changed) ask(true);
    else close();
  }
  function persist(message: Mail) {
    if (!save(message)) warn(t("quotaError"));
  }
  function submit(send = false) {
    if (loading || pending) return;

    if (!draft.from.trim()) {
      warn(tr("Add a recipient.", "Añade un destinatario."));
      to.current?.focus();
      return;
    }
    if (!draft.subject.trim()) {
      warn(tr("Add a subject.", "Añade un asunto."));
      subject.current?.focus();
      return;
    }
    warn("");
    if (send && !validRecipients(draft)) {
      warn(tr("Check the recipient list.", "Revisa los destinatarios."));
      return;
    }
    const value = prepare(draft, send);
    if (send) review(value);
    else persist(value);
  }
  function changeSender(account: string) {
    const next = accounts.find((a) => a.id === account)!;
    edit({
      ...draft,
      account,
      signature: signed ? signatureFor(next) : undefined,
    });
  }
  function add(text: string) {
    body.current?.append(text);
    showPicker(false);
  }
  return (
    <dialog
      ref={dialog}
      className={"composer" + (wide ? " wide" : "")}
      aria-label={pending ? tr("Review message", "Revisar mensaje") : title}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          dismiss();
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (!confirm) submit();
        }
      }}
    >
      <div
        className="editor"
        onClick={(e) => {
          if (!(e.target as Element).closest(".templates")) showPicker(false);
        }}
      >
        <div className="composeTop">
          <img src="/brand/envelope.svg" alt="" />
          <h2>{pending ? tr("Review message", "Revisar mensaje") : title}</h2>
          {!pending && (
            <span className="localHint">
              <Monitor />
              {tr("Local draft", "Borrador local")}
            </span>
          )}
          <IconButton
            label={
              wide
                ? tr("Restore size", "Restaurar tamaño")
                : tr("Expand", "Ampliar")
            }
            onClick={() => expand(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <IconButton label={t("close")} onClick={dismiss}>
            <X />
          </IconButton>
        </div>
        {pending ? (
          <div className="writePane reviewMessage">
            <p>
              <Monitor />
              {tr(
                "Simulation only. Nothing leaves this browser.",
                "Solo simulación. Nada sale de este navegador.",
              )}
            </p>
            <dl>
              {[
                [t("sender"), sender.address],
                [t("to"), pending.from],
                ["Cc", pending.cc],
                [copyLabel.bcc, pending.bcc],
              ].map(([label, text]) =>
                text ? (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{text}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <h2>{pending.subject}</h2>
            <MessageBody value={pending} tr={tr} />
          </div>
        ) : (
          <div className="writePane">
            <datalist id="addresses">
              {contacts.map((c) => (
                <option key={c.address} value={c.address}>
                  {c.name}
                </option>
              ))}
            </datalist>
            <input
              hidden
              type="file"
              multiple
              ref={fileInput}
              onChange={(e) => readFiles(e.target)}
            />
            <div className="addressRow">
              <label htmlFor="sender">{t("sender")}</label>
              <div className="senderPicker">
                <Badge identity={sender} />
                <b>{sender.name}</b>
                <span>{sender.address}</span>
                {!locked && accounts.length > 1 && <ChevronDown />}
                <select
                  id="sender"
                  disabled={locked || accounts.length === 1}
                  value={sender.id}
                  onChange={(e) => changeSender(e.target.value)}
                >
                  {accounts.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name} · {a.address}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="addressRow">
              <label htmlFor="recipient">{t("to")}</label>
              <input
                id="recipient"
                list="addresses"
                autoComplete="off"
                ref={to}
                value={draft.from}
                placeholder={tr(
                  "Name or email address",
                  "Nombre o correo electrónico",
                )}
                spellCheck={false}
                onChange={(e) => {
                  warn("");
                  edit({ ...draft, from: e.target.value });
                }}
              />
              {copiesKeys.map(
                (key) =>
                  !copies[key] && (
                    <button
                      key={key}
                      onClick={() => show({ ...copies, [key]: true })}
                    >
                      {copyLabel[key]}
                    </button>
                  ),
              )}
            </div>
            {copiesKeys.map(
              (key) =>
                copies[key] && (
                  <div key={key} className="addressRow">
                    <label htmlFor={key}>{copyLabel[key]}</label>
                    <input
                      id={key}
                      list="addresses"
                      autoComplete="off"
                      autoFocus={!draft[key]}
                      value={draft[key] || ""}
                      spellCheck={false}
                      placeholder={tr("Add recipients", "Añadir destinatarios")}
                      onChange={(e) =>
                        edit({ ...draft, [key]: e.target.value })
                      }
                    />
                    {!draft[key] && (
                      <IconButton
                        label={t("close") + " " + copyLabel[key]}
                        onClick={() => show({ ...copies, [key]: false })}
                      >
                        <X />
                      </IconButton>
                    )}
                  </div>
                ),
            )}
            <div className="addressRow subjectRow">
              <label htmlFor="subject">{t("subject")}</label>
              <input
                id="subject"
                ref={subject}
                placeholder={tr("Add a subject", "Añade un asunto")}
                value={draft.subject}
                onChange={(e) => {
                  warn("");
                  edit({ ...draft, subject: e.target.value });
                }}
              />
            </div>
            <WritingArea
              ref={body}
              tr={tr}
              value={draft}
              update={(value) => edit({ ...draft, ...value })}
              attach={attach}
              tools={
                <>
                  <button
                    className="aiTrigger"
                    aria-expanded={assistant}
                    onClick={() => assist(!assistant)}
                    aria-label={tr("Write with AI", "Escribir con IA")}
                  >
                    <Sparkles />
                    <span>{tr("Write with AI", "Escribir con IA")}</span>
                  </button>
                  <Dictation
                    tr={tr}
                    label={tr("Dictate message", "Dictar mensaje")}
                    insert={(words) => body.current?.append(words)}
                  />
                </>
              }
            >
              {assistant && (
                <WritingAssistant
                  key={draft.account}
                  body={draft.body}
                  first={first}
                  reply={reply}
                  tr={tr}
                  close={() => {
                    assist(false);
                    body.current?.focus();
                  }}
                  apply={(text, isSubject) => {
                    if (isSubject)
                      edit({
                        ...draft,
                        subject: text.replace(/[\r\n]+/g, " ").slice(0, 150),
                      });
                    else body.current?.replace(text);
                  }}
                />
              )}
            </WritingArea>
            <Files
              files={draft.files}
              tr={tr}
              remove={
                loading
                  ? undefined
                  : (id) =>
                      edit({
                        ...draft,
                        files: draft.files?.filter((f) => f.id !== id),
                      })
              }
            />
            <SignatureBlock signature={draft.signature} />
          </div>
        )}
        {error && (
          <p className="writeError" role="alert">
            {error}
          </p>
        )}
        {pending ? (
          <div className="composeBar reviewBar">
            <button autoFocus onClick={back}>
              <ArrowLeft />
              {tr("Edit", "Editar")}
            </button>
            <button className="primary" onClick={() => persist(pending)}>
              <Send />
              {tr("Confirm simulation", "Confirmar simulación")}
            </button>
          </div>
        ) : confirm ? (
          <div className="composeBar discardBar" role="alert">
            <strong>
              {tr(
                "Discard unsaved changes?",
                "¿Descartar los cambios sin guardar?",
              )}
            </strong>
            <button autoFocus onClick={dismiss}>
              {tr("Keep editing", "Seguir editando")}
            </button>
            <button onClick={close}>{tr("Discard", "Descartar")}</button>
          </div>
        ) : (
          <div className="composeBar">
            <div
              className="templates"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  showPicker(false);
              }}
            >
              <button
                aria-label={t("templates")}
                aria-expanded={picker}
                ref={chooser}
                onClick={() => showPicker(!picker)}
              >
                <PanelsTopLeft />
                <span>{t("templates")}</span>
                <ChevronDown />
              </button>
              {picker && (
                <div
                  className="templateList"
                  role="group"
                  aria-label={t("templates")}
                >
                  {templates.map((item, i) => {
                    const Symbol = [FileText, RefreshCw, CalendarDays][i];
                    return (
                      <button key={i} onClick={() => add(greeting + item)}>
                        <Symbol />
                        <span className="grow">
                          <b>{names[i]}</b>
                          <span>{item}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <i />
            <button
              aria-label={t("signature")}
              title={
                sender.signature ||
                tr(
                  "Set a signature under Accounts",
                  "Configura tu firma en Cuentas",
                )
              }
              disabled={!sender.signature && !signed}
              aria-pressed={signed}
              onClick={() =>
                edit({
                  ...draft,
                  signature: signed ? undefined : signatureFor(sender),
                })
              }
            >
              {signed ? <Check /> : <Signature />}
              <span>{t("signature")}</span>
            </button>
            <button
              className="saveDraft"
              disabled={loading}
              aria-label={t("save")}
              title={t("save") + " (Ctrl / ⌘ S)"}
              onClick={() => submit()}
            >
              <Save />
              <span>{t("save")}</span>
            </button>
            <button
              className="primary"
              disabled={loading}
              onClick={() => submit(true)}
            >
              <Send />
              {tr("Simulate send", "Simular envío")}
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
