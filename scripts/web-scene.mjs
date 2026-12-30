// Fictional mail for the pictures of the website. Nobody real appears here.
const hour = 3600000;
const body = {
  es: (s) => `Hola Alex:\n\n${s}\n\nGracias.`,
  en: (s) => `Hi Alex,\n\n${s}\n\nThank you.`,
};
export const words = {
  es: {
    pay: "Pagos",
    ask: "boletín",
    client: "lucia@estudionorte.test",
    invoice: "Factura de diciembre",
    weekly: "Cada viernes a las 16 hazme un resumen",
  },
  en: {
    pay: "Payments",
    ask: "newsletter",
    client: "lucy@northstudio.test",
    invoice: "December invoice",
    weekly: "Every Friday at 16:00 make me a summary",
  },
};
/** The mail that arrives while the pictures are taken. */
export const arrivals = (lang) =>
  (lang === "en"
    ? [
        [
          "billing@brightoffice.test",
          "December invoice",
          "Here is your invoice. Total: 148.50 EUR. Due: 2027-01-12.",
        ],
        ["news@designweekly.test", "This month’s newsletter", "Five ideas."],
        [
          "lucy@northstudio.test",
          "Can we meet on Thursday?",
          "Does ten o’clock work for you?",
        ],
      ]
    : [
        [
          "facturas@oficinaclara.test",
          "Factura de diciembre",
          "Te enviamos tu factura. Total: 148,50 EUR. Vence: 2027-01-12.",
        ],
        ["hola@disenosemanal.test", "Boletín de este mes", "Cinco ideas."],
        [
          "lucia@estudionorte.test",
          "¿Nos vemos el jueves?",
          "¿Te va bien a las diez?",
        ],
      ]
  ).map(([from, subject, text], i) => ({
    from,
    to: "alex@example.test",
    subject,
    date: Date.now() - (i + 1) * 60000,
    body: body[lang](text),
    flags: new Set(),
  }));
export function scene(lang) {
  const en = lang === "en";
  const old = arrivals(lang)
    .map((m, i) => ({ ...m, flags: [], date: Date.now() - (i + 20) * hour }))
    .reverse();
  const name = (es, english) => (en ? english : es);
  return {
    INBOX: { messages: old },
    [name("Borradores", "Drafts")]: { use: "\\Drafts" },
    [name("Enviados", "Sent")]: { use: "\\Sent" },
    [name("Archivo", "Archive")]: { use: "\\Archive" },
    [name("Papelera", "Trash")]: { use: "\\Trash" },
    [words[lang].pay]: {},
    [name("Clientes", "Customers")]: {},
  };
}
