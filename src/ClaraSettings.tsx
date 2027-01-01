// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import type { Tr } from "./AiSession";
import { request, type Account } from "./MailConnections";
/** What the one permission covers. The same words in Settings and in the chat. */
export const aiReach = (local: boolean, t: Tr) =>
  t(
    "It covers every account, and both reading and writing. It gets only the messages needed for what you ask, and the answers of the tools you connect. ",
    "Vale para todas tus cuentas, para leer y para escribir. Recibe solo los correos que hagan falta para lo que pidas y lo que contesten las herramientas que conectes. ",
  ) +
  (local
    ? t("Everything stays on this computer. ", "Todo queda en este equipo. ")
    : t(
        "It may have a cost, up to your daily limit. ",
        "Puede tener coste, hasta tu límite diario. ",
      )) +
  t(
    "You are not asked again. Nothing is sent without your click. Take it back in Settings, AI, Clara.",
    "No se te vuelve a preguntar. Nada se envía sin tu clic. Lo retiras en Ajustes, IA, Clara.",
  );
/** Reads and changes the one switch that lets Clara act without a review. */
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
      // Older versions kept one permission for each account.
      await Promise.all(
        accounts
          .filter((a) => a.kind !== "smtp")
          .map((a) =>
            request("permissions", { op: "reset", id: a.id, all: true }),
          ),
      );
      say(
        t(
          "Done. The AI no longer reads your mail. It asks once before the next time.",
          "Listo. La IA ya no lee tu correo. Te lo pedirá una vez antes de volver a hacerlo.",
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
          <b>
            {t("Permission to use your mail", "Permiso para usar tu correo")}
          </b>
          <small>
            {t(
              "You give it once, when you set up the AI, for every account. Automations have their own.",
              "Lo das una vez, al configurar la IA, para todas tus cuentas. Las automatizaciones tienen el suyo.",
            )}
          </small>
        </span>
        <button
          disabled={busy || !accounts.some((a) => a.kind !== "smtp")}
          onClick={() => void forget()}
        >
          {t("Take back", "Retirar permiso")}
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
