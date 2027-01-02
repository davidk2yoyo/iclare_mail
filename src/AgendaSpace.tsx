// SPDX-License-Identifier: Apache-2.0
// The calendar on screen: the whole view, or today's agenda beside the mail.
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, Link, Plus, Trash2, X } from "lucide-react";
import type { Tr } from "./AiSession";
import { CalendarBoard, DayPanel, EventCard } from "./CalendarBoard";
import { EventForm } from "./EventForm";
import { Panel } from "./FolderPicker";
import {
  colors,
  type Calendar,
  type Draft,
  type Entry,
  type Source,
  type Time,
  type View,
} from "./calendar";
import { whenText } from "./agenda-words";
import { DAY, localDay, readDay } from "./moments";
import {
  OfferCard,
  agenda,
  agendaChanged,
  agendaTrouble,
  offerFrom,
  useAgendaNews,
  useClashes,
  Clashes,
  type Agenda,
  type AgendaGoal,
  type Settings,
} from "./agenda";
import type { Offer } from "./mail-chat";
import "./calendar.css";

const views: View[] = ["day", "week", "month", "list"];
/** What has to be read to draw a view, with room for the small month. */
function span(view: View, day: string) {
  const n = readDay(day) ?? 0;
  const around = view === "list" ? [40, 70] : [45, 45];
  return { from: (n - around[0]) * DAY, to: (n + around[1]) * DAY };
}
export function useClock() {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
type Editing = { draft: Draft; entry?: Entry };
export function AgendaSpace({
  tr: t,
  goal,
  panel,
  quick,
  full,
  openMail,
  ask: askClara,
  me: address,
  close,
  accounts = [],
}: {
  tr: Tr;
  /** Where to start. A new object is a new request. */
  goal?: AgendaGoal;
  /** Only one day, beside the mail. */
  panel?: boolean;
  /** Only the form, over whatever is on screen. */
  quick?: boolean;
  full?: (goal: AgendaGoal) => void;
  openMail: (s: Source) => void;
  /** Hands a request to Clara. */
  ask?: (text: string) => void;
  /** To name the accounts behind Google and Microsoft calendars. */
  accounts?: { id: string; address: string }[];
  /** The account on screen: invitations leave from it. */
  me?: string;
  close?: () => void;
}) {
  const now = useClock();
  const [view, look] = useState<View>(() =>
    views.includes(localStorage.agendaView) ? localStorage.agendaView : "week",
  );
  const [day, goTo] = useState(goal?.day ?? localDay(Date.now()));
  const [data, set] = useState<Agenda>();
  const [busy, wait] = useState(false);
  const [problem, fail] = useState("");
  const [note, say] = useState<{ text: string; undo?: string }>();
  const [open, show] = useState<Entry>();
  const [edit, write] = useState<Editing>();
  const [review, ask] = useState<{
    title: string;
    detail?: string;
    options: { name: string; main?: boolean; go: () => Promise<void> }[];
  }>();
  const [setup, settings] = useState(false);
  const turn = useRef(0);
  async function load() {
    const mine = ++turn.current;
    wait(true);
    try {
      const r = await agenda<Agenda>("list", span(panel ? "day" : view, day));
      if (mine !== turn.current) return;
      set(r);
      fail("");
    } catch (e) {
      if (mine === turn.current) fail(agendaTrouble(e, t));
    } finally {
      if (mine === turn.current) wait(false);
    }
  }
  useEffect(() => void load(), [view, day]);
  useEffect(() => {
    const timer = setInterval(() => void load(), 60000);
    return () => clearInterval(timer);
  });
  useAgendaNews(() => void load());
  useEffect(() => {
    if (!goal) return;
    if (goal.at !== undefined) goTo(localDay(goal.at));
    else if (goal.day) goTo(goal.day);
    if (goal.draft) write({ draft: goal.draft });
    if (goal.settings) settings(true);
  }, [goal]);
  const calendars = (data?.calendars ?? []).map((c) =>
    c.id === "mine" && !c.name
      ? { ...c, name: t("My calendar", "Mi calendario") }
      : c.account
        ? {
            ...c,
            account:
              accounts.find((a) => a.id === c.account)?.address ?? c.account,
          }
        : c,
  );
  const cloud = (id: string) => id.startsWith("cloud:");
  const calendarOf = (id: string) => calendars.find((c) => c.id === id);
  /** The address this event belongs to, in a connected calendar. */
  const self = (e: { calendar: string }) =>
    cloud(e.calendar)
      ? calendarOf(e.calendar)?.account?.toLowerCase()
      : undefined;
  const own = calendars.filter((c) => !c.readOnly);
  const usual = own.find((c) => c.id === localStorage.agendaLast) ?? own[0];
  const alert = data?.settings.alert ?? 10;
  const begin = (time: Time) =>
    write({
      draft: {
        title: "",
        kind: "event",
        time,
        calendar: usual?.id ?? "mine",
        alerts: time.allDay || alert < 0 ? [] : [alert],
      },
    });
  const draftOf = (e: Entry): Draft => ({
    title: e.title,
    kind: e.kind,
    time: e.time,
    calendar: e.calendar,
    alerts: e.alerts,
    ...(e.place ? { place: e.place } : {}),
    ...(e.note ? { note: e.note } : {}),
    ...(e.link ? { link: e.link } : {}),
    ...(e.repeat ? { repeat: e.repeat } : {}),
    ...(e.people ? { people: e.people } : {}),
    ...(e.source ? { source: e.source } : {}),
  });
  async function run(
    op: string,
    v: object,
    done: string,
    after?: () => void,
  ): Promise<void> {
    wait(true);
    fail("");
    try {
      const r = await agenda<{ undo?: string }>(op, v);
      ask(undefined);
      show(undefined);
      after?.();
      say({ text: done, undo: r.undo });
      agendaChanged();
    } catch (e) {
      fail(agendaTrouble(e, t));
    } finally {
      wait(false);
    }
  }
  const repeats = (e: Entry) => e.key !== e.id;
  const mine = (e: Entry) =>
    cloud(e.calendar)
      ? !e.organizer || e.organizer.address.toLowerCase() === self(e)
      : !!data?.senders.some(
          (s) => s.toLowerCase() === e.organizer?.address.toLowerCase(),
        );
  const guests = (people: Draft["people"], me?: string) =>
    (people ?? []).filter((p) =>
      me
        ? p.address.toLowerCase() !== me
        : !data?.senders.some(
            (s) => s.toLowerCase() === p.address.toLowerCase(),
          ),
    );
  /** Microsoft always writes to the guests, so silence is not offered. */
  const loud = (e: { calendar: string }) =>
    calendarOf(e.calendar)?.from === "microsoft";
  const es = t("en", "es") === "es";
  const sender =
    data?.senders.find((s) => s.toLowerCase() === address?.toLowerCase()) ??
    data?.senders[0];
  /** Asks which ones of a series, and whether others should know. */
  function save(draft: Draft, old?: Entry) {
    localStorage.agendaLast = draft.calendar;
    const me = self(draft);
    const people = guests(
      me
        ? [
            ...(draft.people ?? []),
            ...(old?.people ?? []).filter(
              (p) => !draft.people?.some((x) => x.address === p.address),
            ),
          ]
        : draft.people,
      me,
    );
    const from = me ?? old?.organizer?.address ?? sender;
    const theirs = !!old?.organizer && !mine(old);
    const go = (scope: "one" | "all" | undefined, notify: boolean) =>
      run(
        "save",
        {
          draft,
          ...(old ? { id: old.id, key: old.key } : {}),
          ...(scope ? { scope } : {}),
          ...(notify
            ? {
                notify: true,
                confirm: true,
                people: people.map((p) => p.address),
                from,
                es,
              }
            : {}),
        },
        t("Saved", "Guardado"),
        () => {
          write(undefined);
          if (quick) close?.();
        },
      );
    const invite = (scope?: "one" | "all") => {
      if (!people.length || theirs || !from) return go(scope, false);
      ask({
        title: old
          ? t("Tell the guests?", "¿Avisar a los invitados?")
          : t("Send the invitation?", "¿Enviar la invitación?"),
        detail:
          people.map((p) => p.address).join(", ") +
          " · " +
          t("from ", "desde ") +
          from,
        options: [
          {
            name: t("Save and send", "Guardar y enviar"),
            main: true,
            go: () => go(scope, true),
          },
          ...(loud(draft)
            ? []
            : [
                {
                  name: t("Save only", "Solo guardar"),
                  go: () => go(scope, false),
                },
              ]),
        ],
      });
      return Promise.resolve();
    };
    if (old && repeats(old) && !old.fixed)
      ask({
        title: t("It repeats. What do you change?", "Se repite. ¿Qué cambias?"),
        options: [
          {
            name: t("Only this time", "Solo esta vez"),
            main: true,
            go: async () => void (await invite("one")),
          },
          {
            name: t("All of them", "Todas las veces"),
            go: async () => void (await invite("all")),
          },
        ],
      });
    else void invite(old && repeats(old) ? "one" : undefined);
  }
  function remove(e: Entry) {
    const people = mine(e) ? guests(e.people, self(e)) : [];
    const go = (scope: "one" | "all", notify = false) =>
      run(
        "remove",
        {
          id: e.id,
          key: e.key,
          scope,
          ...(notify
            ? {
                notify: true,
                confirm: true,
                people: (cloud(e.calendar) ? people : (e.people ?? [])).map(
                  (p) => p.address,
                ),
                es,
              }
            : {}),
        },
        t("Removed", "Quitado"),
      );
    const last = (scope: "one" | "all") => {
      if (!people.length) return go(scope);
      ask({
        title: t(
          "Tell the guests it is cancelled?",
          "¿Avisar de la cancelación?",
        ),
        detail:
          people.map((p) => p.address).join(", ") +
          (self(e) ? " · " + t("from ", "desde ") + self(e) : ""),
        options: [
          {
            name: t("Remove and tell them", "Quitar y avisar"),
            main: true,
            go: () => go(scope, true),
          },
          ...(loud(e)
            ? []
            : [
                {
                  name: cloud(e.calendar)
                    ? t("Remove without telling", "Quitar sin avisar")
                    : t("Only remove it here", "Solo quitarlo aquí"),
                  go: () => go(scope),
                },
              ]),
        ],
      });
      return Promise.resolve();
    };
    if (cloud(e.calendar)) void last("one");
    else if (repeats(e))
      ask({
        title: t("It repeats. What do you remove?", "Se repite. ¿Qué quitas?"),
        options: [
          {
            name: t("Only this time", "Solo esta vez"),
            main: true,
            go: async () => void (await last("one")),
          },
          {
            name: t("All of them", "Todas las veces"),
            go: async () => void (await last("all")),
          },
        ],
      });
    else void last("all");
  }
  function answer(v: string, e: Entry) {
    const to = e.organizer?.address;
    const go = (notify: boolean) =>
      run(
        "answer",
        {
          id: e.id,
          ...(cloud(e.calendar) ? { key: e.key } : {}),
          answer: v,
          ...(notify ? { notify: true, confirm: true, to, es } : {}),
        },
        t("Answer saved", "Respuesta guardada"),
      );
    if (!to || (!self(e) && !data?.senders.length)) return void go(false);
    ask({
      title: t("Tell the organizer?", "¿Avisar a quien organiza?"),
      detail: to,
      options: [
        {
          name: t("Save and tell them", "Guardar y avisar"),
          main: true,
          go: () => go(true),
        },
        { name: t("Only for me", "Solo para mí"), go: () => go(false) },
      ],
    });
  }
  const source = (s: Source) => {
    show(undefined);
    openMail(s);
  };
  /** The other people of a meeting that has not finished. */
  const others = (e: Entry) =>
    [
      ...new Set(
        [
          ...(e.people ?? []).map((p) => p.address),
          e.organizer?.address ?? "",
          e.source?.sender ?? "",
        ].filter(Boolean),
      ),
    ].filter(
      (a) => a !== e.me && !data?.senders.some((s) => s.toLowerCase() === a),
    );
  const canPrepare = (e: Entry) =>
    e.kind === "event" &&
    e.state !== "cancelled" &&
    (e.time.allDay ? e.time.to >= localDay(now) : e.time.end > now) &&
    others(e).length > 0;
  function prepare(e: Entry) {
    show(undefined);
    const who = others(e).slice(0, 4).join(", ");
    askClara?.(
      t(
        "Prepare me for “" +
          e.title +
          "” (" +
          whenText(e.time, t) +
          ") with " +
          who +
          ". Find our latest messages and tell me what we discussed, what is pending on each side and what I should bring.",
        "Prepárame «" +
          e.title +
          "» (" +
          whenText(e.time, t) +
          ") con " +
          who +
          ". Busca nuestros últimos correos y dime de qué hablamos, qué queda pendiente de cada parte y qué conviene llevar.",
      ),
    );
  }
  const entries = data?.entries ?? [];
  const extras = (
    <>
      {!quick && (
        <Found
          tr={t}
          list={data?.found ?? []}
          alert={alert}
          openMail={source}
          small={panel}
        />
      )}
      {(problem || note) && !quick && (
        <div className="agendaNote" role={problem ? "alert" : "status"}>
          {problem || note!.text}
          {!problem && note!.undo && (
            <button
              className="link"
              onClick={() =>
                void run(
                  "undo",
                  { ticket: note!.undo },
                  t("Undone", "Deshecho"),
                )
              }
            >
              {t("Undo", "Deshacer")}
            </button>
          )}
          <button
            className="iconButton"
            aria-label={t("Dismiss", "Cerrar")}
            onClick={() => {
              fail("");
              say(undefined);
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {open && (
        <Float close={() => show(undefined)}>
          <EventCard
            tr={t}
            entry={open}
            calendar={calendars.find((c) => c.id === open.calendar)}
            onClose={() => show(undefined)}
            onEdit={(e) => {
              show(undefined);
              write({ draft: draftOf(e), entry: e });
            }}
            onRemove={remove}
            onDone={(done, e) =>
              void run(
                "done",
                { key: e.key, done },
                done
                  ? t("Done", "Hecho")
                  : t("Pending again", "Pendiente otra vez"),
              )
            }
            onAnswer={answer}
            onSource={source}
            onPrepare={askClara && canPrepare(open) ? prepare : undefined}
            onJoin={(link) =>
              window.open(link, "_blank", "noopener,noreferrer")
            }
          />
        </Float>
      )}
      {edit && (
        <EventForm
          key={edit.entry?.key ?? "new"}
          tr={t}
          draft={edit.draft}
          editing={!!edit.entry}
          fixed={edit.entry?.fixed}
          guests={!edit.entry?.organizer || mine(edit.entry)}
          calendars={
            // An event stays where it is: its guests know it from there.
            edit.entry
              ? own.filter((c) =>
                  cloud(edit.entry!.calendar)
                    ? c.id === edit.entry!.calendar
                    : !cloud(c.id),
                )
              : own
          }
          busy={busy}
          error={problem}
          onSave={(d) => save(d, edit.entry)}
          onClose={() => {
            write(undefined);
            fail("");
            if (quick) close?.();
          }}
        />
      )}
      {review && (
        <Panel
          cls="agendaAsk"
          title={review.title}
          close={() => ask(undefined)}
        >
          {review.detail && <p dir="auto">{review.detail}</p>}
          <div>
            {review.options.map((o) => (
              <button
                key={o.name}
                className={o.main ? "primary" : "outline"}
                disabled={busy}
                onClick={() => {
                  ask(undefined);
                  void o.go();
                }}
              >
                {o.name}
              </button>
            ))}
            <button className="outline" onClick={() => ask(undefined)}>
              {t("Cancel", "Cancelar")}
            </button>
          </div>
        </Panel>
      )}
      {setup && data && (
        <AgendaSetup
          tr={t}
          calendars={calendars}
          settings={data.settings}
          close={() => settings(false)}
        />
      )}
    </>
  );
  if (quick) return own.length ? extras : null;
  if (panel)
    return (
      <div className="agendaDock">
        <button
          className="iconButton agendaShut"
          aria-label={t("Close the agenda", "Cerrar la agenda")}
          onClick={close}
        >
          <X size={16} />
        </button>
        <DayPanel
          tr={t}
          day={day}
          now={now}
          entries={entries}
          calendars={calendars}
          onDay={goTo}
          onOpen={show}
          onCreate={begin}
          onFull={() => full?.({ day })}
        />
        {extras}
      </div>
    );
  return (
    <div className="agendaSpace">
      {extras}
      <CalendarBoard
        tr={t}
        view={view}
        day={day}
        now={now}
        entries={entries}
        calendars={calendars}
        busy={busy && !data}
        onView={(v) => {
          localStorage.agendaView = v;
          look(v);
        }}
        onDay={goTo}
        onOpen={show}
        onCreate={begin}
        onMove={(e, time) => save({ ...draftOf(e), time }, e)}
        onShow={(calendar, shown) =>
          void agenda("calendar", { calendar, shown })
            .then(agendaChanged)
            .catch((e) => fail(agendaTrouble(e, t)))
        }
        onSettings={() => settings(true)}
      />
    </div>
  );
}
/** One event over the calendar. A click outside closes it. */
function Float({
  children,
  close,
}: {
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="agendaCard"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
/** Dates that arrived by mail and wait for a yes. */
function Found({
  tr: t,
  list,
  alert,
  openMail,
  small,
}: {
  tr: Tr;
  list: Agenda["found"];
  alert: number;
  openMail: (s: Source) => void;
  small?: boolean;
}) {
  const offers = useRef(new Map<string, Offer>());
  const [, draw] = useState(0);
  for (const f of list)
    if (!offers.current.has(f.id))
      offers.current.set(f.id, offerFrom(f, f.source, alert));
  const shown = list.filter((f) => offers.current.get(f.id)!.state !== "no");
  if (!shown.length) return null;
  return (
    <details className="agendaFound" open={!small}>
      <summary>
        {t("Dates in your mail", "Fechas en tus correos")} <b>{shown.length}</b>
      </summary>
      <div>
        {shown.slice(0, 6).map((f) => {
          const o = offers.current.get(f.id)!;
          return (
            <div key={f.id}>
              <button className="link" onClick={() => openMail(f.source)}>
                {f.source.subject || t("See the message", "Ver el correo")}
              </button>
              <OfferCard
                tr={t}
                offer={o}
                changed={() => {
                  if (o.state === "no" || o.state === "done")
                    void agenda("dismiss", { found: f.id }).catch(() => {});
                  draw((n) => n + 1);
                }}
              />
            </div>
          );
        })}
      </div>
    </details>
  );
}
function AgendaSetup({
  tr: t,
  calendars,
  settings,
  close,
}: {
  tr: Tr;
  calendars: Calendar[];
  settings: Settings;
  close: () => void;
}) {
  const [problem, fail] = useState("");
  const [busy, wait] = useState(false);
  const [sure, confirm] = useState("");
  async function run(op: string, v: object, then?: () => void) {
    wait(true);
    fail("");
    try {
      await agenda(op, v);
      agendaChanged();
      then?.();
    } catch (e) {
      fail(agendaTrouble(e, t));
    } finally {
      wait(false);
    }
  }
  return (
    <Panel
      cls="agendaSetup"
      title={t("Calendars and reminders", "Calendarios y avisos")}
      close={close}
    >
      {problem && <p role="alert">{problem}</p>}
      <ul>
        {calendars.map((c) => (
          <li key={c.id}>
            <select
              aria-label={t("Color of ", "Color de ") + c.name}
              value={c.color}
              data-cal-color={c.color}
              disabled={busy}
              onChange={(e) =>
                void run("calendar", { calendar: c.id, color: e.target.value })
              }
            >
              {colors.map((x) => (
                <option key={x} value={x}>
                  {
                    {
                      blue: t("Blue", "Azul"),
                      teal: t("Teal", "Turquesa"),
                      green: t("Green", "Verde"),
                      orange: t("Orange", "Naranja"),
                      red: t("Red", "Rojo"),
                      pink: t("Pink", "Rosa"),
                      purple: t("Purple", "Morado"),
                      gray: t("Gray", "Gris"),
                    }[x]
                  }
                </option>
              ))}
            </select>
            <span>
              <b dir="auto">{c.name}</b>
              <small>
                {c.error === "reauth"
                  ? t("Sign in again in Accounts", "Vuelve a entrar en Cuentas")
                  : c.error
                    ? t("Could not update", "No se pudo actualizar")
                    : c.from === "link"
                      ? t("By link, read only", "Por enlace, solo lectura")
                      : c.from === "here"
                        ? t("On this device", "En este equipo")
                        : c.account}
              </small>
            </span>
            {c.id !== "mine" && (c.from === "link" || c.from === "here") && (
              <button
                className={sure === c.id ? "danger" : "iconButton"}
                aria-label={t("Remove ", "Quitar ") + c.name}
                disabled={busy}
                onClick={() =>
                  sure === c.id
                    ? void run("forget", { calendar: c.id, confirm: true })
                    : confirm(c.id)
                }
              >
                {sure === c.id ? (
                  t("Remove with its events", "Quitar con sus eventos")
                ) : (
                  <Trash2 size={16} />
                )}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          void run(
            "subscribe",
            { url: String(new FormData(form).get("url")) },
            () => form.reset(),
          );
        }}
      >
        <h4>
          <Link size={16} />
          {t(
            "See your Google or Outlook calendar",
            "Ver tu calendario de Google u Outlook",
          )}
        </h4>
        <p>
          <input
            name="url"
            required
            maxLength={2000}
            placeholder="https://… .ics"
            aria-label={t("Calendar link", "Enlace del calendario")}
            autoComplete="off"
          />
          <button className="primary" disabled={busy}>
            <CalendarPlus size={16} />
            {busy ? t("Reading…", "Leyendo…") : t("Add", "Añadir")}
          </button>
        </p>
        <details>
          <summary>
            {t("Where is that link?", "¿Dónde está ese enlace?")}
          </summary>
          <p>
            {t(
              "Google Calendar: Settings, your calendar, Integrate calendar, Secret address in iCal format.",
              "Google Calendar: Configuración, tu calendario, Integrar el calendario, Dirección secreta en formato iCal.",
            )}
          </p>
          <p>
            {t(
              "Outlook: Settings, Calendar, Shared calendars, Publish a calendar, ICS link.",
              "Outlook: Configuración, Calendario, Calendarios compartidos, Publicar un calendario, vínculo ICS.",
            )}
          </p>
          <p>
            {t(
              "Whoever has the link can see that calendar. Here it is kept encrypted and only to read.",
              "Quien tenga el enlace puede ver ese calendario. Aquí se guarda cifrado y solo para leer.",
            )}
          </p>
        </details>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          void run("add", { name: new FormData(form).get("name") }, () =>
            form.reset(),
          );
        }}
      >
        <p>
          <input
            name="name"
            required
            maxLength={60}
            placeholder={t(
              "New calendar: Family, Team…",
              "Calendario nuevo: Familia, Equipo…",
            )}
            aria-label={t("Name of the calendar", "Nombre del calendario")}
          />
          <button className="outline" disabled={busy}>
            <Plus size={16} />
            {t("Create", "Crear")}
          </button>
        </p>
      </form>
      <label className="settingRow">
        <span>
          <b>{t("Meeting invitations", "Invitaciones a reuniones")}</b>
          <small>
            {t(
              "They wait in the calendar for your answer.",
              "Esperan tu respuesta en el calendario.",
            )}
          </small>
        </span>
        <select
          value={settings.intake}
          disabled={busy}
          onChange={(e) => void run("settings", { intake: e.target.value })}
        >
          <option value="known">
            {t("From people I know", "De gente que conozco")}
          </option>
          <option value="ask">{t("From anyone", "De cualquiera")}</option>
          <option value="off">{t("Never by themselves", "Nunca solas")}</option>
        </select>
      </label>
      <label className="settingRow">
        <span>
          <b>{t("Find dates in my mail", "Buscar fechas en mis correos")}</b>
          <small>
            {t(
              "On this device, and only asks: nothing is added alone.",
              "En este equipo, y solo pregunta: no añade nada por su cuenta.",
            )}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={settings.dates}
          disabled={busy}
          onChange={(e) => void run("settings", { dates: e.target.checked })}
        />
      </label>
      <label className="settingRow">
        <span>
          <b>{t("Remind me", "Avisarme")}</b>
          <small>{t("While the app is open.", "Con la app abierta.")}</small>
        </span>
        <select
          value={settings.alert}
          disabled={busy}
          onChange={(e) =>
            void run("settings", { alert: Number(e.target.value) })
          }
        >
          {[-1, 0, 5, 10, 15, 30, 60].map((n) => (
            <option key={n} value={n}>
              {n < 0
                ? t("No reminder", "Sin aviso")
                : n === 0
                  ? t("When it starts", "Al empezar")
                  : n + t(" min before", " min antes")}
            </option>
          ))}
        </select>
      </label>
      <AutoYes tr={t} />
    </Panel>
  );
}
function AutoYes({ tr: t }: { tr: Tr }) {
  const [on, set] = useState(localStorage.agendaAuto === "on");
  return (
    <label className="settingRow">
      <span>
        <b>
          {t(
            "Clara adds what I ask for without confirming",
            "Clara pone lo que le pido sin confirmar",
          )}
        </b>
        <small>
          {t(
            "Only for you, and with Undo. Others are never told.",
            "Solo para ti y con Deshacer. Nunca avisa a otros.",
          )}
        </small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => {
          localStorage.agendaAuto = e.target.checked ? "on" : "off";
          set(e.target.checked);
        }}
      />
    </label>
  );
}
