// SPDX-License-Identifier: Apache-2.0
// Periods of mail in the person's words, without asking a model. Dates are
// local days, YYYY-MM-DD. The end is not included.
export type Span = { since: string; before?: string };
const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const months =
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
    " ",
  );
const english =
  "january february march april may june july august september october november december".split(
    " ",
  );
const counts: Record<string, number> = {
  un: 1,
  una: 1,
  a: 1,
  one: 1,
  dos: 2,
  two: 2,
  tres: 3,
  three: 3,
  cuatro: 4,
  four: 4,
  seis: 6,
  six: 6,
  doce: 12,
  twelve: 12,
};
/** Back by months, without falling into the next one from a 31st. */
export function back(now: Date, n: number) {
  const first = new Date(now.getFullYear(), now.getMonth() - n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(
    first.getFullYear(),
    first.getMonth(),
    Math.min(now.getDate(), last),
  );
}
const month = (year: number, m: number): Span => ({
  since: dayOf(new Date(year, m, 1)),
  before: dayOf(new Date(year, m + 1, 1)),
});
/** The period of "summarise the last three months", or nothing. */
export function spanIn(text: string, now = new Date()): Span | undefined {
  const s = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  // Only a request for a summary of the period and nothing else in it.
  if (
    !/^(?:clara[,:]? )?(?:me )?(?:puedes |haz(?:me)? (?:un )?|dame (?:un )?|quiero (?:un )?|can you |give me (?:a )?)?(?:resum|summar)/.test(
      s,
    ) ||
    /\b(?:sobre|acerca|about|from|firma|factura\w*|invoice\w*)\b/.test(s) ||
    /\S+@\S+/.test(s) ||
    /\bde (?!l[ao]s? |este |esta |mi |mis |correo|ultim|todo|hace|\d|un |una |dos |tres |seis |enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/.test(
      s,
    )
  )
    return;
  const n = "(\\d{1,2}|" + Object.keys(counts).join("|") + ")";
  const some = new RegExp(
    `(?:ultim[oa]s?|last|past) ${n} (mes(?:es)?|months?|semanas?|weeks?|dias?|days?)\\b`,
  ).exec(s);
  if (some) {
    const k = counts[some[1]] ?? Number(some[1]);
    if (!k) return;
    if (/^m/.test(some[2]))
      return k <= 24 ? { since: dayOf(back(now, k)) } : undefined;
    const days = /^(?:sem|week)/.test(some[2]) ? k * 7 : k;
    return {
      since: dayOf(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - days),
      ),
    };
  }
  if (/\b(?:mes pasado|last month)\b/.test(s))
    return month(now.getFullYear(), now.getMonth() - 1);
  if (/\b(?:ultimo mes|past month)\b/.test(s))
    return { since: dayOf(back(now, 1)) };
  if (/\b(?:este mes|this month)\b/.test(s))
    return { since: dayOf(new Date(now.getFullYear(), now.getMonth(), 1)) };
  if (/\b(?:ultimo ano|past year|last year)\b/.test(s))
    return { since: dayOf(back(now, 12)) };
  if (/\b(?:este ano|this year)\b/.test(s))
    return { since: now.getFullYear() + "-01-01" };
  for (const names of [months, english]) {
    const named = new RegExp(
      `\\b(?:de|in|of|for|en|mes de) (?:mes de )?(${names.join("|")})(?:,? (?:de |del )?(20\\d\\d))?\\b`,
    ).exec(s);
    if (!named) continue;
    const m = names.indexOf(named[1]);
    const year = named[2]
      ? Number(named[2])
      : // A month still to come is the one of last year.
        now.getFullYear() - (m > now.getMonth() ? 1 : 0);
    return month(year, m);
  }
}
export const validSpan = (v: Span, now = new Date()) =>
  /^\d{4}-\d\d-\d\d$/.test(v.since) &&
  v.since <= dayOf(now) &&
  (v.before === undefined ||
    (/^\d{4}-\d\d-\d\d$/.test(v.before) && v.before > v.since));
