// SPDX-License-Identifier: Apache-2.0
import { Bell, Check, CircleHelp, Clock, Mail } from "lucide-react";
import type { Tr } from "./AiSession";
import { errorText } from "./AiSession";
import { InvoiceReview } from "./InvoiceReview";
import { leaves, type Act, type Ask, type Do } from "./flow";
import { actText, askText } from "./flow-ideas";

/** One block that a message went through. */
export type Mark = {
  id: string;
  ask?: Ask;
  /** A block of the person's own, and the result Clara chose. */
  pick?: string;
  way?: string;
  went?: string;
  url?: string;
  /** It left, and how its delivery is going. */
  sent?: number;
  state?: string;
  why?: string;
  ticket?: string;
  do?: Do;
  to?: string;
  at?: number;
  /** It had nothing to work with: no date, no folder that fits… */
  none?: boolean;
};
export type Change = Partial<Act> & { do: Do };
export type FlowEvent = {
  key: string;
  job?: string;
  name?: string;
  epoch: string;
  message: string;
  subject: string;
  status: string;
  created?: number;
  trail?: Mark[];
  labels?: string[];
  changes?: Change[];
  actions?: string[];
  place?: { epoch: string; message: string; folder: string };
  idle?: boolean;
  engine?: "ai" | "local";
  request?: string;
  reason?: string;
  until?: number;
  draft?: string;
  /** Who wrote it, when something would leave because of it. */
  mail?: { sender?: string };
  sources?: { id: string; subject: string }[];
  at?: number;
  due?: string;
  summary?: string;
  quote?: string;
  issuer?: string;
  type?: string;
  matches?: boolean;
  pdf?: boolean;
  /** There was a PDF and it could not be read. */
  unread?: boolean;
};
/** Why a message that should have left is still here. */
const held = (reason: string, t: Tr) =>
  ({
    old: t(
      "It is more than a day old, so it was not sent alone.",
      "Tiene más de un día, así que no salió solo.",
    ),
    sends: t(
      "Today's automatic messages are used up. You can approve it here.",
      "Ya salieron los envíos automáticos de hoy. Puedes aprobarlo aquí.",
    ),
    "out:sender": t(
      "This account cannot send yet. Set up sending in Settings → Accounts.",
      "Esta cuenta aún no puede enviar. Configura el envío en Ajustes → Cuentas.",
    ),
    "out:queue": t(
      "It could not be prepared. Check the text and the outbox.",
      "No se pudo preparar. Revisa el texto y la bandeja de salida.",
    ),
    "out:offline": t(
      "The other app did not answer. Nothing was sent.",
      "La otra app no responde. No se envió nada.",
    ),
    "out:refused": t(
      "The other app refused it. Check its address.",
      "La otra app lo rechazó. Revisa su dirección.",
    ),
    "out:robot": t(
      "Automatic mail gets no answer.",
      "A un correo automático no se responde.",
    ),
    "out:self": t("It is from you.", "Es un correo tuyo."),
  })[reason];
export const changeText = (c: Change, t: Tr) => actText(c as Act, t);

/** The way of one message, from left to right, with what became of each step. */
export function FlowTrail({
  event: e,
  t,
  trial,
}: {
  event: FlowEvent;
  t: Tr;
  /** Only a test: nothing is waiting yet. */
  trial?: boolean;
}) {
  if (!e.trail?.length) return null;
  const waits = (m: Mark) =>
    e.changes?.some((c) => (c.id && m.id ? c.id === m.id : c.do === m.do)) ||
    (m.do === "reply" && !!e.draft);
  return (
    <ol className="flowTrail" aria-label={t("What happened", "Qué pasó")}>
      <li>
        <Mail aria-hidden="true" />
        {e.sources
          ? e.sources.length + t(" messages", " correos")
          : t("It arrived", "Llegó")}
      </li>
      {e.trail.map((m) => {
        if (m.ask)
          return (
            <li key={m.id} data-state={m.went}>
              {askText(m.ask, t)}{" "}
              <b>{m.went === "yes" ? t("Yes", "Sí") : t("No", "No")}</b>
            </li>
          );
        if (m.pick)
          return (
            <li key={m.id} data-state={m.way ? "yes" : "no"}>
              {m.pick} <b>{m.way ?? t("None of them", "Ninguno")}</b>
            </li>
          );
        const state = m.none ? "none" : waits(m) ? "wait" : "done";
        const Icon =
          state === "none"
            ? CircleHelp
            : state === "wait"
              ? Clock
              : m.do === "remind"
                ? Bell
                : Check;
        const note =
          state === "wait"
            ? trial
              ? leaves(m.do!)
                ? t("not sent in the test", "en la prueba no sale")
                : t("it would ask you", "te preguntaría")
              : t("waiting for you", "te espera")
            : m.sent
              ? m.ticket
                ? ({
                    scheduled: t("leaves in a moment", "sale en un momento"),
                    sent: t("sent", "enviado"),
                    copyFailed: t("sent", "enviado"),
                    draft: t(
                      "not sent: it is in Drafts",
                      "no salió: está en Borradores",
                    ),
                    verify: t(
                      "check whether it was sent",
                      "comprueba si se envió",
                    ),
                  }[m.state ?? ""] ?? "")
                : t("told", "avisada")
              : state === "none"
                ? m.why
                  ? ({
                      robot: t(
                        "automatic mail gets no answer",
                        "a un correo automático no se responde",
                      ),
                      self: t("it is yours", "es tuyo"),
                      once: t(
                        "already answered today",
                        "ya se le respondió hoy",
                      ),
                    }[m.why] ?? "")
                  : m.do === "remind"
                    ? t("no date, tomorrow", "sin fecha, mañana")
                    : m.do === "sort"
                      ? t("no folder fits", "ninguna encaja")
                      : t("nothing to do", "nada que hacer")
                : "";
        return (
          <li key={m.id} data-state={state}>
            <Icon aria-hidden="true" />
            {m.do === "sort" && m.to
              ? actText({ id: "", do: "move", to: m.to }, t)
              : m.do === "remind" && m.at
                ? t("Reminder ", "Aviso ") +
                  new Date(m.at).toLocaleDateString(t("en", "es"), {
                    day: "numeric",
                    month: "short",
                  })
                : actText(m as Act, t)}
            {note && <em>{note}</em>}
          </li>
        );
      })}
    </ol>
  );
}

/** What was read or prepared for one message. */
export function FlowDetails({
  event: e,
  t,
  trial,
}: {
  event: FlowEvent;
  t: Tr;
  trial?: boolean;
}) {
  const has = (d: Do) => !e.trail || e.trail.some((m) => m.do === d);
  return (
    <>
      <FlowTrail event={e} t={t} trial={trial} />
      {e.reason && (
        <p role="note">
          {e.reason === "cap"
            ? t(
                "Daily maximum reached. It continues tomorrow.",
                "Llegó a su máximo diario. Continúa mañana.",
              )
            : (held(e.reason, t) ?? errorText(Error(e.reason), t))}
        </p>
      )}
      {e.request && (
        <p>
          <b>{t("They ask you", "Te piden")}:</b> {e.request}
        </p>
      )}
      {e.summary && (has("summary") || has("report") || e.engine === "ai") && (
        <p className="flowText">{e.summary}</p>
      )}
      {has("extract") && (
        <>
          <InvoiceReview tr={t} proof={e} />
          {e.unread && (
            <p role="note">
              {t(
                "The PDF could not be read. Only the text of the message was used.",
                "No se pudo leer el PDF. Solo se usó el texto del correo.",
              )}
            </p>
          )}
          {!e.quote && e.engine && (
            <p>
              {t(
                "No total or due date was found.",
                "No se encontró total ni vencimiento.",
              )}
            </p>
          )}
        </>
      )}
      {e.changes
        ?.filter((c) => leaves(c.do))
        .map((c) => (
          <div key={c.id} className="flowLeaves">
            <b>
              {actText(c as Act, t)}
              {c.do === "send" && e.mail?.sender && " · " + e.mail.sender}
            </b>
            {(c.text || c.note) && (
              <blockquote className="flowText">{c.text ?? c.note}</blockquote>
            )}
          </div>
        ))}
      {e.draft && <blockquote className="flowText">{e.draft}</blockquote>}
      {e.engine && !e.idle && (
        <small>
          {e.engine === "ai"
            ? t("With AI", "Con IA")
            : t("Without AI", "Sin IA")}
          {e.pdf && " · PDF"}
        </small>
      )}
    </>
  );
}
