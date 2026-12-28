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
  const amounts = invoiceAmounts(s);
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
    ...amounts,
    urgent,
    issuer,
    quote: [amounts.source, due && d?.[0]].filter(Boolean).join(" · "),
    summary: keySentences(s),
  };
}

/** Without AI: greetings are skipped and requests are preferred. */
function keySentences(s: string) {
  const all = s
    .trim()
    .split(/\n|(?<=[.?!])\s/)
    .map((x) => x.trim())
    .filter(Boolean);
  const useful = all.filter(
    (x) =>
      !/^(?:hola|buen[oa]s?\s|estimad[oa]|querid[oa]|hi\b|hello|dear|saludos|gracias[,.]?$|thanks[,.]?$|regards|espero que est|i hope|hope you)/i.test(
        x,
      ),
  );
  const asks = useful.filter((x) =>
    /\?|necesit|por favor|podr[ií]as|puedes|env[ií]a|confirm|antes del|a m[aá]s tardar|need|please|could you|can you|before|deadline/i.test(
      x,
    ),
  );
  const chosen = new Set([...asks, ...useful, ...all].slice(0, 2));
  return all
    .filter((x) => chosen.has(x))
    .join(" ")
    .slice(0, 260);
}

// Parse decimal money in integer minor units. Never round a floating point sum.
function money(input: string) {
  let value = input;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value))
    value = value.replaceAll(".", "");
  else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(value))
    value = value.replaceAll(",", "");
  if (!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(value)) return;
  const [whole, frac = ""] = value.split(/[.,]/);
  return {
    minor: Number(whole) * 100 + Number(frac.padEnd(2, "0")),
    text: whole + (frac ? "." + frac : ""),
  };
}
function invoiceAmounts(s: string) {
  const amounts = new Map<string, number>(),
    currencies = new Set<string>(),
    lines: string[] = [];
  let invalid = false,
    total = "";
  const pattern =
    /\b(subtotal|sub-total|descuento|discount|iva|vat|tax|impuesto|total(?: a pagar| due)?|amount due|importe)(?:\s*\(?\s*\d{1,2}(?:[.,]\d{1,2})?\s*%\s*\)?)?\s*[:=;]?\s*(USD|COP|EUR|MXN|GBP|€)?\s*\$?\s*(\d[\d.,]*\d|\d)(?![.,]?\d)(?!\s*%)\s*(USD|COP|EUR|MXN|GBP|€)?/gi;
  for (const m of s.matchAll(pattern)) {
    const key = /^sub/i.test(m[1])
      ? "base"
      : /^d/i.test(m[1])
        ? "discount"
        : /^(iva|vat|tax|impuesto)/i.test(m[1])
          ? "tax"
          : "total";
    for (const c of [m[2], m[4]])
      if (c) currencies.add(c.toUpperCase().replace("€", "EUR"));
    const amount = money(m[3]);
    if (lines.length < 6) lines.push(m[0].trim());
    if (
      !amount ||
      (amounts.has(key) &&
        (key !== "total" || amounts.get(key) !== amount.minor))
    ) {
      invalid = true;
      continue;
    }
    amounts.set(key, amount.minor);
    if (key === "total") total = amount.text;
  }
  const currency = currencies.size === 1 ? [...currencies][0] : "";
  const base = amounts.get("base"),
    tax = amounts.get("tax"),
    discount = amounts.get("discount");
  const sum =
    base === undefined ? undefined : base + (tax ?? 0) - (discount ?? 0);
  const conflict = invalid || currencies.size > 1;
  // Withholdings, shipping or a rate without its amount cannot be reconciled.
  const partial =
    /\b(?:rete(?:nci[oó]n|fuente|iva|ica)|withholding|propina|tip|env[ií]o|shipping|flete|recargo|surcharge)\b/i.test(
      s,
    ) ||
    (tax === undefined && /\b(?:iva|vat|tax|impuesto)\b/i.test(s));
  const matched = sum !== undefined && sum === amounts.get("total");
  const check = conflict
    ? "ambiguous"
    : !total || sum === undefined || (partial && !matched)
      ? ""
      : matched
        ? "balanced"
        : "mismatch";
  return {
    total: conflict ? "" : total,
    currency,
    check,
    source: lines.join(" · ").slice(0, 360),
    computed:
      !conflict && sum !== undefined ? (sum / 100).toFixed(2) : undefined,
  };
}
