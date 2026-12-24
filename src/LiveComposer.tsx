import { WritingAssistant } from "./WritingAssistant";
import { Dictation } from "./Dictation";
import { useState, useRef, useEffect } from "react";
import { request, type Account } from "./MailConnections";
import { SymbolIcon as Icon } from "./Icons";
import type { Tr } from "./AiSession";

export type Draft = {
  id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
};
type Preview = {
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
  accounts,
  tr,
  local,
  close,
}: {
  initial: Draft;
  accounts: Account[];
  tr: Tr;
  local: boolean;
  close: (status?: string) => void;
}) {
  const [assistant, assist] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const [form, edit] = useState(initial),
    [preview, review] = useState<Preview>(),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [blocked, block] = useState(false);
  const labels = {
    to: tr("To", "Para"),
    cc: "Cc",
    bcc: tr("Bcc", "Cco"),
    subject: tr("Subject", "Asunto"),
  };
  const fields = Object.keys(labels) as (keyof typeof labels)[];
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  function cancel() {
    if (busy) return;
    if (
      blocked ||
      JSON.stringify(form) === JSON.stringify(initial) ||
      confirm(tr("Discard changes?", "¿Descartar cambios?"))
    )
      close();
  }
  async function submit() {
    if (busy || blocked) return;
    lock(true);
    fail("");
    try {
      if (!preview) {
        if (local) review(await request<Preview>("prepare", form));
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
    : tr("New message", "Nuevo mensaje");
  return (
    <dialog
      className="liveEditor"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <div className="liveForm">
        <div className="liveHead">
          <img src="/brand/envelope.svg" width="30" alt="" />
          <h2>{title}</h2>
          <button
            type="button"
            aria-label={tr("Close", "Cerrar")}
            disabled={busy}
            onClick={cancel}
          >
            <Icon name="x" />
          </button>
        </div>
        <form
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
                value={form.id}
                onChange={(e) => edit({ ...form, id: e.target.value })}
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
          {fields.map((key) => {
            const value = preview?.draft[key];
            return (
              <label key={key}>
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
                    value={form[key]}
                    onChange={(e) => edit({ ...form, [key]: e.target.value })}
                  />
                )}
              </label>
            );
          })}
          {preview ? (
            <div className="liveBody" dir="auto">
              {preview.draft.text}
            </div>
          ) : (
            <textarea
              required
              maxLength={32000}
              aria-label={tr("Message", "Mensaje")}
              placeholder={tr("Write your message…", "Escribe tu mensaje…")}
              value={form.text}
              onChange={(e) => edit({ ...form, text: e.target.value })}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </form>
        {!preview && assistant && (
          <WritingAssistant
            body={form.text}
            tr={tr}
            first=""
            close={() => assist(false)}
            apply={(value, subject) =>
              edit({ ...form, [subject ? "subject" : "text"]: value })
            }
          />
        )}
        <div className="liveFoot">
          {!preview && (
            <>
              <button
                disabled={busy}
                aria-expanded={assistant}
                onClick={() => assist(!assistant)}
                className="agentLaunch"
              >
                <Icon name="sparkles" />
                {tr("Write with AI", "Escribir con IA")}
              </button>
              <Dictation
                tr={tr}
                label={tr("Dictate message", "Dictar mensaje")}
                insert={(text) =>
                  edit((f) => ({
                    ...f,
                    text: [f.text, text]
                      .filter(Boolean)
                      .join(" ")
                      .slice(0, 32000),
                  }))
                }
              />
            </>
          )}
          <small>
            {local
              ? tr("Real SMTP · Text only", "SMTP real · Solo texto")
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
              disabled={busy || assistant}
            >
              <Icon name={preview ? "send" : "eye"} />
              {busy
                ? "…"
                : !preview
                  ? tr("Review", "Revisar")
                  : local
                    ? tr("Confirm and send", "Confirmar y enviar")
                    : tr("Simulate send", "Simular envío")}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
