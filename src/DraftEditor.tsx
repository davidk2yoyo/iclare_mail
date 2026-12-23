import { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  Monitor,
  Maximize2,
  Minimize2,
  X,
  PanelsTopLeft,
  Signature,
  Save,
  Check,
  RefreshCw,
  CalendarDays,
  FileText,
} from "lucide-react";
import { Badge } from "./AccountsPanel";
import { IconButton } from "./ui";
import "./composer.css";
import type { Identity } from "./accounts";
export type Draft = {
  cc?: string;
  bcc?: string;
  id: string;
  from: string;
  subject: string;
  body: string;
  account: string;
};
type Props = {
  draft: Draft;
  edit: (d: Draft) => void;
  save: () => void;
  close: () => void;
  accounts: Identity[];
  t: (s: string) => string;
  tr: (a: string, b: string) => string;
};
export function DraftEditor({
  draft,
  edit,
  save,
  close,
  accounts,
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
  const body = useRef<HTMLTextAreaElement>(null);
  const to = useRef<HTMLInputElement>(null);
  const subject = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const original = useRef(draft);
  const [wide, expand] = useState(false);
  const [picker, showPicker] = useState(false);
  const [confirm, ask] = useState(false);
  const [error, warn] = useState("");
  const [copies, show] = useState({ cc: !!draft.cc, bcc: !!draft.bcc });
  const title = tr("New message", "Nuevo mensaje");
  const signed =
    !!sender.signature &&
    (draft.body === sender.signature ||
      draft.body.endsWith("\n\n" + sender.signature));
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
    if (picker) {
      showPicker(false);
      chooser.current?.focus();
      return;
    }
    if (confirm) {
      ask(false);
      body.current?.focus();
      return;
    }
    const changed = (
      ["account", "from", "subject", "body", "cc", "bcc"] as const
    ).some((k) => (draft[k] ?? "") !== (original.current[k] ?? ""));
    if (changed) ask(true);
    else close();
  }
  function submit() {
    if (!draft.from.trim()) {
      warn(
        tr("Add a recipient to save.", "Añade un destinatario para guardar."),
      );
      to.current?.focus();
      return;
    }
    if (!draft.subject.trim()) {
      warn(tr("Add a subject to save.", "Añade un asunto para guardar."));
      subject.current?.focus();
      return;
    }
    warn("");
    save();
  }
  function changeSender(account: string) {
    const next = accounts.find((a) => a.id === account)!;
    const text = signed
      ? [
          draft.body.slice(0, -sender.signature.length).trimEnd(),
          next.signature,
        ]
          .filter(Boolean)
          .join("\n\n")
      : draft.body;
    edit({ ...draft, account, body: text });
  }
  function add(text: string, signature = false) {
    const split = signed && !signature;
    const content = split
      ? draft.body.slice(0, -sender.signature.length).trimEnd()
      : draft.body;
    const inserted = [content, text].filter(Boolean).join("\n\n");
    edit({
      ...draft,
      body: split ? inserted + "\n\n" + sender.signature : inserted,
    });
    showPicker(false);
    requestAnimationFrame(() => {
      body.current?.focus();
      body.current?.setSelectionRange(inserted.length, inserted.length);
    });
  }
  return (
    <dialog
      ref={dialog}
      className={"composer" + (wide ? " wide" : "")}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) dismiss();
      }}
      onKeyDown={(e) => {
        if (picker && e.key === "Escape") {
          e.preventDefault();
          showPicker(false);
          chooser.current?.focus();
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
          <h2>{title}</h2>
          <span className="localHint">
            <Monitor />
            {tr("Local draft", "Borrador local")}
          </span>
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
        <div className="writePane">
          <div className="addressRow">
            <label htmlFor="sender">{t("sender")}</label>
            <div className="senderPicker">
              <Badge identity={sender} />
              <b>{sender.name}</b>
              <span>{sender.address}</span>
              {!draft.id && accounts.length > 1 && <ChevronDown />}
              <select
                id="sender"
                disabled={!!draft.id || accounts.length === 1}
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
                    autoFocus={!draft[key]}
                    value={draft[key] || ""}
                    spellCheck={false}
                    placeholder={tr("Add recipients", "Añadir destinatarios")}
                    onChange={(e) => edit({ ...draft, [key]: e.target.value })}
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
          <textarea
            ref={body}
            aria-label={tr("Message", "Mensaje")}
            spellCheck={false}
            placeholder={tr("Write your message…", "Escribe tu mensaje…")}
            value={draft.body}
            onChange={(e) => edit({ ...draft, body: e.target.value })}
          />
        </div>
        {error && (
          <p className="writeError" role="alert">
            {error}
          </p>
        )}
        {confirm ? (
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
                aria-expanded={picker}
                ref={chooser}
                onClick={() => showPicker(!picker)}
              >
                <PanelsTopLeft />
                {t("templates")}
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
              disabled={!sender.signature || signed}
              onClick={() => add(sender.signature, true)}
            >
              {signed ? <Check /> : <Signature />}
              {t("signature")}
            </button>
            <button
              className="primary"
              title={t("save") + " (Ctrl / ⌘ S)"}
              onClick={submit}
            >
              <Save />
              {t("save")}
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
