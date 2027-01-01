// A provider that behaves like a real reasoning model, not an ideal one.
export const letter =
  "Hola Alex:\nEspero que estés muy bien.\nNecesito que me envíes el contrato firmado antes del viernes y que me digas si vienes el lunes a las 10.\nGracias,\nAna";
export const answers = {
  write: "Hola, Ana:\n\n¿Me envías la agenda del lunes?\n\nSaludos",
  reply:
    "Hola, Ana:\n\nTe enviaré el contrato firmado antes del viernes. Sobre el lunes a las 10: [PENDIENTE]\n\nSaludos",
  revise: "Hola, Ana:\n\nTe enviaré el contrato por Teams.\n\nSaludos",
  polish: "Hola, Ana. ¿Cómo estás?",
  shorten: "Ana: te envío el contrato el viernes.",
  formal: "Estimada Ana:\n\nLe enviaré el contrato el viernes.",
  friendly: "¡Hola, Ana! Te mando el contrato el viernes.",
  subject: "Contrato firmado",
  summary: "Ana pide el contrato firmado antes del viernes.",
  ask: 'El viernes: "antes del viernes".',
  translate: "Hi Ana, I will send the contract on Friday.",
  learn: "Tono cercano. Frases cortas.",
  agent: JSON.stringify({
    type: "client",
    summary: "Ana pide el contrato firmado antes del viernes.",
    request: "Enviar el contrato firmado",
    due: "",
    draft: "Hola, Ana: te enviaré el contrato. El lunes: [PENDIENTE]",
    folder: "",
    yes: [],
  }),
  digest: JSON.stringify({
    items: [{ id: "1", group: "urgent", summary: "Pide el contrato", due: "" }],
  }),
  chat: JSON.stringify({
    actions: [],
    answer: "Ana pide el contrato.",
    read: [],
    show: ["1"],
    reply: "",
    note: "",
    digest: "",
  }),
  letter: JSON.stringify({
    subject: "Feliz Navidad, {{primer nombre}}",
    text: "Hola {{nombre}}:\n\nGracias por confiar en nosotros este año. Os deseamos felices fiestas a ti y a {{empresa}}.\n\nUn abrazo",
  }),
  block: JSON.stringify({
    name: "Servicio al cliente",
    ways: [
      {
        name: "Reclamo urgente",
        hint: "El cliente está enfadado o no puede trabajar",
        steps: [
          { do: "label", to: "Urgente", days: 0, note: "" },
          { do: "forward", to: "marta@example.test", days: 0, note: "" },
          { do: "mail", to: "inventada@example.test", days: 0, note: "Mira" },
        ],
      },
      {
        name: "Consulta",
        hint: "Pregunta por un pedido",
        steps: [{ do: "reply", to: "", days: 0, note: "Responder claro" }],
      },
    ],
  }),
  workflow: JSON.stringify({
    name: "Contratos",
    when: "arrival",
    days: 0,
    weekdays: [],
    time: "",
    look: "either",
    words: ["contrato"],
    except: [],
    question: "",
    steps: [
      { do: "summary", to: "", days: 0, note: "" },
      { do: "reply", to: "", days: 0, note: "" },
    ],
    otherwise: [],
    missing: "",
  }),
};
const marks = [
  ["agent", "Lee este correo para su destinatario"],
  ["digest", "La publicidad nunca es urgente"],
  ["chat", "Eres Clara, la asistente"],
  ["ask", "Cita entre comillas"],
  ["revise", "aplicando el cambio pedido"],
  ["learn", "Describe el estilo"],
  ["write", "Escribe un correo completo a partir"],
  ["reply", "Escribe una respuesta completa y amable"],
  ["polish", "Corrige ortografía"],
  ["shorten", "Acorta el mensaje"],
  ["formal", "tono formal"],
  ["friendly", "tono cercano"],
  ["subject", "solo un asunto"],
  ["summary", "Resume para alguien"],
  ["translate", "Traduce el texto"],
  ["workflow", "Dibuja una automatización"],
  ["block", "Diseña un bloque reutilizable"],
  ["letter", "Escribe un correo modelo"],
];
export const taskOf = (prompt) =>
  marks.find(([, m]) => prompt.includes(m))?.[0];
/** `script(task, n)` may change one answer: text, finish, status, or refuse. */
export function nebius(script = () => ({})) {
  const calls = [];
  const send = async (url, options) => {
    const body = JSON.parse(options.body);
    const task = taskOf(body.messages[0].content);
    calls.push({ url, task, body });
    const n = calls.filter((c) => c.task === task).length;
    const plan = script(task, n, body) ?? {};
    if (plan.status) return Response.json({}, { status: plan.status });
    const text = plan.text ?? answers[task] ?? "OK",
      finish = plan.finish ?? "stop",
      reasoning_content = "El usuario quiere algo. Lo pienso.";
    if (plan.wait && !body.stream)
      await new Promise((r) => setTimeout(r, plan.wait));
    if (!body.stream)
      return Response.json({
        choices: [
          {
            message: { content: text, reasoning_content },
            finish_reason: finish,
          },
        ],
      });
    const events = [
      { delta: { role: "assistant", reasoning_content } },
      ...text.split(/(?<=\s)/).map((content) => ({ delta: { content } })),
      { delta: {}, finish_reason: finish },
    ].map((c) => "data: " + JSON.stringify({ choices: [c] }) + "\n\n");
    const bytes = new TextEncoder().encode(
      events.join("") + (plan.done === false ? "" : "data: [DONE]\n\n"),
    );
    // Pieces of seven bytes split accents and lines, as a network does.
    let at = 0;
    return new Response(
      new ReadableStream({
        async pull(c) {
          if (plan.wait && !at)
            await new Promise((r) => setTimeout(r, plan.wait));
          if (at >= bytes.length) c.close();
          else c.enqueue(bytes.slice(at, (at += 7)));
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  return { send, calls };
}
