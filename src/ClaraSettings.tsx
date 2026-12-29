// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import type { Tr } from "./AiSession";
import { request, type Account } from "./MailConnections";
/** Reads and changes the one switch that lets Clara act without a review. */
import { revokeChat } from "./MailChat";
export const claraAuto = (id = localStorage.getItem("mail.active") ?? "") =>
  !!id && localStorage.getItem("claraAuto." + id) === "yes";
/** What Clara may do. Everything about her that can be changed is here. */
export function ClaraSettings({
  tr: t,
  accounts,
  mailbox,
  replies,
  changed,
}: {
  tr: Tr;
  accounts: Account[];
  mailbox?: string;
  replies?: () => void;
  changed: () => void;
}) {
  const id = mailbox ?? "";
  const account = accounts.find((a) => a.id === id && a.kind !== "smtp");
  const [auto, set] = useState(() => claraAuto(id));
  const [note, say] = useState("");
  const [busy, wait] = useState(false);
  async function forget() {
    wait(true);
    say("");
    try {
      if (!account) return;
      await request("permissions", { op: "reset", id: account.id });
      revokeChat(account.id);
      say(
        t(
          "Done. The AI asks again before reading.",
          "Listo. La IA volverá a preguntar antes de leer.",
        ),
      );
    } catch {
      say(t("Try again.", "Inténtalo de nuevo."));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="glass setup claraSettings">
      <h2>{t("What Clara may do", "Qué puede hacer Clara")}</h2>
      <p>
        {account?.address ??
          t("Select a mailbox first", "Elige una cuenta primero")}
      </p>
      <fieldset disabled={!account}>
        <legend>
          {t("When she organizes your mail", "Cuando organiza tu correo")}
        </legend>
        {[false, true].map((v) => (
          <label key={String(v)}>
            <input
              type="radio"
              name="claraAuto"
              checked={auto === v}
              onChange={() => {
                localStorage.setItem("claraAuto." + id, v ? "yes" : "no");
                set(v);
                changed();
              }}
            />
            <span>
              <b>
                {v
                  ? t("She does it", "Lo hace directamente")
                  : t("She shows me first", "Me lo enseña antes")}
              </b>
              <small>
                {v
                  ? t(
                      "Only one read or star change at a time. Other changes require review.",
                      "Solo cambia la lectura o la estrella de un correo. Los demás cambios requieren revisión.",
                    )
                  : t(
                      "You review the changes and confirm them together.",
                      "Revisas los cambios y los confirmas juntos.",
                    )}
              </small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="claraRow">
        <span>
          <b>{t("Reading permissions", "Permisos para leer")}</b>
          <small>
            {t(
              "The first time, the AI asks before reading your mail. If you chose to remember it, you can take it back here.",
              "La primera vez, la IA pregunta antes de leer tus correos. Si elegiste recordarlo, aquí lo retiras.",
            )}
          </small>
        </span>
        <button disabled={busy || !account} onClick={() => void forget()}>
          {t("Ask me again", "Volver a preguntarme")}
        </button>
      </div>
      {replies && (
        <div className="claraRow">
          <span>
            <b>{t("How she writes for me", "Cómo escribe por mí")}</b>
            <small>
              {t(
                "Tone, signature, business details and quick replies.",
                "Tono, firma, datos de tu negocio y respuestas rápidas.",
              )}
            </small>
          </span>
          <button onClick={replies}>{t("My replies", "Mis respuestas")}</button>
        </div>
      )}
      <p>
        {t(
          "Clara never sends a message or deletes it for good. Replies always wait for you.",
          "Clara nunca envía un correo ni lo borra definitivamente. Las respuestas siempre te esperan.",
        )}
      </p>
      {note && <p role="status">{note}</p>}
    </section>
  );
}
