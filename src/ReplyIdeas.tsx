import { PenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Tr } from "./AiSession";
import { useReplies } from "./MyReplies";
import { category, choose, expand, renderReply, stylePrompt } from "./replies";
import { request, type Account, type Header } from "./MailConnections";
import type { Draft } from "./LiveComposer";
import type { Writing } from "./RichBody";
export function ReplyIdeas({
  tr,
  row,
  body,
  sent,
  reply,
}: {
  tr: Tr;
  row: Header & { a: Account };
  body: string;
  sent: boolean;
  reply: (value: string, profile: string) => void;
}) {
  const id = row.a.id,
    data = useReplies(id),
    [intent, type] = useState(""),
    [customOpen, setCustomOpen] = useState(false),
    [saved, note] = useState(""),
    inputRef = useRef<HTMLInputElement>(null);
  if (!data) return null;
  const settings = data.current;
  const kind = category(row.subject + " " + body);
  const p = choose(
    settings.profiles,
    row.sender ?? row.from,
    kind,
    row.a.address,
    "",
  );
  const ideas =
    kind === "meeting"
      ? [
          tr("Confirm", "Confirmar"),
          tr("Propose another date", "Proponer otra fecha"),
          tr("Ask for details", "Pedir detalles"),
        ]
      : kind === "invoice"
        ? [
            tr("Acknowledge receipt", "Confirmar recepción"),
            tr("Ask for clarification", "Pedir aclaración"),
            tr("Request a copy", "Pedir copia"),
          ]
        : [
            tr("Thank them", "Agradecer"),
            tr("Ask for details", "Pedir detalles"),
            tr("Confirm", "Confirmar"),
          ];
  const content =
    kind === "meeting"
      ? [
          tr("I confirm I can attend.", "Confirmo mi asistencia."),
          tr(
            "Could we meet on [MISSING date]?",
            "¿Podemos reunirnos el [PENDIENTE fecha]?",
          ),
          tr("Could you share the agenda?", "¿Podrías compartir la agenda?"),
        ]
      : kind === "invoice"
        ? [
            tr(
              "I received the invoice. Thank you.",
              "Recibí la factura. Gracias.",
            ),
            tr("Could you clarify the amount?", "¿Podrías aclarar el importe?"),
            tr("Could you send me a copy?", "¿Podrías enviarme una copia?"),
          ]
        : [
            tr("Thank you for your message.", "Gracias por tu mensaje."),
            tr(
              "Could you share more information?",
              "¿Podrías compartir más información?",
            ),
            tr("Confirmed, thank you.", "Confirmado, gracias."),
          ];
  const start = (text: string) =>
    reply(renderReply(p, text, tr("en", "es") === "es"), p.name);
  if (sent)
    return (
      <div className="ideas quickLine">
        <button
          disabled={!!saved}
          onClick={async () => {
            try {
              await request("replies", {
                id,
                op: "save",
                revision: data.revision,
                value: {
                  ...settings,
                  quick: [
                    ...settings.quick,
                    {
                      name: row.subject.slice(0, 80),
                      group: tr("Sent", "Enviados"),
                      shortcut: "/" + (settings.quick.length + 1),
                      text: body.slice(0, 4000),
                    },
                  ],
                },
              });
              note(tr("Saved", "Guardada"));
            } catch {
              note(tr("Refresh the message.", "Actualiza el mensaje."));
            }
          }}
        >
          {saved || tr("Save as quick reply", "Guardar como respuesta rápida")}
        </button>
      </div>
    );
  return (
    <div
      className="ideas quickLine"
      role="group"
      aria-label={tr("Quick replies", "Respuestas rápidas")}
    >
      {ideas.map((label, i) => (
        <button key={i} type="button" onClick={() => start(content[i])}>
          {label}
        </button>
      ))}
      <button
        type="button"
        className="customToggle"
        aria-expanded={customOpen}
        onClick={() => {
          const next = !customOpen;
          setCustomOpen(next);
          if (next)
            requestAnimationFrame(() =>
              inputRef.current?.focus({ preventScroll: true }),
            );
        }}
      >
        <PenLine size={14} aria-hidden />
        {tr("Other idea…", "Otra idea…")}
      </button>
      {customOpen && (
        <form
          className="customIdea"
          onSubmit={(e) => {
            e.preventDefault();
            if (intent.trim()) start(intent.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setCustomOpen(false);
            }
          }}
        >
          <input
            ref={inputRef}
            aria-label={tr("I want to say", "Quiero decir")}
            placeholder={tr("I want to say…", "Quiero decir…")}
            value={intent}
            onChange={(e) => type(e.target.value)}
          />
          <button type="submit" disabled={!intent.trim()}>
            {tr("Draft", "Redactar")}
          </button>
        </form>
      )}
    </div>
  );
}
export function ProfileTools({
  form,
  tr,
  writer,
  change,
}: {
  form: Draft;
  tr: Tr;
  writer: React.RefObject<Writing | null>;
  change: (name: string, guide: string, signature: string) => void;
}) {
  const data = useReplies(form.inbox);
  const settings = data?.current;
  const rule =
    form.mode === "reply" || form.mode === "all"
      ? settings?.rules.reply || settings?.rules.write
      : settings?.rules.write;
  const p =
    settings &&
    choose(
      settings.profiles,
      form.to,
      category(form.subject),
      form.account ?? "",
      form.profile,
    );
  const quick = settings?.quick.find(
    (x) => x.shortcut.length > 1 && x.shortcut === form.text.trim(),
  );
  function insert(text: string) {
    const name = form.contact ?? "",
      company = form.to.split("@")[1]?.split(".")[0] ?? "";
    writer.current?.replace(
      expand(text, { nombre: name, empresa: company, name, company }),
    );
  }
  useEffect(() => {
    if (
      p &&
      settings &&
      (settings.profiles.length > 1 ||
        p.tone ||
        p.facts ||
        p.signature ||
        p.always ||
        p.learned ||
        rule ||
        p.hello ||
        p.bye ||
        p.never ||
        p.length ||
        p.lang ||
        p.emoji ||
        p.address) &&
      (!form.guide || p.name !== form.profile)
    )
      change(
        p.name,
        stylePrompt(p, rule, tr("en", "es") === "es"),
        p.signature,
      );
  }, [p?.name, settings]);
  if (
    !settings ||
    !p ||
    (!settings.quick.length &&
      settings.profiles.length === 1 &&
      !p.tone &&
      !p.facts &&
      !p.signature &&
      !p.always &&
      !p.learned)
  )
    return null;
  return (
    <div className="profileTools">
      <label>
        {tr("Using", "Usando")}{" "}
        <select
          value={p.name}
          onChange={(e) => {
            const style = settings.profiles.find(
              (x) => x.name === e.target.value,
            )!;
            change(
              style.name,
              stylePrompt(style, rule, tr("en", "es") === "es"),
              style.signature,
            );
          }}
        >
          {settings.profiles.map((x) => (
            <option key={x.name}>{x.name}</option>
          ))}
        </select>
      </label>
      {p.facts && (
        <details>
          <summary>{tr("Available facts", "Datos disponibles")}</summary>
          {p.facts}
        </details>
      )}
      {settings.quick.length > 0 && (
        <select
          aria-label={tr("Quick replies", "Respuestas rápidas")}
          value=""
          onChange={(e) => insert(settings.quick[+e.target.value].text)}
        >
          <option value="" disabled>
            {tr("Quick replies", "Respuestas rápidas")}
          </option>
          {settings.quick.map((q, i) => (
            <option key={i} value={i}>
              {q.group} · {q.shortcut} {q.name}
            </option>
          ))}
        </select>
      )}
      {quick && (
        <button type="button" onClick={() => insert(quick.text)}>
          {tr("Insert", "Insertar")} {quick.name}
        </button>
      )}
    </div>
  );
}
