// SPDX-License-Identifier: Apache-2.0
// One message for each person of a list. The list stays on this computer: the
// AI writes the model and sees only the names of its fields. The person reads
// the final messages and approves all of them once.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  FileSpreadsheet,
  Send,
  Sparkles,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { request, type Account } from "./MailConnections";
import { errorText, useAi, type Tr } from "./AiSession";
import { isProvider } from "./ai-contract";
import { MessageBody } from "./MessageBody";
import { SignaturePreview } from "./SignaturePreview";
import { WritingArea, type Writing } from "./RichBody";
import type { Contact } from "./contacts";
import type { Run } from "./core";
import {
  fieldsIn,
  fill,
  fillLines,
  gaps,
  isAddress,
  mostPeople,
  readFile,
  readPeople,
  type Person,
} from "./people";
import "./letters.css";

export type LetterStart = {
  people?: Person[];
  /** What the person asked for, in their words. */
  ask?: string;
  subject?: string;
  text?: string;
  lines?: Run[][];
};
type State =
  | "scheduled"
  | "sending"
  | "sent"
  | "copyFailed"
  | "verify"
  | "draft"
  | "stopped"
  | "gone";
type Model = {
  id: string;
  name: string;
  subject: string;
  text: string;
  lines?: Run[][];
  people: Person[];
  instead: Record<string, string>;
};
type Batch = {
  id: string;
  name: string;
  created: number;
  people: {
    key: string;
    to: string;
    name: string;
    state: State;
    at?: number;
  }[];
};
type Book = { models: Model[]; batches: Batch[] };
const key = () => crypto.randomUUID().replaceAll("-", "");
const call = (id: string, op: string, more: object = {}) =>
  request<Book>("letters", { id, op, ...more });
const pace = 20;

export function Letters({
  tr: t,
  senders,
  start,
  close,
}: {
  tr: Tr;
  senders: Account[];
  start: LetterStart;
  close: (note?: string) => void;
}) {
  const es = t("en", "es") === "es";
  const dialog = useRef<HTMLDialogElement>(null),
    writer = useRef<Writing>(null),
    input = useRef<HTMLInputElement>(null),
    alive = useRef(true),
    batch = useRef(key());
  const { profile, invoke } = useAi();
  const ready = isProvider(profile?.writer);
  const [from, send] = useState(senders[0].id);
  const sender = senders.find((a) => a.id === from) ?? senders[0];
  const [people, list] = useState<Person[]>([]),
    [pasted, paste] = useState(""),
    [contacts, know] = useState<Contact[]>([]),
    [ask, wish] = useState(start.ask ?? ""),
    [subject, title] = useState(start.subject ?? ""),
    [content, write] = useState<{ body: string; lines?: Run[][] }>({
      body: start.text ?? "",
      lines: start.lines,
    }),
    [version, renew] = useState(0),
    [instead, replace] = useState<Record<string, string>>({}),
    [signed, sign] = useState(true),
    [when, plan] = useState(""),
    [name, call_] = useState(""),
    [model, keepModel] = useState(""),
    [book, shelve] = useState<Book>({ models: [], batches: [] }),
    [busy, wait] = useState(""),
    [info, say] = useState(""),
    [step, go] = useState<"write" | "review">("write"),
    [at, turn] = useState(0),
    [touched, touch] = useState(false);
  const signature = sender.signature,
    style = sender.signatureStyle,
    signs = signed && !!(signature || style);
  useEffect(() => {
    alive.current = true;
    dialog.current?.showModal();
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    const load = () =>
      call(from, "list")
        .then((b) => live && shelve(b))
        .catch(() => {});
    void load();
    void request<Contact[]>("contacts", { id: from, op: "list" })
      .then((v) => live && know(v))
      .catch(() => {});
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [from]);
  /** Adds people once each, and completes them with the address book. */
  function add(found: Person[]) {
    const all = [...people],
      have = new Set(all.map((p) => p.to.toLowerCase()));
    let repeated = 0,
      over = 0;
    for (const p of found) {
      if (have.has(p.to.toLowerCase())) repeated++;
      else if (all.length >= mostPeople) over++;
      else {
        have.add(p.to.toLowerCase());
        const known = contacts.find((c) => c.address === p.to.toLowerCase());
        all.push({
          ...p,
          name: p.name || known?.name || "",
          company: p.company || known?.company || "",
        });
      }
    }
    list(all);
    touch(true);
    say(
      !found.length
        ? t(
            "No addresses were found there.",
            "No encontré direcciones de correo ahí.",
          )
        : [
            repeated &&
              t(
                repeated + " repeated left out.",
                repeated + " repetidas, fuera.",
              ),
            over &&
              t(
                `Up to ${mostPeople} people at a time. ${over} were left out.`,
                `Hasta ${mostPeople} personas por envío. Quedaron fuera ${over}.`,
              ),
          ]
            .filter(Boolean)
            .join(" "),
    );
  }
  useEffect(() => {
    if (start.people?.length) add(start.people);
  }, []);
  async function upload(file?: File) {
    if (!file) return;
    try {
      add(await readFile(file));
    } catch {
      say(
        t(
          "That file could not be read. Use .xlsx or .csv, up to 5 MB.",
          "No pude leer ese archivo. Usa .xlsx o .csv, hasta 5 MB.",
        ),
      );
    }
  }
  const change = (i: number, next: Partial<Person>) => {
    list(people.map((p, j) => (i === j ? { ...p, ...next } : p)));
    touch(true);
  };
  const extra = [...new Set(people.flatMap((p) => Object.keys(p.more)))].slice(
    0,
    12,
  );
  const label = (f: string) =>
    f === "name"
      ? t("name", "nombre")
      : f === "company"
        ? t("company", "empresa")
        : f === "first"
          ? t("first name", "primer nombre")
          : f.replaceAll("_", " ");
  const offered = ["name", "first", "company", ...extra];
  const fields = useMemo(
    () => fieldsIn(subject + "\n" + content.body),
    [subject, content.body],
  );
  const missing = fields
    .map((f) => ({
      f,
      n: people.filter((p) => gaps(p, [f], {}).length).length,
    }))
    // One question for the name, however it is written.
    .filter((x) => x.n && !(x.f === "first" && fields.includes("name")));
  const wrong = people.filter((p) => !isAddress(p.to)),
    twice = people.filter(
      (p, i) =>
        people.findIndex((x) => x.to.toLowerCase() === p.to.toLowerCase()) !==
        i,
    ),
    open = people.filter((p) => gaps(p, fields, instead).length);
  const pictures = !!content.lines?.some((l) => l.some((r) => r.image));
  const trouble = !people.length
    ? t("Add the people first.", "Primero añade a las personas.")
    : wrong.length
      ? t("Check this address: ", "Revisa esta dirección: ") +
        (wrong[0].to || "—")
      : twice.length
        ? t("It is repeated: ", "Está repetida: ") + twice[0].to
        : !subject.trim()
          ? t("Write the subject.", "Escribe el asunto.")
          : !content.body.trim() && !pictures
            ? t("Write the message.", "Escribe el mensaje.")
            : open.length
              ? t(
                  `Something is missing for ${open.length}: ${gaps(open[0], fields, instead).map(label).join(", ")}.`,
                  `Falta un dato en ${open.length}: ${gaps(open[0], fields, instead).map(label).join(", ")}.`,
                )
              : "";
  const messages = people.map((p) => ({
    to: p.to,
    name: p.name,
    subject: fill(subject, p, instead).replace(/\s+/g, " ").trim(),
    text: fill(content.body, p, instead),
    ...(content.lines ? { lines: fillLines(content.lines, p, instead) } : {}),
  }));
  async function compose() {
    wait("write");
    say("");
    try {
      const v = JSON.parse(
        await invoke("write", {
          task: "letter",
          language: es ? "es" : "en",
          text: ask.trim().slice(0, 2000),
          // The names of the columns. Never who is in the list.
          context: offered.map((f) => `{{${label(f)}}}`).join(", "),
        }),
      ) as { subject: string; text: string };
      if (!alive.current) return;
      title(v.subject);
      write({ body: v.text, lines: undefined });
      renew((n) => n + 1);
      touch(true);
    } catch (e) {
      if (alive.current) say(errorText(e, t));
    } finally {
      if (alive.current) wait("");
    }
  }
  async function act(
    what: string,
    run: () => Promise<Book>,
    done?: () => void,
  ) {
    wait(what);
    say("");
    try {
      const b = await run();
      if (!alive.current) return;
      shelve(b);
      done?.();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (alive.current)
        say(
          code === "waiting"
            ? t(
                "There are messages still waiting to leave. Up to 50 at a time.",
                "Todavía hay mensajes esperando para salir. Hasta 50 a la vez.",
              )
            : code === "size"
              ? t(
                  "Too large for so many people. Use smaller pictures.",
                  "Pesa demasiado para tantas personas. Usa imágenes más pequeñas.",
                )
              : t(
                  "It was not done. Nothing new was sent. Check the data and try again.",
                  "No se hizo. No salió nada nuevo. Revisa los datos e inténtalo otra vez.",
                ),
        );
    } finally {
      if (alive.current) wait("");
    }
  }
  function save() {
    const id = model || key();
    void act(
      "save",
      () =>
        call(from, "save", {
          model: {
            id,
            name:
              name.trim() ||
              subject.trim().slice(0, 80) ||
              t("Untitled", "Sin nombre"),
            subject,
            text: content.body,
            lines: content.lines,
            people,
            instead,
          },
        }),
      () => {
        keepModel(id);
        touch(false);
        say(t("Saved to use again.", "Guardado para volver a usarlo."));
      },
    );
  }
  function use(m: Model) {
    if (
      touched &&
      !confirm(t("Replace what is here?", "¿Sustituir lo que hay aquí?"))
    )
      return;
    list(m.people);
    title(m.subject);
    write({ body: m.text, lines: m.lines });
    replace(m.instead);
    call_(m.name);
    keepModel(m.id);
    renew((n) => n + 1);
    touch(false);
    batch.current = key();
  }
  const time = when ? +new Date(when) : 0;
  function approve() {
    if (when && !(time > Date.now())) {
      say(t("Choose a future time.", "Elige una hora futura."));
      return;
    }
    void act(
      "send",
      () =>
        call(from, "send", {
          batch: batch.current,
          name: name.trim() || subject.trim().slice(0, 80),
          confirm: true,
          count: messages.length,
          at: time,
          messages,
          includeSignature: signs,
          expectedSignature: signs ? signature : undefined,
          expectedSignatureRevision: signs ? style?.revision : undefined,
        }),
      () => {
        batch.current = key();
        list([]);
        go("write");
        touch(false);
        say(
          time
            ? t(
                "Scheduled. Keep iClare Mail open at that time.",
                "Programados. Deja iClare Mail abierto a esa hora.",
              )
            : t(
                "Approved. They are leaving one by one. Keep iClare Mail open.",
                "Aprobados. Van saliendo uno a uno. Deja iClare Mail abierto.",
              ),
        );
        dialog.current?.querySelector(".letterBody")?.scrollTo({ top: 0 });
      },
    );
  }
  function leave() {
    if (busy) return;
    if (step === "review") {
      go("write");
      return;
    }
    if (
      touched &&
      (people.length || content.body.trim()) &&
      !confirm(t("Close without saving?", "¿Cerrar sin guardar?"))
    )
      return;
    close();
  }
  const shown = messages[Math.min(at, messages.length - 1)];
  const minutes = Math.max(1, Math.round((messages.length * pace) / 60));
  const groups = [...new Set(contacts.map((c) => c.group).filter(Boolean))];
  const live = book.batches.filter((b) =>
    b.people.some((p) =>
      ["scheduled", "sending", "draft", "stopped", "verify"].includes(p.state),
    ),
  );
  const recent = [
    ...live,
    ...book.batches.filter((b) => !live.includes(b)).slice(0, 1),
  ].slice(0, 4);
  return (
    <dialog
      ref={dialog}
      className="letters"
      aria-labelledby="lettersTitle"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <header>
        {step === "review" ? (
          <button
            type="button"
            className="letterBack"
            disabled={!!busy}
            onClick={() => go("write")}
          >
            <ArrowLeft />
            {t("Back to edit", "Volver a editar")}
          </button>
        ) : (
          <Users aria-hidden />
        )}
        <h2 id="lettersTitle">
          {step === "review"
            ? t("Review and approve", "Revisa y aprueba")
            : t("Personalised messages", "Mensajes personalizados")}
        </h2>
        <button
          type="button"
          className="letterClose"
          aria-label={t("Close", "Cerrar")}
          disabled={!!busy}
          onClick={leave}
        >
          <X />
        </button>
      </header>
      {step === "write" ? (
        <div className="letterBody" inert={!!busy}>
          {!!recent.length && (
            <section
              className="letterRuns"
              aria-label={t("Sent lists", "Envíos")}
            >
              {recent.map((b) => (
                <Progress
                  key={b.id}
                  t={t}
                  b={b}
                  stop={() =>
                    void act("stop", () => call(from, "stop", { batch: b.id }))
                  }
                  again={(count) => {
                    if (
                      confirm(
                        t(
                          `Send the ${count} that are left? They go to: `,
                          `¿Enviar los ${count} que faltan? Van a: `,
                        ) +
                          b.people
                            .filter((p) =>
                              ["draft", "stopped"].includes(p.state),
                            )
                            .map((p) => p.to)
                            .join(", "),
                      )
                    )
                      void act("again", () =>
                        call(from, "again", {
                          batch: b.id,
                          count,
                          confirm: true,
                        }),
                      );
                  }}
                />
              ))}
            </section>
          )}
          {!!book.models.length && (
            <div
              className="letterModels"
              role="group"
              aria-label={t("Saved", "Guardados")}
            >
              <b>{t("Saved", "Guardados")}</b>
              {book.models.map((m) => (
                <span key={m.id}>
                  <button
                    type="button"
                    aria-pressed={m.id === model}
                    onClick={() => use(m)}
                  >
                    {m.name} <small>{m.people.length}</small>
                  </button>
                  <button
                    type="button"
                    aria-label={t("Delete ", "Borrar ") + m.name}
                    onClick={() => {
                      if (confirm(t("Delete ", "¿Borrar ") + m.name + "?"))
                        void act(
                          "forget",
                          () => call(from, "forget", { model: m.id }),
                          () => m.id === model && keepModel(""),
                        );
                    }}
                  >
                    <X />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="letterColumns">
            <section aria-labelledby="letterWho">
              <h3 id="letterWho">
                {t("For whom", "Para quién")}
                {!!people.length && <small>{people.length}</small>}
              </h3>
              <textarea
                rows={people.length ? 2 : 5}
                aria-label={t("Paste your list", "Pega tu lista")}
                value={pasted}
                placeholder={t(
                  "Paste your list here, one person per line:\nAna Ruiz, North Ltd, ana@example.com",
                  "Pega aquí tu lista, una persona por línea:\nAna Ruiz, Norte SL, ana@ejemplo.com",
                )}
                onChange={(e) => paste(e.target.value)}
              />
              <div className="letterTools">
                <button
                  type="button"
                  disabled={!pasted.trim()}
                  onClick={() => {
                    add(readPeople(pasted));
                    paste("");
                  }}
                >
                  {t("Add", "Añadir")}
                </button>
                <input
                  ref={input}
                  hidden
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt"
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button type="button" onClick={() => input.current?.click()}>
                  <FileSpreadsheet />
                  {t("Excel or CSV", "Excel o CSV")}
                </button>
                {!!contacts.length && (
                  <select
                    aria-label={t("From your contacts", "De tus contactos")}
                    value=""
                    onChange={(e) => {
                      const g = e.target.value;
                      add(
                        contacts
                          .filter((c) => g === "*" || "=" + c.group === g)
                          .map((c) => ({
                            to: c.address,
                            name: c.name,
                            company: c.company,
                            more: {},
                          })),
                      );
                    }}
                  >
                    <option value="" disabled>
                      {t("From your contacts", "De tus contactos")}
                    </option>
                    {groups.map((g) => (
                      <option key={g} value={"=" + g}>
                        {g}
                      </option>
                    ))}
                    <option value="*">{t("All of them", "Todos")}</option>
                  </select>
                )}
              </div>
              {!!people.length && (
                <ul className="letterPeople">
                  {people.map((p, i) => {
                    const lacks = gaps(p, fields, instead);
                    return (
                      <li key={i}>
                        <input
                          aria-label={t("Name", "Nombre") + " " + (i + 1)}
                          aria-invalid={
                            lacks.some((f) => f === "name" || f === "first") ||
                            undefined
                          }
                          placeholder={t("No name", "Sin nombre")}
                          maxLength={120}
                          value={p.name}
                          onChange={(e) => change(i, { name: e.target.value })}
                        />
                        <input
                          aria-label={t("Company", "Empresa") + " " + (i + 1)}
                          aria-invalid={lacks.includes("company") || undefined}
                          placeholder={t("No company", "Sin empresa")}
                          maxLength={120}
                          value={p.company}
                          onChange={(e) =>
                            change(i, { company: e.target.value })
                          }
                        />
                        <input
                          className="letterTo"
                          aria-label={t("Email", "Correo") + " " + (i + 1)}
                          aria-invalid={!isAddress(p.to) || undefined}
                          maxLength={254}
                          value={p.to}
                          onChange={(e) =>
                            change(i, { to: e.target.value.trim() })
                          }
                        />
                        <button
                          type="button"
                          aria-label={t("Remove ", "Quitar ") + p.to}
                          onClick={() => {
                            list(people.filter((_, j) => j !== i));
                            touch(true);
                          }}
                        >
                          <Trash2 />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section aria-labelledby="letterWhat">
              <h3 id="letterWhat">{t("The message", "El mensaje")}</h3>
              {senders.length > 1 && (
                <label>
                  {t("From", "De")}
                  <select value={from} onChange={(e) => send(e.target.value)}>
                    {senders.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.address}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {ready && (
                <div className="letterAsk">
                  <textarea
                    rows={2}
                    maxLength={2000}
                    aria-label={t(
                      "Tell Clara what to write",
                      "Dile a Clara qué escribir",
                    )}
                    placeholder={t(
                      "Tell Clara what to write. E.g. wish them a happy Christmas and thank them for the year",
                      "Dile a Clara qué escribir. Por ejemplo, feliz Navidad y gracias por este año",
                    )}
                    value={ask}
                    onChange={(e) => wish(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={!ask.trim()}
                    onClick={() => {
                      if (
                        !content.body.trim() ||
                        confirm(
                          t(
                            "Replace the message?",
                            "¿Sustituir el mensaje que hay?",
                          ),
                        )
                      )
                        void compose();
                    }}
                  >
                    <Sparkles />
                    {busy === "write"
                      ? t("Writing…", "Escribiendo…")
                      : t("Write it", "Escribirlo")}
                  </button>
                  <small>
                    {t(
                      "Clara writes the model. Your list is not sent to the AI.",
                      "Clara escribe el modelo. Tu lista no se envía a la IA.",
                    )}
                  </small>
                </div>
              )}
              <label>
                {t("Subject", "Asunto")}
                <input
                  maxLength={300}
                  value={subject}
                  onChange={(e) => {
                    title(e.target.value);
                    touch(true);
                  }}
                />
              </label>
              <div
                className="letterFields"
                role="group"
                aria-label={t("Insert a detail", "Insertar un dato")}
              >
                <span>{t("Insert", "Insertar")}</span>
                {offered.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => writer.current?.insert(`{{${label(f)}}}`)}
                  >
                    {label(f)}
                  </button>
                ))}
              </div>
              <div className="letterText liveEditor">
                <WritingArea
                  key={version}
                  ref={writer}
                  value={content}
                  tr={t}
                  update={(v) => {
                    write(v);
                    touch(true);
                  }}
                />
              </div>
              {missing.map(({ f, n }) => (
                <label key={f} className="letterInstead">
                  <span>
                    {t(
                      `${n} without ${label(f)}. Write instead:`,
                      `${n} sin ${label(f)}. En su lugar, poner:`,
                    )}
                  </span>
                  <input
                    maxLength={120}
                    value={instead[f] ?? ""}
                    placeholder={
                      f === "company"
                        ? t("your team", "tu equipo")
                        : f === "name" || f === "first"
                          ? t("friend", "cliente")
                          : ""
                    }
                    onChange={(e) => {
                      replace({ ...instead, [f]: e.target.value });
                      touch(true);
                    }}
                  />
                </label>
              ))}
              {!!(signature || style) && (
                <label className="letterSign">
                  <input
                    type="checkbox"
                    checked={signed}
                    onChange={(e) => sign(e.target.checked)}
                  />
                  {t("With your signature", "Con tu firma")}
                </label>
              )}
            </section>
          </div>
        </div>
      ) : (
        <div className="letterBody letterReview" inert={!!busy}>
          <div className="letterPager">
            <button
              type="button"
              aria-label={t("Previous", "Anterior")}
              disabled={!at}
              onClick={() => turn(at - 1)}
            >
              <ArrowLeft />
            </button>
            <span role="status">
              {at + 1} / {messages.length}
            </span>
            <button
              type="button"
              aria-label={t("Next", "Siguiente")}
              disabled={at >= messages.length - 1}
              onClick={() => turn(at + 1)}
            >
              <ArrowRight />
            </button>
          </div>
          <div className="letterSplit">
            <ol
              aria-label={t(
                "Everyone who receives it",
                "Todos los que lo reciben",
              )}
            >
              {messages.map((m, i) => (
                <li key={m.to}>
                  <button
                    type="button"
                    aria-pressed={i === at}
                    onClick={() => turn(i)}
                  >
                    <b>{m.name || m.to}</b>
                    <small>{m.to}</small>
                  </button>
                </li>
              ))}
            </ol>
            {shown && (
              <article>
                <small>
                  {t("To", "Para")} {shown.to}
                </small>
                <h3>{shown.subject}</h3>
                <MessageBody
                  value={{ body: shown.text, lines: shown.lines }}
                  tr={t}
                />
                {signs && (
                  <SignaturePreview
                    text={signature ?? ""}
                    style={style}
                    tr={t}
                  />
                )}
              </article>
            )}
          </div>
        </div>
      )}
      <footer>
        <p role="status">
          {info ||
            (step === "write"
              ? trouble
              : t(
                  `${messages.length} separate messages from ${sender.address}, one every ${pace} seconds, about ${minutes} min. What was sent cannot be undone.`,
                  `${messages.length} mensajes separados desde ${sender.address}, uno cada ${pace} segundos, unos ${minutes} min. Lo enviado no se puede deshacer.`,
                ))}
        </p>
        {step === "write" ? (
          <>
            <input
              aria-label={t("Name to save it", "Nombre para guardarlo")}
              placeholder={t("Name to save it", "Nombre para guardarlo")}
              maxLength={80}
              value={name}
              onChange={(e) => call_(e.target.value)}
            />
            <button
              type="button"
              disabled={!!busy || (!people.length && !content.body.trim())}
              onClick={save}
            >
              {t("Save", "Guardar")}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!!busy || !!trouble}
              onClick={() => {
                say("");
                turn(0);
                go("review");
              }}
            >
              {t("Review ", "Revisar ") + (people.length || "")}
            </button>
          </>
        ) : (
          <>
            <label>
              {t("When", "Cuándo")}
              <select
                value={when ? "later" : ""}
                onChange={(e) => {
                  say("");
                  const d = new Date(Date.now() + 3600000);
                  d.setMinutes(d.getMinutes() - d.getTimezoneOffset(), 0, 0);
                  plan(e.target.value ? d.toISOString().slice(0, 16) : "");
                }}
              >
                <option value="">{t("Now", "Ahora")}</option>
                <option value="later">{t("On a date", "En una fecha")}</option>
              </select>
            </label>
            {when && (
              <input
                type="datetime-local"
                aria-label={t("Date and time", "Fecha y hora")}
                value={when}
                onChange={(e) => plan(e.target.value)}
              />
            )}
            <button
              type="button"
              className="primary"
              disabled={!!busy}
              onClick={approve}
            >
              <Send />
              {busy === "send"
                ? t("Preparing…", "Preparando…")
                : t(
                    `Approve and send ${messages.length}`,
                    `Aprobar y enviar ${messages.length}`,
                  )}
            </button>
          </>
        )}
      </footer>
    </dialog>
  );
}
function Progress({
  t,
  b,
  stop,
  again,
}: {
  t: Tr;
  b: Batch;
  stop: () => void;
  again: (count: number) => void;
}) {
  const count = (...s: State[]) =>
    b.people.filter((p) => s.includes(p.state)).length;
  const sent = count("sent", "copyFailed"),
    waiting = count("scheduled", "sending"),
    left = count("draft", "stopped"),
    check = count("verify"),
    gone = count("gone");
  const next = Math.min(
    ...b.people.filter((p) => p.state === "scheduled").map((p) => p.at ?? 0),
  );
  return (
    <details className="letterRun">
      <summary>
        <b>{b.name}</b>
        <span>
          {[
            t(
              `${sent} of ${b.people.length} sent`,
              `${sent} de ${b.people.length} enviados`,
            ),
            waiting &&
              next > Date.now() + 120000 &&
              t("starts ", "empieza ") + new Date(next).toLocaleString(),
            left && t(left + " stopped", left + " detenidos"),
            check &&
              t(
                check + " to check in Sent",
                check + " por comprobar en Enviados",
              ),
            gone && t(gone + " removed", gone + " quitados"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <progress max={b.people.length} value={sent} />
      </summary>
      {waiting > 0 && (
        <button type="button" onClick={stop}>
          <Square />
          {t("Stop the rest", "Detener los que faltan")}
        </button>
      )}
      {!waiting && left > 0 && (
        <button type="button" onClick={() => again(left)}>
          <Send />
          {t("Send the rest", "Enviar los que faltan")}
        </button>
      )}
      <ul>
        {b.people.map((p) => (
          <li key={p.key}>
            <span>{p.name || p.to}</span>
            <small>
              {
                {
                  scheduled: t("Waiting", "En espera"),
                  sending: t("Leaving", "Saliendo"),
                  sent: t("Sent", "Enviado"),
                  copyFailed: t("Sent", "Enviado"),
                  verify: t("Check in Sent", "Comprueba en Enviados"),
                  draft: t("In Drafts", "En Borradores"),
                  stopped: t("Stopped", "Detenido"),
                  gone: t("Removed", "Quitado"),
                }[p.state]
              }
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}
