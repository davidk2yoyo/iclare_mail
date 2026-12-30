// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from "react";
import { errorText, useAi, type Tr } from "./AiSession";
import { isProvider, names } from "./ai-contract";
import type { Brief } from "./assistant";
// Fictional mail only. Nothing from the mailbox is read or sent.
const mail =
  "Hola Alex:\nTe escribo por el proyecto Norte. Necesito que me envíes el contrato firmado antes del viernes 15 de enero de 2027 y que me digas si puedes reunirte el lunes a las 10.\nEl importe acordado es de 1.250 euros.\nGracias,\nAna";
type Check = {
  key: string;
  name: [string, string];
  brief: Omit<Brief, "language">;
  ok: (text: string) => boolean;
};
const has = (text: string, ...all: RegExp[]) => all.every((x) => x.test(text));
export const checks: Check[] = [
  {
    key: "write",
    name: ["Write an email", "Redactar un correo"],
    brief: {
      task: "write",
      text: "pedir a Ana la agenda de la reunión del lunes",
      first: "Ana",
    },
    ok: (s) => s.length > 40 && has(s, /agenda/i, /lunes/i),
  },
  {
    key: "reply",
    name: ["Reply", "Responder"],
    brief: { task: "reply", text: mail, first: "Ana", subject: "Contrato" },
    ok: (s) => s.length > 40 && has(s, /contrato/i, /lunes|reuni/i),
  },
  {
    key: "polish",
    name: ["Polish", "Mejorar"],
    brief: { task: "polish", text: "hola ana como estas te envio el informe" },
    ok: (s) => has(s, /estás/i, /envío/i, /informe/i),
  },
  {
    key: "shorten",
    name: ["Shorten", "Acortar"],
    brief: { task: "shorten", text: mail },
    ok: (s) => s.length < mail.length && has(s, /contrato/i),
  },
  {
    key: "revise",
    name: ["Change on request", "Aplicar un cambio"],
    brief: {
      task: "revise",
      text: "Añade que la llamada será por Teams",
      context: "Hola, Ana:\n¿Hablamos el martes?\nSaludos",
    },
    ok: (s) => has(s, /teams/i, /martes/i),
  },
  {
    key: "subject",
    name: ["Subject", "Asunto"],
    brief: { task: "subject", text: mail },
    ok: (s) => s.length > 3 && s.length < 150,
  },
  {
    key: "translate",
    name: ["Translate", "Traducir"],
    brief: { task: "translate", text: mail, to: "en" },
    ok: (s) => has(s, /contract/i, /friday/i),
  },
  {
    key: "summary",
    name: ["Summarize", "Resumir"],
    brief: { task: "summary", text: mail },
    ok: (s) => has(s, /contrato/i, /viernes|15/i),
  },
  {
    key: "ask",
    name: ["Ask about an email", "Preguntar sobre un correo"],
    brief: { task: "ask", text: "¿Cuál es el importe?", context: mail },
    ok: (s) => has(s, /1[.,\s]?250/),
  },
  {
    key: "digest",
    name: ["Inbox overview", "Resumen de la bandeja"],
    brief: {
      task: "digest",
      text: "Clasifica y resume estos correos.",
      today: "lunes, 11 de enero de 2027",
      context:
        "[1]\nDe: Ana\nAsunto: Contrato\n" +
        mail +
        "\n\n[2]\nDe: Luz Norte\nAsunto: Factura de enero\nTu factura de 80 euros vence el 20 de enero de 2027.\n\n[3]\nDe: Tienda\nAsunto: ¡Urgente! Última oportunidad\nRebajas en zapatos solo esta semana.",
    },
    ok: (s) => {
      const items: { id: string; group: string; due: string }[] =
        JSON.parse(s).items;
      const of = (id: string) => items.find((x) => x.id === id)?.group;
      return (
        ["reply", "urgent"].includes(of("1") ?? "") &&
        of("2") === "pay" &&
        of("3") === "info"
      );
    },
  },
  {
    key: "chat",
    name: ["Chat with Clara", "Conversar con Clara"],
    brief: {
      task: "chat",
      text: "¿Y qué pide ella?",
      today: "lunes, 11 de enero de 2027",
      talk: "Usuario: enséñame el correo de Ana\nAsistente: Aquí lo tienes.\nMostrados en orden: 2",
      context:
        "1 | 2027-01-11 | alex@example.test | Tienda | Rebajas | sin leer\n2 | 2027-01-10 | alex@example.test | Ana | Contrato\n3 | 2027-01-09 | alex@example.test | Luis | Horario",
    },
    ok: (s) => {
      const v = JSON.parse(s);
      return [...v.read, ...v.show].includes("2") && !v.reply && !v.digest;
    },
  },
  {
    key: "organize",
    name: ["Clara organizes in folders", "Clara organiza en carpetas"],
    brief: {
      task: "chat",
      text: "Mueve las facturas a la carpeta Facturas",
      today: "lunes, 11 de enero de 2027",
      context:
        "Carpetas de alex@example.test: INBOX, Facturas\n\nEntrada, más recientes:\n1 | 2027-01-11 | alex@example.test | Tienda | Rebajas | sin leer\n2 | 2027-01-10 | alex@example.test | Luz Norte | Factura de enero\n3 | 2027-01-09 | alex@example.test | Agua | Factura de diciembre",
    },
    ok: (s) => {
      const [a, ...more] = JSON.parse(s).actions;
      return (
        !more.length &&
        a?.do === "move" &&
        a.folder === "Facturas" &&
        a.mails.join() === "2,3"
      );
    },
  },
  {
    key: "agent",
    name: ["Clara reads and drafts", "Clara lee y prepara respuestas"],
    brief: {
      task: "agent",
      text: "Prepara también una respuesta completa.",
      context: "De: Ana\nAsunto: Contrato\n\n" + mail,
    },
    ok: (s) => {
      const v = JSON.parse(s);
      return has(v.summary, /contrato/i) && v.draft.length > 30;
    },
  },
  {
    key: "workflow",
    name: ["Automate a task", "Automatizar una tarea"],
    brief: {
      task: "workflow",
      text: "Cuando llegue una factura, extrae los datos y recuérdame el vencimiento",
    },
    ok: (s) => {
      const v = JSON.parse(s);
      return (
        v.when === "arrival" &&
        v.steps?.some((s: { do: string }) => s.do === "extract")
      );
    },
  },
];
type Row = { state: "ok" | "odd" | "fail"; ms: number; note: string };
export function AiCheck({ tr }: { tr: Tr }) {
  const { profile, invoke } = useAi();
  const [rows, set] = useState<Record<string, Row>>({}),
    [now, at] = useState(""),
    [msg, note] = useState("");
  const control = useRef<AbortController>(undefined);
  const chosen = profile?.writer;
  if (!profile || !isProvider(chosen)) return null;
  const provider = chosen;
  const local = provider === "ollamaLocal";
  const model = profile.models[provider];
  const left = profile.daily - profile.used;
  async function run() {
    if (
      !local &&
      !confirm(
        tr("Run ", "¿Hacer ") +
          checks.length +
          tr(
            " paid requests, or up to twice as many if an answer fails? Only fictional text is sent. Left today: ",
            " solicitudes con coste, o hasta el doble si alguna respuesta falla? Solo se envían textos inventados. Te quedan hoy: ",
          ) +
          left,
      )
    )
      return;
    const c = new AbortController();
    control.current = c;
    set({});
    note("");
    for (const item of checks) {
      if (c.signal.aborted) break;
      at(item.key);
      const start = performance.now();
      let row: Row;
      try {
        const text = await invoke(
          "write",
          { ...item.brief, provider, language: "es" },
          c.signal,
          undefined,
          {},
        );
        let good = false;
        try {
          good = item.ok(text);
        } catch {
          /* An unreadable answer is not a good one. */
        }
        row = {
          state: good ? "ok" : "odd",
          ms: performance.now() - start,
          note: text,
        };
      } catch (e) {
        if (c.signal.aborted) break;
        row = {
          state: "fail",
          ms: performance.now() - start,
          note: e instanceof Error ? e.message : "unavailable",
        };
      }
      set((v) => ({ ...v, [item.key]: row }));
      // The rest would fail for the same reason.
      if (["credential", "limited", "limit", "missing"].includes(row.note))
        break;
    }
    at("");
  }
  const states = {
    ok: tr("Works", "Funciona"),
    odd: tr("Answered, but not as expected", "Respondió, pero no lo esperado"),
    fail: tr("Failed", "Falló"),
  };
  const done = Object.values(rows);
  return (
    <section className="aiCheck">
      <h3>{tr("Test every AI feature", "Probar todas las funciones")}</h3>
      <p>
        {tr(
          "Uses invented mail, never yours. Model: ",
          "Usa correos inventados, nunca los tuyos. Modelo: ",
        )}
        {names[provider]} · {model}
      </p>
      <div className="configActions">
        {now ? (
          <button
            type="button"
            onClick={() => {
              control.current?.abort();
              at("");
            }}
          >
            {tr("Stop", "Detener")}
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={!local && left < 1}
            onClick={() => void run()}
          >
            {tr("Test everything", "Probar todas las funciones")}
          </button>
        )}
        {!now && done.length > 0 && (
          <button
            type="button"
            onClick={async () => {
              const lines = checks
                .filter((c) => rows[c.key])
                .map((c) => {
                  const r = rows[c.key];
                  return [
                    r.state.toUpperCase(),
                    c.key,
                    (r.ms / 1000).toFixed(1) + " s",
                    r.state === "ok"
                      ? ""
                      : JSON.stringify(r.note.slice(0, 400)),
                  ].join(" · ");
                });
              await navigator.clipboard.writeText(
                [
                  "iClare Mail · " + names[provider] + " · " + model,
                  ...lines,
                ].join("\n"),
              );
              note(tr("Report copied", "Informe copiado"));
            }}
          >
            {tr("Copy report", "Copiar informe")}
          </button>
        )}
        <span role="status">
          {msg ||
            (done.length > 0 &&
              done.filter((r) => r.state === "ok").length +
                " / " +
                checks.length +
                tr(" work", " funcionan"))}
        </span>
      </div>
      {(now || done.length > 0) && (
        <ul>
          {checks.map((c) => {
            const r = rows[c.key];
            return (
              <li key={c.key} data-state={r?.state}>
                <b>{tr(...c.name)}</b>
                <span>
                  {r
                    ? states[r.state] + " · " + (r.ms / 1000).toFixed(1) + " s"
                    : now === c.key
                      ? tr("Testing…", "Probando…")
                      : "—"}
                </span>
                {r && r.state === "fail" && (
                  <p>{errorText(Error(r.note), tr)}</p>
                )}
                {r && r.state !== "fail" && (
                  <details>
                    <summary>{tr("See answer", "Ver respuesta")}</summary>
                    {r.note}
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
