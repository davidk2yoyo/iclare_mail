import { ListChecks, ChevronDown } from "lucide-react";
import { InvoiceReview } from "./InvoiceReview";
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from "react";
import { evidence } from "./evidence";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import { ReadingAssistant } from "./WritingAssistant";

export function useAttention({
  enabled,
  id,
  uid,
  body,
  tr,
}: {
  enabled: boolean;
  id: string;
  uid: string;
  body: string;
  tr: Tr;
}) {
  const [priority, correct] = useState<boolean>();
  const [msg, notice] = useState("");
  const proof = useMemo(() => (enabled ? evidence(body) : undefined), [enabled, body]);
  useEffect(() => {
    correct(undefined);
    notice("");
    if (!enabled) return;
    let dead = false;
    void request<{ value?: boolean }>("attention", { id, uid })
      .then((r) => {
        if (!dead) correct(r.value);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [enabled, id, uid]);
  const high = priority ?? !!proof?.urgent;
  const togglePriority = () => {
    if (!enabled) return;
    notice("");
    void request("attention", { id, uid, value: !high })
      .then(() => correct(!high))
      .catch(() => notice(tr("Try again", "Inténtalo de nuevo")));
  };
  return { priority, high, togglePriority, proof, msg, notice };
}

export function Attention({
  id,
  uid,
  from,
  body,
  tr,
  reply,
  conversation,
  document,
  state,
}: {
  document?: boolean;
  id: string;
  uid: string;
  from: string;
  body: string;
  tr: Tr;
  reply: (s: string) => void;
  conversation?: () => Promise<string>;
  state?: ReturnType<typeof useAttention>;
}) {
  const own = useAttention({ enabled: !state, id, uid, body, tr });
  const current = state ?? own;
  const [extra, set] = useState("");
  const [msg, notice] = useState("");
  const proof = current.proof ?? evidence(body);
  const high = current.high;
  const priority = current.priority;
  return (
    <>
      <ReadingAssistant
        key={extra ? "thread" : "single"}
        inbox={id}
        source={document ? "document" : extra ? "thread" : "message"}
        tr={tr}
        message={{ from, body: extra || body }}
        reply={reply}
      />
      <details
        className="mailProof"
        open={high || document || !!proof.check || undefined}
      >
        <summary>
          <ListChecks size={17} aria-hidden />
          {high
            ? tr("Needs your attention", "Requiere tu atención")
            : tr("Summary and priority", "Resumen y prioridad")}{" "}
          {proof.due && !proof.total && " · " + proof.due}
          <ChevronDown size={15} aria-hidden />
        </summary>
        <p>
          {priority !== undefined
            ? tr("Your choice", "Tu elección")
            : proof.due
              ? tr("Due date found", "Vencimiento detectado")
              : high
                ? tr("Urgent wording", "Menciona urgencia")
                : tr("Normal priority", "Prioridad normal")}{" "}
          {!proof.source && <> · {proof.summary}</>}
        </p>
        {proof.quote && (
          <>
            <strong>{proof.issuer || from}</strong>
            <InvoiceReview tr={tr} proof={proof} />
          </>
        )}
        {!state && (
          <button className="outline" onClick={current.togglePriority}>
            {high
              ? tr("Mark normal", "Marcar normal")
              : tr("Prioritize", "Dar prioridad")}
          </button>
        )}
        {conversation && (
          <button
            className="outline"
            onClick={async () => {
              notice(tr("Reading…", "Leyendo…"));
              try {
                set(await conversation());
                notice(
                  tr(
                    "Thread loaded. Choose Summarize.",
                    "Hilo cargado. Pulsa Resumir.",
                  ),
                );
              } catch {
                notice(
                  tr("Couldn't read the thread", "No se pudo leer el hilo"),
                );
              }
            }}
          >
            {tr("Include thread", "Incluir conversación")}
          </button>
        )}
        <span role="status">{msg || current.msg}</span>
      </details>
    </>
  );
}
