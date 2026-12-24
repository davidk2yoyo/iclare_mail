import type { Tr } from "./AiSession";
import type { Account } from "./MailConnections";
export function sample(tr: Tr, now: number, sequence = 0) {
  const data = [
    [
      "Maya Chen",
      "maya@atlas.test",
      0,
      8,
      tr(
        "Final review · Atlas launch",
        "Revisión final · Lanzamiento de Atlas",
      ),
      tr(
        "Hi Alex,\n\nWe’ve made the last changes to the launch plan. Can you confirm the dates before we share it with the team?\n\n",
        "Hola, Alex:\n\nYa incorporamos los últimos cambios al plan de lanzamiento. ¿Puedes confirmar las fechas antes de compartirlo con el equipo?\n\n",
      ),
      tr("Next steps", "Próximos pasos"),
      tr(
        "\n• Monday — Design review\n• Wednesday — Client presentation\n\nThanks,\nMaya",
        "\n• Lunes — Revisión de diseño\n• Miércoles — Presentación al cliente\n\nGracias,\nMaya",
      ),
    ],
    [
      "Oliver Reed",
      "oliver@studio.test",
      1,
      34,
      tr("Partnership proposal", "Propuesta de colaboración"),
      tr(
        "Could we schedule a walkthrough on Friday? Our team is ready to start the pilot.",
        "¿Podemos hacer una demostración el viernes? El equipo está listo para comenzar el piloto.",
      ),
    ],
    [
      "Isabel Torres",
      "isa@studio.test",
      0,
      72,
      tr("Project North · Weekly notes", "Proyecto Norte · Notas semanales"),
      tr(
        "We’re ready to present the first prototype. Shall I invite the research team?",
        "Ya podemos presentar el primer prototipo. ¿Invito al equipo de investigación?",
      ),
    ],
    [
      "Leo Rivera",
      "leo@nova.test",
      1,
      148,
      tr("Tomorrow’s agenda", "Agenda de mañana"),
      tr(
        "Could we start with the pricing review and leave 15 minutes for questions?",
        "¿Podemos empezar por los precios y dejar 15 minutos para preguntas?",
      ),
    ],
    [
      "Clara Stone",
      "clara@atlas.test",
      0,
      260,
      tr("Brand assets approved", "Identidad visual aprobada"),
      tr(
        "The team approved the new brand guidelines. Thank you for looking after every detail.",
        "El equipo aprobó la nueva guía de marca. Gracias por cuidar cada detalle.",
      ),
    ],
    [
      "Jon Bell",
      "jon@dawn.test",
      1,
      380,
      tr("Demo feedback", "Comentarios sobre la demo"),
      tr(
        "We loved the new account switcher. Can we try it on mobile?",
        "Nos encantó el nuevo selector de cuentas. ¿Podemos probarlo en móvil?",
      ),
    ],
    [
      "Valentina Silva",
      "val@nova.test",
      0,
      1440,
      tr("Team lunch", "Almuerzo del equipo"),
      tr(
        "Table for six booked for noon on Tuesday.",
        "Reservé una mesa para seis el martes a mediodía.",
      ),
    ],
  ] as readonly (readonly [
    string,
    string,
    number,
    number,
    string,
    string,
    string?,
    string?,
  ])[];
  const accounts: Account[] = ["alex@atlas.test", "sales@nova.test"].flatMap(
    (address, i) => [
      { id: "a" + i, kind: i ? "microsoft" : "gmail", address, full: true },
      { id: "s" + i, kind: "smtp", address, host: "smtp.example.test" },
    ],
  );
  const attachment = tr("Launch plan.txt", "Plan de lanzamiento.txt");
  const rows = data.map(
    ([from, reply, i, minutes, subject, intro, bold, end], j) => ({
      id: String(j),
      from,
      reply,
      subject,
      date: now - minutes * 60000,
      unread: j === 0 || j === 2 || j === 3,
      account: "a" + i,
      runs: [
        { text: intro },
        { text: bold ?? "", bold: true },
        { text: end ?? "" },
      ],
      files: j
        ? []
        : [
            {
              name: attachment,
              id: "0",
              size: new TextEncoder().encode(end).length,
            },
          ],
    }),
  );
  for (let n = sequence; n > Math.max(0, sequence - 15); n--) {
    const entry = {
      ...rows[0],
      id: "demo-" + n,
      subject: tr("Atlas · Update ", "Atlas · Actualización ") + n,
      date: now - (sequence - n) * 60000,
    };
    rows.push(entry);
  }
  return {
    accounts,
    rows,
    windows: Object.fromEntries(
      ["a0", "a1"].map((id) => [
        id,
        { at: now, epoch: "demo", rows: rows.filter((r) => r.account === id) },
      ]),
    ),
  };
}
