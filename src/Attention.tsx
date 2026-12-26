// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import { evidence } from "./evidence";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";
import { ReadingAssistant } from "./WritingAssistant";
export function Attention({
  id,
  uid,
  from,
  body,
  tr,
  reply,
  conversation,
}: {
  id: string;
  uid: string;
  from: string;
  body: string;
  tr: Tr;
  reply: (s: string) => void;
  conversation?: () => Promise<string>;
}) {
  const [priority, correct] = useState<boolean>(),
    [extra, set] = useState(""),
    [msg, notice] = useState("");
  const proof = evidence(body);
  useEffect(() => {
    let dead = false;
    void request<{ value?: boolean }>("attention", { id, uid })
      .then((r) => {
        if (!dead) correct(r.value);
      })
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [id, uid]);
  const high = priority ?? proof.urgent;
  return (
    <>
      <details className="mailProof" open={high || undefined}>
        <summary>
          {high
            ? tr("Needs your attention", "Requiere tu atención")
            : tr("Summary and priority", "Resumen y prioridad")}{" "}
          {proof.due && " · " + proof.due}
        </summary>
        <p>
          {priority !== undefined
            ? tr("Your choice", "Tu elección")
            : proof.due
              ? tr("Due date found", "Vencimiento detectado")
              : high
                ? tr("Urgent wording", "Menciona urgencia")
                : tr("Normal priority", "Prioridad normal")}{" "}
          · {proof.summary}
        </p>
        {proof.quote && (
          <blockquote>
            {proof.issuer || from} · {proof.currency} {proof.total} ·{" "}
            {proof.quote}
          </blockquote>
        )}
        <button
          className="outline"
          onClick={() =>
            void request("attention", { id, uid, value: !high })
              .then(() => correct(!high))
              .catch(() => notice(tr("Try again", "Inténtalo de nuevo")))
          }
        >
          {high
            ? tr("Mark normal", "Marcar normal")
            : tr("Prioritize", "Dar prioridad")}
        </button>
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
        <span role="status">{msg}</span>
      </details>
      <ReadingAssistant
        key={extra ? "thread" : "single"}
        inbox={id}
        tr={tr}
        message={{ from, body: extra || body }}
        reply={reply}
      />
    </>
  );
}
