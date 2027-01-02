// SPDX-License-Identifier: Apache-2.0
// What a message has to do with the calendar: an invitation to answer, or a
// date worth keeping. Nobody else is told without the button that says so.
import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CircleAlert,
  CircleHelp,
  Info,
  MapPin,
  Undo2,
  Users,
  Video,
  X,
} from "lucide-react";
import type { Tr } from "./AiSession";
import type { Answer, Person, Source, Time } from "./calendar";
import type { Offer } from "./mail-chat";
import { findDate } from "./date-hints";
import { startOf } from "./moments";
import { whenText } from "./agenda-words";
import {
  OfferCard,
  agenda,
  agendaChanged,
  agendaTrouble,
  offerFrom,
  openAgenda,
  useAgendaNews,
  type Agenda,
} from "./agenda";

export type Invite = {
  method: string;
  count: number;
  title: string;
  time: Time;
  repeats: boolean;
  place?: string;
  link?: string;
  note?: string;
  organizer?: Person;
  people: Person[];
  me?: string;
  past: boolean;
  cancelled: boolean;
  strange: boolean;
  canAnswer: boolean;
  saved?: { id: string; answer?: Answer; state: string };
  clash: { title: string; time: Time }[];
};
export function InviteCard({
  tr: t,
  place,
  part,
}: {
  tr: Tr;
  place: Source;
  part: string;
}) {
  const [card, set] = useState<Invite>();
  const [problem, fail] = useState("");
  const [working, wait] = useState(false);
  const [told, say] = useState(true);
  const [undo, back] = useState("");
  const where = { ...place, part };
  const load = () =>
    agenda<Invite>("invitation", where).then(set, (e) => {
      // A broken file is still listed with the attachments.
      if (!(e instanceof Error && e.message === "calendar:empty"))
        fail(
          t(
            "This invitation could not be read. The file is still in the attachments.",
            "No se pudo leer esta invitación. El archivo sigue en los adjuntos.",
          ),
        );
    });
  useEffect(() => void load(), [place.message, part]);
  useAgendaNews(() => void load());
  if (!card)
    return problem ? (
      <p className="inviteCard" role="status">
        {problem}
      </p>
    ) : null;
  async function act(job: () => Promise<{ undo?: string }>) {
    wait(true);
    fail("");
    try {
      const r = await job();
      back(r.undo ?? "");
      agendaChanged();
      await load();
    } catch (e) {
      fail(agendaTrouble(e, t));
    } finally {
      wait(false);
    }
  }
  const notify = told && card.canAnswer;
  const answer = (v: "yes" | "no" | "maybe") =>
    act(() =>
      agenda("answer", {
        ...where,
        answer: v,
        ...(notify
          ? {
              notify: true,
              confirm: true,
              to: card.organizer!.address,
              es: t("en", "es") === "es",
            }
          : {}),
      }),
    );
  const given = card.saved?.answer;
  const asks = card.method === "REQUEST" && !card.cancelled && !card.past;
  const words = {
    yes: t("Yes", "Sí"),
    maybe: t("Maybe", "Quizás"),
    no: "No",
  };
  return (
    <section
      className="inviteCard"
      data-state={card.cancelled ? "cancelled" : given}
      aria-label={t("Invitation", "Invitación")}
    >
      <CalendarClock size={22} aria-hidden />
      <div>
        <small>
          {card.cancelled
            ? t("Cancelled meeting", "Reunión cancelada")
            : card.method === "REPLY"
              ? t("Answer to your invitation", "Respuesta a tu invitación")
              : card.past
                ? t("It already happened", "Ya pasó")
                : card.method === "REQUEST"
                  ? t("Invitation", "Invitación")
                  : t("Event", "Evento")}
        </small>
        <h3 dir="auto">{card.title || t("No title", "Sin título")}</h3>
        <b>
          {whenText(card.time, t)}
          {card.repeats && " · " + t("repeats", "se repite")}
          {card.count > 1 && " · " + card.count + t(" events", " eventos")}
        </b>
        {card.place && (
          <span dir="auto">
            <MapPin size={15} />
            {card.place}
          </span>
        )}
        {card.link && (
          <span>
            <Video size={15} />
            <a href={card.link} target="_blank" rel="noopener noreferrer">
              {t("Join the call", "Entrar en la videollamada")}
            </a>
          </span>
        )}
        {card.organizer && (
          <span dir="auto">
            <Users size={15} />
            {t("Organized by ", "Organiza ") +
              (card.organizer.name || card.organizer.address)}
            {card.people.length > 1 &&
              " · " + card.people.length + t(" people", " personas")}
          </span>
        )}
        {card.strange && !card.cancelled && (
          <span className="agendaClash">
            <CircleAlert size={15} />
            {t(
              "It was sent by someone other than the organizer. Check who it is before answering.",
              "La envía alguien distinto de quien organiza. Mira quién es antes de contestar.",
            )}
          </span>
        )}
        {asks && !!card.clash.length && (
          <span className="agendaClash">
            <CircleAlert size={15} />
            {t("You already have ", "Ya tienes ")}
            {card.clash
              .map((c) => "«" + c.title + "» (" + whenText(c.time, t) + ")")
              .join(", ")}
          </span>
        )}
        {asks && (
          <div className="inviteAnswers">
            {(["yes", "maybe", "no"] as const).map((v) => (
              <button
                key={v}
                className={v === "yes" && !given ? "primary" : "outline"}
                aria-pressed={given === v}
                disabled={working}
                onClick={() => void answer(v)}
              >
                {v === "yes" ? <Check /> : v === "no" ? <X /> : <CircleHelp />}
                {words[v]}
              </button>
            ))}
            {card.canAnswer && (
              <label>
                <input
                  type="checkbox"
                  checked={told}
                  onChange={(e) => say(e.target.checked)}
                />
                {t("Tell ", "Avisar a ") + card.organizer!.address}
              </label>
            )}
          </div>
        )}
        {asks && !card.canAnswer && (
          <small>
            <Info size={14} />
            {card.me
              ? t(
                  "Your answer stays here: this account cannot send yet.",
                  "Tu respuesta se queda aquí: esta cuenta aún no puede enviar.",
                )
              : t(
                  "You are not on the list of guests, so your answer stays here.",
                  "No estás en la lista de invitados, así que tu respuesta se queda aquí.",
                )}
          </small>
        )}
        {!asks && !card.cancelled && !card.saved && card.method !== "REPLY" && (
          <div className="inviteAnswers">
            <button
              className="primary"
              disabled={working}
              onClick={() => void act(() => agenda("keep", where))}
            >
              <CalendarPlus />
              {t("Add to the calendar", "Poner en el calendario")}
            </button>
          </div>
        )}
        {problem && (
          <small role="alert" className="agendaClash">
            {problem}
          </small>
        )}
        {card.saved && (
          <p role="status">
            <small>
              {card.cancelled
                ? t(
                    "Crossed out in your calendar.",
                    "Tachada en tu calendario.",
                  )
                : given === "no"
                  ? t("You said no.", "Dijiste que no.")
                  : t("In your calendar.", "En tu calendario.")}
            </small>
            <button
              className="link"
              onClick={() => openAgenda({ at: startOf(card.time) })}
            >
              {t("See the day", "Ver el día")}
            </button>
            {undo && (
              <button
                className="link"
                disabled={working}
                onClick={() =>
                  void act(async () => {
                    await agenda("undo", { ticket: undo });
                    return {};
                  })
                }
              >
                <Undo2 size={14} />
                {t("Undo", "Deshacer")}
              </button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
/** "Shall I put it in the calendar?", found in the words of a person. */
export function DateChip({
  tr: t,
  place,
  text,
  date,
}: {
  tr: Tr;
  place: Source;
  text: string;
  date: number | null;
}) {
  const [, draw] = useState(0);
  const [state, set] = useState<Agenda>();
  const hint = useMemo(() => {
    const h = findDate(place.subject ?? "", text, { now: date ?? Date.now() });
    return h && startOf(h.time) > Date.now() - 3600000 ? h : undefined;
  }, [place.message, text, date]);
  const key = place.account + "|" + place.epoch + "|" + place.message;
  const load = () => {
    if (!hint) return;
    const from = startOf(hint.time) - 86400000;
    void agenda<Agenda>("list", { from, to: from + 3 * 86400000 })
      .then(set)
      .catch(() => {});
  };
  useEffect(load, [hint]);
  const [offer, keep] = useState<Offer>();
  useEffect(() => {
    keep(
      hint && state
        ? (old) => old ?? offerFrom(hint, place, state.settings.alert)
        : undefined,
    );
  }, [hint, state]);
  const [gone, hide] = useState(
    () => !!sessionStorage.getItem("agenda.no." + key),
  );
  if (!hint || !offer || !state?.settings.dates || gone) return null;
  const there = state.entries.find(
    (e) =>
      e.source?.message === place.message && e.source.epoch === place.epoch,
  );
  if (there && offer.state === "ask")
    return (
      <p className="dateChip">
        <small>
          {t("In your calendar: ", "En tu calendario: ") +
            whenText(there.time, t)}
        </small>
        <button
          className="link"
          onClick={() => openAgenda({ at: startOf(there.time) })}
        >
          {t("See the day", "Ver el día")}
        </button>
      </p>
    );
  return (
    <section
      className="dateChip"
      aria-label={t("Date in this message", "Fecha en este correo")}
    >
      <small>
        {hint.kind === "due"
          ? t("There is a deadline here. ", "Aquí hay una fecha límite. ")
          : t("There is a date here. ", "Aquí hay una fecha. ")}
        {t("Shall I put it in the calendar?", "¿Lo pongo en el calendario?")}{" "}
        <q dir="auto">{hint.quote}</q>
      </small>
      <OfferCard
        tr={t}
        offer={offer}
        changed={() => {
          if (offer.state === "no") {
            sessionStorage.setItem("agenda.no." + key, "1");
            hide(true);
            void agenda("dismiss", { source: place }).catch(() => {});
          }
          draw((n) => n + 1);
        }}
      />
    </section>
  );
}
