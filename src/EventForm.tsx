// SPDX-License-Identifier: Apache-2.0
// Create or edit a calendar event, reminder or due date. No server calls.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  Calendar as CalendarIcon,
  Clock,
  FileText,
  Flag,
  MapPin,
  Repeat as RepeatIcon,
  Users,
  Video,
  X,
} from "lucide-react";
import type { Calendar, Draft, Kind, Repeat, Time } from "./calendar";
import { isAddress } from "./event-draft";
import type { Tr } from "./AiSession";
import "./calendar.css";

const defaultTr: Tr = (_en, es) => es;

const pad2 = (n: number) => String(n).padStart(2, "0");

function toYmd(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toHm(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseLocalMs(ymd: string, hm: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hm.split(":").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

function safeLink(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text,
    );
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

const ALERT_OPTIONS = [0, 10, 15, 30, 60, 1440] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

export type EventFormProps = {
  draft: Draft;
  calendars: Calendar[];
  busy?: boolean;
  error?: string;
  onSave: (draft: Draft) => void;
  onClose: () => void;
  /** True when editing an existing entry instead of creating a new one. */
  editing?: boolean;
  /** Repeating rule managed by its own provider cannot be changed here. */
  fixed?: boolean;
  /** False when someone else organizes it: the guests are theirs. */
  guests?: boolean;
  tr?: Tr;
};

export function EventForm({
  draft,
  calendars,
  busy = false,
  error,
  onSave,
  onClose,
  editing,
  fixed = false,
  guests = true,
  tr = defaultTr,
}: EventFormProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const isEditing = editing ?? Boolean(draft.title.trim());

  const initialZone =
    !draft.time.allDay && draft.time.zone
      ? draft.time.zone
      : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const [title, setTitle] = useState(draft.title);
  const [kind, setKind] = useState<Kind>(draft.kind);
  const [allDay, setAllDay] = useState(draft.time.allDay);
  const [fromDate, setFromDate] = useState(() =>
    draft.time.allDay ? draft.time.from : toYmd(draft.time.start),
  );
  const [toDate, setToDate] = useState(() =>
    draft.time.allDay ? draft.time.to : toYmd(draft.time.end),
  );
  const [startHm, setStartHm] = useState(() =>
    draft.time.allDay ? "09:00" : toHm(draft.time.start),
  );
  const [endHm, setEndHm] = useState(() =>
    draft.time.allDay ? "10:00" : toHm(draft.time.end),
  );
  const [repeatEvery, setRepeatEvery] = useState<"" | Repeat["every"]>(
    draft.repeat?.every ?? "",
  );
  const [repeatStep, setRepeatStep] = useState(draft.repeat?.step ?? 1);
  const [repeatDays, setRepeatDays] = useState<number[]>(
    draft.repeat?.days ?? [],
  );
  const [repeatUntil, setRepeatUntil] = useState(draft.repeat?.until ?? "");
  const [alerts, setAlerts] = useState<number[]>(() => [...draft.alerts]);
  const [place, setPlace] = useState(draft.place ?? "");
  const [link, setLink] = useState(draft.link ?? "");
  const [note, setNote] = useState(draft.note ?? "");
  const [people, setPeople] = useState(
    (draft.people ?? []).map((p) => p.address).join(", "),
  );

  const writable = useMemo(
    () => calendars.filter((c) => !c.readOnly || c.id === draft.calendar),
    [calendars, draft.calendar],
  );
  const [calendarId, setCalendarId] = useState(
    draft.calendar || writable[0]?.id || calendars[0]?.id || "",
  );
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
  }, []);

  const selectedCalendar = useMemo(
    () => calendars.find((c) => c.id === calendarId) ?? writable[0],
    [calendars, calendarId, writable],
  );

  const dayNames = useMemo(
    () => ({
      1: tr("Mo", "L"),
      2: tr("Tu", "M"),
      3: tr("We", "X"),
      4: tr("Th", "J"),
      5: tr("Fr", "V"),
      6: tr("Sa", "S"),
      0: tr("Su", "D"),
    }),
    [tr],
  );

  const alertLabel = (mins: number) => {
    if (mins === 0) return tr("At start", "Al empezar");
    if (mins === 60) return tr("1 hour before", "1 h antes");
    if (mins === 1440) return tr("1 day before", "1 día antes");
    return tr(`${mins} min before`, `${mins} min antes`);
  };

  const toggleAlert = (mins: number) => {
    setAlerts((cur) =>
      cur.includes(mins)
        ? cur.filter((x) => x !== mins)
        : [...cur, mins].sort((a, b) => a - b),
    );
  };

  const toggleWeekday = (dow: number) => {
    setRepeatDays((cur) =>
      cur.includes(dow) ? cur.filter((d) => d !== dow) : [...cur, dow],
    );
  };

  const handleFromDateChange = (next: string) => {
    setFromDate(next);
    if (toDate < next) setToDate(next);
  };

  const handleStartHmChange = (next: string) => {
    setStartHm(next);
    if (fromDate === toDate && next >= endHm) {
      const shifted = parseLocalMs(fromDate, next) + 60 * 60 * 1000;
      setToDate(toYmd(shifted));
      setEndHm(toHm(shifted));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError("");
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setLocalError(tr("Write a title first.", "Escribe un título primero."));
      return;
    }

    let time: Time;
    if (allDay) {
      if (!fromDate || !toDate || toDate < fromDate) {
        setLocalError(
          tr(
            "The end date must be on or after the start date.",
            "La fecha de fin debe ser igual o posterior al inicio.",
          ),
        );
        return;
      }
      time = { allDay: true, from: fromDate, to: toDate };
    } else {
      const start = parseLocalMs(fromDate, startHm);
      const end = parseLocalMs(toDate, endHm);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        setLocalError(
          tr(
            "The end time must be after the start time.",
            "La hora de fin debe ser posterior a la de inicio.",
          ),
        );
        return;
      }
      time = { allDay: false, start, end, zone: initialZone };
    }

    const trimmedLink = link.trim();
    const validLink = trimmedLink ? safeLink(trimmedLink) : undefined;
    if (trimmedLink && !validLink) {
      setLocalError(
        tr(
          "Enter a valid video call link (https://…).",
          "Escribe un enlace de videollamada válido (https://…).",
        ),
      );
      return;
    }

    const invited = [
      ...new Set(
        people
          .toLowerCase()
          .split(/[\s,;]+/)
          .filter(Boolean),
      ),
    ];
    const wrong = guests && invited.find((a) => !isAddress(a));
    if (wrong) {
      setLocalError(
        tr("Check this address: ", "Revisa esta dirección: ") + wrong,
      );
      return;
    }
    if (guests && invited.length > 25) {
      setLocalError(tr("Up to 25 guests.", "Hasta 25 invitados."));
      return;
    }

    let repeat: Repeat | undefined;
    if (fixed) {
      repeat = draft.repeat;
    } else if (repeatEvery) {
      const step = Math.max(1, Math.min(99, Number(repeatStep) || 1));
      repeat = {
        every: repeatEvery,
        step,
        ...(repeatEvery === "week" && repeatDays.length
          ? { days: [...repeatDays].sort((a, b) => a - b) }
          : {}),
        ...(repeatUntil ? { until: repeatUntil } : {}),
      };
    }

    onSave({
      ...draft,
      title: cleanTitle,
      kind,
      time,
      place: place.trim() || undefined,
      link: validLink,
      note: note.trim() || undefined,
      ...(guests
        ? {
            people: invited.length
              ? invited.map(
                  (address) =>
                    draft.people?.find((p) => p.address === address) ?? {
                      address,
                    },
                )
              : undefined,
          }
        : {}),
      repeat,
      alerts: [...alerts].sort((a, b) => a - b),
      calendar: calendarId || draft.calendar,
    });
  };

  const shownError = error || localError;

  return (
    <dialog
      ref={dialogRef}
      className="eventDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) onClose();
      }}
    >
      <form className="efForm" onSubmit={handleSubmit} noValidate>
        <div className="efHead">
          <h2 id={titleId}>
            {isEditing
              ? tr("Edit entry", "Editar")
              : tr("New calendar entry", "Nuevo en el calendario")}
          </h2>
          <button
            type="button"
            className="calIconBtn"
            aria-label={tr("Close", "Cerrar")}
            onClick={onClose}
            disabled={busy}
          >
            <X />
          </button>
        </div>

        <div className="efBody">
          <div
            className="efKinds"
            role="group"
            aria-label={tr("Entry type", "Tipo")}
          >
            <button
              type="button"
              aria-pressed={kind === "event"}
              onClick={() => setKind("event")}
            >
              <CalendarIcon />
              {tr("Event", "Evento")}
            </button>
            <button
              type="button"
              aria-pressed={kind === "reminder"}
              onClick={() => setKind("reminder")}
            >
              <Bell />
              {tr("Reminder", "Recordatorio")}
            </button>
            <button
              type="button"
              aria-pressed={kind === "due"}
              onClick={() => setKind("due")}
            >
              <Flag />
              {tr("Due date", "Vencimiento")}
            </button>
          </div>

          <div className="efField">
            <label htmlFor={`${titleId}-title`}>{tr("Title", "Título")}</label>
            <input
              id={`${titleId}-title`}
              className="efTitleInput"
              type="text"
              autoFocus
              required
              maxLength={160}
              placeholder={
                kind === "due"
                  ? tr(
                      "e.g. Pay hosting invoice",
                      "Ej. Pagar factura del dominio",
                    )
                  : kind === "reminder"
                    ? tr("e.g. Call supplier", "Ej. Llamar al proveedor")
                    : tr("e.g. Team review", "Ej. Revisión semanal")
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <label className="efToggleRow">
            <span>{tr("All day", "Todo el día")}</span>
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
            />
          </label>

          {allDay ? (
            <div className="efRow2">
              <div className="efField">
                <label htmlFor={`${titleId}-from`}>
                  <Clock />
                  {tr("Starts", "Empieza")}
                </label>
                <input
                  id={`${titleId}-from`}
                  type="date"
                  value={fromDate}
                  onChange={(e) => handleFromDateChange(e.target.value)}
                />
              </div>
              <div className="efField">
                <label htmlFor={`${titleId}-to`}>{tr("Ends", "Termina")}</label>
                <input
                  id={`${titleId}-to`}
                  type="date"
                  min={fromDate}
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="efRow2">
              <div className="efField">
                <label htmlFor={`${titleId}-sdate`}>
                  <Clock />
                  {tr("Starts", "Empieza")}
                </label>
                <div className="efDateTimeRow">
                  <input
                    id={`${titleId}-sdate`}
                    type="date"
                    value={fromDate}
                    onChange={(e) => handleFromDateChange(e.target.value)}
                  />
                  <input
                    aria-label={tr("Start time", "Hora de inicio")}
                    type="time"
                    value={startHm}
                    onChange={(e) => handleStartHmChange(e.target.value)}
                  />
                </div>
              </div>
              <div className="efField">
                <label htmlFor={`${titleId}-edate`}>
                  {tr("Ends", "Termina")}
                </label>
                <div className="efDateTimeRow">
                  <input
                    id={`${titleId}-edate`}
                    type="date"
                    min={fromDate}
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                  <input
                    aria-label={tr("End time", "Hora de fin")}
                    type="time"
                    value={endHm}
                    onChange={(e) => setEndHm(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="efRow2">
            <div className="efField">
              <label htmlFor={`${titleId}-repeat`}>
                <RepeatIcon />
                {tr("Repeat", "Repetir")}
              </label>
              <select
                id={`${titleId}-repeat`}
                value={repeatEvery}
                disabled={fixed}
                onChange={(e) => {
                  const v = e.target.value as "" | Repeat["every"];
                  setRepeatEvery(v);
                  if (v === "week" && repeatDays.length === 0 && fromDate) {
                    const [y, m, d] = fromDate.split("-").map(Number);
                    setRepeatDays([new Date(y, m - 1, d).getDay()]);
                  }
                }}
              >
                <option value="">
                  {tr("Does not repeat", "No se repite")}
                </option>
                <option value="day">{tr("Daily", "Cada día")}</option>
                <option value="week">{tr("Weekly", "Cada semana")}</option>
                <option value="month">{tr("Monthly", "Cada mes")}</option>
                <option value="year">{tr("Yearly", "Cada año")}</option>
              </select>
            </div>

            <div className="efField">
              <label htmlFor={`${titleId}-cal`}>
                <CalendarIcon />
                {tr("Calendar", "Calendario")}
              </label>
              <div
                className="efCalSelectWrap"
                data-cal-color={selectedCalendar?.color ?? "blue"}
              >
                <span className="efCalSwatch" aria-hidden="true" />
                <select
                  id={`${titleId}-cal`}
                  value={calendarId}
                  onChange={(e) => setCalendarId(e.target.value)}
                >
                  {writable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {repeatEvery && !fixed && (
            <div className="efRepeatBox">
              <div className="efRow2">
                <div className="efField">
                  <label htmlFor={`${titleId}-step`}>
                    {tr("Every", "Intervalo")}
                  </label>
                  <input
                    id={`${titleId}-step`}
                    type="number"
                    min={1}
                    max={99}
                    value={repeatStep}
                    onChange={(e) => setRepeatStep(Number(e.target.value) || 1)}
                  />
                </div>
                <div className="efField">
                  <label htmlFor={`${titleId}-until`}>
                    {tr("Until (optional)", "Hasta (opcional)")}
                  </label>
                  <input
                    id={`${titleId}-until`}
                    type="date"
                    min={fromDate}
                    value={repeatUntil}
                    onChange={(e) => setRepeatUntil(e.target.value)}
                  />
                </div>
              </div>
              {repeatEvery === "week" && (
                <div
                  className="efDays"
                  role="group"
                  aria-label={tr("Days of the week", "Días de la semana")}
                >
                  {WEEKDAYS.map((dow) => (
                    <button
                      key={dow}
                      type="button"
                      aria-pressed={repeatDays.includes(dow)}
                      onClick={() => toggleWeekday(dow)}
                    >
                      {dayNames[dow]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="efField">
            <span className="efFieldLegend">
              <Bell />
              {tr("Alert", "Aviso")}
            </span>
            <div
              className="efAlertChips"
              role="group"
              aria-label={tr("Alert timing", "Cuándo avisar")}
            >
              <button
                type="button"
                aria-pressed={alerts.length === 0}
                onClick={() => setAlerts([])}
              >
                {tr("None", "Sin aviso")}
              </button>
              {ALERT_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={alerts.includes(m)}
                  onClick={() => toggleAlert(m)}
                >
                  {alertLabel(m)}
                </button>
              ))}
            </div>
          </div>

          <div className="efRow2">
            <div className="efField">
              <label htmlFor={`${titleId}-place`}>
                <MapPin />
                {tr("Location", "Lugar")}
              </label>
              <input
                id={`${titleId}-place`}
                type="text"
                placeholder={tr("Office, address…", "Oficina, dirección…")}
                value={place}
                onChange={(e) => setPlace(e.target.value)}
              />
            </div>
            <div className="efField">
              <label htmlFor={`${titleId}-link`}>
                <Video />
                {tr("Video call", "Videollamada")}
              </label>
              <input
                id={`${titleId}-link`}
                type="url"
                placeholder="https://…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            </div>
          </div>

          {guests && kind === "event" && (
            <div className="efField">
              <label htmlFor={`${titleId}-people`}>
                <Users />
                {tr("Guests", "Invitados")}
              </label>
              <input
                id={`${titleId}-people`}
                type="text"
                inputMode="email"
                autoComplete="off"
                placeholder={tr(
                  "Addresses separated by commas",
                  "Direcciones separadas por comas",
                )}
                value={people}
                onChange={(e) => setPeople(e.target.value)}
              />
            </div>
          )}

          <div className="efField">
            <label htmlFor={`${titleId}-note`}>
              <FileText />
              {tr("Note", "Nota")}
            </label>
            <textarea
              id={`${titleId}-note`}
              rows={3}
              placeholder={tr(
                "Agenda, links or details…",
                "Puntos a tratar o detalles…",
              )}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {shownError && (
            <div className="efError" role="alert">
              <AlertCircle />
              <span>{shownError}</span>
            </div>
          )}
        </div>

        <div className="efFoot">
          <button
            type="button"
            className="ecOutlineBtn"
            onClick={onClose}
            disabled={busy}
          >
            {tr("Cancel", "Cancelar")}
          </button>
          <button type="submit" className="calCreateBtn" disabled={busy}>
            {busy ? tr("Saving…", "Guardando…") : tr("Save", "Guardar")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
