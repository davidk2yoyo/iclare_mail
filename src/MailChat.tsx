// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle, Plus, Reply, Square } from "lucide-react";
import { useAi, errorText, type Tr } from "./AiSession";
import {
  groups,
  readItems,
  readTurn,
  type Group,
  type Range,
} from "./agent-contract";
import { isProvider, names } from "./ai-contract";
import type { Brief } from "./assistant";
import { Dictation } from "./Dictation";
import { request, type Account, type Header } from "./MailConnections";
import {
  batches,
  byNumbers,
  excerpt,
  history,
  inRange,
  mailKey,
  mailList,
  newTalk,
  numberOf,
  pairs,
  type Said,
} from "./mail-chat";
import "./mail-chat.css";
type Row = Header & { a: Account; epoch: string };
type Props = {
  tr: Tr;
  rows: Row[];
  initial?: string;
  open: (id: string, msg: string, epoch: string, text?: string) => void;
  /** A repeated task is created and reviewed as an agent. */
  automate: (text: string) => void;
};
type Ask = {
  title: string;
  detail: string;
  action: string;
  remember: boolean;
  answer: (yes: boolean) => void;
};
// Kept in memory while the app is open. It is never written to disk.
let talk = newTalk();
const perRequest = 10;
const most = 100;
const fatal = ["limit", "limited", "credential", "missing", "model", "stale"];
class Stopped extends Error {}
export function MailChat({ tr: t, rows, initial, open, automate }: Props) {
  const es = t("en", "es") === "es",
    language = es ? "es" : "en";
  const { profile, invoke } = useAi();
  const provider = profile?.routes?.automation ?? profile?.writer;
  const ready = isProvider(provider);
  const model = ready ? profile!.models[provider] : "";
  const free = provider === "ollamaLocal";
  const engine = ready ? names[provider] + " · " + model : "";
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const [text, type] = useState(""),
    [work, doing] = useState<{ label: string; done?: number; all?: number }>(),
    [ask, setAsk] = useState<Ask>(),
    [remember, keep] = useState(false),
    [problem, fail] = useState<{ text: string; again?: () => void }>();
  const control = useRef<AbortController>(undefined);
  const latest = useRef(rows);
  latest.current = rows;
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const waiting = useRef<Ask>(undefined);
  waiting.current = ask;
  useEffect(() => {
    input.current?.focus();
    if (initial) void send(initial);
    return () => {
      control.current?.abort();
      waiting.current?.answer(false);
    };
  }, []);
  useEffect(() => {
    const log = end.current?.parentElement,
      last = log?.querySelectorAll<HTMLElement>(".chatTurn");
    const turn = last?.[last.length - 1];
    // A long overview is read from its beginning.
    if (log && turn && !work && !ask && turn.offsetHeight > log.clientHeight)
      turn.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [talk.said.length, ask, problem, !!work]);
  const find = (key: string) => latest.current.find((m) => mailKey(m) === key);
  const many = new Set(rows.map((r) => r.a.id)).size > 1;
  function say(s: Said) {
    talk.said.push(s);
    refresh();
  }
  /** Shown in the conversation. Nothing is sent before the answer. */
  async function confirmed(
    title: string,
    detail: string,
    action: string,
    offer = false,
  ) {
    keep(false);
    const yes = await new Promise<boolean>((answer) =>
      setAsk({ title, detail, action, remember: offer, answer }),
    );
    setAsk(undefined);
    if (!yes) throw new Stopped();
  }
  const kept = useRef(false);
  kept.current = remember;
  async function permit() {
    const accounts = [...new Set(latest.current.map((r) => r.a.id))].sort();
    const key = JSON.stringify([
      provider,
      model,
      profile!.revision,
      "mailbox-chat",
    ]);
    const mine = key + accounts;
    if (talk.allowed === mine) return;
    const each = (op: string) =>
      Promise.all(
        accounts.map((id) =>
          request<{ allowed: boolean }>("permissions", { id, key, op }),
        ),
      );
    if ((await each("check")).every((r) => r.allowed)) return;
    await confirmed(
      t("Let ", "¿Permitir que ") +
        engine +
        t(" answer about your mail?", " responda sobre tu correo?"),
      t(
        "It gets what you write here, the account, sender, subject, date and summary of your recent messages, and the full text of up to 5 when a question needs it. ",
        "Recibe lo que escribas aquí, la cuenta, el remitente, el asunto, la fecha y el resumen de tus correos recientes, y el texto completo de hasta 5 cuando la pregunta lo necesite. ",
      ) +
        (free
          ? t(
              "Everything stays on this computer.",
              "Todo queda en este equipo.",
            )
          : t(
              "Each message you send uses 1 to 4 paid requests.",
              "Cada mensaje tuyo usa de 1 a 4 solicitudes con coste.",
            )),
      t("Allow in this conversation", "Permitir en esta conversación"),
      true,
    );
    if (kept.current) await each("allow");
    else talk.allowed = mine;
  }
  /** Runs one action at a time and turns failures into something readable. */
  async function busy(
    label: string,
    job: (c: AbortController) => Promise<void>,
  ) {
    const c = new AbortController();
    control.current = c;
    fail(undefined);
    doing({ label });
    try {
      await job(c);
    } catch (e) {
      if (!(e instanceof Stopped) && !c.signal.aborted)
        fail({
          text:
            e instanceof Error && ["changed", "expired"].includes(e.message)
              ? t(
                  "The mailbox changed. Sync it and try again.",
                  "La bandeja cambió. Sincroniza y vuelve a intentarlo.",
                )
              : errorText(e, t),
          again: () => void busy(label, job),
        });
    } finally {
      if (control.current === c) {
        doing(undefined);
        input.current?.focus();
      }
    }
  }
  async function ai(brief: Omit<Brief, "language">, c: AbortController) {
    const value = await invoke(
      "write",
      { ...brief, language },
      c.signal,
      undefined,
      ["chat", "digest"].includes(brief.task)
        ? undefined
        : { cut: () => (cut.current = true) },
    );
    if (c.signal.aborted) throw new Stopped();
    return value;
  }
  const cut = useRef(false);
  async function body(m: Row) {
    if (m.a.kind === "pop") return "";
    const data = await request<{ runs: { text: string }[] }>("open", {
      id: m.a.id,
      message: m.id,
      epoch: m.epoch,
    });
    return data.runs.map((r) => r.text).join("");
  }
  const now = () =>
    new Date().toLocaleDateString(language, { dateStyle: "full" });

  // ---- Overview: read messages in batches and sort them by what they need.
  async function overview(range: Range, c: AbortController) {
    const all = inRange(latest.current, range) as Row[];
    if (!all.length) {
      say({
        who: "ai",
        text: t("There is no mail there.", "No hay correos ahí."),
      });
      return;
    }
    const unseen = all.filter((m) => !talk.read.has(mailKey(m)));
    const left = free ? Infinity : profile!.daily - profile!.used;
    if (unseen.length && left < 1) throw Error("limit");
    const size = free ? 3 : perRequest;
    const batch = unseen.slice(0, Math.min(most, left * size));
    if (batch.length) {
      const requests = Math.ceil(batch.length / size);
      await confirmed(
        t("Read ", "¿Leer ") +
          batch.length +
          t(
            batch.length === 1 ? " message?" : " messages?",
            batch.length === 1 ? " correo?" : " correos?",
          ),
        (free
          ? t(
              "Everything stays on this computer.",
              "Todo queda en este equipo.",
            )
          : engine +
            t(
              " gets the sender, subject, date and start of each one. ",
              " recibe el remitente, el asunto, la fecha y el comienzo de cada uno. ",
            ) +
            requests +
            t(
              requests === 1 ? " paid request, " : " paid requests, ",
              requests === 1
                ? " solicitud con coste, "
                : " solicitudes con coste, ",
            ) +
            t("up to ", "hasta ") +
            requests * 2 +
            t(
              " if an answer has to be repeated.",
              " si hay que repetir alguna respuesta.",
            )) +
          (batch.length < unseen.length
            ? t(" The newest go first; ", " Empiezo por los más recientes; ") +
              (unseen.length - batch.length) +
              t(" stay for later.", " quedan para después.")
            : ""),
        t("Read them", "Leerlos"),
      );
      let done = 0,
        halt = false,
        stop: unknown;
      doing({
        label: t("Reading your mail", "Leyendo tu correo"),
        done,
        all: batch.length,
      });
      await pairs(
        batches(batch, size),
        async (group) => {
          try {
            const texts: string[] = [];
            for (const m of group) {
              if (c.signal.aborted) return;
              // A message that cannot be opened is still judged by its subject.
              const content = await body(m).catch((e) => {
                if (["changed", "expired"].includes(e.message)) throw e;
                return "";
              });
              texts.push(
                [
                  "[" + numberOf(talk, mailKey(m)) + "]",
                  (es ? "De: " : "From: ") +
                    [m.from, m.sender]
                      .filter(Boolean)
                      .join(" · ")
                      .slice(0, 120),
                  (es ? "Asunto: " : "Subject: ") + m.subject.slice(0, 200),
                  (es ? "Fecha: " : "Date: ") +
                    (m.date ? new Date(m.date).toLocaleString(language) : ""),
                  excerpt(content, free ? 1300 : 1900),
                ].join("\n"),
              );
            }
            const value = JSON.parse(
              await ai(
                {
                  task: "digest",
                  text: es
                    ? "Clasifica y resume estos correos."
                    : "Classify and summarize these messages.",
                  context: texts.join("\n\n").slice(0, 24000),
                  today: now(),
                },
                c,
              ),
            );
            for (const item of readItems(value) ?? []) {
              const [m] = byNumbers(talk, group, [item.id]);
              const { id: _, ...rest } = item;
              if (m) talk.read.set(mailKey(m), rest);
            }
            done += group.length;
            doing({
              label: t("Reading your mail", "Leyendo tu correo"),
              done,
              all: batch.length,
            });
          } catch (e) {
            stop ??= e;
            // The other batches would fail for the same reason.
            if (e instanceof Error && fatal.includes(e.message)) halt = true;
          }
        },
        () => halt || c.signal.aborted,
      );
      const got = batch.filter((m) => talk.read.has(mailKey(m))).length;
      const halted = c.signal.aborted;
      if (!got) {
        if (halted) throw new Stopped();
        throw stop ?? Error("invalid");
      }
      if (got < batch.length && !halted)
        fail({
          text:
            batch.length -
            got +
            t(
              " messages could not be read. ",
              " correos no se pudieron resumir. ",
            ) +
            (stop ? errorText(stop, t) : ""),
          again: () =>
            void busy(t("Preparing", "Preparando"), (x) => overview(range, x)),
        });
    }
    const read = all.filter((m) => talk.read.has(mailKey(m)));
    // Trying again completes the previous overview instead of repeating it.
    if (talk.said.at(-1)?.digest?.range === range) talk.said.pop();
    const order = (m: Row) => groups.indexOf(talk.read.get(mailKey(m))!.group);
    say({
      who: "ai",
      text:
        read.length +
        t(
          read.length === 1 ? " message" : " messages",
          read.length === 1 ? " correo" : " correos",
        ) +
        " · " +
        titles[range],
      digest: {
        range,
        keys: read.sort((a, b) => order(a) - order(b)).map(mailKey),
        more: all.length - read.length,
      },
    });
  }

  // ---- Conversation.
  async function draft(m: Row, note: string, c: AbortController) {
    const key = mailKey(m);
    const before = [...talk.said].reverse().find((s) => s.draft)?.draft;
    doing({ label: t("Writing the reply", "Redactando la respuesta") });
    cut.current = false;
    const first = m.from.split(/[ ,@]/)[0].slice(0, 120);
    const guide = await request<{ current: { rules: { reply?: string } } }>(
      "replies",
      { id: m.a.id },
    )
      .then((v) => v.current.rules.reply)
      .catch(() => undefined);
    const common = { provider: provider as Brief["provider"], first, guide };
    let value: string;
    if (note && before?.key === key)
      value = await ai(
        { ...common, task: "revise", text: note, context: before.text },
        c,
      );
    else {
      const original = (m.subject + "\n" + (await body(m))).slice(0, 24000);
      value = await ai(
        {
          ...common,
          ...(note
            ? { task: "write", text: note, context: original }
            : { task: "reply", text: original }),
          subject: m.subject.slice(0, 300),
          today: now().slice(0, 60),
        },
        c,
      );
    }
    say({
      who: "ai",
      text: t(
        "Draft for you to review. Nothing has been sent.",
        "Borrador para que lo revises. No se ha enviado nada.",
      ),
      mails: [key],
      draft: { key, text: value, cut: cut.current },
    });
  }
  async function answer(said: string, before: string, c: AbortController) {
    await permit();
    doing({ label: t("Thinking", "Pensando") });
    const list = mailList(talk, latest.current, free ? 4500 : 23000, es);
    const turn = readTurn(
      JSON.parse(
        await ai(
          {
            task: "chat",
            text: said,
            context: list.text || (es ? "(sin correos)" : "(no messages)"),
            talk: free ? before.slice(-1500) : before || undefined,
            today: now(),
          },
          c,
        ),
      ),
    );
    if (!turn) throw Error("invalid");
    const rows = latest.current;
    if (turn.digest) return overview(turn.digest, c);
    const [target] = byNumbers(talk, rows, [turn.reply]);
    if (target) return draft(target, turn.note, c);
    const read = byNumbers(talk, rows, turn.read);
    const show = byNumbers(talk, rows, turn.show);
    if (!read.length) {
      say({
        who: "ai",
        text:
          turn.answer ||
          (show.length
            ? ""
            : t("I found nothing about that.", "No encontré nada sobre eso.")),
        mails: show.map(mailKey),
      });
      return;
    }
    doing({
      label:
        t("Reading ", "Leyendo ") +
        read.length +
        t(
          read.length === 1 ? " message" : " messages",
          read.length === 1 ? " correo" : " correos",
        ),
    });
    const texts: string[] = [];
    for (const m of read) {
      if (c.signal.aborted) throw new Stopped();
      texts.push(
        [
          m.from + " · " + m.subject,
          m.date ? new Date(m.date).toLocaleString(language) : "",
          excerpt(await body(m), free ? 1000 : 4500),
        ].join("\n"),
      );
    }
    cut.current = false;
    const value = await ai(
      {
        task: "ask",
        provider: provider as Brief["provider"],
        text: said,
        context: texts.join("\n\n---\n\n").slice(0, 24000),
        talk: free ? before.slice(-1000) : before || undefined,
        today: now(),
      },
      c,
    );
    say({
      who: "ai",
      text:
        value + (cut.current ? t(" (cut answer)", " (respuesta cortada)") : ""),
      mails: [...new Set([...read, ...show].map(mailKey))],
    });
  }
  async function send(value: string) {
    const said = value.trim().slice(0, 2000);
    if (!said || !ready || work) return;
    if (
      /^(cada (vez|d[ií]a|semana|lunes|martes|mi[eé]rcoles|jueves|viernes)|cuando (llegue|reciba|me)|siempre que|every (time|day|week|friday)|whenever|when (a|an|i|new) )/i.test(
        said,
      )
    ) {
      automate(said);
      return;
    }
    const before = history(talk, es);
    say({ who: "user", text: said });
    type("");
    await busy(t("Thinking", "Pensando"), (c) => answer(said, before, c));
  }
  const titles: Record<Range, string> = {
    today: t("Today", "Hoy"),
    unread: t("Unread", "Sin leer"),
    week: t("Last 7 days", "Últimos 7 días"),
    all: t("Whole inbox", "Toda la bandeja"),
  };
  const heads: Record<Group, string> = {
    urgent: t("Urgent", "Urgente"),
    reply: t("To answer", "Por responder"),
    pay: t("To pay", "Por pagar"),
    info: t("For your information", "Solo informativo"),
  };
  function start(range: Range) {
    if (work) return;
    say({ who: "user", text: titles[range] });
    void busy(t("Preparing", "Preparando"), (c) => overview(range, c));
  }
  function card(key: string, quiet = false) {
    const m = find(key);
    if (!m)
      return (
        <li key={key} className="chatGone">
          {t("No longer in the inbox", "Ya no está en la bandeja")}
        </li>
      );
    const known = talk.read.get(key);
    return (
      <li key={key}>
        <button
          className="chatMail"
          onClick={() => open(m.a.id, m.id, m.epoch)}
        >
          <span>
            <b>{m.from || m.sender}</b>
            {!!m.date && (
              <time>
                {new Date(m.date).toLocaleDateString(language, {
                  day: "numeric",
                  month: "short",
                })}
              </time>
            )}
          </span>
          <span className="chatSubject">{m.subject}</span>
          {known && <span className="chatSummary">{known.summary}</span>}
          {(known?.due || many) && (
            <span className="chatFacts">
              {known?.due && (
                <em>
                  {t("Due ", "Para el ")}
                  {new Date(known.due + "T12:00").toLocaleDateString(language, {
                    day: "numeric",
                    month: "short",
                  })}
                </em>
              )}
              {many && m.a.address}
            </span>
          )}
        </button>
        {!quiet && (
          <button
            className="chatReply"
            disabled={!!work}
            aria-label={
              t("Draft a reply to ", "Preparar respuesta a ") +
              (m.from || m.subject)
            }
            onClick={() => {
              say({
                who: "user",
                text:
                  t("Draft a reply to ", "Prepara una respuesta a ") + m.from,
              });
              void busy(t("Thinking", "Pensando"), async (c) => {
                await permit();
                await draft(m, "", c);
              });
            }}
          >
            <Reply />
            {t("Reply", "Responder")}
          </button>
        )}
      </li>
    );
  }
  function digest(d: NonNullable<Said["digest"]>) {
    return (
      <>
        {groups.map((g) => {
          const keys = d.keys.filter((k) => talk.read.get(k)?.group === g);
          return (
            !!keys.length && (
              <details
                key={g}
                className="chatGroup"
                data-group={g}
                open={g !== "info" || d.keys.length === keys.length}
              >
                <summary>
                  {heads[g]} <span>{keys.length}</span>
                </summary>
                <ul>{keys.map((k) => card(k, g === "info"))}</ul>
              </details>
            )
          );
        })}
        {d.more > 0 && (
          <button
            className="chatMore"
            disabled={!!work}
            onClick={() => start(d.range)}
          >
            {t("Continue with ", "Seguir con ")}
            {d.more}
            {t(" more", " más")}
          </button>
        )}
      </>
    );
  }
  if (!ready)
    return (
      <p className="chatEmpty">
        {t(
          "Connect an AI provider in Settings → Writing and AI to talk about your mail.",
          "Conecta un proveedor en Ajustes → Redacción e IA para conversar sobre tu correo.",
        )}
      </p>
    );
  return (
    <section
      className="mailChat"
      aria-label={t("Chat about your mail", "Conversación sobre tu correo")}
    >
      <div className="chatLog" role="log" aria-busy={!!work}>
        {!talk.said.length && (
          <div className="chatEmpty">
            <h3>{t("Ask about your mail", "Pregunta por tu correo")}</h3>
            <p>
              {t(
                "What did Ana ask me? · Which invoices are due this week? · Reply to Luis that I can make it on Monday",
                "¿Qué me pidió Ana? · ¿Qué facturas vencen esta semana? · Responde a Luis que sí puedo el lunes",
              )}
            </p>
          </div>
        )}
        {talk.said.map((s, i) => (
          <div key={i} className="chatTurn" data-who={s.who}>
            {s.text && <p dir="auto">{s.text}</p>}
            {s.draft && (
              <div className="chatDraft">
                {s.draft.cut && (
                  <small role="alert">
                    {t(
                      "The answer was cut. Check the ending.",
                      "La respuesta llegó cortada. Revisa el final.",
                    )}
                  </small>
                )}
                <p dir="auto">{s.draft.text}</p>
                <button
                  className="primary"
                  disabled={!find(s.draft.key)}
                  onClick={() => {
                    const m = find(s.draft!.key);
                    if (m) open(m.a.id, m.id, m.epoch, s.draft!.text);
                  }}
                >
                  {t("Open in the editor", "Abrir en el editor")}
                </button>
              </div>
            )}
            {!!s.mails?.length && !s.draft && (
              <ul>{s.mails.map((k) => card(k))}</ul>
            )}
            {s.digest && digest(s.digest)}
          </div>
        ))}
        {ask && (
          <div className="chatAsk" role="group" aria-label={ask.title}>
            <b>{ask.title}</b>
            <p>{ask.detail}</p>
            {ask.remember && (
              <label>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => keep(e.target.checked)}
                />
                {t(
                  "Remember for these accounts and this model",
                  "Recordar para estas cuentas y este modelo",
                )}
              </label>
            )}
            <div>
              <button className="primary" onClick={() => ask.answer(true)}>
                {ask.action}
              </button>
              <button onClick={() => ask.answer(false)}>
                {t("Not now", "Ahora no")}
              </button>
            </div>
          </div>
        )}
        {work && !ask && (
          <div className="chatWork" role="status">
            <LoaderCircle className="spin" />
            {work.label}
            {work.all ? " · " + work.done + " / " + work.all : "…"}
            <button onClick={() => control.current?.abort()}>
              <Square />
              {t("Stop", "Detener")}
            </button>
          </div>
        )}
        {problem && (
          <div className="chatProblem" role="alert">
            {problem.text}
            {problem.again && (
              <button onClick={problem.again}>
                {t("Try again", "Reintentar")}
              </button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="chatFoot">
        <div className="chatChips">
          {(Object.keys(titles) as Range[]).map((r) => {
            const n = inRange(rows, r).length;
            return (
              <button key={r} disabled={!!work || !n} onClick={() => start(r)}>
                {titles[r]} <span>{n}</span>
              </button>
            );
          })}
          {!!talk.said.length && (
            <button
              disabled={!!work}
              onClick={() => {
                talk = newTalk();
                fail(undefined);
                refresh();
              }}
            >
              <Plus />
              {t("New chat", "Nueva conversación")}
            </button>
          )}
        </div>
        <form
          className="chatInput"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            maxLength={2000}
            value={text}
            aria-label={t("Message", "Mensaje")}
            placeholder={t("Ask or request something", "Pregunta o pide algo")}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <Dictation
            tr={t}
            label={t("Dictate message", "Dictar petición")}
            insert={(v) =>
              type((s) =>
                (s && !/\s$/.test(s) ? s + " " + v : s + v).slice(0, 2000),
              )
            }
          />
          <button
            className="primary"
            aria-label={t("Send to the assistant", "Preguntar")}
            disabled={!text.trim() || !!work}
          >
            <ArrowUp />
          </button>
        </form>
        <small>
          {engine}
          {!free &&
            " · " +
              (profile!.daily - profile!.used) +
              t(" requests left today", " solicitudes disponibles hoy")}
          {" · "}
          {t(
            "It never sends, moves or deletes mail.",
            "Nunca envía, mueve ni borra correos.",
          )}
        </small>
      </div>
    </section>
  );
}
