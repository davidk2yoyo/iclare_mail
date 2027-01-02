// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  CircleAlert,
  Copy,
  Hand,
  MessageCircleQuestion,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { request, type Account, type Header } from "./MailConnections";
import { allowAi as settle, errorText, useAi, type Tr } from "./AiSession";
import { isProvider, names } from "./ai-contract";
import { calendar } from "./MailAgent";
import { pendingChats, scopedTool } from "./MailChat";
import { useReplies } from "./MyReplies";
import { Dictation } from "./Dictation";
import { ActionHistory } from "./ActionHistory";
import type { AiPart } from "./AiCenter";
import {
  acts,
  blocks,
  calendarStart,
  checked,
  dated,
  drawn,
  everyone,
  insert,
  isAct,
  isChoice,
  leaves,
  outgoing,
  renumber,
  needsAi,
  reaches,
  readProposal,
  troubles,
  usesAi,
  writes,
  type Choice,
  type Flow,
  type Spot,
} from "./flow";
import { guess, ideas, named, sentence } from "./flow-ideas";
import { FlowEditor, StepIcon, WhenIcon } from "./FlowEditor";
import {
  changeText,
  FlowDetails,
  FlowTrail,
  type FlowEvent,
} from "./FlowTrail";
import { BlockMaker, MyBlocks, SendReview, testBlock } from "./Blocks";
import "./desk.css";
import "./flow.css";

type CalendarUndo = { id: string; stamp: string };
type StudioEvent = FlowEvent & {
  calendarUndo?: CalendarUndo[];
  occurrence?: string;
};
type Job = Flow & {
  id: string;
  paused?: boolean;
  cursor?: { backlog?: boolean };
};
type View = {
  jobs: Job[];
  events: StudioEvent[];
  paused: boolean;
  full?: boolean;
  /** The person's own blocks, the same in all their accounts. */
  blocks?: Choice[];
  /** This account can send. */
  sender?: boolean;
};
type Props = {
  tr: Tr;
  id: string;
  rows: (Header & { a: Account; epoch: string })[];
  open: (
    id: string,
    msg: string,
    epoch: string,
    text?: string,
    place?: { folder: string; subject: string },
  ) => void;
  changed: () => void;
  settings: (part?: AiPart) => void;
  chat: (text: string) => void;
  initialTab?: number;
  filters?: (id: string) => void;
  /** A drawing to start from, chosen on another screen. */
  preset?: Flow;
  /** Words to turn into a drawing, said in the conversation. */
  wish?: string;
};
const today = (e: FlowEvent) =>
  !!e.created &&
  new Date(e.created).toDateString() === new Date().toDateString();

/** Everything that happens by itself in one mailbox, in one place. */
export function Studio({
  initialTab = 0,
  filters,
  preset,
  tr: t,
  rows,
  id,
  open,
  chat,
  changed,
  wish,
  settings,
}: Props) {
  const es = t("en", "es") === "es",
    list = rows.filter((r) => r.a.id === id);
  const [view, show] = useState<View>({ jobs: [], events: [], paused: false }),
    [tab, select] = useState(initialTab),
    [plan, draw] = useState<Flow | undefined>(preset),
    [editing, revise] = useState<string>(),
    [asked, wonder] = useState(""),
    [q, ask] = useState(wish ?? ""),
    [info, say] = useState(""),
    [busy, wait] = useState(false),
    [gone, lose] = useState<string[]>([]),
    [trying, attempt] = useState(false),
    [uid, pick] = useState(""),
    [preview, display] = useState<FlowEvent>(),
    [aiOn, allowAi] = useState(true),
    [daily, cap] = useState(20),
    [making, make] = useState<{ block?: Choice; spot?: Spot }>(),
    [review, ask4] = useState<{ plan: Flow; go: (sends: number) => void }>();
  const { profile, invoke } = useAi();
  const chosen = profile?.routes?.automation ?? profile?.writer;
  const provider = isProvider(chosen) ? chosen : undefined;
  const model = provider ? profile?.models[provider] : undefined;
  const guide = useReplies(id)?.current.rules.rule;
  const top = useRef<HTMLElement>(null),
    /** The drawing as it was opened, to know if there is something to lose. */
    opened = useRef(preset);
  const api = (op: string, extra: object = {}) =>
    request<View>("workflows", { id, op, ...extra });
  useEffect(() => {
    let alive = true;
    const reload = () =>
      void api("list")
        .then((v) => {
          if (alive) show(v);
        })
        .catch(() => {
          if (alive) say(t("Sync the account", "Sincroniza la cuenta"));
        });
    reload();
    const timer = setInterval(reload, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id]);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => say(""), 9000);
    return () => clearTimeout(timer);
  }, [info]);
  useEffect(() => {
    if (wish) void propose(wish);
  }, []);

  const all = plan ? blocks(plan.flow) : [];
  const must = all.some(needsAi),
    helps = all.some(usesAi);
  const withAi = !!provider && helps && (aiOn || must);
  const sender = view.sender !== false;
  const problems = plan ? troubles(plan, !!provider, sender) : [];
  const out = !!plan && acts(plan.flow).some((s) => leaves(s.do));
  const chooses = all.some(isChoice);
  useEffect(() => {
    // A block reads every message. Twenty a day would leave many unread.
    if (chooses) cap((n) => (n === 20 ? 100 : n));
  }, [chooses]);
  const acting = !!plan && acts(plan.flow).some((s) => writes(s.do));
  const empty = !!plan && !acts(plan.flow).length;
  const blocked = empty || problems.length > 0 || gone.length > 0;
  const pending = view.events.filter((e) => e.status === "pending");
  /** Try it on a message it is meant for, not simply on the newest one. */
  const best = useMemo(
    () => plan && (list.find((r) => reaches(plan.flow, r)) ?? list[0])?.id,
    [plan, rows, id],
  );
  const trial = list.find((r) => r.id === (uid || best));

  function edit(p?: Flow, job?: string) {
    opened.current = p;
    draw(p);
    revise(job);
    display(undefined);
    attempt(false);
    pick("");
    wonder("");
    say("");
    lose([]);
    requestAnimationFrame(() =>
      top.current?.scrollIntoView({ block: "start" }),
    );
  }
  function leave() {
    if (
      JSON.stringify(plan) === JSON.stringify(opened.current) ||
      confirm(
        t(
          "Leave without saving the changes?",
          "¿Salir sin guardar los cambios?",
        ),
      )
    )
      edit();
  }
  function redraw(p: Flow) {
    draw(p);
    display(undefined);
  }
  async function propose(words: string) {
    const text = words.trim();
    if (!text) return;
    const local = (note = "") => {
      const { flow, missing } = guess(text, t);
      allowAi(true);
      edit(flow);
      wonder(missing);
      say(note);
    };
    if (!provider || !profile) return local();
    wait(true);
    say("");
    try {
      const p = readProposal(
        JSON.parse(
          await invoke("write", {
            task: "workflow",
            text,
            guide,
            language: es ? "es" : "en",
          }),
        ),
      );
      if (!p)
        return local(
          t(
            "Clara could not draw that. This is a starting point.",
            "Clara no pudo dibujarlo. Este es un punto de partida.",
          ),
        );
      allowAi(true);
      edit(drawn(p, es, text));
      wonder(p.missing);
    } catch (e) {
      say(errorText(e, t));
    } finally {
      wait(false);
    }
  }
  /** Ask for the one approval when something would leave by itself. */
  function consent(p: Flow, go: (more: object) => void) {
    if (!p.auto || !outgoing(p.flow).length) return go({});
    // On screen goes exactly what the service will keep and send.
    const exact = checked({
      ...p,
      ai: p.ai ?? { provider: "x", model: "x", daily: 1 },
    });
    const sends = outgoing(exact.flow);
    ask4({
      plan: exact,
      go: (most) => {
        ask4(undefined);
        go({ sends, most });
      },
    });
  }
  async function keep(block: Choice) {
    show(await api("block", { block }));
  }
  async function run(op: string, extra: object = {}, most?: number) {
    if (busy) return;
    wait(true);
    say("");
    try {
      if (
        ["create", "update", "preview", "once"].includes(op) &&
        withAi &&
        provider &&
        !(await settle(provider))
      ) {
        say(errorText(Error("consent"), t));
        return;
      }
      const data = {
        ...(op === "update" ? { job: editing } : {}),
        ...(plan
          ? {
              plan: {
                ...plan,
                name: named(plan, t).slice(0, 80),
                auto: (acting && plan.auto) || undefined,
                ...(most ? { sends: most } : {}),
                ai: withAi
                  ? { provider, model, daily, revision: profile?.revision }
                  : undefined,
              },
              message: trial?.id,
              epoch: trial?.epoch,
            }
          : {}),
        confirm: true,
        ...extra,
      };
      if (op === "preview") {
        display(undefined);
        display(await request<FlowEvent>("workflows", { id, op, ...data }));
        return;
      }
      show(await api(op, data));
      if (op === "approve" || op === "undo") changed();
      if (op === "undo")
        say(t("Removed from calendar", "Quitado del calendario"));
      if (["create", "update", "once"].includes(op)) {
        edit();
        select(op === "once" ? 2 : 0);
        say(
          op === "once"
            ? t("Done. This is the result.", "Hecho. Este es el resultado.")
            : t("Saved", "Guardado"),
        );
      }
    } catch (e) {
      say(
        e instanceof Error && e.message.startsWith("ai:")
          ? errorText(Error(e.message.slice(3)), t)
          : op === "undo"
            ? t(
                "Could not undo it. The calendar entry may have been edited.",
                "No se pudo deshacer. Puede que ya hayas cambiado el evento en el calendario.",
              )
            : op === "approve"
              ? t(
                  "It could not be completed. Check what is still waiting.",
                  "No se pudo completar. Revisa lo que sigue esperando.",
                )
              : t(
                  "Check the account and the folder. Refresh before continuing.",
                  "Revisa la cuenta y la carpeta. Actualiza antes de continuar.",
                ),
      );
      void api("list").then(show, () => {});
    } finally {
      wait(false);
    }
  }
  function save(paused: boolean) {
    if (
      !paused &&
      plan &&
      everyone(plan) &&
      !confirm(
        t(
          "This will apply to every message that arrives. Turn it on?",
          "Esto se aplicará a todos los correos que lleguen. ¿Activarlo?",
        ),
      )
    )
      return;
    const go = (more: { sends?: object[]; most?: number }) =>
      void run(
        editing ? "update" : "create",
        { paused, sends: more.sends },
        more.most,
      );
    if (paused || !plan) go({});
    else consent(plan, go);
  }
  const toEdit = (j: Job, copy = false) => {
    const { id, paused, ai, cursor, ...base } = j;
    allowAi(!!ai);
    cap(ai?.daily ?? 20);
    edit(
      {
        ...base,
        flow: copy ? renumber(base.flow) : base.flow,
        auto: copy ? false : base.auto,
        ...(copy
          ? {
              name: (named(base, t) + " " + t("(copy)", "(copia)")).slice(-80),
            }
          : {}),
      },
      copy ? undefined : id,
    );
  };
  const state: Record<string, string> = {
    queued: t("Waiting to be read", "En cola de lectura"),
    reading: t("Reading…", "Leyendo…"),
    failed: t("Could not finish", "No se pudo terminar"),
    interrupted: t("It was interrupted", "Se interrumpió"),
    pending: t("Waiting for you", "Te espera"),
    uncertain: t(
      "Check it in your mail. It will not be repeated.",
      "Compruébalo en tu correo. No se repetirá.",
    ),
    done: t("Done", "Listo"),
    dismissed: t("Closed", "Cerrado"),
    verified: t("Checked by you", "Revisado por ti"),
    paused: t("Paused", "En pausa"),
  };

  const editor = plan && (
    <div className="flowEditor">
      <div className="flowTop">
        <button type="button" className="flowBack" onClick={leave}>
          <ArrowLeft />
          {t("Automations", "Automatizaciones")}
        </button>
        <input
          className="flowName"
          aria-label={t("Automation name", "Nombre de la automatización")}
          maxLength={80}
          value={plan.name ?? ""}
          placeholder={named(plan, t)}
          onChange={(e) => draw({ ...plan, name: e.target.value })}
        />
        <button
          type="button"
          className="outline"
          aria-expanded={trying}
          disabled={blocked || !list.length || calendarStart(plan.when)}
          title={
            calendarStart(plan.when)
              ? t(
                  "Calendar starts run on your calendar events",
                  "Los inicios de calendario actúan sobre tus eventos",
                )
              : undefined
          }
          onClick={() => {
            attempt(!trying);
            display(undefined);
          }}
        >
          <Play />
          {t("Test with a message", "Probar con un correo")}
        </button>
      </div>
      {asked && (
        <p className="flowAsked" role="note">
          <MessageCircleQuestion />
          <span>
            <b>{t("Missing:", "Falta:")}</b> {asked}
          </span>
          <button
            type="button"
            aria-label={t("Hide", "Ocultar")}
            onClick={() => wonder("")}
          >
            {t("Got it", "Entendido")}
          </button>
        </p>
      )}
      {trying && (
        <div className="flowTry">
          <label>
            {t("Message to test", "Correo de prueba")}
            <select
              value={trial?.id}
              onChange={(e) => {
                pick(e.target.value);
                display(undefined);
              }}
            >
              {list.slice(0, 100).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.from} · {r.subject || t("No subject", "Sin asunto")}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={!trial || blocked}
            onClick={() => void run("preview")}
          >
            {busy ? t("Testing…", "Probando…") : t("Test", "Probar")}
          </button>
          <small>
            {t("Nothing changes in your mail.", "No cambia nada en tu correo.")}
          </small>
          {preview && (
            <div className="flowResult" role="status">
              <b>
                {preview.trail?.some((m) => m.do)
                  ? t("This is what would happen", "Esto es lo que pasaría")
                  : t(
                      "With this message it would do nothing",
                      "Con este correo no haría nada",
                    )}
              </b>
              <FlowDetails event={preview} t={t} trial />
              {preview.matches && preview.trail?.some((m) => m.do) && (
                <button
                  type="button"
                  disabled={busy || view.paused}
                  onClick={() =>
                    plan &&
                    consent(
                      plan,
                      (more: { sends?: object[]; most?: number }) =>
                        void run("once", { sends: more.sends }, more.most),
                    )
                  }
                >
                  {t(
                    "Do it now with this message",
                    "Hacerlo ya con este correo",
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <FlowEditor
        key={editing ?? "new"}
        t={t}
        id={id}
        plan={plan}
        set={redraw}
        problems={problems}
        trail={preview?.trail}
        senders={[...new Set(list.map((r) => r.sender || r.from))]
          .filter(Boolean)
          .slice(0, 60)}
        labels={view.jobs
          .flatMap((j) => acts(j.flow))
          .filter((s) => s.do === "label")
          .map((s) => s.to!)}
        ai={!!provider}
        settings={() => settings()}
        own={view.blocks ?? []}
        create={(spot) => make({ spot })}
        keep={(block) =>
          void keep(renumber([block])[0] as Choice).then(
            () => say(t("Saved in My blocks", "Guardado en Mis bloques")),
            () =>
              say(
                t(
                  "Complete the block before saving it",
                  "Completa el bloque antes de guardarlo",
                ),
              ),
          )
        }
        missing={(x) =>
          lose((old) => (old.join("\n") === x.join("\n") ? old : x))
        }
      />
      {acting && (
        <div
          className="flowTrust"
          role="group"
          aria-label={t(
            "Before changing my mail",
            "Antes de cambiar mi correo",
          )}
        >
          <button
            type="button"
            aria-pressed={!plan.auto}
            onClick={() => draw({ ...plan, auto: undefined })}
          >
            <Hand />
            <span>
              {t("Ask me first", "Preguntarme antes")}
              <small>
                {t("It waits for my yes", "Espera a que yo diga que sí")}
              </small>
            </span>
          </button>
          <button
            type="button"
            aria-pressed={!!plan.auto}
            onClick={() => draw({ ...plan, auto: true })}
          >
            <Zap />
            <span>
              {t("Do it alone", "Hacerlo sola")}
              <small>
                {out
                  ? t(
                      "I approve the texts when I turn it on",
                      "Apruebo los textos al activarla",
                    )
                  : t("I can undo it", "Lo puedo deshacer")}
              </small>
            </span>
          </button>
        </div>
      )}
      {helps && provider && (
        <details className="flowMore">
          <summary>
            {t("Clara in this automation", "Clara en esta automatización")}
          </summary>
          <label className="flowCheck">
            <input
              type="checkbox"
              checked={aiOn || must}
              disabled={must}
              onChange={(e) => {
                allowAi(e.target.checked);
                display(undefined);
              }}
            />
            {t("Read with ", "Leer con ")}
            {names[provider]} · {model}
          </label>
          {withAi && (
            <>
              <label>
                {t("Readings per day, at most", "Lecturas al día, como mucho")}
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={daily}
                  onChange={(e) =>
                    cap(
                      Math.min(
                        100,
                        Math.max(1, Math.round(+e.target.value) || 1),
                      ),
                    )
                  }
                />
              </label>
              <label>
                {t(
                  "Something Clara should know (optional)",
                  "Algo que Clara deba saber (opcional)",
                )}
                <input
                  maxLength={600}
                  value={plan.instructions ?? ""}
                  onChange={(e) =>
                    redraw({ ...plan, instructions: e.target.value })
                  }
                />
              </label>
            </>
          )}
        </details>
      )}
      <div className="flowSave">
        <small>
          {empty
            ? t("Add at least one step.", "Añade al menos un paso.")
            : blocked
              ? t(
                  "Complete the marked blocks.",
                  "Completa los bloques marcados.",
                )
              : withAi &&
                  plan.when.on === "schedule" &&
                  all.some((s) => isAct(s) && s.do === "report")
                ? t(
                    "Senders and subjects are sent to ",
                    "Se envían remitentes y asuntos a ",
                  ) + names[provider!]
                : withAi
                  ? t(
                      "Each message that applies is sent to ",
                      "Cada correo que cumpla se envía a ",
                    ) +
                    names[provider!] +
                    t(
                      ", with its cost: sender, subject, text",
                      ", con su coste: remitente, asunto, texto",
                    ) +
                    (all.some((s) => isAct(s) && s.do === "extract")
                      ? t(" and first PDF", " y primer PDF")
                      : "") +
                    (all.some((s) => isAct(s) && s.do === "sort")
                      ? t(
                          ", and your folder names",
                          ", y los nombres de tus carpetas",
                        )
                      : "") +
                    "."
                  : out
                    ? t(
                        "Only what you wrote is sent, to whom you chose.",
                        "Solo sale lo que escribiste, a quien elegiste.",
                      )
                    : t(
                        "Nothing leaves this computer.",
                        "No sale nada de este equipo.",
                      )}
        </small>
        {!editing && (
          <button
            type="button"
            className="outline"
            disabled={busy || blocked}
            onClick={() => save(true)}
          >
            {t("Save switched off", "Guardar en pausa")}
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={busy || blocked}
          onClick={() => save(false)}
        >
          {editing
            ? t("Save changes", "Guardar cambios")
            : t("Turn on", "Activar")}
        </button>
      </div>
    </div>
  );

  const card = (j: Job) => {
    const mine = view.events.filter((e) => e.job === j.id);
    const count = mine.filter((e) => today(e) && !e.idle).length,
      waiting = mine.filter((e) => e.status === "pending").length;
    const on = !j.paused && !view.paused;
    const stale =
      j.ai &&
      (j.ai.provider !== provider ||
        j.ai.model !== model ||
        (j.ai.revision
          ? j.ai.revision !== profile?.revision
          : profile?.independent));
    const steps = acts(j.flow);
    return (
      <li key={j.id} className="flowCard" data-on={on || undefined}>
        <button
          type="button"
          className="flowCardMain"
          onClick={() => toEdit(j)}
          aria-label={t("Edit ", "Editar ") + named(j, t)}
        >
          <span className="flowIcons" aria-hidden="true">
            <WhenIcon on={j.when.on} />
            {steps.slice(0, 3).map((s) => (
              <StepIcon key={s.id} step={s} />
            ))}
            {steps.length > 3 && <small>+{steps.length - 3}</small>}
          </span>
          <b>{named(j, t)}</b>
          <span className="flowSaid">{sentence(j, t)}</span>
        </button>
        <button
          type="button"
          role="switch"
          className="flowSwitch"
          aria-checked={!j.paused}
          aria-label={named(j, t)}
          disabled={busy}
          onClick={() =>
            j.paused
              ? // Its daily maximum is the one it was saved with.
                consent(
                  j,
                  (more: { sends?: object[] }) =>
                    void run("enable", { job: j.id, sends: more.sends }),
                )
              : void run("disable", { job: j.id })
          }
        >
          <span />
        </button>
        <div className="flowCardFoot">
          <small>
            {on
              ? count
                ? t("Today: ", "Hoy: ") +
                  count +
                  (count === 1
                    ? t(" message", " correo")
                    : t(" messages", " correos"))
                : t("Nothing yet today", "Hoy, nada todavía")
              : t("Paused", "En pausa")}
            {j.auto
              ? t(" · Acts alone", " · Actúa sola")
              : steps.some((s) => writes(s.do))
                ? t(" · Asks first", " · Pregunta antes")
                : ""}
            {j.cursor?.backlog &&
              t(" · More on the next sync", " · Quedan más para la próxima")}
          </small>
          {waiting > 0 && (
            <button
              type="button"
              className="flowWaiting"
              onClick={() => select(1)}
            >
              {waiting} {t("to approve", "por aprobar")}
            </button>
          )}
          {stale && (
            <button
              type="button"
              className="flowWaiting"
              onClick={() => toEdit(j)}
            >
              <CircleAlert />
              {t(
                "Your AI changed: review and save",
                "Tu IA cambió: revísala y guarda",
              )}
            </button>
          )}
          <span className="flowTools">
            {(
              [
                [Pencil, t("Edit", "Editar"), () => toEdit(j)],
                [Copy, t("Duplicate", "Duplicar"), () => toEdit(j, true)],
                [
                  Trash2,
                  t("Remove", "Quitar"),
                  () => {
                    if (
                      confirm(
                        t(
                          "Remove this automation and what it left pending?",
                          "¿Quitar esta automatización y lo que dejó pendiente?",
                        ),
                      )
                    )
                      void run("remove", { job: j.id });
                  },
                ],
              ] as const
            ).map(([Icon, label, act]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                disabled={busy}
                onClick={act}
              >
                <Icon />
              </button>
            ))}
          </span>
        </div>
      </li>
    );
  };

  const home = (
    <>
      <form
        className="deskAsk flowAsk"
        onSubmit={(e) => {
          e.preventDefault();
          void propose(q);
        }}
      >
        <label>
          {t("What should happen by itself?", "¿Qué quieres que se haga solo?")}
          <input
            value={q}
            maxLength={600}
            onChange={(e) => ask(e.target.value)}
            placeholder={t(
              "When an invoice arrives, keep it in Payments and remind me…",
              "Cuando llegue una factura, guárdala en Pagos y avísame…",
            )}
          />
        </label>
        <Dictation
          tr={t}
          insert={(s) => ask((v) => [v, s].filter(Boolean).join(" "))}
        />
        <button
          className="primary"
          disabled={busy || !q.trim()}
          aria-label={t("Draw it", "Dibujarlo")}
        >
          <ArrowUp />
        </button>
      </form>
      {provider ? null : (
        <p className="flowNote">
          {t(
            "Without AI only the usual requests are understood.",
            "Sin IA solo se entienden las peticiones habituales.",
          )}{" "}
          <button type="button" onClick={() => settings()}>
            {t("Connect my AI", "Conectar mi IA")}
          </button>
        </p>
      )}
      {view.jobs.length > 0 && (
        <>
          <h3>{t("Working for you", "Trabajando para ti")}</h3>
          <ul className="flowList">{view.jobs.map(card)}</ul>
        </>
      )}
      <MyBlocks
        t={t}
        list={view.blocks ?? []}
        use={(b) => {
          allowAi(true);
          edit({
            es,
            name: b.pick.name,
            when: { on: "arrival" },
            flow: renumber([b]),
          });
        }}
        edit={(block) => make({ block })}
        remove={(block) => {
          if (
            confirm(
              t(
                "Delete this block? Automations that already use it keep working.",
                "¿Borrar este bloque? Las automatizaciones que ya lo usan siguen igual.",
              ),
            )
          )
            void run("unblock", { block: { id: block.id } });
        }}
      />
      <h3>
        {view.jobs.length
          ? t("Add another", "Añade otra")
          : t("Start with one of these", "Empieza con una de estas")}
      </h3>
      <div className="flowIdeas">
        {ideas(t).map((x) => (
          <button
            key={x.key}
            type="button"
            onClick={() => {
              allowAi(true);
              edit(x.make());
            }}
          >
            <img src={"/brand/" + x.icon + ".svg"} alt="" />
            <span>
              <b>{x.title}</b>
              <small>
                {x.note}
                {x.ai && !provider && t(" · Needs AI", " · Necesita IA")}
              </small>
            </span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => edit({ es, when: { on: "arrival" }, flow: [] })}
        >
          <span className="flowBlank">
            <Plus />
          </span>
          <span>
            <b>{t("Start from scratch", "Empezar de cero")}</b>
            <small>{t("Block by block", "Bloque a bloque")}</small>
          </span>
        </button>
      </div>
    </>
  );

  const task = (e: StudioEvent) => {
    const paused = view.jobs.some((j) => j.id === e.job && j.paused);
    const go = (text?: string) =>
      e.place
        ? open(id, e.place.message, e.place.epoch, text, {
            folder: e.place.folder,
            subject: e.subject,
          })
        : open(id, e.message, e.epoch, text);
    const calendarReason =
      e.reason === "date"
        ? t(
            "No clear date was found in this message, so nothing was added to the calendar. You can add it yourself or try again.",
            "No se encontró una fecha clara en este correo, así que no se añadió nada al calendario. Puedes crearlo a mano o reintentar.",
          )
        : e.reason === "slots"
          ? t(
              "Could not read your free times right now. Try again when the calendar is ready.",
              "No se pudieron consultar tus huecos libres ahora mismo. Reintenta cuando el calendario esté listo.",
            )
          : e.reason === "guests"
            ? t(
                "This event had no guests (or too many) to write to, so nothing was sent.",
                "Este evento no tenía invitados (o tenía demasiados) a los que escribir, así que no se envió nada.",
              )
            : "";
    const detailEvent = calendarReason ? { ...e, reason: undefined } : e;
    const shownChanges = (e.changes ?? []).filter(
      (c) => dated(c.do) || (!leaves(c.do) && (c.subject || c.text)),
    );
    const mailSubjects = (e.changes ?? []).filter(
      (c) => leaves(c.do) && c.subject,
    );
    const canRetry =
      ["failed", "interrupted", "paused"].includes(e.status) ||
      (e.status === "pending" && ["date", "slots"].includes(e.reason ?? ""));
    return (
      <div key={e.key} className="deskCard flowTask" data-status={e.status}>
        <div className="flowTaskHead">
          {e.message ? (
            <button type="button" className="deskLink" onClick={() => go()}>
              {e.subject || t("No subject", "Sin asunto")}
              <ChevronRight />
            </button>
          ) : (
            <span className="flowTaskTitle">
              {e.subject || t("Calendar event", "Evento del calendario")}
            </span>
          )}
          <small>
            {e.name && e.name + " · "}
            {e.created &&
              new Date(e.created).toLocaleString(es ? "es" : "en", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
          </small>
          <b>{state[e.status]}</b>
        </div>
        <FlowDetails event={detailEvent} t={t} />
        {calendarReason && (
          <p className="flowReasonNote" role="note">
            <CircleAlert aria-hidden="true" />
            <span>{calendarReason}</span>
          </p>
        )}
        {shownChanges.length > 0 && (
          <div className="flowChanges">
            {shownChanges.map((c, idx) => (
              <div key={c.id ?? c.do + idx} className="flowChangeCard">
                <StepIcon step={{ id: c.id ?? String(idx), ...c }} />
                <div>
                  <b>{changeText(c, t)}</b>
                  {c.subject && (
                    <span className="flowChangeSub">{c.subject}</span>
                  )}
                  {c.text && <small>{c.text}</small>}
                </div>
              </div>
            ))}
          </div>
        )}
        {mailSubjects.length > 0 && (
          <div className="flowChangeSubjects">
            {mailSubjects.map((c, idx) => (
              <small key={c.id ?? "s" + idx}>
                <b>{t("Subject", "Asunto")}:</b> {c.subject}
              </small>
            ))}
          </div>
        )}
        {e.sources && (
          <details>
            <summary>{t("Messages included", "Correos incluidos")}</summary>
            {e.sources.map((r) => (
              <button
                className="deskLink"
                key={r.id}
                onClick={() => open(id, r.id, e.epoch)}
              >
                {r.subject}
                <ChevronRight />
              </button>
            ))}
          </details>
        )}
        <div className="deskLine">
          {e.status === "pending" && e.draft && (
            <button className="primary" onClick={() => go(e.draft)}>
              {t("Review reply", "Revisar respuesta")}
            </button>
          )}
          {e.status === "pending" && !!e.changes?.length && (
            <button
              disabled={busy || view.paused || paused}
              className={e.draft ? "" : "primary"}
              onClick={() =>
                run("approve", {
                  key: e.key,
                  changes: e.changes!.map(
                    ({
                      do: d,
                      to,
                      text,
                      note,
                      subject,
                      url,
                      brief,
                      slots,
                      duration,
                    }) => ({
                      do: d,
                      to,
                      text,
                      note,
                      subject,
                      url,
                      brief,
                      slots,
                      duration,
                    }),
                  ),
                })
              }
            >
              {t("Approve", "Aprobar")}:{" "}
              {e.changes.map((c) => changeText(c, t)).join(" + ")}
            </button>
          )}
          {e.status === "uncertain" && (
            <button
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    t(
                      "Have you checked the result in your mail? This closes the task without repeating it.",
                      "¿Comprobaste el resultado en tu correo? Se cerrará la tarea sin repetirla.",
                    ),
                  )
                )
                  void run("acknowledge", { key: e.key });
              }}
            >
              {t("Mark as checked", "Marcar como revisada")}
            </button>
          )}
          {canRetry && (
            <button
              disabled={busy || view.paused}
              onClick={() => run("retry", { key: e.key })}
            >
              {t("Try again", "Reintentar")}
            </button>
          )}
          {!!e.calendarUndo?.length && e.status !== "dismissed" && (
            <button
              disabled={busy}
              onClick={() => void run("undo", { key: e.key })}
            >
              {e.actions?.length
                ? t("Undo calendar", "Deshacer calendario")
                : t("Undo", "Deshacer")}
            </button>
          )}
          {!!e.actions?.length && e.status !== "dismissed" && (
            <button
              disabled={busy}
              onClick={async () => {
                wait(true);
                try {
                  for (const action of [...e.actions!].reverse())
                    await scopedTool(id)("undo_action", { action });
                  show(await api("dismiss", { key: e.key }));
                  changed();
                  say(t("Undone", "Deshecho"));
                } catch {
                  say(
                    t(
                      "It could not be undone. The message may have moved.",
                      "No se pudo deshacer. Puede que el correo ya no esté ahí.",
                    ),
                  );
                } finally {
                  wait(false);
                }
              }}
            >
              {t("Undo", "Deshacer")}
            </button>
          )}
          {e.at && (
            <button onClick={() => calendar(t, crypto.randomUUID(), e.at)}>
              {t("Add to calendar", "Llevar al calendario")}
            </button>
          )}
          {["done", "pending", "failed"].includes(e.status) && (
            <button onClick={() => run("dismiss", { key: e.key })}>
              {t("Close task", "Cerrar tarea")}
            </button>
          )}
        </div>
      </div>
    );
  };
  const idle = view.events.filter((e) => e.idle && e.status === "done");
  const shown =
    tab === 1 ? pending : view.events.filter((e) => !idle.includes(e));
  if (making)
    return (
      <section className="flows">
        <BlockMaker
          t={t}
          id={id}
          start={making.block}
          rows={list}
          labels={[]}
          ai={!!provider}
          sender={sender}
          settings={() => settings()}
          placing={!!making.spot}
          close={() => make(undefined)}
          trial={async (b, message) => {
            if (!provider || !(await settle(provider))) throw Error("consent");
            return testBlock(
              id,
              {
                es,
                when: { on: "arrival" },
                flow: [b],
                ai: {
                  provider,
                  model: model!,
                  daily: 100,
                  revision: profile?.revision,
                },
              },
              message,
              list.find((r) => r.id === message)!.epoch,
            );
          }}
          save={async (b) => {
            await keep(b);
            if (making.spot && plan)
              redraw({
                ...plan,
                flow: insert(plan.flow, making.spot, renumber([b])[0]),
              });
            make(undefined);
            say(t("Saved in My blocks", "Guardado en Mis bloques"));
          }}
        />
      </section>
    );
  return (
    <section ref={top} className="flows">
      {review && (
        <SendReview
          t={t}
          plan={review.plan}
          cancel={() => ask4(undefined)}
          approve={review.go}
        />
      )}
      {!plan && filters && (
        <button className="outline" onClick={() => filters(id)}>
          {t("Manage mailbox filters", "Gestionar filtros de correo")}
        </button>
      )}
      {!plan && (
        <div className="flowViews">
          {[
            t("My automations", "Mis automatizaciones"),
            t("To approve", "Por aprobar") + " · " + pending.length,
            t("Activity", "Actividad"),
          ].map((v, i) => (
            <button key={v} aria-pressed={tab === i} onClick={() => select(i)}>
              {v}
            </button>
          ))}
        </div>
      )}
      {view.full && (
        <p role="alert">
          {t(
            "Activity is full and some messages were skipped. Close pending tasks.",
            "La actividad está llena y quedaron correos sin procesar. Cierra tareas pendientes.",
          )}
        </p>
      )}
      {plan ? (
        editor
      ) : !tab ? (
        home
      ) : (
        <>
          {tab === 1 && pendingChats(id) > 0 && (
            <button className="deskLink" onClick={() => chat("")}>
              {t("Review in Clara", "Revisar en Clara")} · {pendingChats(id)}{" "}
              <ChevronRight />
            </button>
          )}
          {!shown.length && (
            <p>
              {tab === 1
                ? t("Nothing is waiting for you.", "No hay nada esperándote.")
                : t(
                    "What your automations do will appear here.",
                    "Aquí verás lo que hagan tus automatizaciones.",
                  )}
            </p>
          )}
          {shown.map(task)}
          {tab === 2 && idle.length > 0 && (
            <details className="flowQuiet">
              <summary>
                {idle.length}{" "}
                {t(
                  "messages checked, with nothing to do",
                  "correos revisados sin nada que hacer",
                )}
              </summary>
              {idle.slice(0, 50).map((e) => (
                <div key={e.key}>
                  <small>{e.subject}</small>
                  <FlowTrail event={e} t={t} />
                </div>
              ))}
            </details>
          )}
          {tab === 2 && <ActionHistory id={id} t={t} changed={changed} />}
        </>
      )}
      <p role="status" className="flowInfo">
        {busy ? t("One moment…", "Un momento…") : info}
      </p>
      {!plan && (
        <div className="deskLine">
          <small>
            {t(
              "They work while the app is open.",
              "Funcionan mientras la aplicación está abierta.",
            )}
          </small>
          {(view.jobs.length > 0 || view.paused) && (
            <button onClick={() => run(view.paused ? "resume" : "pause")}>
              {view.paused ? <Play /> : <Pause />}
              {view.paused
                ? t("Resume all", "Reanudar todo")
                : t("Pause all", "Pausar todo")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
