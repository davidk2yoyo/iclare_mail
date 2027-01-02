// SPDX-License-Identifier: Apache-2.0
// Calendar views (day, week, month, list), side day panel and event detail card.
// Pure UI components: all data and mutations flow through props.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  ExternalLink,
  FileText,
  Flag,
  Lock,
  Mail,
  MapPin,
  PanelLeft,
  Pencil,
  Plus,
  Repeat as RepeatIcon,
  Settings,
  Trash2,
  Users,
  Video,
  X,
  Sparkles,
} from "lucide-react";
import type {
  Answer,
  Calendar,
  Color,
  Entry,
  Repeat,
  Source,
  Time,
  View,
} from "./calendar";
import type { Tr } from "./AiSession";
import "./calendar.css";

const defaultTr: Tr = (_en, es) => es;
const HOUR_PX = 56;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const pad2 = (n: number) => String(n).padStart(2, "0");
const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y || 2027, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function formatYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function addDays(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + delta);
  return formatYmd(d);
}

function addMonths(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  const origDay = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(origDay, last));
  return formatYmd(d);
}

function startOfWeek(ymd: string): string {
  const d = parseYmd(ymd);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return formatYmd(d);
}

function dayBounds(ymd: string): [number, number] {
  const start = parseYmd(ymd).getTime();
  const next = parseYmd(addDays(ymd, 1)).getTime();
  return [start, next];
}

function monthMatrix(anchorYmd: string): string[] {
  const first = parseYmd(anchorYmd);
  first.setDate(1);
  const start = startOfWeek(formatYmd(first));
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const endDow = (last.getDay() + 6) % 7;
  const totalDays =
    Math.round((last.getTime() - parseYmd(start).getTime()) / 86400000) +
    1 +
    (6 - endDow);
  const count = Math.max(35, Math.min(42, totalDays));
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

function entryTouchesDay(entry: Entry, ymd: string): boolean {
  if (entry.time.allDay) {
    return entry.time.from <= ymd && ymd <= entry.time.to;
  }
  const [start, end] = dayBounds(ymd);
  return (
    entry.time.start < end &&
    // A reminder has a moment, not a length.
    (entry.time.end > start || entry.time.start >= start)
  );
}

function formatHm(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    // As in the rest of the app: 5:30 PM in English, 17:30 in Spanish.
    hour: locale.startsWith("en") ? "numeric" : "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

function formatTimeRange(entry: Entry, locale: string, tr: Tr): string {
  if (entry.time.allDay) return tr("All day", "Todo el día");
  if (entry.time.end === entry.time.start)
    return formatHm(entry.time.start, locale);
  return `${formatHm(entry.time.start, locale)}–${formatHm(entry.time.end, locale)}`;
}

function formatFullTime(entry: Entry, locale: string, tr: Tr): string {
  if (entry.time.allDay) {
    const f = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    const fromText = f.format(parseYmd(entry.time.from));
    if (entry.time.from === entry.time.to) {
      return `${tr("All day", "Todo el día")} · ${fromText}`;
    }
    return `${tr("All day", "Todo el día")} · ${fromText} – ${f.format(parseYmd(entry.time.to))}`;
  }
  const s = new Date(entry.time.start);
  const e = new Date(entry.time.end);
  const sameDay = formatYmd(s) === formatYmd(e);
  const dateFmt = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
  if (sameDay) {
    return `${dateFmt.format(s)} · ${formatTimeRange(entry, locale, tr)}`;
  }
  return `${dateFmt.format(s)} ${formatHm(entry.time.start, locale)} – ${dateFmt.format(e)} ${formatHm(entry.time.end, locale)}`;
}

function repeatLabel(repeat: Repeat, locale: string, tr: Tr): string {
  const unit =
    repeat.every === "day"
      ? repeat.step === 1
        ? tr("Every day", "Cada día")
        : tr(`Every ${repeat.step} days`, `Cada ${repeat.step} días`)
      : repeat.every === "week"
        ? repeat.step === 1
          ? tr("Every week", "Cada semana")
          : tr(`Every ${repeat.step} weeks`, `Cada ${repeat.step} semanas`)
        : repeat.every === "month"
          ? repeat.step === 1
            ? tr("Every month", "Cada mes")
            : tr(`Every ${repeat.step} months`, `Cada ${repeat.step} meses`)
          : repeat.step === 1
            ? tr("Every year", "Cada año")
            : tr(`Every ${repeat.step} years`, `Cada ${repeat.step} años`);
  if (!repeat.until) return unit;
  const untilText = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parseYmd(repeat.until));
  return `${unit} · ${tr("until", "hasta")} ${untilText}`;
}

function safeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {
    return undefined;
  }
  return undefined;
}

type PositionedEvent = {
  entry: Entry;
  top: number;
  height: number;
  col: number;
  cols: number;
};

/** Place overlapping timed events side by side with no hidden cards. */
function layoutDayEvents(entries: Entry[], ymd: string): PositionedEvent[] {
  const [dayStart, dayEnd] = dayBounds(ymd);
  const items = entries
    .filter((e): e is Entry & { time: Extract<Time, { allDay: false }> } => {
      if (e.time.allDay) return false;
      return e.time.start < dayEnd && e.time.end > dayStart;
    })
    .map((entry) => {
      const s = Math.max(entry.time.start, dayStart);
      const e = Math.min(entry.time.end, dayEnd);
      const startMin = (s - dayStart) / 60000;
      const endMin = Math.max(startMin + 28, (e - dayStart) / 60000);
      return {
        entry,
        startMin,
        endMin,
        top: (startMin / 60) * HOUR_PX,
        height: Math.max(26, ((endMin - startMin) / 60) * HOUR_PX - 2),
      };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const placed: PositionedEvent[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (!cluster.length) return;
    const colEnds: number[] = [];
    const assigned = cluster.map((item) => {
      let col = colEnds.findIndex((end) => end <= item.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      return { item, col };
    });
    const cols = Math.max(1, colEnds.length);
    for (const { item, col } of assigned) {
      placed.push({
        entry: item.entry,
        top: item.top,
        height: item.height,
        col,
        cols,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length && item.startMin >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flushCluster();
  return placed;
}

function useNarrow(breakpoint = 720): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= breakpoint : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [breakpoint]);
  return narrow;
}

function kindIcon(entry: Entry) {
  if (entry.kind === "reminder") {
    return entry.done ? <CheckCircle2 aria-hidden /> : <Bell aria-hidden />;
  }
  if (entry.kind === "due") {
    return entry.done ? <CheckCircle2 aria-hidden /> : <Flag aria-hidden />;
  }
  return null;
}

function entryClassNames(entry: Entry): string {
  const parts: string[] = [];
  if (entry.state === "waiting") parts.push("waiting");
  if (entry.state === "cancelled") parts.push("cancelled");
  if (entry.done) parts.push("done");
  return parts.join(" ");
}

function defaultZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function slotTime(ymd: string, hour: number, minute = 0): Time {
  const d = parseYmd(ymd);
  d.setHours(hour, minute, 0, 0);
  const start = d.getTime();
  return {
    allDay: false,
    start,
    end: start + 60 * 60 * 1000,
    zone: defaultZone(),
  };
}

function sourceLabel(from: Calendar["from"], tr: Tr): string {
  switch (from) {
    case "google":
      return "Google";
    case "microsoft":
      return "Microsoft";
    case "link":
      return tr("Subscribed link", "Enlace");
    default:
      return tr("On this device", "En este equipo");
  }
}

/* ==================== CalendarBoard ==================== */

export type CalendarBoardProps = {
  view: View;
  day: string;
  now: number;
  entries: Entry[];
  calendars: Calendar[];
  busy?: boolean;
  onView: (view: View) => void;
  onDay: (day: string) => void;
  onOpen: (entry: Entry, anchor?: HTMLElement | null) => void;
  onCreate: (time: Time) => void;
  onMove?: (entry: Entry, time: Time) => void;
  onShow: (calendarId: string, shown: boolean) => void;
  onSettings?: () => void;
  tr?: Tr;
};

export function CalendarBoard({
  view,
  day,
  now,
  entries,
  calendars,
  busy = false,
  onView,
  onDay,
  onOpen,
  onCreate,
  onMove,
  onShow,
  onSettings,
  tr = defaultTr,
}: CalendarBoardProps) {
  const locale = tr("en-US", "es-ES");
  const narrow = useNarrow(720);
  const todayYmd = useMemo(() => formatYmd(new Date(now)), [now]);
  const [miniAnchor, setMiniAnchor] = useState(day);
  const [railOpen, setRailOpen] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragCol, setDragCol] = useState<string | null>(null);
  const timeScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMiniAnchor(day);
  }, [day]);

  const effectiveView: View = narrow && view === "week" ? "list" : view;

  useEffect(() => {
    const el = timeScrollRef.current;
    if (!el || (effectiveView !== "day" && effectiveView !== "week")) return;
    const nowDate = new Date(now);
    const targetHour = Math.max(6.2, Math.min(18, nowDate.getHours() - 2.4));
    el.scrollTop = Math.round(targetHour * HOUR_PX);
  }, [effectiveView, day, now]);

  const calMap = useMemo(() => {
    const m = new Map<string, Calendar>();
    for (const c of calendars) m.set(c.id, c);
    return m;
  }, [calendars]);

  const colorOf = (entry: Entry): Color =>
    calMap.get(entry.calendar)?.color ?? "blue";

  const visibleEntries = useMemo(
    () =>
      entries.filter((e) => {
        const c = calMap.get(e.calendar);
        return c ? c.shown : true;
      }),
    [entries, calMap],
  );

  const weekDays = useMemo(() => {
    const s = startOfWeek(day);
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [day]);

  const monthDays = useMemo(() => monthMatrix(day), [day]);
  const miniDays = useMemo(() => monthMatrix(miniAnchor), [miniAnchor]);

  const miniEventDays = useMemo(() => {
    const set = new Set<string>();
    for (const d of miniDays) {
      if (visibleEntries.some((e) => entryTouchesDay(e, d))) set.add(d);
    }
    return set;
  }, [miniDays, visibleEntries]);

  const dowShort = useMemo(() => {
    const monday = parseYmd("2027-02-01"); // known Monday
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return fmt.format(d).replace(/\.$/, "");
    });
  }, [locale]);

  const periodTitle = useMemo(() => {
    if (view === "day") {
      return capFirst(
        new Intl.DateTimeFormat(locale, {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(parseYmd(day)),
      );
    }
    if (view === "week") {
      const first = parseYmd(weekDays[0]);
      const last = parseYmd(weekDays[6]);
      if (first.getMonth() === last.getMonth()) {
        const m = new Intl.DateTimeFormat(locale, {
          month: "long",
          year: "numeric",
        }).format(first);
        return `${first.getDate()}–${last.getDate()} ${m}`;
      }
      const f = new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
      });
      return `${f.format(first)} – ${f.format(last)} ${last.getFullYear()}`;
    }
    return capFirst(
      new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
      }).format(parseYmd(day)),
    );
  }, [view, day, weekDays, locale]);

  const stepPeriod = (dir: -1 | 1) => {
    if (view === "day") onDay(addDays(day, dir));
    else if (view === "week") onDay(addDays(day, dir * 7));
    else if (view === "month") onDay(addMonths(day, dir));
    else onDay(addDays(day, dir * 7));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "t") {
      e.preventDefault();
      onDay(todayYmd);
    } else if (k === "d") {
      e.preventDefault();
      onView("day");
    } else if (k === "w") {
      e.preventDefault();
      onView("week");
    } else if (k === "m") {
      e.preventDefault();
      onView("month");
    } else if (k === "l") {
      e.preventDefault();
      onView("list");
    } else if (k === "n") {
      e.preventDefault();
      onCreate(slotTime(day, Math.max(9, new Date(now).getHours() + 1)));
    } else if (e.key === "Escape" && railOpen) {
      setRailOpen(false);
    }
  };

  const startDrag = (e: DragEvent<HTMLElement>, entry: Entry) => {
    if (!onMove || entry.readOnly || entry.state === "cancelled") {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("text/plain", entry.key);
    e.dataTransfer.effectAllowed = "move";
    setDragKey(entry.key);
  };

  const dropOnTimeCol = (e: DragEvent<HTMLDivElement>, targetYmd: string) => {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/plain") || dragKey;
    setDragKey(null);
    setDragCol(null);
    if (!onMove || !key) return;
    const entry = visibleEntries.find((x) => x.key === key);
    if (!entry || entry.readOnly || entry.state === "cancelled") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height - 1, e.clientY - rect.top));
    const totalMinutes = Math.round(((y / HOUR_PX) * 60) / 30) * 30;
    const clampedMin = Math.max(0, Math.min(23 * 60 + 30, totalMinutes));
    const duration = entry.time.allDay
      ? 60 * 60 * 1000
      : Math.max(30 * 60 * 1000, entry.time.end - entry.time.start);
    const base = parseYmd(targetYmd);
    base.setHours(Math.floor(clampedMin / 60), clampedMin % 60, 0, 0);
    const start = base.getTime();
    onMove(entry, {
      allDay: false,
      start,
      end: start + duration,
      zone: entry.time.allDay ? defaultZone() : entry.time.zone,
    });
  };

  const dropOnDay = (e: DragEvent<HTMLElement>, targetYmd: string) => {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/plain") || dragKey;
    setDragKey(null);
    setDragCol(null);
    if (!onMove || !key) return;
    const entry = visibleEntries.find((x) => x.key === key);
    if (!entry || entry.readOnly || entry.state === "cancelled") return;
    if (entry.time.allDay) {
      const span = Math.max(
        0,
        Math.round(
          (parseYmd(entry.time.to).getTime() -
            parseYmd(entry.time.from).getTime()) /
            86400000,
        ),
      );
      onMove(entry, {
        allDay: true,
        from: targetYmd,
        to: addDays(targetYmd, span),
      });
    } else {
      const oldStart = new Date(entry.time.start);
      const next = parseYmd(targetYmd);
      next.setHours(oldStart.getHours(), oldStart.getMinutes(), 0, 0);
      const start = next.getTime();
      onMove(entry, {
        allDay: false,
        start,
        end: start + (entry.time.end - entry.time.start),
        zone: entry.time.zone,
      });
    }
  };

  const nowDate = new Date(now);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const nowTop = (nowMinutes / 60) * HOUR_PX;

  const gridDays = effectiveView === "day" ? [day] : weekDays;

  const agendaGroups = useMemo(() => {
    const rangeDays =
      narrow && view === "week"
        ? weekDays
        : Array.from({ length: 14 }, (_, i) => addDays(day, i));
    const groups: { ymd: string; items: Entry[] }[] = [];
    for (const d of rangeDays) {
      const items = visibleEntries
        .filter((e) => entryTouchesDay(e, d))
        .sort((a, b) => {
          if (a.time.allDay !== b.time.allDay) return a.time.allDay ? -1 : 1;
          if (!a.time.allDay && !b.time.allDay) {
            return a.time.start - b.time.start;
          }
          return a.title.localeCompare(b.title);
        });
      if (items.length) groups.push({ ymd: d, items });
    }
    return groups;
  }, [narrow, view, weekDays, day, visibleEntries]);

  const selectedDayEntries = useMemo(
    () =>
      visibleEntries
        .filter((e) => entryTouchesDay(e, day))
        .sort((a, b) => {
          if (a.time.allDay !== b.time.allDay) return a.time.allDay ? -1 : 1;
          if (!a.time.allDay && !b.time.allDay) {
            return a.time.start - b.time.start;
          }
          return a.title.localeCompare(b.title);
        }),
    [visibleEntries, day],
  );

  const miniMonthLabel = useMemo(
    () =>
      capFirst(
        new Intl.DateTimeFormat(locale, {
          month: "long",
          year: "numeric",
        }).format(parseYmd(miniAnchor)),
      ),
    [locale, miniAnchor],
  );

  const currentMonthIdx = parseYmd(day).getMonth();
  const miniMonthIdx = parseYmd(miniAnchor).getMonth();

  return (
    <section
      className={"calRoot" + (railOpen ? " railOpen" : "")}
      aria-label={tr("Calendar", "Calendario")}
      aria-busy={busy || undefined}
      onKeyDown={handleKeyDown}
    >
      <div className="calBar">
        <div className="calBarLeft">
          <button
            type="button"
            className="calIconBtn calRailToggle"
            aria-label={tr("Show calendars", "Mostrar calendarios")}
            aria-expanded={railOpen}
            onClick={() => setRailOpen((v) => !v)}
          >
            <PanelLeft />
          </button>
          <button
            type="button"
            className="calTodayBtn"
            onClick={() => onDay(todayYmd)}
          >
            {tr("Today", "Hoy")}
          </button>
          <div className="calNavGroup">
            <button
              type="button"
              className="calIconBtn"
              aria-label={tr("Previous period", "Periodo anterior")}
              onClick={() => stepPeriod(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className="calIconBtn"
              aria-label={tr("Next period", "Periodo siguiente")}
              onClick={() => stepPeriod(1)}
            >
              <ChevronRight />
            </button>
          </div>
          <h1 className="calPeriod">{periodTitle}</h1>
        </div>

        <div className="calBarRight">
          <div
            className="calViews"
            role="group"
            aria-label={tr("Calendar view", "Vista del calendario")}
          >
            {(
              [
                ["day", tr("Day", "Día")],
                ["week", tr("Week", "Semana")],
                ["month", tr("Month", "Mes")],
                ["list", tr("List", "Lista")],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => onView(v)}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="calCreateBtn"
            aria-label={tr("New event", "Nuevo evento")}
            onClick={() =>
              onCreate(slotTime(day, Math.max(9, nowDate.getHours() + 1)))
            }
          >
            <Plus />
            <span>{tr("New", "Nuevo")}</span>
          </button>

          {onSettings && (
            <button
              type="button"
              className="calIconBtn"
              aria-label={tr("Calendar settings", "Ajustes del calendario")}
              onClick={onSettings}
            >
              <Settings />
            </button>
          )}
        </div>
      </div>

      {busy && (
        <div
          className="calBusyBar"
          role="progressbar"
          aria-label={tr("Updating calendar", "Actualizando calendario")}
        />
      )}

      <div className="calBody">
        <button
          type="button"
          className="calRailShade"
          aria-label={tr("Close sidebar", "Cerrar panel")}
          onClick={() => setRailOpen(false)}
          tabIndex={railOpen ? 0 : -1}
        />

        <aside
          className="calRail"
          aria-label={tr(
            "Mini calendar and calendars",
            "Mini calendario y calendarios",
          )}
        >
          <div className="calRailHeadMobile">
            <strong>{tr("Calendars", "Calendarios")}</strong>
            <button
              type="button"
              className="calIconBtn"
              aria-label={tr("Close", "Cerrar")}
              onClick={() => setRailOpen(false)}
            >
              <X />
            </button>
          </div>

          <div className="miniMonth">
            <div className="miniHead">
              <strong>{miniMonthLabel}</strong>
              <div className="miniNav">
                <button
                  type="button"
                  aria-label={tr("Previous month", "Mes anterior")}
                  onClick={() => setMiniAnchor((a) => addMonths(a, -1))}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  aria-label={tr("Next month", "Mes siguiente")}
                  onClick={() => setMiniAnchor((a) => addMonths(a, 1))}
                >
                  <ChevronRight />
                </button>
              </div>
            </div>
            <div className="miniGrid" role="grid" aria-label={miniMonthLabel}>
              {dowShort.map((d) => (
                <span key={d} className="miniDow" aria-hidden="true">
                  {d.slice(0, 2)}
                </span>
              ))}
              {miniDays.map((ymd) => {
                const dateObj = parseYmd(ymd);
                const isOut = dateObj.getMonth() !== miniMonthIdx;
                const isToday = ymd === todayYmd;
                const isSelected = ymd === day;
                const hasAny = miniEventDays.has(ymd);
                return (
                  <button
                    key={ymd}
                    type="button"
                    className={
                      "miniDay" +
                      (isOut ? " out" : "") +
                      (isSelected ? " selected" : "")
                    }
                    aria-current={isToday ? "date" : undefined}
                    aria-pressed={isSelected}
                    aria-label={new Intl.DateTimeFormat(locale, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    }).format(dateObj)}
                    onClick={() => {
                      onDay(ymd);
                      setRailOpen(false);
                    }}
                  >
                    <span>{dateObj.getDate()}</span>
                    {hasAny && <span className="miniDot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="calListSection">
            <div className="calListHead">
              <span>{tr("Calendars", "Calendarios")}</span>
            </div>
            <ul className="calList">
              {calendars.map((cal) => (
                <li key={cal.id}>
                  <label
                    className="calListItem"
                    data-cal-color={cal.color}
                    title={cal.error || cal.name}
                  >
                    <span className="calSwatchCheck">
                      <input
                        type="checkbox"
                        checked={cal.shown}
                        onChange={(e) => onShow(cal.id, e.target.checked)}
                        aria-label={tr(
                          `Show ${cal.name}`,
                          `Mostrar ${cal.name}`,
                        )}
                      />
                    </span>
                    <span className="calListMeta">
                      <span className="calListName">{cal.name}</span>
                      <span className="calListSub">
                        {cal.error
                          ? cal.error
                          : cal.account || sourceLabel(cal.from, tr)}
                      </span>
                    </span>
                    <span className="calListBadges">
                      {cal.error && (
                        <AlertTriangle
                          className="calErrIcon"
                          aria-label={cal.error}
                        />
                      )}
                      {cal.readOnly && (
                        <Lock aria-label={tr("Read-only", "Solo lectura")} />
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="calMain">
          {(effectiveView === "day" || effectiveView === "week") && (
            <div
              className="timeShell"
              style={{ "--cols": gridDays.length } as React.CSSProperties}
            >
              <div className="timeHead">
                <div className="timeGutterHead" aria-hidden="true">
                  {new Intl.DateTimeFormat(locale, {
                    timeZoneName: "short",
                  })
                    .formatToParts(new Date(now))
                    .find((p) => p.type === "timeZoneName")?.value ?? ""}
                </div>
                {gridDays.map((ymd) => {
                  const d = parseYmd(ymd);
                  const isToday = ymd === todayYmd;
                  const isSelected = ymd === day;
                  return (
                    <button
                      key={ymd}
                      type="button"
                      className={
                        "dayColHead" +
                        (isToday ? " today" : "") +
                        (isSelected ? " selected" : "")
                      }
                      aria-current={isToday ? "date" : undefined}
                      onClick={() => {
                        onDay(ymd);
                        if (view === "week") onView("day");
                      }}
                    >
                      <span className="dayColDow">
                        {new Intl.DateTimeFormat(locale, {
                          weekday: "short",
                        })
                          .format(d)
                          .replace(/\.$/, "")}
                      </span>
                      <span className="dayColNum">{d.getDate()}</span>
                    </button>
                  );
                })}
              </div>

              <div className="allDayRow">
                <div className="allDayLabel">
                  {tr("All day", "Todo el día")}
                </div>
                {gridDays.map((ymd) => {
                  const allDayItems = visibleEntries.filter(
                    (e) => e.time.allDay && entryTouchesDay(e, ymd),
                  );
                  return (
                    <div
                      key={ymd}
                      className={
                        "allDayCell" + (ymd === todayYmd ? " today" : "")
                      }
                      onDragOver={(e) => {
                        if (onMove) e.preventDefault();
                      }}
                      onDrop={(e) => dropOnDay(e, ymd)}
                    >
                      {allDayItems.map((entry) => (
                        <button
                          key={entry.key}
                          type="button"
                          draggable={
                            Boolean(onMove) &&
                            !entry.readOnly &&
                            entry.state !== "cancelled"
                          }
                          onDragStart={(e) => startDrag(e, entry)}
                          data-cal-color={colorOf(entry)}
                          className={`evPill ${entryClassNames(entry)}`}
                          onClick={(e) => onOpen(entry, e.currentTarget)}
                        >
                          <span className="evIcons">{kindIcon(entry)}</span>
                          <span className="evTitle">{entry.title}</span>
                          {entry.source && (
                            <span className="evIcons">
                              <Mail aria-hidden />
                            </span>
                          )}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="allDayAdd"
                        aria-label={tr(
                          `Add all-day entry on ${ymd}`,
                          `Añadir evento de todo el día el ${ymd}`,
                        )}
                        onClick={() =>
                          onCreate({ allDay: true, from: ymd, to: ymd })
                        }
                      >
                        +
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="timeScroll" ref={timeScrollRef}>
                <div className="timeGrid">
                  <div className="timeGutter" aria-hidden="true">
                    {HOURS.slice(1).map((h) => (
                      <span
                        key={h}
                        className="timeHourLabel"
                        style={{ top: h * HOUR_PX }}
                      >
                        {`${pad2(h)}:00`}
                      </span>
                    ))}
                    {gridDays.includes(todayYmd) && (
                      <span className="timeNowBadge" style={{ top: nowTop }}>
                        {formatHm(now, locale)}
                      </span>
                    )}
                  </div>

                  {gridDays.map((ymd) => {
                    const placed = layoutDayEvents(visibleEntries, ymd);
                    const isToday = ymd === todayYmd;
                    return (
                      <div
                        key={ymd}
                        className={
                          "dayCol" +
                          (isToday ? " today" : "") +
                          (dragCol === ymd ? " dragOver" : "")
                        }
                        onDragOver={(e) => {
                          if (!onMove) return;
                          e.preventDefault();
                          if (dragCol !== ymd) setDragCol(ymd);
                        }}
                        onDragLeave={() => {
                          if (dragCol === ymd) setDragCol(null);
                        }}
                        onDrop={(e) => dropOnTimeCol(e, ymd)}
                      >
                        {HOURS.map((h) => (
                          <button
                            key={h}
                            type="button"
                            className="hourSlot"
                            style={{ top: h * HOUR_PX }}
                            aria-label={tr(
                              `Create event on ${ymd} at ${pad2(h)}:00`,
                              `Crear evento el ${ymd} a las ${pad2(h)}:00`,
                            )}
                            onClick={() => onCreate(slotTime(ymd, h))}
                          />
                        ))}

                        {isToday && (
                          <div
                            className="nowLine"
                            style={{ top: nowTop }}
                            aria-label={tr(
                              `Current time ${formatHm(now, locale)}`,
                              `Hora actual ${formatHm(now, locale)}`,
                            )}
                          />
                        )}

                        {placed.map(({ entry, top, height, col, cols }) => {
                          const compact = height < 42;
                          const tightCol = cols > 1 && effectiveView === "week";
                          return (
                            <button
                              key={entry.key}
                              type="button"
                              draggable={
                                Boolean(onMove) &&
                                !entry.readOnly &&
                                entry.state !== "cancelled"
                              }
                              onDragStart={(e) => startDrag(e, entry)}
                              data-cal-color={colorOf(entry)}
                              className={
                                `evBlock ${entryClassNames(entry)}` +
                                (compact ? " compact" : "")
                              }
                              style={{
                                top,
                                height,
                                left: `calc(${(col / cols) * 100}% + 2px)`,
                                width: `calc(${100 / cols}% - 4px)`,
                              }}
                              onClick={(e) => onOpen(entry, e.currentTarget)}
                            >
                              <span className="evTop">
                                {kindIcon(entry) && (
                                  <span className="evIcons">
                                    {kindIcon(entry)}
                                  </span>
                                )}
                                <span className="evTitle">{entry.title}</span>
                                {!tightCol && (
                                  <span className="evIcons">
                                    {entry.link && <Video aria-hidden />}
                                    {entry.source && <Mail aria-hidden />}
                                    {entry.clash && (
                                      <AlertTriangle
                                        className="evClashMark"
                                        aria-hidden
                                      />
                                    )}
                                  </span>
                                )}
                              </span>
                              {!compact && (
                                <span className="evSub">
                                  {formatTimeRange(entry, locale, tr)}
                                  {!tightCol && entry.place
                                    ? ` · ${entry.place}`
                                    : ""}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {effectiveView === "month" && (
            <div className="monthShell">
              <div className="monthHead" aria-hidden="true">
                {dowShort.map((d) => (
                  <div key={d} className="monthDow">
                    {d}
                  </div>
                ))}
              </div>
              <div className="monthGrid" role="grid" aria-label={periodTitle}>
                {monthDays.map((ymd) => {
                  const dateObj = parseYmd(ymd);
                  const isOut = dateObj.getMonth() !== currentMonthIdx;
                  const isToday = ymd === todayYmd;
                  const isSelected = ymd === day;
                  const items = visibleEntries
                    .filter((e) => entryTouchesDay(e, ymd))
                    .sort((a, b) => {
                      if (a.time.allDay !== b.time.allDay)
                        return a.time.allDay ? -1 : 1;
                      if (!a.time.allDay && !b.time.allDay)
                        return a.time.start - b.time.start;
                      return a.title.localeCompare(b.title);
                    });
                  const shown = items.slice(0, 3);
                  const extra = items.length - shown.length;

                  return (
                    <div
                      key={ymd}
                      role="gridcell"
                      className={
                        "monthCell" +
                        (isOut ? " out" : "") +
                        (isToday ? " today" : "") +
                        (isSelected ? " selected" : "")
                      }
                      onDragOver={(e) => {
                        if (onMove) e.preventDefault();
                      }}
                      onDrop={(e) => dropOnDay(e, ymd)}
                    >
                      <div className="monthCellTop">
                        <button
                          type="button"
                          className="monthDayNum"
                          aria-current={isToday ? "date" : undefined}
                          aria-pressed={isSelected}
                          onClick={() => onDay(ymd)}
                        >
                          {dateObj.getDate()}
                        </button>
                        <button
                          type="button"
                          className="monthAddBtn"
                          aria-label={tr(
                            `Add event on ${ymd}`,
                            `Añadir evento el ${ymd}`,
                          )}
                          onClick={() => onCreate(slotTime(ymd, 9))}
                        >
                          <Plus />
                        </button>
                      </div>

                      <div className="monthPills">
                        {shown.map((entry) => (
                          <button
                            key={entry.key}
                            type="button"
                            draggable={
                              Boolean(onMove) &&
                              !entry.readOnly &&
                              entry.state !== "cancelled"
                            }
                            onDragStart={(e) => startDrag(e, entry)}
                            data-cal-color={colorOf(entry)}
                            className={`evPill ${entryClassNames(entry)}`}
                            onClick={(e) => onOpen(entry, e.currentTarget)}
                          >
                            {!entry.time.allDay && (
                              <span className="evSub">
                                {formatHm(entry.time.start, locale)}
                              </span>
                            )}
                            <span className="evTitle">{entry.title}</span>
                          </button>
                        ))}
                        {extra > 0 && (
                          <button
                            type="button"
                            className="monthMore"
                            onClick={() => {
                              onDay(ymd);
                              onView("day");
                            }}
                          >
                            {tr(`+${extra} more`, `+${extra} más`)}
                          </button>
                        )}
                      </div>

                      <div className="monthDotsMobile" aria-hidden="true">
                        {items.slice(0, 4).map((entry) => (
                          <span
                            key={entry.key}
                            className="monthDotMobile"
                            data-cal-color={colorOf(entry)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="monthMobileAgenda">
                <div className="agendaDayHead">
                  <span
                    className={
                      "agendaDayTitle" + (day === todayYmd ? " today" : "")
                    }
                  >
                    {capFirst(
                      new Intl.DateTimeFormat(locale, {
                        weekday: "long",
                        day: "numeric",
                        month: "short",
                      }).format(parseYmd(day)),
                    )}
                  </span>
                  <button
                    type="button"
                    className="calTodayBtn"
                    onClick={() => onCreate(slotTime(day, 9))}
                  >
                    <Plus size={14} />
                    {tr("Add", "Añadir")}
                  </button>
                </div>
                {selectedDayEntries.length === 0 ? (
                  <p style={{ fontSize: 13 }}>
                    {tr("No events on this day.", "Nada programado este día.")}
                  </p>
                ) : (
                  selectedDayEntries.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      data-cal-color={colorOf(entry)}
                      className={`agendaRow ${entryClassNames(entry)}`}
                      onClick={(e) => onOpen(entry, e.currentTarget)}
                    >
                      <span className="agendaTime">
                        {formatTimeRange(entry, locale, tr)}
                      </span>
                      <span className="agendaMain">
                        <span className="evTitle">{entry.title}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {effectiveView === "list" && (
            <div className="listShell">
              {narrow && view === "week" && (
                <div className="listNotice">
                  <CalendarIcon size={14} aria-hidden />
                  <span>
                    {tr(
                      "Week shown as list on narrow screen",
                      "Semana en vista de lista para pantalla estrecha",
                    )}
                  </span>
                </div>
              )}

              {agendaGroups.length === 0 ? (
                <div className="calEmpty">
                  <CalendarIcon aria-hidden />
                  <strong>
                    {tr(
                      "Nothing scheduled in this range",
                      "No hay nada programado en estas fechas",
                    )}
                  </strong>
                  <button
                    type="button"
                    className="calCreateBtn"
                    onClick={() => onCreate(slotTime(day, 9))}
                  >
                    <Plus />
                    {tr("New event", "Nuevo evento")}
                  </button>
                </div>
              ) : (
                agendaGroups.map(({ ymd, items }) => {
                  const isToday = ymd === todayYmd;
                  return (
                    <div key={ymd} className="agendaGroup">
                      <div className="agendaDayHead">
                        <span
                          className={
                            "agendaDayTitle" + (isToday ? " today" : "")
                          }
                        >
                          {capFirst(
                            new Intl.DateTimeFormat(locale, {
                              weekday: "long",
                              day: "numeric",
                              month: "long",
                            }).format(parseYmd(ymd)),
                          )}
                          {isToday && (
                            <span className="agendaTodayTag">
                              {tr("Today", "Hoy")}
                            </span>
                          )}
                        </span>
                      </div>

                      {items.map((entry) => {
                        const cal = calMap.get(entry.calendar);
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            data-cal-color={colorOf(entry)}
                            className={`agendaRow ${entryClassNames(entry)}`}
                            onClick={(e) => onOpen(entry, e.currentTarget)}
                          >
                            <span className="agendaTime">
                              {formatTimeRange(entry, locale, tr)}
                            </span>
                            <span className="agendaMain">
                              <span className="evTitle">{entry.title}</span>
                              <span className="agendaMeta">
                                {cal && <span>{cal.name}</span>}
                                {entry.place && (
                                  <span>
                                    <MapPin aria-hidden />
                                    {entry.place}
                                  </span>
                                )}
                                {entry.link && (
                                  <span>
                                    <Video aria-hidden />
                                    {tr("Video call", "Videollamada")}
                                  </span>
                                )}
                                {entry.source && (
                                  <span>
                                    <Mail aria-hidden />
                                    {tr("From mail", "Desde correo")}
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="agendaTags">
                              {entry.state === "waiting" && (
                                <span className="calTag warn">
                                  {tr("Pending", "Pendiente")}
                                </span>
                              )}
                              {entry.state === "cancelled" && (
                                <span className="calTag danger">
                                  {tr("Cancelled", "Cancelado")}
                                </span>
                              )}
                              {entry.done && (
                                <span className="calTag good">
                                  {tr("Done", "Hecho")}
                                </span>
                              )}
                              {entry.kind === "due" && !entry.done && (
                                <span className="calTag warn">
                                  {tr("Due", "Vencimiento")}
                                </span>
                              )}
                              {entry.kind === "reminder" && !entry.done && (
                                <span className="calTag">
                                  {tr("Reminder", "Recordatorio")}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ==================== DayPanel (Side Agenda) ==================== */

export type DayPanelProps = {
  day: string;
  now: number;
  entries: Entry[];
  calendars?: Calendar[];
  onDay: (day: string) => void;
  onOpen: (entry: Entry, anchor?: HTMLElement | null) => void;
  onCreate: (time: Time) => void;
  onFull: () => void;
  tr?: Tr;
};

export function DayPanel({
  day,
  now,
  entries,
  calendars = [],
  onDay,
  onOpen,
  onCreate,
  onFull,
  tr = defaultTr,
}: DayPanelProps) {
  const locale = tr("en-US", "es-ES");
  const todayYmd = formatYmd(new Date(now));
  const isToday = day === todayYmd;

  const calMap = useMemo(() => {
    const m = new Map<string, Calendar>();
    for (const c of calendars) m.set(c.id, c);
    return m;
  }, [calendars]);

  const colorOf = (entry: Entry): Color =>
    calMap.get(entry.calendar)?.color ?? "blue";

  const dayEntries = useMemo(
    () =>
      entries.filter((e) => {
        const c = calMap.get(e.calendar);
        if (c && !c.shown) return false;
        return entryTouchesDay(e, day);
      }),
    [entries, calMap, day],
  );

  const allDayItems = useMemo(
    () => dayEntries.filter((e) => e.time.allDay),
    [dayEntries],
  );

  const timedItems = useMemo(
    () =>
      dayEntries
        .filter(
          (e): e is Entry & { time: Extract<Time, { allDay: false }> } =>
            !e.time.allDay,
        )
        .sort((a, b) => a.time.start - b.time.start),
    [dayEntries],
  );

  const nowInsertIndex = useMemo(() => {
    if (!isToday) return -1;
    const idx = timedItems.findIndex((e) => e.time.end > now);
    return idx === -1 ? timedItems.length : idx;
  }, [isToday, timedItems, now]);

  return (
    <aside className="dayPanel" aria-label={tr("Day agenda", "Agenda del día")}>
      <div className="dpHead">
        <div className="dpTitleWrap">
          <span className="dpKicker">
            {isToday ? tr("Today", "Hoy") : tr("Agenda", "Agenda")}
          </span>
          <span className="dpDate">
            {capFirst(
              new Intl.DateTimeFormat(locale, {
                weekday: "short",
                day: "numeric",
                month: "short",
              }).format(parseYmd(day)),
            )}
          </span>
        </div>
        <button
          type="button"
          className="calIconBtn"
          aria-label={tr("Open full calendar", "Abrir calendario completo")}
          title={tr("Open full calendar", "Abrir calendario completo")}
          onClick={onFull}
        >
          <ExternalLink />
        </button>
      </div>

      <div className="dpControls">
        <div className="dpNav">
          <button
            type="button"
            className="calIconBtn"
            aria-label={tr("Previous day", "Día anterior")}
            onClick={() => onDay(addDays(day, -1))}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="calTodayBtn"
            style={{ height: 28, padding: "0 9px", fontSize: 12 }}
            onClick={() => onDay(todayYmd)}
          >
            {tr("Today", "Hoy")}
          </button>
          <button
            type="button"
            className="calIconBtn"
            aria-label={tr("Next day", "Día siguiente")}
            onClick={() => onDay(addDays(day, 1))}
          >
            <ChevronRight />
          </button>
        </div>
        <button
          type="button"
          className="calCreateBtn"
          style={{ height: 28, padding: "0 9px", fontSize: 12 }}
          aria-label={tr("Add to this day", "Añadir a este día")}
          onClick={() =>
            onCreate(slotTime(day, Math.max(9, new Date(now).getHours() + 1)))
          }
        >
          <Plus size={14} />
          <span>{tr("Add", "Nuevo")}</span>
        </button>
      </div>

      <div className="dpBody">
        {allDayItems.length > 0 && (
          <>
            <span className="dpSectionLabel">
              {tr("All day", "Todo el día")}
            </span>
            {allDayItems.map((entry) => (
              <button
                key={entry.key}
                type="button"
                data-cal-color={colorOf(entry)}
                className={`dpItem ${entryClassNames(entry)}`}
                onClick={(e) => onOpen(entry, e.currentTarget)}
              >
                <span className="dpItemTop">
                  <span>{tr("All day", "Todo el día")}</span>
                  <span className="evIcons">
                    {kindIcon(entry)}
                    {entry.source && <Mail aria-hidden />}
                  </span>
                </span>
                <span className="evTitle">{entry.title}</span>
              </button>
            ))}
          </>
        )}

        {timedItems.length === 0 && allDayItems.length === 0 ? (
          <div className="calEmpty" style={{ padding: "28px 14px" }}>
            <CalendarIcon aria-hidden />
            <span style={{ fontSize: 13 }}>
              {tr("Your day is open.", "Día libre, sin eventos.")}
            </span>
            <button
              type="button"
              className="calTodayBtn"
              onClick={() => onCreate(slotTime(day, 10))}
            >
              <Plus size={14} />
              {tr("New event", "Nuevo evento")}
            </button>
          </div>
        ) : (
          <>
            {timedItems.length > 0 && (
              <span className="dpSectionLabel">
                {tr("Schedule", "Horario")}
              </span>
            )}
            {timedItems.map((entry, idx) => {
              const past = isToday && entry.time.end <= now;
              const current =
                isToday && entry.time.start <= now && entry.time.end > now;
              return (
                <div
                  key={entry.key}
                  style={{ display: "flex", flexDirection: "column", gap: 8 }}
                >
                  {isToday && idx === nowInsertIndex && (
                    <div className="dpNowMarker">
                      {`${tr("Now", "Ahora")} · ${formatHm(now, locale)}`}
                    </div>
                  )}
                  <button
                    type="button"
                    data-cal-color={colorOf(entry)}
                    className={
                      `dpItem ${entryClassNames(entry)}` +
                      (past ? " past" : "") +
                      (current ? " current" : "")
                    }
                    onClick={(e) => onOpen(entry, e.currentTarget)}
                  >
                    <span className="dpItemTop">
                      <span>{formatTimeRange(entry, locale, tr)}</span>
                      <span className="evIcons">
                        {current && (
                          <span className="calTag good">
                            {tr("Now", "Ahora")}
                          </span>
                        )}
                        {entry.state === "waiting" && (
                          <span className="calTag warn">
                            {tr("Pending", "Pendiente")}
                          </span>
                        )}
                        {entry.link && <Video aria-hidden />}
                        {entry.source && <Mail aria-hidden />}
                      </span>
                    </span>
                    <span className="evTitle">{entry.title}</span>
                    {(entry.place || entry.source) && (
                      <span className="dpItemSub">
                        {entry.place ? (
                          <>
                            <MapPin aria-hidden />
                            {entry.place}
                          </>
                        ) : (
                          <>
                            <Mail aria-hidden />
                            {entry.source?.subject}
                          </>
                        )}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
            {isToday && nowInsertIndex === timedItems.length && (
              <div className="dpNowMarker">
                {`${tr("Now", "Ahora")} · ${formatHm(now, locale)}`}
              </div>
            )}
          </>
        )}
      </div>

      <div className="dpFoot">
        <span style={{ fontSize: 12, color: "var(--cal-mid)" }}>
          {dayEntries.length}{" "}
          {dayEntries.length === 1
            ? tr("item", "elemento")
            : tr("items", "elementos")}
        </span>
        <button type="button" className="ecOutlineBtn" onClick={onFull}>
          {tr("Full calendar", "Ver calendario")}
        </button>
      </div>
    </aside>
  );
}

/* ==================== EventCard (Detail Card) ==================== */

export type EventCardProps = {
  entry: Entry;
  calendar?: Calendar;
  onClose: () => void;
  onEdit?: (entry: Entry) => void;
  onRemove?: (entry: Entry) => void;
  onDone?: (done: boolean, entry: Entry) => void;
  onAnswer?: (answer: Answer, entry: Entry) => void;
  onSource?: (source: Source) => void;
  onJoin?: (link: string, entry: Entry) => void;
  /** Clara gathers what was said with these people. */
  onPrepare?: (entry: Entry) => void;
  tr?: Tr;
};

export function EventCard({
  entry,
  calendar,
  onClose,
  onEdit,
  onRemove,
  onDone,
  onAnswer,
  onSource,
  onJoin,
  onPrepare,
  tr = defaultTr,
}: EventCardProps) {
  const locale = tr("en-US", "es-ES");
  const isReadOnly = Boolean(entry.readOnly || calendar?.readOnly);
  const joinUrl = safeHttpUrl(entry.link);
  const canComplete = entry.kind === "reminder" || entry.kind === "due";
  const showRsvp =
    Boolean(onAnswer) &&
    entry.state !== "cancelled" &&
    (entry.state === "waiting" || entry.answer !== undefined);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const answerText = (a?: Answer) => {
    switch (a) {
      case "yes":
        return tr("Yes", "Sí");
      case "maybe":
        return tr("Maybe", "Quizá");
      case "no":
        return tr("No", "No");
      default:
        return tr("Waiting", "Sin responder");
    }
  };

  const alertText = (mins: number) => {
    if (mins === 0) return tr("At start", "Al empezar");
    if (mins === 60) return tr("1 hour before", "1 h antes");
    if (mins === 1440) return tr("1 day before", "1 día antes");
    return tr(`${mins} min before`, `${mins} min antes`);
  };

  const kindLabel =
    entry.kind === "reminder"
      ? tr("Reminder", "Recordatorio")
      : entry.kind === "due"
        ? tr("Due date", "Vencimiento")
        : tr("Event", "Evento");

  return (
    <section
      className={`eventCard ${entryClassNames(entry)}`}
      data-cal-color={calendar?.color ?? "blue"}
      role="dialog"
      aria-label={entry.title}
    >
      <div className="ecHead">
        <div className="ecHeadText">
          <div className="ecBadges">
            {calendar && (
              <span className="ecCalBadge">
                <span className="ecCalDot" aria-hidden="true" />
                {calendar.name}
              </span>
            )}
            <span className="calTag">{kindLabel}</span>
            {entry.state === "waiting" && (
              <span className="calTag warn">{tr("Pending", "Pendiente")}</span>
            )}
            {entry.state === "cancelled" && (
              <span className="calTag danger">
                {tr("Cancelled", "Cancelado")}
              </span>
            )}
            {entry.done && (
              <span className="calTag good">{tr("Done", "Hecho")}</span>
            )}
          </div>
          <h2 className="ecTitle">{entry.title}</h2>
        </div>
        <button
          type="button"
          className="calIconBtn"
          aria-label={tr("Close", "Cerrar")}
          onClick={onClose}
        >
          <X />
        </button>
      </div>

      <div className="ecBody">
        <div className="ecRow">
          <Clock aria-hidden />
          <div>
            <span>{formatFullTime(entry, locale, tr)}</span>
            {entry.repeat && (
              <small>
                <RepeatIcon
                  size={12}
                  style={{ verticalAlign: "-2px", marginRight: 4 }}
                  aria-hidden
                />
                {repeatLabel(entry.repeat, locale, tr)}
              </small>
            )}
            {entry.clash && (
              <small style={{ color: "var(--cal-warn)", fontWeight: 560 }}>
                {tr("Overlaps with another entry", "Coincide con otro evento")}
              </small>
            )}
          </div>
        </div>

        {joinUrl && onJoin && (
          <div className="ecRow">
            <Video aria-hidden />
            <div>
              <button
                type="button"
                className="ecJoinBtn"
                onClick={() => onJoin(joinUrl, entry)}
              >
                <Video size={15} />
                {tr("Join video call", "Unirse a la videollamada")}
              </button>
            </div>
          </div>
        )}

        {entry.place && (
          <div className="ecRow">
            <MapPin aria-hidden />
            <span>{entry.place}</span>
          </div>
        )}

        {entry.alerts.length > 0 && (
          <div className="ecRow">
            <Bell aria-hidden />
            <span>{entry.alerts.map(alertText).join(" · ")}</span>
          </div>
        )}

        {(entry.organizer || (entry.people && entry.people.length > 0)) && (
          <div className="ecRow">
            <Users aria-hidden />
            <ul className="ecPeople">
              {entry.organizer && (
                <li className="ecPerson">
                  <span>{entry.organizer.name || entry.organizer.address}</span>
                  <span className="calTag">{tr("Organizer", "Organiza")}</span>
                </li>
              )}
              {entry.people?.map((p) => (
                <li key={p.address} className="ecPerson">
                  <span>{p.name || p.address}</span>
                  <span
                    className={
                      "calTag" +
                      (p.answer === "yes"
                        ? " good"
                        : p.answer === "no"
                          ? " danger"
                          : p.answer === "maybe" || p.answer === "waiting"
                            ? " warn"
                            : "")
                    }
                  >
                    {answerText(p.answer)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {entry.note && (
          <div className="ecRow">
            <FileText aria-hidden />
            <span className="ecNote">{entry.note}</span>
          </div>
        )}

        {entry.source && onSource && (
          <button
            type="button"
            className="ecSourceBtn"
            onClick={() => onSource(entry.source!)}
          >
            <Mail aria-hidden />
            <span className="ecSourceText">
              <b>{tr("Open origin email", "Abrir correo de origen")}</b>
              <span>{entry.source.subject}</span>
              <small>{entry.source.sender}</small>
            </span>
          </button>
        )}
      </div>

      {showRsvp && onAnswer && (
        <div className="ecRsvp">
          <span className="ecRsvpLabel">
            {tr("Your response", "Tu respuesta")}
          </span>
          <div
            className="ecRsvpBtns"
            role="group"
            aria-label={tr("RSVP", "Responder invitación")}
          >
            {(
              [
                ["yes", tr("Yes", "Sí")],
                ["maybe", tr("Maybe", "Quizá")],
                ["no", tr("No", "No")],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={entry.answer === val}
                onClick={() => onAnswer(val, entry)}
              >
                {entry.answer === val && <Check size={13} aria-hidden />}
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="ecFoot">
        {onPrepare && (
          <button
            type="button"
            className="ecOutlineBtn"
            onClick={() => onPrepare(entry)}
          >
            <Sparkles size={14} />
            {tr("Prepare it", "Prepararla")}
          </button>
        )}
        {canComplete && onDone && (
          <button
            type="button"
            className="ecOutlineBtn"
            onClick={() => onDone(!entry.done, entry)}
          >
            {entry.done ? (
              <>
                <CheckCircle2 size={14} />
                {tr("Done", "Hecho")}
              </>
            ) : (
              <>
                <Circle size={14} />
                {tr("Mark done", "Marcar hecho")}
              </>
            )}
          </button>
        )}

        {isReadOnly ? (
          <span className="ecReadOnly" style={{ marginLeft: "auto" }}>
            <Lock aria-hidden />
            {tr("Read-only", "Solo lectura")}
          </span>
        ) : (
          <div className="ecFootActions">
            {onEdit && (
              <button
                type="button"
                className="ecOutlineBtn"
                onClick={() => onEdit(entry)}
              >
                <Pencil size={14} />
                {tr("Edit", "Editar")}
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                className="ecDangerBtn"
                onClick={() => onRemove(entry)}
              >
                <Trash2 size={14} />
                {tr("Delete", "Eliminar")}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
