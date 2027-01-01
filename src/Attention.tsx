import { ReceiptText } from "lucide-react";
import { InvoiceReview } from "./InvoiceReview";
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from "react";
import { evidence } from "./evidence";
import type { Tr } from "./AiSession";
import { request } from "./MailConnections";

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
  const proof = useMemo(
    () => (enabled ? evidence(body) : undefined),
    [enabled, body],
  );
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
  const hasInvoice = !!(proof?.total || proof?.check || proof?.source);
  return { priority, high, togglePriority, proof, hasInvoice, msg, notice };
}

/** Invoice amounts and verification card. Shown only when real amounts exist. */
export function Attention({
  from,
  proof,
  tr,
}: {
  from: string;
  proof?: ReturnType<typeof evidence>;
  tr: Tr;
}) {
  if (!proof || (!proof.total && !proof.check && !proof.source)) return null;
  return (
    <section
      className="mailProof invoiceCard"
      aria-label={tr("Invoice details", "Datos de la factura")}
    >
      <div className="invoiceHead">
        <ReceiptText size={16} aria-hidden />
        <strong>{proof.issuer || from}</strong>
      </div>
      <InvoiceReview tr={tr} proof={proof} />
    </section>
  );
}
