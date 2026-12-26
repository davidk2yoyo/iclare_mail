// SPDX-License-Identifier: Apache-2.0
export function evidence(input: string) {
  const s = input.slice(0, 64000).replace(/[ \t]+/g, " ");
  const d = s.match(
    /(?:vencimiento|vence|due(?: date)?|antes del|deadline)\s*[:\-]?\s*(\d{4}[-/]\d\d[-/]\d\d|\d\d[/-]\d\d[/-]\d{4})/i,
  );
  const parts = d?.[1].split(/[-/]/) ?? [];
  if (parts[2]?.length === 4) parts.reverse();
  const iso = parts.join("-");
  const due =
    iso &&
    Number.isFinite(Date.parse(iso)) &&
    new Date(iso).toISOString().slice(0, 10) === iso
      ? iso
      : "";
  const match = s.match(
    /\b(?:total(?: a pagar| due)?|amount due|importe)\s*:?\s*(USD|COP|EUR|MXN|GBP|€)?\s*\$?\s*(\d[\d.,]*\d|\d)\s*(USD|COP|EUR|MXN|GBP|€)?/i,
  );
  const value = match?.[2] ?? "",
    currency = (match?.[1] || match?.[3] || "")
      .toUpperCase()
      .replace("€", "EUR");
  const normalized = value
    .replace(/[.,](?=\d{3}(?:[.,]|$))/g, "")
    .replace(",", ".");
  const total =
    /^\d{1,12}(\.\d{1,2})?$/.test(normalized) &&
    Number.isSafeInteger(Math.round(Number(normalized) * 100))
      ? normalized
      : "";
  const issuer = s
    .match(
      /(?:emisor|issuer|supplier|proveedor)\s*:\s*([^\n]{1,90}?)(?=\s(?:factura|invoice|total|fecha|date|nit)\b|\n|$)/i,
    )?.[1]
    ?.trim();
  const urgent =
    !!due ||
    /\b(urgent|urgente|action required|requiere respuesta|asap)\b/i.test(s);
  return {
    due,
    total,
    currency,
    urgent,
    issuer,
    quote: [total && match?.[0], due && d?.[0]].filter(Boolean).join(" · "),
    summary: s
      .trim()
      .split(/\n|(?<=\.)\s/)
      .filter(Boolean)
      .slice(0, 2)
      .join(" ")
      .slice(0, 260),
  };
}
