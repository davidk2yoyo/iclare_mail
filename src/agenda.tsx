// SPDX-License-Identifier: Apache-2.0
// The calendar from anywhere in the app: the same requests, the same words for
// dates, and the same small card to accept something with a click.
import { useEffect, useState } from "react";
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  Check,
  CircleAlert,
  Pencil,
  Undo2,
} from "lucide-react";
import type { Tr } from "./AiSession";
import type { Calendar, Draft, Entry, Source, Time } from "./calendar";
import type { Offer } from "./mail-chat";
import { request } from "./MailConnections";
import { localDay } from "./moments";
import { whenText } from "./agenda-words";
import "./agenda.css";

export type Suggestion = {
  id: string;
  title: string;
  kind: Draft["kind"];
  time: Time;
  quote: string;
  unsure?: boolean;
  source: Source;
};
export type Settings = {
  intake: "known" | "ask" | "off";
  dates: boolean;
  alert: number;
};
export type Agenda = {
  version: number;
  calendars: Calendar[];
  entries: Entry[];
  found: Suggestion[];
  settings: Settings;
  senders: string[];
};
export const agenda = <T,>(op: string, v: object = {}) =>
  request<T>("calendar", { op, ...v });
const news = "iclare-agenda";
/** Every part of the app that shows events reads them again. */
export const agendaChanged = () => window.dispatchEvent(new Event(news));
export function useAgendaNews(job: () => void) {
  useEffect(() => {
    window.addEventListener(news, job);
    return () => window.removeEventListener(news, job);
  });
}
/** Opens the calendar, on a day, an event or a new one. */
export type AgendaGoal = {
  day?: string;
  /** A moment of that day. */
  at?: number;
  draft?: Draft;
  settings?: boolean;
};
export const openAgenda = (goal: AgendaGoal = {}) =>
  window.dispatchEvent(new CustomEvent("iclare-agenda-open", { detail: goal }));

export const agendaTrouble = (e: unknown, t: Tr) => {
  const code = e instanceof Error ? e.message : "";
  return (
    {
      "calendar:sender": t(
        "Set up sending for this account first.",
        "Configura antes el envío en esta cuenta.",
      ),
      "calendar:reauth": t(
        "Sign in again in Accounts to use that calendar.",
        "Vuelve a entrar en Cuentas para usar ese calendario.",
      ),
      "calendar:notify": t(
        "Microsoft always tells the guests. Change it from the calendar.",
        "Microsoft avisa siempre a los invitados. Cámbiala desde el calendario.",
      ),
      "calendar:changed": t(
        "That event has just changed. Look at it again.",
        "Ese evento acaba de cambiar. Míralo otra vez.",
      ),
      "calendar:busy": t(
        "The calendar is still saving. Try again in a moment.",
        "El calendario aún está guardando. Inténtalo en un momento.",
      ),
      "calendar:gone": t(
        "That event is no longer there.",
        "Ese evento ya no está.",
      ),
      "calendar:stale": t(
        "There is a newer invitation for this meeting. Open that one.",
        "Hay una invitación más nueva de esta reunión. Abre esa.",
      ),
      "calendar:scope": t(
        "That calendar can only be read.",
        "Ese calendario es solo para leer.",
      ),
      "calendar:address": t(
        "Paste a link that starts with https:// or webcal://",
        "Pega un enlace que empiece por https:// o webcal://",
      ),
      "calendar:denied": t(
        "That link does not work any more. Copy it again from your calendar.",
        "Ese enlace ya no funciona. Cópialo otra vez de tu calendario.",
      ),
      "calendar:unreachable": t(
        "The calendar did not answer. Try again in a moment.",
        "El calendario no respondió. Inténtalo en un momento.",
      ),
      "calendar:format": t(
        "That link is not a calendar. It usually ends in .ics",
        "Ese enlace no es un calendario. Suele terminar en .ics",
      ),
      "calendar:repeated": t(
        "You already have that calendar.",
        "Ya tienes ese calendario.",
      ),
      "calendar:size": t(
        "That calendar is too large.",
        "Ese calendario es demasiado grande.",
      ),
    }[code] ??
    t(
      "The calendar could not do it. Try again.",
      "El calendario no pudo hacerlo. Inténtalo de nuevo.",
    )
  );
};
/** What is already there at that time. */
export function useClashes(time: Time | undefined, own?: string) {
  const [found, set] = useState<Entry[]>([]);
  const key = JSON.stringify(time);
  useEffect(() => {
    set([]);
    if (!time || time.allDay || time.end <= time.start) return;
    let live = true;
    void agenda<Agenda>("list", { from: time.start, to: time.end })
      .then((r) => {
        if (live)
          set(
            r.entries.filter(
              (e) =>
                e.id !== own &&
                !e.time.allDay &&
                e.kind === "event" &&
                e.state !== "cancelled" &&
                e.answer !== "no",
            ),
          );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key, own]);
  return found;
}
export function Clashes({ tr: t, list }: { tr: Tr; list: Entry[] }) {
  return list.length ? (
    <small className="agendaClash">
      <CircleAlert size={14} />
      {t("At the same time as ", "Coincide con ")}
      {list
        .slice(0, 2)
        .map((e) => "«" + e.title + "»")
        .join(", ")}
    </small>
  ) : null;
}
/** Saves without asking, only after the person chose it here. */
export const agendaAuto = () => localStorage.agendaAuto === "on";
function accepted() {
  const n = Number(localStorage.agendaYes ?? 0) + 1;
  localStorage.agendaYes = String(n);
}
export async function carryOffer(o: Offer, scope: "one" | "all" = "one") {
  const where = { id: o.id, ...(o.repeats ? { key: o.key, scope } : {}) };
  const r =
    o.do === "remove"
      ? await agenda<{ undo?: string }>("remove", where)
      : o.do === "done"
        ? await agenda<{ undo?: string }>("done", { key: o.key, done: true })
        : await agenda<{ undo?: string }>("save", { ...where, draft: o.draft });
  agendaChanged();
  return r.undo;
}
export function OfferCard({
  tr: t,
  offer: o,
  changed,
}: {
  tr: Tr;
  offer: Offer;
  /** The offer is kept by the conversation: tell it to draw again. */
  changed: () => void;
}) {
  const [problem, fail] = useState("");
  const clashes = useClashes(
    o.state === "ask" && o.do !== "remove" && o.do !== "done"
      ? o.draft.time
      : undefined,
    o.id,
  );
  async function go(scope: "one" | "all" = "one") {
    if (o.state !== "ask" && o.state !== "failed") return;
    o.state = "doing";
    fail("");
    changed();
    try {
      o.undo = await carryOffer(o, scope);
      o.state = "done";
      if (o.do === "add") accepted();
    } catch (e) {
      o.state = "failed";
      fail(agendaTrouble(e, t));
    }
    changed();
  }
  const Icon = o.draft.kind === "event" ? CalendarClock : Bell;
  const verb = {
    add: t("Add to the calendar", "Poner en el calendario"),
    change: t("Change it", "Cambiarlo"),
    remove: t("Remove it", "Quitarlo"),
    done: t("Mark as done", "Marcar como hecho"),
  }[o.do];
  const past = {
    add: t("In your calendar", "En tu calendario"),
    change: t("Changed", "Cambiado"),
    remove: t("Removed", "Quitado"),
    done: t("Done", "Hecho"),
  }[o.do];
  const open = o.state === "ask" || o.state === "failed";
  return (
    <div className="agendaOffer" data-state={o.state}>
      <Icon size={18} aria-hidden />
      <div>
        <b dir="auto">{o.draft.title}</b>
        <span>
          {whenText(o.draft.time, t)}
          {o.draft.repeat ? " · " + repeatText(o.draft, t) : ""}
        </span>
        {o.draft.place && <small dir="auto">{o.draft.place}</small>}
        <Clashes tr={t} list={clashes} />
        {problem && (
          <small role="alert" className="agendaClash">
            {problem}
          </small>
        )}
        {open && (
          <p>
            <button className="primary" onClick={() => void go()}>
              {o.do === "add" ? <CalendarPlus /> : <Check />}
              {o.repeats && o.do !== "done"
                ? t("Only this time", "Solo esta vez")
                : verb}
            </button>
            {o.repeats && o.do !== "done" && !o.id?.startsWith("cloud:") && (
              <button onClick={() => void go("all")}>
                {t("All of them", "Todas las veces")}
              </button>
            )}
            {o.do === "add" && (
              <button
                onClick={() => {
                  o.state = "no";
                  changed();
                  openAgenda({ draft: o.draft });
                }}
              >
                <Pencil />
                {t("Edit", "Cambiar")}
              </button>
            )}
            <button
              onClick={() => {
                o.state = "no";
                changed();
              }}
            >
              No
            </button>
          </p>
        )}
        {!open && (
          <p role="status">
            <small>
              {o.state === "done" && <CalendarCheck size={14} />}
              {o.state === "doing"
                ? t("Saving…", "Guardando…")
                : o.state === "done"
                  ? past
                  : o.state === "undone"
                    ? t("Undone", "Deshecho")
                    : t("Not added", "Sin cambios")}
            </small>
            {o.state === "done" && o.do !== "remove" && (
              <button
                onClick={() =>
                  openAgenda({
                    day: o.draft.time.allDay
                      ? o.draft.time.from
                      : localDay(o.draft.time.start),
                  })
                }
              >
                {t("See the day", "Ver el día")}
              </button>
            )}
            {o.state === "done" && o.undo && (
              <button
                onClick={() =>
                  void agenda("undo", { ticket: o.undo })
                    .then(() => {
                      o.state = "undone";
                      agendaChanged();
                      changed();
                    })
                    .catch((e) => fail(agendaTrouble(e, t)))
                }
              >
                <Undo2 />
                {t("Undo", "Deshacer")}
              </button>
            )}
          </p>
        )}
        {o.state === "done" &&
          o.do === "add" &&
          !agendaAuto() &&
          Number(localStorage.agendaYes ?? 0) >= 3 && (
            <p>
              <small>
                {t(
                  "You always accept. Shall I add what you ask me for without confirming?",
                  "Siempre aceptas. ¿Pongo lo que me pidas sin confirmar?",
                )}
              </small>
              <button
                onClick={() => {
                  localStorage.agendaAuto = "on";
                  changed();
                }}
              >
                {t("Yes", "Sí")}
              </button>
              <button
                onClick={() => {
                  localStorage.agendaYes = "-30";
                  changed();
                }}
              >
                {t("Keep asking", "Sigue preguntando")}
              </button>
            </p>
          )}
      </div>
    </div>
  );
}
export function repeatText(d: Pick<Draft, "repeat">, t: Tr) {
  const r = d.repeat;
  if (!r) return "";
  const one = {
    day: t("every day", "cada día"),
    week: t("every week", "cada semana"),
    month: t("every month", "cada mes"),
    year: t("every year", "cada año"),
  };
  const more = {
    day: t("days", "días"),
    week: t("weeks", "semanas"),
    month: t("months", "meses"),
    year: t("years", "años"),
  };
  return r.step === 1
    ? one[r.every]
    : t("every ", "cada ") + r.step + " " + more[r.every];
}
export const offerFrom = (
  h: Pick<Suggestion, "title" | "kind" | "time">,
  source?: Source,
  alert = 10,
): Offer => ({
  do: "add",
  state: "ask",
  draft: {
    title: h.title,
    kind: h.kind,
    time: h.time,
    calendar: "mine",
    alerts:
      h.kind === "due"
        ? [1440]
        : h.kind === "reminder" || h.time.allDay
          ? [0]
          : alert < 0
            ? []
            : [alert],
    ...(source ? { source } : {}),
  },
});
