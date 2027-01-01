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

export function formatDueDate(iso: string, tr: Tr) {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const [year, month, day] = parts;
  const sameYear = year === new Date().getFullYear();
  const formatted = new Intl.DateTimeFormat(tr("en-US", "es-ES"), {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
  return formatted.replace(/\.$/, "");
}

export function formatDueBadge(iso: string, tr: Tr) {
  const label = formatDueDate(iso, tr);
  return tr("Due " + label, "Vence el " + label);
}

export function formatAmount(value: string, currency: string, tr: Tr) {
  const n = Number(value);
  if (!Number.isFinite(n))
    return [value, currency].filter(Boolean).join(" ");
  const opts = {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
  } as unknown as Intl.NumberFormatOptions;
  const formatted = new Intl.NumberFormat(tr("en-US", "es-ES"), opts).format(n);
  return currency ? formatted + " " + currency : formatted;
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
  const localized = {
    ...proof,
    total: proof.total ? formatAmount(proof.total, proof.currency, tr) : "",
    computed: proof.computed
      ? formatAmount(proof.computed, proof.currency, tr)
      : undefined,
    currency: "",
    due: proof.due ? formatDueDate(proof.due, tr) : "",
  };
  return (
    <section
      className="mailProof invoiceCard"
      aria-label={tr("Invoice details", "Datos de la factura")}
    >
      <div className="invoiceHead">
        <ReceiptText size={16} aria-hidden />
        <strong>{proof.issuer || from}</strong>
      </div>
      <InvoiceReview tr={tr} proof={localized} />
    </section>
  );
}
