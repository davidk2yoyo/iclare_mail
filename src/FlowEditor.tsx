// SPDX-License-Identifier: Apache-2.0
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  Check,
  CircleAlert,
  Clock,
  FileText,
  Flag,
  Folder,
  FolderHeart,
  Forward,
  Headphones,
  Mail,
  MailOpen,
  MailPlus,
  Newspaper,
  Plus,
  Receipt,
  Reply,
  Send,
  ShoppingBag,
  Sparkles,
  Split,
  Star,
  Tag,
  Trash2,
  TriangleAlert,
  Undo2,
  Users,
  Webhook,
  Wrench,
  X,
} from "lucide-react";
import { request } from "./MailConnections";
import { scopedTool } from "./MailChat";
import type { Tr } from "./AiSession";
import {
  acts,
  blocks,
  calendarStart,
  canFork,
  dated,
  fresh,
  insert,
  isAct,
  isChoice,
  isFork,
  lanes,
  leaves,
  limits,
  needsAi,
  remove,
  renumber,
  replace,
  shift,
  addresses,
  webAddress,
  type Choice,
  type Way,
  type Act,
  type Do,
  type Flow,
  type Fork,
  type Look,
  type Spot,
  type Step,
  type Trouble,
} from "./flow";
import { folderLabel } from "./mail-tools";
import { actText, askText, days, whenText } from "./flow-ideas";
import type { Mark } from "./FlowTrail";
import "./flow.css";

const icons: Record<Do, typeof Mail> = {
  summary: FileText,
  extract: Receipt,
  sort: FolderHeart,
  move: Folder,
  archive: Archive,
  label: Tag,
  star: Star,
  read: MailOpen,
  remind: Bell,
  event: CalendarPlus,
  alarm: CalendarClock,
  deadline: Flag,
  reply: Reply,
  report: Newspaper,
  send: Send,
  forward: Forward,
  mail: MailPlus,
  hook: Webhook,
};
/** The pictures a person can choose for a block of their own. */
export const blockIcons: Record<string, typeof Mail> = {
  care: Headphones,
  support: Wrench,
  alert: TriangleAlert,
  sales: ShoppingBag,
  app: Webhook,
  star: Star,
  people: Users,
  spark: Sparkles,
};
/** Three colours: who starts, what is decided, what is done. */
export const tone = (s: Step) =>
  !isAct(s)
    ? "ask"
    : leaves(s.do)
      ? "out"
      : ["summary", "extract", "sort", "reply", "report"].includes(s.do)
        ? "clara"
        : s.do === "remind" || dated(s.do)
          ? "bell"
          : "tidy";
export function StepIcon({ step }: { step: Step }) {
  const Icon = isChoice(step)
    ? (blockIcons[step.pick.icon ?? ""] ?? Sparkles)
    : isFork(step)
      ? step.ask.look === "ai"
        ? Sparkles
        : step.ask.look === "hours"
          ? Clock
          : Split
      : icons[step.do];
  return (
    <span className="flowIcon" data-tone={tone(step)}>
      <Icon />
    </span>
  );
}
export function WhenIcon({ on }: { on: Flow["when"]["on"] }) {
  const Icon =
    on === "arrival"
      ? Mail
      : on === "delay"
        ? Clock
        : on === "after"
          ? CalendarCheck2
          : on === "due"
            ? Flag
            : CalendarClock;
  return (
    <span className="flowIcon" data-tone="start">
      <Icon />
    </span>
  );
}
type Pick =
  { kind: "when" } | { kind: "step"; id: string } | { kind: "add"; spot: Spot };
export function troubleText(code: Trouble["code"] | "gone", t: Tr) {
  return {
    words: t("Say which messages", "Di qué correos"),
    question: t("Write the question", "Escribe la pregunta"),
    folder: t("Choose a folder", "Elige una carpeta"),
    label: t("Write the label", "Escribe la etiqueta"),
    shelf: t(
      "It already goes to another folder",
      "Ya va a otra carpeta en este camino",
    ),
    ai: t("It needs your AI", "Necesita tu IA"),
    report: t(
      "The summary goes alone, on a chosen day",
      "El resumen va solo y con día y hora",
    ),
    hours: t("Choose days and hours", "Elige días y horas"),
    name: t("Give every result a name", "Pon nombre a cada resultado"),
    to: t("Write a valid address", "Escribe una dirección válida"),
    text: t("Finish the text", "Completa el texto"),
    url: t("Write the web address", "Escribe la dirección web"),
    sender: t(
      "Set up sending in this account first",
      "Configura antes el envío en esta cuenta",
    ),
    weekly: t(
      "On a chosen day it would repeat the message",
      "Con día y hora se repetiría el envío",
    ),
    gone: t("That folder does not exist yet", "Esa carpeta aún no existe"),
  }[code];
}
type Props = {
  t: Tr;
  id: string;
  plan: Flow;
  set: (p: Flow) => void;
  problems: Trouble[];
  /** The way followed by the message on trial. */
  trail?: Mark[];
  senders: string[];
  labels: string[];
  ai: boolean;
  settings: () => void;
  /** Folders that are named in the drawing and are not in the mailbox. */
  missing: (gone: string[]) => void;
  /** Blocks made by the person, to place, create and keep. */
  own: Choice[];
  create: (spot: Spot) => void;
  keep: (block: Choice) => void;
};
export function FlowEditor(p: Props) {
  const { t, plan, set, problems, trail } = p;
  const [chosen, choose] = useState<Pick | undefined>(() => {
    const first = problems.find((x) => x.code !== "ai");
    return first
      ? { kind: "step", id: first.id }
      : plan.flow.length
        ? undefined
        : { kind: "add", spot: { at: 0 } };
  });
  const box = useRef<HTMLDivElement>(null);
  const [wide, stretch] = useState(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = new ResizeObserver(([e]) => stretch(e.contentRect.width > 700));
    see.observe(el);
    return () => see.disconnect();
  }, []);
  // The former drawings, so that any change can be taken back.
  const past = useRef<Step[][]>([]),
    last = useRef("");
  const [undos, count] = useState(0);
  const change = (flow: Step[], same = "") => {
    // Writing in one field is a single change.
    if (!same || same !== last.current)
      past.current = [...past.current.slice(-30), plan.flow];
    last.current = same;
    count(past.current.length);
    set({ ...plan, flow });
  };
  const back = () => {
    const flow = past.current.pop();
    last.current = "";
    count(past.current.length);
    if (flow) {
      choose(undefined);
      set({ ...plan, flow });
    }
  };
  const shelves = useFolders(
    p.id,
    acts(plan.flow).some((s) => s.do === "move"),
  );
  const { folders, known } = shelves;
  const gone = folders
    ? acts(plan.flow).filter((s) => s.do === "move" && s.to && !known(s.to))
    : [];
  const lost = gone.map((s) => s.to).join("\n");
  useEffect(() => {
    if (!folders) return;
    // "clientes" is the folder "Clientes": use its real name.
    let flow = plan.flow;
    for (const s of acts(flow)) {
      const real = s.do === "move" && s.to ? known(s.to) : undefined;
      if (real && real !== s.to) flow = replace(flow, s.id, { ...s, to: real });
    }
    if (flow !== plan.flow) set({ ...plan, flow });
    p.missing(gone.map((s) => s.to!));
  }, [folders, lost, plan.flow]);
  const trouble = (id: string) =>
    problems.find((x) => x.id === id)?.code ??
    (gone.some((s) => s.id === id) ? "gone" : undefined);

  const is = (a: Pick) => JSON.stringify(a) === JSON.stringify(chosen);
  const panel = chosen && (
    <Panel
      {...p}
      key={chosen.kind === "step" ? chosen.id : JSON.stringify(chosen)}
      pick={chosen}
      choose={choose}
      change={change}
      {...shelves}
    />
  );
  const inline = (a: Pick) => !wide && is(a) && panel;
  const block = (a: Pick, icon: ReactNode, title: string, id?: string) => {
    const code = id && trouble(id),
      mark = trail?.find((x) => x.id === id);
    const passed = trail && (!id || mark);
    return (
      <>
        <button
          type="button"
          className="flowBlock"
          aria-pressed={is(a)}
          data-way={trail ? (passed ? "on" : "off") : undefined}
          data-trouble={code ? "" : undefined}
          onClick={() => choose(is(a) ? undefined : a)}
        >
          {icon}
          <span>
            <b>{title}</b>
            {code && (
              <small className="flowTrouble">
                <CircleAlert />
                {troubleText(code, t)}
              </small>
            )}
          </span>
          {passed && <Check className="flowPassed" />}
        </button>
        {inline(a)}
      </>
    );
  };
  const gap = (spot: Spot, last = false) => {
    const a: Pick = { kind: "add", spot };
    return (
      <>
        <div className="flowWire" data-last={last || undefined}>
          <button
            type="button"
            aria-pressed={is(a)}
            aria-label={t("Add a step here", "Añadir un paso aquí")}
            title={t("Add a step", "Añadir un paso")}
            onClick={() => choose(is(a) ? undefined : a)}
          >
            <Plus />
            {last && <span>{t("Add a step", "Añadir un paso")}</span>}
          </button>
        </div>
        {inline(a)}
      </>
    );
  };
  const lane = (list: Step[], where: Omit<Spot, "at">): ReactNode => (
    <>
      {list.map((s, i) => (
        <Fragment key={s.id}>
          {gap({ ...where, at: i })}
          {block(
            { kind: "step", id: s.id },
            <StepIcon step={s} />,
            isChoice(s)
              ? s.pick.name || t("Block without a name", "Bloque sin nombre")
              : isFork(s)
                ? askText(s.ask, t)
                : calendarStart(plan.when) && s.do === "mail" && !s.to
                  ? s.slots
                    ? t(
                        "Write to the guests (" + s.slots + " free times)",
                        "Escribir a los invitados (" + s.slots + " huecos)",
                      )
                    : t("Write to the guests", "Escribir a los invitados")
                  : actText(s, t),
            s.id,
          )}
          {isFork(s) && fork(s)}
          {isChoice(s) && ways(s)}
        </Fragment>
      ))}
      {list.every(isAct) && gap({ ...where, at: list.length }, true)}
    </>
  );
  const ways = (s: Choice) => {
    const mark = trail?.find((x) => x.id === s.id);
    return (
      <>
        <div className="flowFork">
          {s.ways.map((w) => (
            <div
              key={w.id}
              className="flowLane"
              role="group"
              aria-label={s.pick.name + ": " + w.name}
              data-way={
                trail ? (mark?.went === w.id ? "on" : "off") : undefined
              }
            >
              <span className="flowSide" data-side="own">
                {w.name || t("No name", "Sin nombre")}
              </span>
              {!w.steps.length && (
                <small className="flowIdle">
                  {t("It stays as it is", "Se queda como está")}
                </small>
              )}
              {lane(w.steps, { of: s.id, side: w.id })}
            </div>
          ))}
        </div>
        <small className="flowIdle">
          {t(
            "If it is none of them, it stays as it is",
            "Si no es ninguno, se queda como está",
          )}
        </small>
      </>
    );
  };
  const fork = (s: Fork) => {
    const went = trail?.find((x) => x.id === s.id)?.went;
    return (
      <div className="flowFork">
        {(["yes", "no"] as const).map((side) => (
          <div
            key={side}
            className="flowLane"
            role="group"
            aria-label={
              askText(s.ask, t) +
              " " +
              (side === "yes" ? t("Yes", "Sí") : t("No", "No"))
            }
            data-way={trail ? (went === side ? "on" : "off") : undefined}
          >
            <span className="flowSide" data-side={side}>
              {side === "yes" ? t("Yes", "Sí") : t("No", "No")}
            </span>
            {!s[side].length && (
              <small className="flowIdle">
                {side === "no"
                  ? t("It stays as it is", "Se queda como está")
                  : t("Nothing yet", "Todavía nada")}
              </small>
            )}
            {lane(s[side], { of: s.id, side })}
          </div>
        ))}
      </div>
    );
  };
  return (
    <div className="flowSpace" ref={box} data-wide={wide || undefined}>
      <div className="flowCanvas">
        {undos > 0 && (
          <button type="button" className="flowUndo" onClick={back}>
            <Undo2 />
            {t("Undo change", "Deshacer cambio")}
          </button>
        )}
        <div className="flowTree">
          {block(
            { kind: "when" },
            <WhenIcon on={plan.when.on} />,
            whenText(plan.when, t),
          )}
          {lane(plan.flow, {})}
        </div>
      </div>
      {wide && (
        <div className="flowPanel">
          {panel ?? (
            <p className="flowHint">
              {t(
                "Tap a block to change it, or + to add a step.",
                "Toca un bloque para cambiarlo, o + para añadir un paso.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** The options of one block. Buttons first, writing only when it is needed. */
function Panel({
  t,
  id,
  plan,
  set,
  ai,
  settings,
  senders,
  labels,
  pick,
  choose,
  change,
  own,
  create,
  keep,
  folders,
  offline,
  known,
  made,
}: Props & {
  pick: Pick;
  choose: (p?: Pick) => void;
  change: (flow: Step[], same?: string) => void;
} & Shelves) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const [customBefore, setCustomBefore] = useState(false);
  const head = (title: string) => (
    <div className="flowPanelHead">
      <b>{title}</b>
      <button
        type="button"
        aria-label={t("Close options", "Cerrar opciones")}
        onClick={() => choose()}
      >
        <X />
      </button>
    </div>
  );
  const body = () => {
    if (pick.kind === "when") {
      const w = plan.when;
      const names = days(t);
      const calMeta = {
        ...(w.words?.length ? { words: w.words } : {}),
        ...(w.guests ? { guests: true } : {}),
      };
      const start = (on: Flow["when"]["on"]) =>
        set({
          ...plan,
          when:
            on === "arrival"
              ? { on }
              : on === "delay"
                ? { on, days: w.days ?? 5 }
                : on === "schedule"
                  ? {
                      on,
                      weekdays: w.weekdays ?? [5],
                      time: w.time ?? "09:00",
                    }
                  : on === "before"
                    ? { on, minutes: w.minutes ?? 60, ...calMeta }
                    : on === "after"
                      ? { on, ...calMeta }
                      : { on, days: w.days ?? 0, ...calMeta },
        });
      return (
        <>
          {head(t("When does it start?", "¿Cuándo empieza?"))}
          <div className="flowOptions">
            <small className="flowGroup">{t("Mail", "Correo")}</small>
            {(
              [
                ["arrival", t("A message arrives", "Llega un correo")],
                ["delay", t("I have not answered", "Llevo días sin responder")],
                ["schedule", t("A day and an hour", "Un día y una hora")],
              ] as const
            ).map(([on, label]) => (
              <button
                key={on}
                type="button"
                aria-pressed={w.on === on}
                onClick={() => w.on !== on && start(on)}
              >
                <WhenIcon on={on} />
                {label}
              </button>
            ))}
          </div>
          <div className="flowOptions">
            <small className="flowGroup">{t("Calendar", "Calendario")}</small>
            {(
              [
                ["before", t("Before an event", "Antes de un evento")],
                ["after", t("When an event ends", "Al terminar un evento")],
                ["due", t("When a due date arrives", "Al vencer")],
              ] as const
            ).map(([on, label]) => (
              <button
                key={on}
                type="button"
                aria-pressed={w.on === on}
                onClick={() => w.on !== on && start(on)}
              >
                <WhenIcon on={on} />
                {label}
              </button>
            ))}
          </div>
          {w.on === "before" &&
            (() => {
              const presets = [
                [15, "15 min"],
                [60, t("1 hour", "1 hora")],
                [1440, t("1 day", "1 día")],
                [4320, t("3 days", "3 días")],
              ] as const;
              const cur = w.minutes ?? 60;
              const isCustom =
                customBefore || !presets.some(([mins]) => mins === cur);
              return (
                <>
                  <div
                    className="flowChips"
                    role="group"
                    aria-label={t("How early", "Con cuánta antelación")}
                  >
                    {presets.map(([mins, label]) => (
                      <button
                        key={mins}
                        type="button"
                        aria-pressed={!isCustom && cur === mins}
                        onClick={() => {
                          setCustomBefore(false);
                          set({ ...plan, when: { ...w, minutes: mins } });
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={isCustom}
                      onClick={() => setCustomBefore(true)}
                    >
                      {t("Other", "Otro")}
                    </button>
                  </div>
                  {isCustom && (
                    <Stepper
                      label={t(
                        "Minutes before the event",
                        "Minutos antes del evento",
                      )}
                      value={cur}
                      min={0}
                      max={40320}
                      set={(n) => set({ ...plan, when: { ...w, minutes: n } })}
                      t={t}
                    />
                  )}
                </>
              );
            })()}
          {w.on === "due" && (
            <Stepper
              label={t(
                "Days before (0 = same day)",
                "Días antes (0 = el mismo día)",
              )}
              value={w.days ?? 0}
              min={0}
              max={365}
              set={(n) => set({ ...plan, when: { ...w, days: n } })}
              t={t}
            />
          )}
          {calendarStart(w) && (
            <>
              <Words
                t={t}
                label={t(
                  "Only if the title says (optional)",
                  "Solo si el título dice (opcional)",
                )}
                value={w.words ?? []}
                set={(words) =>
                  set({
                    ...plan,
                    when: { ...w, words: words.length ? words : undefined },
                  })
                }
              />
              <label className="flowCheck">
                <input
                  type="checkbox"
                  checked={!!w.guests}
                  onChange={(e) =>
                    set({
                      ...plan,
                      when: {
                        ...w,
                        guests: e.target.checked ? true : undefined,
                      },
                    })
                  }
                />
                {t("Only events with guests", "Solo eventos con invitados")}
              </label>
              <small>
                {t(
                  "If the app was closed when it was due, it waits for your approval when you open it.",
                  "Si la app estaba cerrada a esa hora, quedará pendiente de tu aprobación al abrirla.",
                )}
              </small>
            </>
          )}
          {w.on === "delay" && (
            <Stepper
              label={t("Days without answering", "Días sin responder")}
              value={w.days!}
              min={1}
              max={30}
              set={(n) => set({ ...plan, when: { ...w, days: n } })}
              t={t}
            />
          )}
          {w.on === "schedule" && (
            <>
              <div
                className="flowChips"
                role="group"
                aria-label={t("Days", "Días")}
              >
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={w.weekdays!.includes(d)}
                    aria-label={names[d]}
                    title={names[d]}
                    onClick={() => {
                      const next = w.weekdays!.includes(d)
                        ? w.weekdays!.filter((x) => x !== d)
                        : [...w.weekdays!, d];
                      if (next.length)
                        set({
                          ...plan,
                          when: { ...w, weekdays: next.sort() },
                        });
                    }}
                  >
                    {names[d].slice(0, 2)}
                  </button>
                ))}
              </div>
              <label className="flowField">
                {t("Hour", "Hora")}
                <input
                  type="time"
                  required
                  value={w.time}
                  onChange={(e) =>
                    e.target.value &&
                    set({ ...plan, when: { ...w, time: e.target.value } })
                  }
                />
              </label>
              <small>
                {t(
                  "If the app is closed at that hour, it runs when you open it that day.",
                  "Si a esa hora la app está cerrada, se hace cuando la abras ese día.",
                )}
              </small>
            </>
          )}
          {w.on === "arrival" && (
            <label className="flowCheck">
              <input
                type="checkbox"
                checked={!!w.catchUp}
                onChange={(e) =>
                  set({
                    ...plan,
                    when: {
                      on: "arrival",
                      ...(e.target.checked ? { catchUp: true } : {}),
                    },
                  })
                }
              />
              {t(
                "Also what arrives while the app is closed",
                "También lo que llegue con la app cerrada",
              )}
            </label>
          )}
        </>
      );
    }
    if (pick.kind === "add")
      return (
        <Palette
          {...{ t, plan, ai, head, own }}
          create={() => create(pick.spot)}
          spot={pick.spot}
          add={(step) => {
            change(insert(plan.flow, pick.spot, step));
            choose({ kind: "step", id: step.id });
          }}
        />
      );
    const step = blocks(plan.flow).find((s) => s.id === pick.id);
    if (!step) return null;
    const save = (next: Step) =>
      change(replace(plan.flow, step.id, next), step.id);
    const foot = (
      <div className="flowFoot">
        {isAct(step) && (
          <>
            {([-1, 1] as const).map((by) => (
              <button
                key={by}
                type="button"
                disabled={same(shift(plan.flow, step.id, by), plan.flow)}
                aria-label={
                  by < 0 ? t("Move up", "Subir") : t("Move down", "Bajar")
                }
                title={by < 0 ? t("Move up", "Subir") : t("Move down", "Bajar")}
                onClick={() => change(shift(plan.flow, step.id, by))}
              >
                {by < 0 ? <ArrowUp /> : <ArrowDown />}
              </button>
            ))}
          </>
        )}
        <button
          type="button"
          className="flowRemove"
          onClick={() => {
            change(remove(plan.flow, step.id));
            choose();
          }}
        >
          <Trash2 />
          {isChoice(step)
            ? t("Remove block", "Quitar bloque")
            : isFork(step)
              ? t("Remove question", "Quitar pregunta")
              : t("Remove step", "Quitar paso")}
        </button>
      </div>
    );
    const needs = needsAi(step) && !ai && (
      <p className="flowNote" role="note">
        {t("This step needs your AI.", "Este paso necesita tu IA.")}{" "}
        <button type="button" onClick={settings}>
          {t("Connect my AI", "Conectar mi IA")}
        </button>
      </p>
    );
    if (isChoice(step)) {
      const put = (ways: Way[]) => save({ ...step, ways });
      return (
        <>
          {head(step.pick.name || t("My block", "Mi bloque"))}
          {needs}
          <label className="flowField">
            {t("Name", "Nombre")}
            <input
              maxLength={60}
              value={step.pick.name}
              onChange={(e) =>
                save({ ...step, pick: { ...step.pick, name: e.target.value } })
              }
            />
          </label>
          <label className="flowField">
            {t("What should Clara look at?", "¿En qué se fija Clara?")}
            <textarea
              rows={4}
              maxLength={800}
              value={step.pick.prompt ?? ""}
              onChange={(e) =>
                save({
                  ...step,
                  pick: {
                    ...step.pick,
                    prompt: e.target.value.replace(/\n/g, " "),
                  },
                })
              }
            />
          </label>
          <b>{t("Results", "Resultados")}</b>
          {step.ways.map((w) => (
            <WayFields
              key={w.id}
              t={t}
              way={w}
              set={(next) =>
                put(step.ways.map((x) => (x.id === w.id ? next : x)))
              }
              remove={
                step.ways.length > 1
                  ? () => put(step.ways.filter((x) => x.id !== w.id))
                  : undefined
              }
            />
          ))}
          {step.ways.length < limits.ways && (
            <button
              type="button"
              className="flowLink"
              onClick={() =>
                put([...step.ways, { id: fresh(), name: "", steps: [] }])
              }
            >
              <Plus />
              {t("Another result", "Otro resultado")}
            </button>
          )}
          <button type="button" className="outline" onClick={() => keep(step)}>
            {t("Keep in My blocks", "Guardar en Mis bloques")}
          </button>
          {foot}
        </>
      );
    }
    if (isFork(step)) {
      const { ask } = step;
      const put = (more: Partial<Fork["ask"]>) =>
        save({ ...step, ask: { ...ask, ...more } });
      const meeting = calendarStart(plan.when);
      const options: [Look, string][] = meeting
        ? [
            ["subject", t("Event title", "Título del evento")],
            ["either", t("Title or organizer", "Título u organizador")],
            ["sender", t("Organizer", "Organizador")],
            ["hours", t("Out of my hours", "Fuera de mi horario")],
          ]
        : [
            ["sender", t("Who sends it", "Quién lo envía")],
            ["either", t("Sender or subject", "Remitente o asunto")],
            ["subject", t("Subject", "Asunto")],
            ["text", t("Any word in it", "Cualquier palabra")],
            ["pdf", t("It has a PDF", "Trae un PDF")],
            ["hours", t("Out of my hours", "Fuera de mi horario")],
            ["ai", t("Clara decides", "Lo decide Clara")],
          ];
      const spoken = !["ai", "pdf", "hours"].includes(ask.look);
      const hours = ask.hours ?? work;
      return (
        <>
          {head(t("Which messages?", "¿Qué correos?"))}
          <div className="flowChips">
            {options.map(([look, label]) => (
              <button
                key={look}
                type="button"
                aria-pressed={ask.look === look}
                onClick={() =>
                  put(look === "hours" ? { look, hours } : { look })
                }
              >
                {look === "ai" && <Sparkles />}
                {label}
              </button>
            ))}
          </div>
          {spoken && (
            <>
              <Words
                t={t}
                label={
                  ask.look === "sender"
                    ? t("Name or address", "Nombre o dirección")
                    : t("Any of these words", "Alguna de estas palabras")
                }
                value={ask.words}
                ideas={ask.look === "sender" ? senders : []}
                set={(words) => put({ words })}
              />
              <Words
                t={t}
                label={t(
                  "Except if it says (optional)",
                  "Salvo si dice (opcional)",
                )}
                value={ask.not ?? []}
                set={(not) => put({ not: not.length ? not : undefined })}
              />
            </>
          )}
          {ask.look === "hours" && (
            <>
              <div
                className="flowChips"
                role="group"
                aria-label={t("Working days", "Días de trabajo")}
              >
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={hours.days.includes(d)}
                    aria-label={days(t)[d]}
                    onClick={() =>
                      put({
                        hours: {
                          ...hours,
                          days: hours.days.includes(d)
                            ? hours.days.filter((x) => x !== d)
                            : [...hours.days, d].sort(),
                        },
                      })
                    }
                  >
                    {days(t)[d].slice(0, 2)}
                  </button>
                ))}
              </div>
              <div className="flowHours">
                {(
                  [
                    ["from", t("I start at", "Empiezo a las")],
                    ["to", t("I finish at", "Termino a las")],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="flowField">
                    {label}
                    <input
                      type="time"
                      required
                      value={hours[k]}
                      onChange={(e) =>
                        put({ hours: { ...hours, [k]: e.target.value } })
                      }
                    />
                  </label>
                ))}
              </div>
              <small>
                {t(
                  "Yes: it arrives outside those hours or on another day.",
                  "Sí: llega fuera de esas horas o en otro día.",
                )}
              </small>
            </>
          )}
          {ask.look === "ai" && (
            <>
              {needs}
              <label className="flowField">
                {t("A yes or no question", "Una pregunta de sí o no")}
                <textarea
                  rows={2}
                  maxLength={240}
                  value={ask.question ?? ""}
                  placeholder={t("Is it a complaint?", "¿Es una queja?")}
                  onChange={(e) =>
                    put({ question: e.target.value.replace(/\n/g, " ") })
                  }
                />
              </label>
              <div className="flowChips">
                {[
                  t("Is it a complaint?", "¿Es una queja?"),
                  t("Does it ask for a price?", "¿Pide un precio?"),
                  t(
                    "Does it need an answer today?",
                    "¿Pide respuesta para hoy?",
                  ),
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    aria-pressed={ask.question === q}
                    onClick={() => put({ question: q })}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <small>
                {t(
                  "Clara reads each message to answer it.",
                  "Clara lee cada correo para contestarla.",
                )}
              </small>
            </>
          )}
          {foot}
        </>
      );
    }
    const meeting = calendarStart(plan.when);
    return (
      <>
        {head(
          meeting && step.do === "mail"
            ? t("Write to the guests", "Escribir a los invitados")
            : actText(
                {
                  ...step,
                  to: undefined,
                  url: undefined,
                  days: undefined,
                  minutes: undefined,
                  slots: undefined,
                },
                t,
              ),
        )}
        {needs}
        <ActFields
          {...{ t, id, step, ai, labels, folders, offline, known, made }}
          meeting={meeting}
          put={(more) => save({ ...step, ...more })}
        />
        {foot}
      </>
    );
  };
  return (
    <div
      className="flowOptionsPanel"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          choose();
        }
      }}
    >
      {body()}
    </div>
  );
}
const work = { days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" };
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function Palette({
  t,
  plan,
  spot,
  ai,
  add,
  head,
  own,
  create,
}: {
  own: Choice[];
  create: () => void;
  t: Tr;
  plan: Flow;
  spot: Spot;
  ai: boolean;
  add: (s: Step) => void;
  head: (title: string) => ReactNode;
}) {
  const all = blocks(plan.flow),
    done = acts(plan.flow);
  const timed = plan.when.on === "schedule",
    meeting = calendarStart(plan.when),
    report = done.some((s) => s.do === "report");
  // The steps already on this same way: before, after and above it.
  const way = (list: Step[]): Act[] | undefined => {
    for (const s of list)
      for (const x of lanes(s)) {
        const own = list.filter(isAct);
        if (s.id === spot.of && x.side === spot.side)
          return [...own, ...acts(x.list)];
        const deeper = way(x.list);
        if (deeper) return [...own, ...deeper];
      }
  };
  const near = spot.of ? (way(plan.flow) ?? []) : done;
  const placed = near.some((s) => ["move", "archive", "sort"].includes(s.do));
  const act = (d: Do): Act => ({
    id: fresh(),
    do: d,
    ...(!meeting && ["move", "label", "forward", "mail"].includes(d)
      ? { to: "" }
      : {}),
    ...(["send", "mail"].includes(d) ? { text: "" } : {}),
    ...(d === "hook" ? { url: "" } : {}),
    ...(d === "event" ? { minutes: 15 } : {}),
    ...(d === "alarm" ? { minutes: 0 } : {}),
    ...(d === "deadline" ? { days: 3 } : {}),
    ...(d === "remind"
      ? near.some((s) => s.do === "extract")
        ? { when: "due" as const, days: 3 }
        : { when: "later" as const, days: plan.when.on === "delay" ? 0 : 1 }
      : {}),
  });
  const item = (d: Do) => {
    const s = act(d);
    const why = ["move", "archive", "sort"].includes(d)
      ? placed && t("It already goes to a folder", "Ya va a una carpeta")
      : !["label", "remind", "forward", "mail", "hook"].includes(d) &&
          near.some((x) => x.do === d)
        ? t("Already here", "Ya está puesto")
        : "";
    const label =
      meeting && d === "mail"
        ? t("Write to the guests", "Escribir a los invitados")
        : actText(
            {
              ...s,
              to: undefined,
              when: "later",
              days: undefined,
              minutes: undefined,
            },
            t,
          );
    return (
      <button key={d} type="button" disabled={!!why} onClick={() => add(s)}>
        <StepIcon step={s} />
        <span>
          {label}
          {why ? (
            <small>{why}</small>
          ) : (
            d === "sort" && !ai && <small>{t("Needs AI", "Necesita IA")}</small>
          )}
        </span>
      </button>
    );
  };
  const full = all.length >= limits.blocks;
  const question: Fork = {
    id: fresh(),
    ask: { look: meeting ? "subject" : "either", words: [] },
    yes: [],
    no: [],
  };
  const groups: [string, Do[]][] = report
    ? []
    : meeting
      ? [
          [t("Remind me", "Avisarme"), ["remind"]],
          [
            t("Write to guests", "Escribir a invitados"),
            ["reply", "mail", "send"],
          ],
        ]
      : [
          ...(timed && !done.length
            ? ([[t("One text about all", "Un texto con todo"), ["report"]]] as [
                string,
                Do[],
              ][])
            : []),
          [
            t("Tidy up", "Ordenar"),
            ["move", "archive", "label", "star", "read"],
          ],
          [t("Remind me", "Avisarme"), ["remind"]],
          [t("Calendar", "Calendario"), ["event", "alarm", "deadline"]],
          [
            t("Clara helps", "Clara ayuda"),
            ["summary", "extract", "reply", "sort"],
          ],
          ...(timed
            ? []
            : ([
                [
                  t("Send and connect", "Enviar y conectar"),
                  ["send", "forward", "mail", "hook"],
                ],
              ] as [string, Do[]][])),
        ];
  return (
    <>
      {head(t("What comes next?", "¿Qué sigue?"))}
      {full && (
        <p className="flowNote">
          {t("This drawing is full.", "Este dibujo ya está lleno.")}
        </p>
      )}
      {!full && !report && !meeting && canFork(plan.flow) && (
        <div className="flowOptions">
          <small className="flowGroup">{t("My blocks", "Mis bloques")}</small>
          {own.map((b) => (
            <button
              key={b.id}
              type="button"
              disabled={all.length + blocks([b]).length > limits.blocks}
              onClick={() => add(renumber([b])[0])}
            >
              <StepIcon step={b} />
              <span>
                {b.pick.name}
                <small>{b.ways.map((w) => w.name).join(" · ")}</small>
              </span>
            </button>
          ))}
          <button type="button" onClick={create}>
            <span className="flowIcon" data-tone="ask">
              <Plus />
            </span>
            <span>
              {t("Create a block", "Crear un bloque")}
              <small>
                {t(
                  "Say with your words what Clara should tell apart",
                  "Di con tus palabras qué debe distinguir Clara",
                )}
              </small>
            </span>
          </button>
        </div>
      )}
      {!full && canFork(plan.flow) && (
        <div className="flowOptions">
          <button type="button" onClick={() => add(question)}>
            <StepIcon step={question} />
            <span>
              {t("Ask something: yes or no", "Preguntar algo: sí o no")}
              <small>
                {t(
                  "Each answer goes its own way",
                  "Cada respuesta sigue su camino",
                )}
              </small>
            </span>
          </button>
        </div>
      )}
      {!full &&
        groups.map(([name, list]) => (
          <div key={name} className="flowOptions">
            <small className="flowGroup">{name}</small>
            {list.map(item)}
          </div>
        ))}
    </>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  set,
  t,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  set: (n: number) => void;
  t: Tr;
}) {
  const go = (n: number) =>
    set(Math.min(max, Math.max(min, Math.round(n) || min)));
  return (
    <div className="flowStepper">
      <label>
        {label}
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => go(Number(e.target.value))}
        />
      </label>
      <button
        type="button"
        aria-label={t("Less", "Menos")}
        disabled={value <= min}
        onClick={() => go(value - 1)}
      >
        −
      </button>
      <button
        type="button"
        aria-label={t("More", "Más")}
        disabled={value >= max}
        onClick={() => go(value + 1)}
      >
        +
      </button>
    </div>
  );
}

/** Words one by one. No symbols to learn. */
function Words({
  t,
  label,
  value,
  ideas = [],
  set,
}: {
  t: Tr;
  label: string;
  value: string[];
  ideas?: string[];
  set: (v: string[]) => void;
}) {
  const [text, type] = useState("");
  const add = (raw: string) => {
    const next = raw
      .split(/[,;|\n]/)
      .map((w) => w.trim().slice(0, 80))
      .filter(Boolean);
    type("");
    if (next.length)
      set([...new Set([...value, ...next])].slice(0, limits.words));
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && value.length)
      set(value.slice(0, -1));
  };
  const near = ideas
    .filter(
      (x) =>
        !value.includes(x) &&
        x.toLowerCase().includes(text.trim().toLowerCase()),
    )
    .slice(0, 5);
  return (
    <div className="flowField">
      <span>{label}</span>
      <div className="flowWords">
        {value.map((w) => (
          <span key={w}>
            {w}
            <button
              type="button"
              aria-label={t("Remove ", "Quitar ") + w}
              onClick={() => set(value.filter((x) => x !== w))}
            >
              <X />
            </button>
          </span>
        ))}
        <input
          aria-label={label}
          maxLength={200}
          value={text}
          placeholder={
            value.length
              ? t("Another one…", "Otra…")
              : t("Write and press Enter", "Escribe y pulsa Intro")
          }
          onChange={(e) => type(e.target.value)}
          onKeyDown={key}
          onBlur={() => add(text)}
        />
      </div>
      {near.length > 0 && (
        <div className="flowChips">
          {near.map((x) => (
            <button
              key={x}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                type("");
                set([...value, x].slice(0, limits.words));
              }}
            >
              {x}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FolderChoice({
  t,
  id,
  folders,
  offline,
  value,
  exists,
  set,
  made,
}: {
  t: Tr;
  id: string;
  folders?: string[];
  offline: boolean;
  value: string;
  exists: boolean;
  set: (to: string) => void;
  made: (path: string) => void;
}) {
  const missing = !!folders && !!value && !exists;
  const [name, type] = useState(missing ? value : ""),
    [open, show] = useState(missing),
    [busy, wait] = useState(false),
    [error, say] = useState("");
  async function create() {
    if (!name.trim()) {
      say(t("Write a name", "Escribe un nombre"));
      return;
    }
    wait(true);
    say("");
    try {
      await scopedTool(id)("create_folder", { name: name.trim() });
      const r = await request<{ folders: { path: string }[] }>("folder", {
        id,
        kind: "folders",
      });
      const want = name.trim().toLowerCase();
      const path =
        r.folders.find((f) => f.path.toLowerCase() === want)?.path ??
        r.folders.find(
          (f) => f.path.split(/[/.]/).at(-1)?.toLowerCase() === want,
        )?.path;
      if (!path) throw Error("missing");
      made(path);
      set(path);
      show(false);
    } catch {
      say(
        t(
          "Could not create it. Check the name and the connection.",
          "No se pudo crear. Revisa el nombre y la conexión.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <label className="flowField">
        {t("Folder", "Carpeta")}
        <select
          value={open ? "+" : exists ? value : ""}
          onChange={(e) => {
            if (e.target.value === "+") show(true);
            else {
              show(false);
              set(e.target.value);
            }
          }}
        >
          <option value="">
            {folders
              ? t("Choose…", "Elige…")
              : offline
                ? t("Could not load them", "No se pudieron cargar")
                : t("Loading…", "Cargando…")}
          </option>
          {folders && (
            <option value="+">{t("+ New folder…", "+ Crear carpeta…")}</option>
          )}
          {[...(folders ?? [])]
            .sort((a, b) =>
              folderLabel(a).localeCompare(folderLabel(b), undefined, {
                numeric: true,
              }),
            )
            .map((f) => (
              <option key={f} value={f}>
                {folderLabel(f)}
              </option>
            ))}
        </select>
      </label>
      {open && (
        <div className="flowNew">
          <label className="flowField">
            {t("New folder", "Carpeta nueva")}
            <input
              value={name}
              maxLength={80}
              onChange={(e) => {
                type(e.target.value);
                say("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void create();
                }
              }}
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void create()}>
            {t("Create", "Crear")}
          </button>
          {error && <small role="alert">{error}</small>}
        </div>
      )}
    </>
  );
}

/** What can be changed in one action, in the drawing and in a block. */
export function ActFields({
  t,
  id,
  step,
  put,
  ai,
  labels,
  folders,
  offline,
  known,
  made,
  meeting = false,
}: {
  t: Tr;
  id: string;
  step: Act;
  put: (more: Partial<Act>) => void;
  ai: boolean;
  labels: string[];
  meeting?: boolean;
} & Shelves) {
  const about = (
    {
      summary: t(
        "Two or three sentences in Activity, with what they ask of you.",
        "Dos o tres frases en Actividad, con lo que te piden.",
      ),
      extract: t(
        "Takes the total, the due date and the issuer from the message or its PDF.",
        "Saca el total, el vencimiento y quién la emite, del correo o de su PDF.",
      ),
      sort: t(
        "She only uses folders you already have. What fits nowhere stays in the inbox.",
        "Solo usa carpetas que ya tienes. Lo que no encaja se queda en la bandeja.",
      ),
      archive: t(
        "Out of the inbox, without deleting it.",
        "Sale de la bandeja sin borrarse.",
      ),
      star: t(
        "With a star, to find it soon.",
        "Con estrella, para encontrarlo pronto.",
      ),
      read: t("It stops counting as new.", "Deja de contar como nuevo."),
      report: t(
        "One text with who wrote and about what. Only senders and subjects are used.",
        "Un texto con quién escribió y de qué. Solo usa remitentes y asuntos.",
      ),
    } as Partial<Record<Do, string>>
  )[step.do];
  return (
    <>
      {step.do === "move" && (
        <FolderChoice
          {...{ t, id, folders, offline, made }}
          value={step.to ?? ""}
          exists={!!known(step.to)}
          set={(to) => put({ to })}
        />
      )}
      {step.do === "label" && (
        <>
          <label className="flowField">
            {t("Label", "Etiqueta")}
            <input
              maxLength={120}
              value={step.to ?? ""}
              placeholder={t("e.g. Invoices", "Por ejemplo, Facturas")}
              onChange={(e) => put({ to: e.target.value })}
            />
          </label>
          <div className="flowChips">
            {[
              ...new Set([
                t("Invoices", "Facturas"),
                t("Sales", "Ventas"),
                t("Follow-up", "Seguimiento"),
                ...labels,
              ]),
            ]
              .slice(0, 8)
              .map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={step.to === v}
                  onClick={() => put({ to: v })}
                >
                  {v}
                </button>
              ))}
          </div>
          <small>
            {t(
              "It is seen in this app. Your provider’s labels do not change.",
              "Se ve en esta app. No cambia las etiquetas de tu proveedor.",
            )}
          </small>
        </>
      )}
      {step.do === "remind" && (
        <>
          <div className="flowChips">
            <button
              type="button"
              aria-pressed={step.when === "due"}
              onClick={() => put({ when: "due", days: 3 })}
            >
              {t("Before it is due", "Antes de que venza")}
            </button>
            <button
              type="button"
              aria-pressed={step.when === "later"}
              onClick={() => put({ when: "later", days: 1 })}
            >
              {t("Some days later", "Unos días después")}
            </button>
          </div>
          <Stepper
            t={t}
            label={
              step.when === "due"
                ? t("Days before the due date", "Días antes del vencimiento")
                : t("Days from then", "Días a partir de ese momento")
            }
            value={step.days ?? 0}
            min={0}
            max={60}
            set={(n) => put({ days: n })}
          />
          {step.when === "due" && (
            <small>
              {t(
                "If the message has no date, it reminds you the next day.",
                "Si el correo no trae fecha, te avisa al día siguiente.",
              )}
            </small>
          )}
        </>
      )}
      {dated(step.do) && (
        <>
          <div
            className="flowChips"
            role="group"
            aria-label={t("Calendar alert", "Aviso del calendario")}
          >
            <button
              type="button"
              aria-pressed={
                step.days === undefined && step.minutes === undefined
              }
              onClick={() => put({ days: undefined, minutes: undefined })}
            >
              {t("No alert", "Sin aviso")}
            </button>
            <button
              type="button"
              aria-pressed={step.minutes === 0}
              onClick={() => put({ days: undefined, minutes: 0 })}
            >
              {t("At start", "Al empezar")}
            </button>
            <button
              type="button"
              aria-pressed={step.minutes === 15}
              onClick={() => put({ days: undefined, minutes: 15 })}
            >
              {t("15 min before", "15 min antes")}
            </button>
            <button
              type="button"
              aria-pressed={step.minutes === 60}
              onClick={() => put({ days: undefined, minutes: 60 })}
            >
              {t("1 hour before", "1 hora antes")}
            </button>
            <button
              type="button"
              aria-pressed={step.days === 1}
              onClick={() => put({ days: 1, minutes: undefined })}
            >
              {t("1 day before", "1 día antes")}
            </button>
            <button
              type="button"
              aria-pressed={step.days === 3}
              onClick={() => put({ days: 3, minutes: undefined })}
            >
              {t("3 days before", "3 días antes")}
            </button>
          </div>
          {step.days !== undefined && (
            <Stepper
              t={t}
              label={t("Days before", "Días antes")}
              value={step.days}
              min={0}
              max={28}
              set={(n) => put({ days: n, minutes: undefined })}
            />
          )}
          {step.minutes !== undefined && (
            <Stepper
              t={t}
              label={t("Minutes before", "Minutos antes")}
              value={step.minutes}
              min={0}
              max={40320}
              set={(n) => put({ minutes: n, days: undefined })}
            />
          )}
          <small>
            {t(
              "The date comes from the message. If no clear date is found, it waits in To approve and never invents one.",
              "La fecha sale del correo. Si no está clara, queda en Por aprobar y nunca se inventa.",
            )}
          </small>
        </>
      )}
      {step.do === "reply" && (
        <>
          <label className="flowField">
            {t("What should it say? (optional)", "¿Qué debe decir? (opcional)")}
            <textarea
              rows={3}
              maxLength={400}
              value={step.note ?? ""}
              placeholder={t(
                "Thank them and say I will answer tomorrow",
                "Da las gracias y di que contesto mañana",
              )}
              onChange={(e) =>
                put({ note: e.target.value.replace(/\n/g, " ") || undefined })
              }
            />
          </label>
          <SlotsFields t={t} step={step} put={put} />
          <small>
            {meeting
              ? t(
                  "Prepared for the event’s guests. You review and send it.",
                  "Se prepara para los invitados del evento. Tú la revisas y la envías.",
                )
              : t(
                  "It is never sent by itself. You read it and send it.",
                  "Nunca se envía sola. Tú la lees y la envías.",
                )}
            {!ai &&
              " " +
                t("Without AI it is a fixed text.", "Sin IA es un texto fijo.")}
          </small>
        </>
      )}
      {step.do === "send" && (
        <>
          <Lines
            t={t}
            label={t("Exact text", "Texto exacto")}
            value={step.text}
            set={(text) => put({ text })}
            hint={t(
              "We have received your message…",
              "Hemos recibido tu mensaje…",
            )}
          />
          <small>
            {meeting
              ? t(
                  "It goes word by word to the guests of that event, with your signature.",
                  "Llega palabra por palabra a los invitados de ese evento, con tu firma.",
                )
              : t(
                  "It goes to whoever wrote, word by word and with your signature. At most once a day to each person, and never to automatic mail.",
                  "Llega a quien escribió, palabra por palabra y con tu firma. Como mucho una vez al día a cada persona, y nunca a correos automáticos.",
                )}
          </small>
        </>
      )}
      {(step.do === "forward" || (step.do === "mail" && !meeting)) && (
        <label className="flowField">
          {t("For", "Para")}
          <input
            type="text"
            inputMode="email"
            maxLength={600}
            value={step.to ?? ""}
            aria-invalid={!!step.to?.trim() && !addresses(step.to).length}
            placeholder="nombre@empresa.com"
            onChange={(e) => put({ to: e.target.value })}
          />
        </label>
      )}
      {step.do === "forward" && (
        <>
          <Lines
            t={t}
            label={t("A note above (optional)", "Una nota encima (opcional)")}
            value={step.note}
            max={1000}
            set={(note) => put({ note: note || undefined })}
          />
          <small>
            {t(
              "The whole message goes, with its attachments.",
              "Va el correo entero, con sus adjuntos.",
            )}
          </small>
        </>
      )}
      {step.do === "mail" && (
        <>
          <label className="flowField">
            {t("Subject (optional)", "Asunto (opcional)")}
            <input
              maxLength={200}
              value={step.subject ?? ""}
              placeholder={
                meeting
                  ? t("The title of the event", "El título del evento")
                  : t(
                      "The result and the original subject",
                      "El resultado y el asunto original",
                    )
              }
              onChange={(e) => put({ subject: e.target.value || undefined })}
            />
          </label>
          <Lines
            t={t}
            label={t("Message", "Mensaje")}
            value={step.text}
            set={(text) => put({ text })}
          />
          <SlotsFields t={t} step={step} put={put} />
          <small>
            {meeting
              ? t(
                  "Goes only to the guests of that event, never to anyone else.",
                  "Va solo a los invitados de ese evento, nunca a nadie más.",
                )
              : t(
                  "Below it says who wrote, when and the subject.",
                  "Debajo dice quién escribió, cuándo y el asunto.",
                )}
          </small>
        </>
      )}
      {step.do === "hook" && (
        <>
          <label className="flowField">
            {t("Web address", "Dirección web")}
            <input
              type="url"
              maxLength={1000}
              value={step.url ?? ""}
              aria-invalid={!!step.url?.trim() && !webAddress(step.url)}
              placeholder="https://…/webhook/…"
              onChange={(e) => put({ url: e.target.value })}
            />
          </label>
          <label className="flowCheck">
            <input
              type="checkbox"
              checked={!!step.brief}
              disabled={!ai}
              onChange={(e) => put({ brief: e.target.checked || undefined })}
            />
            {t("Also Clara's summary", "También el resumen de Clara")}
          </label>
          <small>
            {t(
              "In n8n or Make, copy the address of a Webhook that receives POST. It gets sender, subject, date and result. Never the text of the message.",
              "En n8n o Make, copia la dirección de un Webhook que reciba POST. Recibe remitente, asunto, fecha y resultado. Nunca el texto del correo.",
            )}
          </small>
        </>
      )}
      {about && <p className="flowAbout">{about}</p>}
    </>
  );
}
function SlotsFields({
  t,
  step,
  put,
}: {
  t: Tr;
  step: Act;
  put: (more: Partial<Act>) => void;
}) {
  const on = step.slots !== undefined;
  return (
    <div className="flowSlots">
      <label className="flowCheck">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) =>
            put(
              e.target.checked
                ? { slots: 3, duration: 30 }
                : { slots: undefined, duration: undefined },
            )
          }
        />
        {t(
          "Include free calendar times",
          "Incluir huecos libres del calendario",
        )}
      </label>
      {on && (
        <>
          <Stepper
            t={t}
            label={t("Free times to offer", "Huecos libres a ofrecer")}
            value={step.slots ?? 3}
            min={1}
            max={12}
            set={(n) => put({ slots: n })}
          />
          <div
            className="flowChips"
            role="group"
            aria-label={t("Meeting duration", "Duración de cada hueco")}
          >
            {[15, 30, 45, 60].map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={(step.duration ?? 30) === m}
                onClick={() => put({ duration: m })}
              >
                {m} min
              </button>
            ))}
          </div>
          <small>
            {t(
              "Write {{slots}} where you want them, or they go at the end.",
              "Escribe {{huecos}} donde quieras ponerlos, o irán al final.",
            )}
          </small>
        </>
      )}
    </div>
  );
}
function Lines({
  t,
  label,
  value = "",
  max = 4000,
  hint,
  set,
}: {
  t: Tr;
  label: string;
  value?: string;
  max?: number;
  hint?: string;
  set: (v: string) => void;
}) {
  const left = /\[(?:PENDIENTE|PENDING)[^\]]*\]/i.test(value);
  return (
    <label className="flowField">
      {label}
      <textarea
        rows={4}
        maxLength={max}
        value={value}
        placeholder={hint}
        aria-invalid={left}
        onChange={(e) => set(e.target.value)}
      />
      {left && (
        <small className="flowTrouble">
          <CircleAlert />
          {t(
            "Replace what is between brackets",
            "Cambia lo que está entre corchetes",
          )}
        </small>
      )}
    </label>
  );
}
type Shelves = {
  folders?: string[];
  offline: boolean;
  known: (to?: string) => string | undefined;
  made: (path: string) => void;
};
/** The person's folders, asked for only when a step needs them. */
export function useFolders(id: string, needed: boolean): Shelves {
  const [folders, load] = useState<string[]>();
  const [offline, fail] = useState(false);
  useEffect(() => {
    if (!needed || folders) return;
    let alive = true;
    void request<{
      folders: { path: string; role: string; closed?: boolean }[];
    }>("folder", { id, kind: "folders" })
      .then((r) => {
        if (!alive) return;
        fail(false);
        load(
          r.folders
            .filter((f) => !f.closed && f.role === "custom")
            .map((f) => f.path),
        );
      })
      .catch(() => alive && fail(true));
    return () => {
      alive = false;
    };
  }, [id, needed, folders]);
  return {
    folders,
    offline,
    known: (to = "") =>
      folders?.find((f) => f === to) ??
      folders?.find((f) => f.toLowerCase() === to.trim().toLowerCase()) ??
      folders?.find(
        (f) =>
          f.split(/[/.]/).at(-1)?.toLowerCase() === to.trim().toLowerCase(),
      ),
    made: (path) => load((f) => [...(f ?? []), path]),
  };
}
/** The results of a block: their names and how to recognise them. */
export function WayFields({
  t,
  way,
  set,
  remove,
}: {
  t: Tr;
  way: Way;
  set: (w: Way) => void;
  remove?: () => void;
}) {
  return (
    <div className="blockWay">
      <input
        aria-label={t("Name of the result", "Nombre del resultado")}
        maxLength={60}
        value={way.name}
        placeholder={t("Result", "Resultado")}
        onChange={(e) => set({ ...way, name: e.target.value })}
      />
      {remove && (
        <button
          type="button"
          aria-label={t("Remove ", "Quitar ") + way.name}
          title={t("Remove result", "Quitar resultado")}
          onClick={remove}
        >
          <X />
        </button>
      )}
      <textarea
        rows={2}
        aria-label={t("How to recognise it", "Cómo reconocerlo")}
        maxLength={240}
        value={way.hint ?? ""}
        placeholder={t("How to recognise it", "Cómo reconocerlo")}
        onChange={(e) =>
          set({ ...way, hint: e.target.value.replace(/\n/g, " ") })
        }
      />
    </div>
  );
}
