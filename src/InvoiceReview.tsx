// SPDX-License-Identifier: Apache-2.0
import type { Tr } from "./AiSession";
import type { evidence } from "./evidence";
export function InvoiceReview({
  proof: p,
  tr,
}: {
  proof: Partial<ReturnType<typeof evidence>>;
  tr: Tr;
}) {
  if (!p.quote) return null;
  return (
    <div className="invoiceReview">
      <div>
        {p.total && (
          <span>
            {tr("Total", "Total")}
            <strong>
              {p.currency} {p.total}
            </strong>
          </span>
        )}
        {p.due && (
          <span>
            {tr("Due", "Vencimiento")}
            <strong>{p.due}</strong>
          </span>
        )}
      </div>
      {p.check === "ambiguous" ? (
        <b>
          {tr(
            "Check the source. The amounts or currencies are ambiguous.",
            "Revisa el original. Los importes o las monedas son ambiguos.",
          )}
        </b>
      ) : p.check === "mismatch" ? (
        <b>
          {tr(
            "The amounts do not add up. Calculated total",
            "Los importes no cuadran. Total calculado",
          )}{" "}
          · {p.currency} {p.computed}
        </b>
      ) : p.check === "balanced" ? (
        <small>{tr("The amounts add up", "Los importes cuadran")}</small>
      ) : null}
      <details>
        <summary>{tr("View source amounts", "Ver datos de origen")}</summary>
        <blockquote>{p.quote}</blockquote>
      </details>
    </div>
  );
}
