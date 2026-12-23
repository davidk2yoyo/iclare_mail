import { useState } from "react";
import { Sparkles, PenLine } from "lucide-react";
import type { Identity } from "./accounts";
export type Draft = {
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
  accounts: Identity[];
  t: (s: string) => string;
  tr: (a: string, b: string) => string;
};
export function DraftEditor({ draft, edit, save, accounts, t, tr }: Props) {
  const [template, set] = useState("");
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
  function append(text: string) {
    edit({ ...draft, body: [draft.body, text].filter(Boolean).join("\n\n") });
  }
  return (
    <div className="editor">
      <label>
        {t("sender")}
        <select
          disabled={!!draft.id || accounts.length === 1}
          value={sender.id}
          onChange={(e) => {
            const next = accounts.find((a) => a.id === e.target.value)!;
            const signed =
              sender.signature &&
              (draft.body === sender.signature ||
                draft.body.endsWith("\n\n" + sender.signature));
            const body = signed
              ? [
                  draft.body.slice(0, -sender.signature.length).trimEnd(),
                  next.signature,
                ]
                  .filter(Boolean)
                  .join("\n\n")
              : draft.body;
            edit({ ...draft, account: next.id, body });
          }}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.address}
            </option>
          ))}
        </select>
      </label>
      <input
        placeholder={t("to")}
        aria-label={t("to")}
        value={draft.from}
        onChange={(e) => edit({ ...draft, from: e.target.value })}
      />
      <input
        placeholder={t("subject")}
        aria-label={t("subject")}
        value={draft.subject}
        onChange={(e) => edit({ ...draft, subject: e.target.value })}
      />
      <div className="editorTools">
        <Sparkles />
        <select
          aria-label={t("templates")}
          value={template}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{t("templates")}</option>
          {[
            tr("Thank you", "Agradecimiento"),
            t("follow"),
            tr("Meeting", "Reunión"),
          ].map((n, i) => (
            <option key={i} value={i}>
              {n}
            </option>
          ))}
        </select>
        <button
          disabled={!template}
          onClick={() => {
            append(greeting + templates[+template]);
            set("");
          }}
        >
          {tr("Insert", "Insertar")}
        </button>
        <button
          disabled={!sender.signature || draft.body.endsWith(sender.signature)}
          onClick={() => append(sender.signature)}
        >
          <PenLine />
          {t("signature")}
        </button>
      </div>
      <textarea
        aria-label={t("compose")}
        rows={8}
        value={draft.body}
        onChange={(e) => edit({ ...draft, body: e.target.value })}
      />
      <div className="line">
        <time>{tr("Local draft only", "Solo borrador local")}</time>
        <button
          className="primary"
          disabled={!draft.subject.trim() || !draft.from.trim()}
          onClick={save}
        >
          {t("save")}
        </button>
      </div>
    </div>
  );
}
