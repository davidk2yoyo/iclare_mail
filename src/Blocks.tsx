// SPDX-License-Identifier: Apache-2.0
// Blocks made by the person: what Clara should tell apart, in their own words,
// and what is done with each result. Clara only chooses. Everything that is
// sent, and to whom, is on screen and written by the person.
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { request, type Account, type Header } from "./MailConnections";
import { errorText, useAi, type Tr } from "./AiSession";
import { Dictation } from "./Dictation";
import {
  acts,
  blocks,
  drawnBlock,
  fresh,
  isAct,
  leaves,
  limits,
  outgoing,
  readBlock,
  troubles,
  type Act,
  type Choice,
  type Do,
  type Flow,
  type Way,
} from "./flow";
import { actText, blockIdeas } from "./flow-ideas";
import {
  ActFields,
  blockIcons,
  StepIcon,
  troubleText,
  useFolders,
  WayFields,
} from "./FlowEditor";
import { FlowDetails, type FlowEvent } from "./FlowTrail";

const offered: Do[] = [
  "reply",
  "send",
  "forward",
  "mail",
  "hook",
  "move",
  "archive",
  "label",
  "star",
  "read",
  "remind",
  "summary",
];
const places = ["move", "archive", "sort"];
const blank = (): Choice => ({
  id: fresh(),
  pick: { name: "", icon: "spark", prompt: "" },
  ways: [{ id: fresh(), name: "", steps: [] }],
});
const made = (d: Do): Act => ({
  id: fresh(),
  do: d,
  ...(["move", "label", "forward", "mail"].includes(d) ? { to: "" } : {}),
  ...(["send", "mail"].includes(d) ? { text: "" } : {}),
  ...(d === "hook" ? { url: "" } : {}),
  ...(d === "remind" ? { when: "later" as const, days: 1 } : {}),
});
const sends = (b: Choice) => acts([b]).some((s) => leaves(s.do));

export function BlockMaker({
  t,
  id,
  start,
  rows,
  labels,
  ai,
  sender,
  settings,
  trial,
  save,
  close,
  placing,
}: {
  t: Tr;
  id: string;
  start?: Choice;
  rows: (Header & { a: Account; epoch: string })[];
  labels: string[];
  ai: boolean;
  sender: boolean;
  settings: () => void;
  /** What the block would do with one message, without doing it. */
  trial: (b: Choice, message: string) => Promise<FlowEvent>;
  save: (b: Choice) => Promise<void>;
  close: () => void;
  /** It goes into the drawing once it is kept. */
  placing: boolean;
}) {
  const [block, set] = useState<Choice>(() => start ?? blank()),
    [busy, wait] = useState(""),
    [info, say] = useState(""),
    [message, pick] = useState(""),
    [seen, show] = useState<FlowEvent>(),
    [open, unfold] = useState<string>();
  const { invoke } = useAi();
  const root = useRef<HTMLDivElement>(null),
    first = useRef(JSON.stringify(block)),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    root.current?.scrollIntoView({ block: "start" });
    return () => {
      alive.current = false;
    };
  }, []);
  const shelves = useFolders(
    id,
    acts([block]).some((s) => s.do === "move"),
  );
  const plan: Flow = {
    es: t("en", "es") === "es",
    when: { on: "arrival" },
    flow: [block],
  };
  const problems = troubles(plan, ai, sender);
  const gone = (s: Act) =>
    s.do === "move" && !!s.to && !!shelves.folders && !shelves.known(s.to);
  // Without AI or sending the block can be kept. It says so when it is used.
  const blocked = problems.some((x) => !["ai", "sender"].includes(x.code));
  const change = (b: Choice) => {
    set(b);
    show(undefined);
    say("");
  };
  const ways = (next: Way[]) => change({ ...block, ways: next });
  const put = (w: Way) => ways(block.ways.map((x) => (x.id === w.id ? w : x)));
  const changed = () => JSON.stringify(block) !== first.current;
  const sure = (question: string) => !changed() || confirm(question);

  async function understand() {
    wait("read");
    say("");
    try {
      const p = readBlock(
        JSON.parse(
          await invoke("write", {
            task: "block",
            text: block.pick.prompt!.trim(),
            language: plan.es ? "es" : "en",
          }),
        ),
      );
      if (!alive.current) return;
      if (!p) throw Error("unusable");
      const next = drawnBlock(p, block.pick.prompt!.trim(), block.pick.icon);
      change({
        ...next,
        id: block.id,
        pick: { ...next.pick, name: block.pick.name.trim() || next.pick.name },
      });
    } catch (e) {
      if (alive.current) say(errorText(e, t));
    } finally {
      if (alive.current) wait("");
    }
  }
  async function test() {
    const row = rows.find((r) => r.id === message) ?? rows[0];
    if (!row) return;
    wait("test");
    say("");
    show(undefined);
    try {
      const r = await trial(block, row.id);
      if (alive.current) show(r);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (alive.current)
        say(errorText(Error(code.startsWith("ai:") ? code.slice(3) : code), t));
    } finally {
      if (alive.current) wait("");
    }
  }
  async function keep() {
    wait("save");
    try {
      await save({
        ...block,
        pick: { ...block.pick, name: block.pick.name.trim() },
      });
    } catch {
      if (alive.current) {
        say(t("It could not be saved", "No se pudo guardar"));
        wait("");
      }
    }
  }
  const trouble = (key: string) =>
    problems.find((x) => x.id === key && x.code !== "sender")?.code;

  return (
    <div className="blockMaker" ref={root}>
      <div className="flowTop">
        <button
          type="button"
          className="flowBack"
          onClick={() => {
            if (
              sure(
                t(
                  "Leave without saving the block?",
                  "¿Salir sin guardar el bloque?",
                ),
              )
            )
              close();
          }}
        >
          <ArrowLeft />
          {t("Back", "Volver")}
        </button>
        <h3>
          {start
            ? t("Edit block", "Editar bloque")
            : t("Create a block", "Crear un bloque")}
        </h3>
      </div>
      {!start && (
        <div
          className="blockIdeas"
          role="group"
          aria-label={t("Examples to adapt", "Ejemplos para adaptar")}
        >
          {blockIdeas(t).map((x) => {
            const b = x.make();
            return (
              <button
                key={b.pick.name}
                type="button"
                aria-pressed={
                  block.pick.icon === b.pick.icon && !!block.pick.name
                }
                onClick={() => {
                  if (
                    !sure(
                      t(
                        "It replaces what is here. Continue?",
                        "Sustituye lo que hay aquí. ¿Seguir?",
                      ),
                    )
                  )
                    return;
                  first.current = JSON.stringify(b);
                  change(b);
                }}
              >
                <StepIcon step={b} />
                <span>
                  <b>{b.pick.name}</b>
                  <small>{x.note}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="blockColumns">
        <div className="blockCard">
          <label className="flowField">
            {t("Name of the block", "Nombre del bloque")}
            <input
              maxLength={60}
              value={block.pick.name}
              placeholder={t(
                "e.g. Customer service",
                "Por ejemplo, Servicio al cliente",
              )}
              onChange={(e) =>
                change({
                  ...block,
                  pick: { ...block.pick, name: e.target.value },
                })
              }
            />
          </label>
          <div
            className="blockIcons"
            role="group"
            aria-label={t("Icon", "Icono")}
          >
            {Object.keys(blockIcons).map((icon) => (
              <button
                key={icon}
                type="button"
                aria-pressed={block.pick.icon === icon}
                aria-label={t("Icon ", "Icono ") + icon}
                onClick={() =>
                  change({ ...block, pick: { ...block.pick, icon } })
                }
              >
                <StepIcon step={{ ...block, pick: { name: "", icon } }} />
              </button>
            ))}
          </div>
          <label className="flowField">
            {t("What should Clara do?", "¿Qué debe hacer Clara?")}
            <textarea
              rows={6}
              maxLength={800}
              value={block.pick.prompt}
              placeholder={t(
                "Sort the mail from customers. If it is a complaint, star it, forward it to name@company.com and prepare an apology. If they only say thanks, archive it.",
                "Clasifica los correos de clientes. Si es un reclamo, destácalo, reenvíalo a nombre@empresa.com y prepara una disculpa. Si solo dan las gracias, archívalo.",
              )}
              onChange={(e) =>
                change({
                  ...block,
                  pick: {
                    ...block.pick,
                    prompt: e.target.value.replace(/\n/g, " "),
                  },
                })
              }
            />
          </label>
          <div className="blockAsk">
            <button
              type="button"
              className="primary"
              disabled={!ai || !!busy || !block.pick.prompt?.trim()}
              onClick={() => {
                if (
                  !acts([block]).length ||
                  confirm(
                    t(
                      "Clara will draw the results again from your words. Continue?",
                      "Clara volverá a dibujar los resultados con tus palabras. ¿Seguir?",
                    ),
                  )
                )
                  void understand();
              }}
            >
              <Sparkles />
              {busy === "read"
                ? t("Thinking…", "Pensando…")
                : t("Prepare it with Clara", "Prepararlo con Clara")}
            </button>
            <Dictation
              tr={t}
              insert={(s) =>
                change({
                  ...block,
                  pick: {
                    ...block.pick,
                    prompt: [block.pick.prompt, s]
                      .filter(Boolean)
                      .join(" ")
                      .slice(0, 800),
                  },
                })
              }
            />
          </div>
          {ai ? (
            <small>
              {t(
                "Clara only chooses among your results. She never makes up who receives it or what it says.",
                "Clara solo elige entre tus resultados. Nunca inventa quién lo recibe ni qué dice.",
              )}
            </small>
          ) : (
            <p className="flowNote">
              {t("A block needs your AI.", "Un bloque necesita tu IA.")}{" "}
              <button type="button" onClick={settings}>
                {t("Connect my AI", "Conectar mi IA")}
              </button>
            </p>
          )}
          {ai && rows.length > 0 && (
            <div className="blockTry">
              <label className="flowField">
                {t("Test with a message", "Probar con un correo")}
                <select
                  value={message || rows[0].id}
                  onChange={(e) => {
                    pick(e.target.value);
                    show(undefined);
                  }}
                >
                  {rows.slice(0, 100).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.from} · {r.subject || t("No subject", "Sin asunto")}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="outline"
                disabled={!!busy || blocked}
                onClick={() => void test()}
              >
                <Play />
                {busy === "test"
                  ? t("Testing…", "Probando…")
                  : t("Test", "Probar")}
              </button>
              <small>
                {t(
                  "Nothing is sent or changed.",
                  "No se envía ni se cambia nada.",
                )}
              </small>
              {seen && (
                <div className="flowResult" role="status">
                  <FlowDetails event={seen} t={t} trial />
                </div>
              )}
            </div>
          )}
        </div>
        <div className="blockCard">
          <div className="blockHead">
            <b>{t("Results", "Resultados")}</b>
            <small>
              {t(
                "What can it be, and what is done each time.",
                "Qué puede ser y qué se hace en cada caso.",
              )}
            </small>
          </div>
          {block.ways.map((w) => {
            const placed = w.steps.some(
              (s) => isAct(s) && places.includes(s.do),
            );
            return (
              <section key={w.id} className="blockResult">
                <WayFields
                  t={t}
                  way={w}
                  set={put}
                  remove={
                    block.ways.length > 1
                      ? () => ways(block.ways.filter((x) => x.id !== w.id))
                      : undefined
                  }
                />
                {w.steps.filter(isAct).map((s) => {
                  const code =
                    trouble(s.id) ?? (gone(s) ? ("gone" as const) : undefined);
                  const wide = open === s.id || !!code;
                  const simple = [
                    "archive",
                    "star",
                    "read",
                    "summary",
                  ].includes(s.do);
                  return (
                    <div
                      key={s.id}
                      className="blockAct"
                      data-trouble={code ? "" : undefined}
                    >
                      <button
                        type="button"
                        className="blockActHead"
                        aria-expanded={simple ? undefined : wide}
                        disabled={simple}
                        onClick={() => unfold(wide ? undefined : s.id)}
                      >
                        <StepIcon step={s} />
                        <span>
                          <b>{actText(s, t)}</b>
                          {s.text && !wide && <small>{s.text}</small>}
                          {code && (
                            <small className="flowTrouble">
                              {troubleText(code, t)}
                            </small>
                          )}
                        </span>
                        {!simple && <ChevronDown />}
                      </button>
                      <button
                        type="button"
                        aria-label={t("Remove ", "Quitar ") + actText(s, t)}
                        title={t("Remove", "Quitar")}
                        onClick={() =>
                          put({
                            ...w,
                            steps: w.steps.filter((x) => x.id !== s.id),
                          })
                        }
                      >
                        <X />
                      </button>
                      {wide && !simple && (
                        <div className="blockFields">
                          <ActFields
                            {...{ t, id, ai, labels }}
                            {...shelves}
                            step={s}
                            put={(more) => {
                              unfold(s.id);
                              put({
                                ...w,
                                steps: w.steps.map((x) =>
                                  x.id === s.id ? { ...s, ...more } : x,
                                ),
                              });
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                <label className="blockAdd">
                  <Plus />
                  <select
                    aria-label={
                      t("Add an action to ", "Añadir una acción a ") +
                      (w.name || t("this result", "este resultado"))
                    }
                    value=""
                    disabled={blocks([block]).length >= limits.blocks}
                    onChange={(e) => {
                      const s = made(e.target.value as Do);
                      unfold(s.id);
                      // Moving goes last, whatever the order it was added in.
                      const at = w.steps.findIndex(
                        (x) => isAct(x) && places.includes(x.do),
                      );
                      put({
                        ...w,
                        steps:
                          at < 0
                            ? [...w.steps, s]
                            : [
                                ...w.steps.slice(0, at),
                                s,
                                ...w.steps.slice(at),
                              ],
                      });
                    }}
                  >
                    <option value="">
                      {t("Add an action", "Añadir una acción")}
                    </option>
                    {offered
                      .filter(
                        (d) =>
                          (!places.includes(d) || !placed) &&
                          (["forward", "mail", "hook", "label"].includes(d) ||
                            !w.steps.some((x) => isAct(x) && x.do === d)),
                      )
                      .map((d) => (
                        <option key={d} value={d}>
                          {actText(
                            { id: "", do: d, when: "later", days: 1 },
                            t,
                          )}
                        </option>
                      ))}
                  </select>
                </label>
              </section>
            );
          })}
          {block.ways.length < limits.ways && (
            <button
              type="button"
              className="flowLink"
              onClick={() =>
                ways([...block.ways, { id: fresh(), name: "", steps: [] }])
              }
            >
              <Plus />
              {t("Another result", "Otro resultado")}
            </button>
          )}
          <small>
            {t(
              "If it is none of them, the message stays as it is.",
              "Si no es ninguno, el correo se queda como está.",
            )}
          </small>
        </div>
      </div>
      {sends(block) && (
        <p className="blockGuard">
          <ShieldCheck />
          <span>
            {t(
              "You will see exactly what it sends, and to whom, before turning it on. One automatic answer a day to each person, and never to automatic mail.",
              "Verás exactamente qué envía y a quién antes de activarlo. Una respuesta automática al día a cada persona, y nunca a correos automáticos.",
            )}
          </span>
        </p>
      )}
      <div className="flowSave">
        <small role="status">
          {info ||
            (blocked
              ? t(
                  "Complete the names and the marked actions.",
                  "Completa los nombres y las acciones marcadas.",
                )
              : t(
                  "It stays in My blocks for all your accounts.",
                  "Se guarda en Mis bloques para todas tus cuentas.",
                ))}
        </small>
        <button
          type="button"
          className="primary"
          disabled={!!busy || blocked}
          onClick={() => void keep()}
        >
          {placing
            ? t("Save and add it", "Guardar y añadirlo")
            : t("Save in My blocks", "Guardar en Mis bloques")}
        </button>
      </div>
    </div>
  );
}

/** The library, on the first screen of automations. */
export function MyBlocks({
  t,
  list,
  use,
  edit,
  remove,
}: {
  t: Tr;
  list: Choice[];
  use: (b: Choice) => void;
  edit: (b?: Choice) => void;
  remove: (b: Choice) => void;
}) {
  return (
    <>
      <h3>{t("My blocks", "Mis bloques")}</h3>
      <div className="flowIdeas blockList">
        {list.map((b) => (
          <article key={b.id}>
            <StepIcon step={b} />
            <span>
              <b>{b.pick.name}</b>
              <small>{b.ways.map((w) => w.name).join(" · ")}</small>
              {sends(b) && (
                <small className="blockSends">
                  {t("It sends messages", "Envía mensajes")}
                </small>
              )}
            </span>
            <div>
              <button type="button" className="outline" onClick={() => use(b)}>
                {t("Use", "Usar")}
              </button>
              <button
                type="button"
                aria-label={t("Edit ", "Editar ") + b.pick.name}
                title={t("Edit", "Editar")}
                onClick={() => edit(b)}
              >
                <Pencil />
              </button>
              <button
                type="button"
                aria-label={t("Delete ", "Borrar ") + b.pick.name}
                title={t("Delete", "Borrar")}
                onClick={() => remove(b)}
              >
                <Trash2 />
              </button>
            </div>
          </article>
        ))}
        <button type="button" onClick={() => edit()}>
          <span className="flowBlank">
            <Plus />
          </span>
          <span>
            <b>{t("Create a block", "Crear un bloque")}</b>
            <small>
              {t(
                "Customer service, support, emergencies…",
                "Servicio al cliente, soporte, emergencias…",
              )}
            </small>
          </span>
        </button>
      </div>
    </>
  );
}

/**
 * The one approval for what an automation sends by itself: every address and
 * every text, exactly as they will leave.
 */
export function SendReview({
  t,
  plan,
  cancel,
  approve,
}: {
  t: Tr;
  plan: Flow;
  cancel: () => void;
  approve: (sends: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [most, cap] = useState(plan.sends ?? 20);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      className="sendReview"
      aria-labelledby="sendReviewTitle"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <h2 id="sendReviewTitle">
        {t("This will leave without asking you", "Esto saldrá sin preguntarte")}
      </h2>
      <p>
        {t(
          "Read it carefully. Each time it applies, exactly this is sent, and what was sent cannot be undone.",
          "Léelo con calma. Cada vez que se cumpla, se enviará exactamente esto, y lo enviado no se puede deshacer.",
        )}
      </p>
      <ul>
        {outgoing(plan.flow).map((s, i) => (
          <li key={i}>
            <b>{actText({ ...s, id: "" }, t)}</b>
            {s.do === "send" && (
              <small>{t("To whoever wrote", "A quien haya escrito")}</small>
            )}
            {s.do === "hook" && <small>{s.url}</small>}
            {s.subject && <small>{s.subject}</small>}
            {(s.text || s.note) && <blockquote>{s.text ?? s.note}</blockquote>}
            {s.do === "hook" && (
              <small>
                {t(
                  "Sender, subject, date and result",
                  "Remitente, asunto, fecha y resultado",
                ) + (s.brief ? t(" and a summary", " y un resumen") : "")}
              </small>
            )}
          </li>
        ))}
      </ul>
      <label>
        {t("At most, each day", "Como mucho, cada día")}
        <input
          type="number"
          min={1}
          max={100}
          value={most}
          onChange={(e) =>
            cap(Math.min(100, Math.max(1, Math.round(+e.target.value) || 1)))
          }
        />
        <small>
          {t(
            "From there on they wait for your approval.",
            "A partir de ahí esperan tu aprobación.",
          )}
        </small>
      </label>
      <div>
        <button type="button" onClick={cancel}>
          {t("Go back", "Volver")}
        </button>
        <button type="button" className="primary" onClick={() => approve(most)}>
          {t("Approve and turn on", "Aprobar y activar")}
        </button>
      </div>
    </dialog>
  );
}
/** The same request as the editor, for a single block. */
export const testBlock = (
  id: string,
  plan: Flow,
  message: string,
  epoch: string,
) =>
  request<FlowEvent>("workflows", { id, op: "preview", plan, message, epoch });
