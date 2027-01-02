// SPDX-License-Identifier: Apache-2.0
import { folderLabel } from "./mail-tools.ts";
import {
  acts,
  drawn,
  fresh,
  isAct,
  isChoice,
  isFork,
  type Act,
  type Ask,
  type Choice,
  type Flow,
  type Step,
  type When,
  type Do,
} from "./flow.ts";
type Say = (en: string, es: string) => string;

export const days = (t: Say) => [
  t("Sunday", "domingo"),
  t("Monday", "lunes"),
  t("Tuesday", "martes"),
  t("Wednesday", "miércoles"),
  t("Thursday", "jueves"),
  t("Friday", "viernes"),
  t("Saturday", "sábado"),
];
const join = (list: string[], last: string) =>
  list.length < 2
    ? (list[0] ?? "")
    : list.slice(0, -1).join(", ") + " " + last + " " + list.at(-1);
const spanText = (minutes: number, t: Say) => {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const d = minutes / 1440;
    return d === 1 ? t("1 day", "1 día") : d + t(" days", " días");
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    const h = minutes / 60;
    return h === 1 ? t("1 hour", "1 hora") : h + t(" hours", " horas");
  }
  return minutes + " min";
};

/** The start of an automation, in words. */
export function whenText(w: When, t: Say): string {
  if (w.on === "arrival")
    return t("When a message arrives", "Cuando llegue un correo");
  if (w.on === "delay")
    return w.days === 1
      ? t(
          "When I go 1 day without answering",
          "Cuando lleve 1 día sin responder",
        )
      : t(
          "When I go " + w.days + " days without answering",
          "Cuando lleve " + w.days + " días sin responder",
        );
  if (w.on === "before" || w.on === "after" || w.on === "due") {
    const filter = w.words?.length
      ? t(" with ", " con ") + join(w.words, t("or", "o"))
      : "";
    const guests = w.guests ? t(" (with guests)", " (con invitados)") : "";
    if (w.on === "after")
      return t("When an event ends", "Al terminar un evento") + filter + guests;
    if (w.on === "due") {
      const d = w.days ?? 0;
      const base = d
        ? t(
            "Before a due date (" + d + (d === 1 ? " day" : " days") + ")",
            "Antes de un vencimiento (" + d + (d === 1 ? " día" : " días") + ")",
          )
        : t("When a due date arrives", "Al llegar un vencimiento");
      return base + filter + guests;
    }
    const mins = w.minutes ?? 60;
    const base =
      mins === 0
        ? t("When an event starts", "Al empezar un evento")
        : t(
            "Before an event (" + spanText(mins, t) + ")",
            "Antes de un evento (" + spanText(mins, t) + ")",
          );
    return base + filter + guests;
  }
  const chosen = w.weekdays ?? [];
  const names = days(t),
    work = [1, 2, 3, 4, 5];
  const which =
    chosen.length === 7
      ? t("Every day", "Cada día")
      : chosen.length === 5 && work.every((d) => chosen.includes(d))
        ? t("Monday to Friday", "De lunes a viernes")
        : t("Every ", "Cada ") +
          join(
            // The week starts on Monday when it is read aloud.
            [...chosen]
              .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
              .map((d) => names[d]),
            t("and", "y"),
          );
  return which + t(" at ", " a las ") + w.time;
}
/** The heading of a question block. */
export function askText(a: Ask, t: Say): string {
  if (a.look === "ai")
    return (
      a.question?.trim() || t("Ask Clara something", "Pregúntale algo a Clara")
    );
  if (a.look === "hours")
    return t("Does it arrive out of hours?", "¿Llega fuera de mi horario?");
  if (a.look === "pdf") return t("Does it have a PDF?", "¿Trae un PDF?");
  const words = join(a.words, t("or", "o"));
  const not = a.not?.length
    ? t(" but not ", " pero no ") + join(a.not, t("or", "o"))
    : "";
  if (!words && !not)
    return a.look === "sender"
      ? t("From whom?", "¿De quién?")
      : t("Which messages?", "¿Qué correos?");
  if (!words) return t("Without ", "Sin ") + join(a.not!, t("or", "o")) + "?";
  const said = {
    sender: t("Is it from ", "¿Es de "),
    subject: t("Does the subject say ", "¿El asunto dice "),
    text: t("Does the message say ", "¿El correo dice "),
    either: t("Does it say ", "¿Dice "),
  }[a.look];
  return said + words + not + "?";
}
export function actText(s: Act, t: Say): string {
  const names: Record<Do, string> = {
    summary: t("Summarize it", "Resumirlo"),
    extract: t("Read total and due date", "Leer total y vencimiento"),
    sort: t("Clara picks the folder", "Clara elige la carpeta"),
    move: s.to
      ? t("Move to ", "Mover a ") + folderLabel(s.to)
      : t("Move to a folder", "Mover a una carpeta"),
    archive: t("Archive it", "Archivarlo"),
    label: s.to
      ? t("Label ", "Etiquetar ") + s.to
      : t("Label it", "Etiquetarlo"),
    star: t("Star it", "Destacarlo"),
    read: t("Mark as read", "Marcar como leído"),
    remind: remindText(s, t),
    event: datedText("event", s, t),
    alarm: datedText("alarm", s, t),
    deadline: datedText("deadline", s, t),
    reply: s.slots
      ? t(
          "Prepare a reply with " + s.slots + " free times",
          "Preparar respuesta con " + s.slots + " huecos",
        )
      : t("Prepare a reply", "Preparar una respuesta"),
    report: t("Write me one summary", "Hacerme un resumen"),
    send: t("Answer by itself", "Responder automáticamente"),
    forward: s.to
      ? t("Forward to ", "Reenviar a ") + s.to
      : t("Forward it", "Reenviarlo"),
    mail: s.to
      ? t("Write to ", "Escribir a ") +
        s.to +
        (s.slots
          ? t(" (" + s.slots + " free times)", " (" + s.slots + " huecos)")
          : "")
      : s.slots
        ? t(
            "Write with " + s.slots + " free times",
            "Escribir con " + s.slots + " huecos",
          )
        : t("Write to a colleague", "Escribir a un compañero"),
    hook: s.url
      ? t("Tell ", "Avisar a ") + host(s.url)
      : t("Tell another app", "Avisar a otra app"),
  };
  return names[s.do];
}
function datedText(kind: "event" | "alarm" | "deadline", s: Act, t: Say) {
  const base =
    kind === "event"
      ? t("Add event to calendar", "Crear evento en el calendario")
      : kind === "alarm"
        ? t("Add calendar reminder", "Crear recordatorio en el calendario")
        : t("Add due date to calendar", "Guardar vencimiento en el calendario");
  if (s.days !== undefined) {
    if (s.days === 0)
      return base + t(" (same day)", " (el mismo día)");
    return (
      base +
      " (" +
      s.days +
      (s.days === 1 ? t(" day before)", " día antes)") : t(" days before)", " días antes)"))
    );
  }
  if (s.minutes !== undefined) {
    if (s.minutes === 0)
      return base + t(" (at start)", " (al empezar)");
    return (
      base +
      " (" +
      spanText(s.minutes, t) +
      t(" before)", " antes)")
    );
  }
  return base;
}
const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
function remindText(s: Act, t: Say) {
  const n = s.days ?? 0;
  if (s.when === "due")
    return n
      ? t(
          "Remind me " + n + (n === 1 ? " day" : " days") + " before it is due",
          "Avisarme " + n + (n === 1 ? " día" : " días") + " antes de vencer",
        )
      : t("Remind me when it is due", "Avisarme el día que vence");
  return n
    ? n === 1
      ? t("Remind me tomorrow", "Avisarme mañana")
      : t("Remind me in " + n + " days", "Avisarme en " + n + " días")
    : t("Remind me now", "Avisarme en el momento");
}
/** The whole automation in one sentence, for the list. */
export function sentence(p: Flow, t: Say): string {
  const low = (s: string) => s[0].toLowerCase() + s.slice(1);
  const plain = (s: string) => low(s.replace(/[¿?]/g, ""));
  const tell = (list: Step[], top: boolean): string => {
    const done = list.filter(isAct),
      fork = list.find(isFork),
      own = list.find(isChoice);
    const parts = [
      join(
        done.map((s) => low(actText(s, t))),
        t("and", "y"),
      ),
    ];
    if (own)
      parts.push(
        t("Clara decides with “", "Clara decide con «") +
          own.pick.name +
          t("”: ", "»: ") +
          own.ways
            .map(
              (w) =>
                w.name + " → " + (tell(w.steps, false) || t("nothing", "nada")),
            )
            .join("; "),
      );
    if (fork) {
      const yes = tell(fork.yes, false),
        no = tell(fork.no, false);
      const asked =
        fork.ask.look === "ai"
          ? t("if “", "si «") + fork.ask.question + t("”", "»")
          : t("if ", "si ") +
            // English turns the question around. Spanish keeps its order.
            plain(askText(fork.ask, t))
              .replace(/^does it say /, "it says ")
              .replace(/^does the (subject|message) say /, "the $1 says ")
              .replace(/^does it have /, "it has ")
              .replace(/^is it /, "it is ");
      parts.push(
        asked +
          (yes ? ", " + yes : "") +
          (no ? t("; otherwise, ", "; si no, ") + no : ""),
      );
    }
    return parts.filter(Boolean).join(top ? ", " : "; ");
  };
  const rest = tell(p.flow, true);
  return whenText(p.when, t) + (rest ? ", " + rest : "") + ".";
}

/** A name from what it does, when the person did not write one. */
export const named = (p: Flow, t: Say) =>
  p.name?.trim() ||
  (acts(p.flow)[0]
    ? actText(acts(p.flow)[0], t)
    : t("New automation", "Nueva automatización"));

export type Idea = {
  key: string;
  icon: string;
  title: string;
  note: string;
  /** It cannot work without a model. */
  ai?: boolean;
  make: () => Flow;
};
/** Starting points named after the result, not after the machinery. */
export function ideas(t: Say): Idea[] {
  const es = t("en", "es") === "es";
  const act = (d: Do, more: Partial<Act> = {}): Act => ({
    id: fresh(),
    do: d,
    ...more,
  });
  const when = (ask: Ask, yes: Step[]): Step[] => [
    { id: fresh(), ask, yes, no: [] },
  ];
  const make = (
    key: string,
    icon: string,
    title: string,
    note: string,
    build: () => Partial<Flow>,
    ai?: boolean,
  ): Idea => ({
    key,
    icon,
    title,
    note,
    ai,
    make: () => ({
      es,
      name: title,
      icon,
      when: { on: "arrival" },
      flow: [],
      ...build(),
    }),
  });
  return [
    make(
      "invoices",
      "finance",
      t("Never miss an invoice", "Que no se me pase una factura"),
      t(
        "Saves the due date in the calendar and reminds me 3 days before",
        "Guarda el vencimiento en el calendario y avisa 3 días antes",
      ),
      () => ({
        flow: when({ look: "either", words: ["factura", "invoice"] }, [
          act("extract"),
          act("label", { to: t("Invoices", "Facturas") }),
          act("deadline", { days: 3 }),
          act("remind", { when: "due", days: 3 }),
        ]),
      }),
    ),
    make(
      "people",
      "inbox",
      t("My customers first", "Mis clientes, primero"),
      t(
        "Stars their mail and prepares a reply",
        "Destaca sus correos y prepara la respuesta",
      ),
      () => ({
        flow: when({ look: "sender", words: [] }, [act("star"), act("reply")]),
      }),
    ),
    make(
      "slots",
      "follow",
      t("Offer free times for a meeting", "Ofrecer huecos para una cita"),
      t(
        "When they ask for a meeting, drafts a reply with three free times",
        "Si piden cita, prepara una respuesta con tres huecos libres",
      ),
      () => ({
        flow: when(
          {
            look: "ai",
            words: [],
            question: t(
              "Does it ask for a meeting or appointment?",
              "¿Pide una cita o reunión?",
            ),
          },
          [
            act("reply", {
              slots: 3,
              duration: 30,
              note: t(
                "Offer these free times: {{slots}}",
                "Ofrece estos huecos libres: {{huecos}}",
              ),
            }),
          ],
        ),
      }),
      true,
    ),
    make(
      "confirm",
      "orbit",
      t(
        "Confirm a meeting the day before",
        "Confirmar reunión el día antes",
      ),
      t(
        "One day before a meeting with guests, prepares a confirmation email",
        "Un día antes de una reunión con invitados, prepara el correo de confirmación",
      ),
      () => ({
        when: { on: "before", minutes: 1440, guests: true },
        flow: [
          act("mail", {
            subject: t(
              "Confirming our meeting tomorrow",
              "Confirmación de nuestra reunión de mañana",
            ),
            text: t(
              "Hello,\n\nI’m writing to confirm our meeting tomorrow. Let me know if we need to adjust the time.",
              "Hola,\n\nTe escribo para confirmar nuestra reunión de mañana. Avísame si hace falta ajustar la hora.",
            ),
          }),
        ],
      }),
    ),
    make(
      "waiting",
      "follow",
      t("Nobody left without an answer", "Que nadie se quede sin respuesta"),
      t(
        "Adds a calendar reminder after 5 days without answering",
        "Me avisa y crea recordatorio si llevo 5 días sin responder",
      ),
      () => ({
        when: { on: "delay", days: 5 },
        flow: [
          act("alarm", { minutes: 0 }),
          act("remind", { when: "later", days: 0 }),
        ],
      }),
    ),
    make(
      "supportCase",
      "follow",
      t(
        "Support case with deadline",
        "Caso de soporte con vencimiento",
      ),
      t(
        "Saves the due date and alerts a colleague",
        "Guarda el vencimiento en el calendario y avisa a un compañero",
      ),
      () => ({
        flow: when(
          {
            look: "ai",
            words: [],
            question: t(
              "Is it a support case with a deadline?",
              "¿Es un caso de soporte con plazo?",
            ),
          },
          [
            act("deadline", { days: 1 }),
            act("mail", {
              to: t("support@example.test", "soporte@ejemplo.test"),
              subject: t(
                "Support case with deadline",
                "Caso de soporte con plazo",
              ),
              text: t(
                "A support case arrived with a deadline. Please review it.",
                "Ha llegado un caso de soporte con plazo. Por favor, revísalo.",
              ),
            }),
          ],
        ),
      }),
      true,
    ),
    make(
      "news",
      "inbox",
      t("Newsletters out of sight", "Boletines fuera de la vista"),
      t("Marks them read and archives them", "Los marca leídos y los archiva"),
      () => ({
        flow: when(
          { look: "either", words: ["newsletter", "boletín", "novedades"] },
          [act("read"), act("archive")],
        ),
      }),
    ),
    make(
      "digest",
      "orbit",
      t("My summary of the week", "Mi resumen de la semana"),
      t(
        "Every Friday, one text with what arrived",
        "Cada viernes, un texto con lo que llegó",
      ),
      () => ({
        when: { on: "schedule", weekdays: [5], time: "16:00" },
        flow: [act("report")],
      }),
    ),
    make(
      "sort",
      "orbit",
      t("Clara keeps my inbox tidy", "Que Clara ordene lo que llega"),
      t(
        "Puts each message in the folder where it fits",
        "Pone cada correo en la carpeta que le toca",
      ),
      () => ({ flow: [act("sort")] }),
      true,
    ),
    make(
      "sales",
      "finance",
      t("Do not lose a sale", "Que no se escape una venta"),
      t(
        "Finds who asks for a price and prepares the reply",
        "Detecta a quien pide precio y prepara la respuesta",
      ),
      () => ({
        flow: when(
          {
            look: "ai",
            words: [],
            question: t(
              "Does it ask for a price or a proposal?",
              "¿Pide un precio o una propuesta?",
            ),
          },
          [act("star"), act("reply")],
        ),
      }),
      true,
    ),
    make(
      "support",
      "follow",
      t("Help requests answered", "Peticiones de ayuda al día"),
      t(
        "Summarizes the problem and prepares the reply",
        "Resume el problema y prepara la respuesta",
      ),
      () => ({
        flow: when(
          {
            look: "ai",
            words: [],
            question: t(
              "Does it ask for help with a problem?",
              "¿Pide ayuda con un problema?",
            ),
          },
          [act("summary"), act("reply")],
        ),
      }),
      true,
    ),
  ];
}

const strip = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
/**
 * Without a model: recognise the usual requests and leave the rest open.
 * What is not understood stays empty on screen. It never means "every message".
 */
export function guess(
  request: string,
  t: Say,
): { flow: Flow; missing: string } {
  const es = t("en", "es") === "es",
    s = strip(request);
  const steps: { do: Do; to: string; days: number; note: string }[] = [];
  const add = (d: Do, to = "", n = 0) => {
    if (!steps.some((x) => x.do === d))
      steps.push({ do: d, to, days: n, note: "" });
  };
  const invoice = /factura|invoice|recibo|receipt/.test(s),
    news = /bolet|newsletter|publicidad|promocion/.test(s);
  // Longer names first, and never the start of another word.
  const named = [
    ["domingos?|sundays?", 0],
    ["lunes|mondays?", 1],
    ["martes|tuesdays?", 2],
    ["miercoles|wednesdays?", 3],
    ["jueves|thursdays?", 4],
    ["viernes|fridays?", 5],
    ["sabados?|saturdays?", 6],
  ] as const;
  let weekdays: number[] = named
    .filter(([r]) => new RegExp("\\b(?:" + r + ")\\b").test(s))
    .map(([, d]) => d);
  if (/lunes a viernes|monday to friday|weekdays|dias laborables/.test(s))
    weekdays = [1, 2, 3, 4, 5];
  else if (/\b(?:cada dia|todos los dias|every day|a diario|daily)\b/.test(s))
    weekdays = [0, 1, 2, 3, 4, 5, 6];
  const clock = s.match(
    /\b(?:a las?|at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|de la (?:tarde|noche))?/,
  );
  let hour = Number(clock?.[1] ?? 9);
  if (hour < 12 && /pm|tarde|noche/.test(clock?.[3] ?? "")) hour += 12;
  const time =
    hour < 24
      ? String(hour).padStart(2, "0") + ":" + (clock?.[2] ?? "00")
      : "09:00";
  const silence =
    /sin (?:responder|respuesta|contestar)|without (?:an )?(?:answer|reply)|unanswered/.test(
      s,
    );
  const count = Number(s.match(/(\d{1,2})\s*(?:dias?|days?)/)?.[1] ?? 0);
  if (
    /orden|clasific|organiz|\bsort\b/.test(s) &&
    !/carpeta de |folder /.test(s)
  )
    add("sort");
  if (invoice && !/solo|only/.test(s)) add("extract");
  if (/resum|summar|digest/.test(s)) add("summary");
  if (/destac|estrella|\bstar\b|importante/.test(s)) add("star");
  if (/leid|mark.*read/.test(s)) add("read");
  const label = request.match(
    /(?:etiqu[eé]t\w*|label)\s+(?:(?:como|con|as|with)\s+)?[«"“]?([^,.;»"”]{2,40}?)[»"”]?(?=\s+(?:y|and)\s|[,.;]|$)/i,
  )?.[1];
  if (label) add("label", label.trim());
  if (/avis|recuerd|remind|notif/.test(s))
    add("remind", "", silence ? 0 : count);
  if (/respuesta|responde|contesta|draft|reply/.test(s) && !silence)
    add("reply");
  if (/archiv/.test(s)) add("archive");
  const folder = request.match(
    /(?:mu[eé]v\w*|ponl\w*|gu[aá]rda\w*|move\w*|put\w*)\b.*?(?:carpeta(?: de)?|folder|\ba\b|\ben\b|\bto\b|\bin\b)\s+(?:la carpeta\s+(?:de\s+)?)?[«"“]?([^,.;»"”]{2,60}?)[»"”]?(?=\s+(?:y|and)\s|[,.;]|$)/i,
  )?.[1];
  if (folder && !steps.some((x) => ["archive", "sort"].includes(x.do)))
    add("move", folder.trim());
  const addresses = [...(request.match(/[\w.+-]+@[\w.-]+\w/g) ?? [])];
  // "Forward it to…": that address receives it, it does not choose it.
  const colleague = request.match(
    /(?:reenv\S*|forward\S*)[^@]*?([\w.+-]+@[\w.-]+\w)/i,
  )?.[1];
  if (colleague) {
    addresses.splice(addresses.indexOf(colleague), 1);
    add("forward", colleague);
  }
  const quoted = [...request.matchAll(/[«"“]([^»"”]{2,60})[»"”]/g)]
    .map((m) => m[1])
    .filter((x) => x !== folder && x !== label);
  const words = addresses.length
    ? addresses
    : quoted.length
      ? quoted
      : invoice
        ? ["factura", "invoice"]
        : news
          ? ["newsletter", "boletín"]
          : [];
  const schedule = weekdays.length > 0 && !silence;
  if (schedule && !steps.length) add("summary");
  if (!steps.length) add(silence ? "remind" : "summary");
  const wide = schedule || silence || steps.some((x) => x.do === "sort");
  const flow = drawn(
    {
      name: "",
      when: silence ? "delay" : schedule ? "schedule" : "arrival",
      days: count,
      weekdays,
      time,
      look: addresses.length ? "sender" : "either",
      words,
      except: [],
      question: "",
      steps,
      otherwise: [],
      missing: "",
    },
    es,
    request,
  );
  if (!words.length && !wide)
    flow.flow = [
      {
        id: fresh(),
        ask: { look: "either", words: [] },
        yes: flow.flow,
        no: [],
      },
    ];
  return {
    flow,
    missing:
      !words.length && !wide
        ? t("Which messages is it for?", "¿Para qué correos es?")
        : "",
  };
}

/**
 * Blocks to start from. They show what is possible; the addresses, the texts
 * and the folders are left for the person to write.
 */
export function blockIdeas(t: Say): { note: string; make: () => Choice }[] {
  const act = (d: Do, more: Partial<Act> = {}): Act => ({
    id: fresh(),
    do: d,
    ...more,
  });
  const make = (
    icon: string,
    name: string,
    note: string,
    prompt: string,
    ways: () => [string, string, Act[]][],
  ) => ({
    note,
    make: (): Choice => ({
      id: fresh(),
      pick: { name, icon, prompt },
      ways: ways().map(([name, hint, steps]) => ({
        id: fresh(),
        name,
        hint,
        steps,
      })),
    }),
  });
  return [
    make(
      "care",
      t("Customer service", "Servicio al cliente"),
      t("Complaints, questions and thanks", "Reclamos, consultas y gracias"),
      t(
        "Sort the mail from customers. An angry customer, or one who cannot work, goes first.",
        "Clasifica los correos de clientes. Un cliente enfadado, o que no puede trabajar, va primero.",
      ),
      () => [
        [
          t("Urgent complaint", "Reclamo urgente"),
          t(
            "The customer is angry, something serious failed or they need it today",
            "El cliente está enfadado, falla algo grave o lo necesita hoy",
          ),
          [
            act("star"),
            act("label", { to: t("Urgent", "Urgente") }),
            act("reply", {
              note: t(
                "Apologise and say that we are already looking into it",
                "Pide disculpas y di que ya lo estamos revisando",
              ),
            }),
          ],
        ],
        [
          t("Question", "Consulta"),
          t(
            "Asks about an order, a schedule or how something works",
            "Pregunta por un pedido, un horario o cómo funciona algo",
          ),
          [act("reply")],
        ],
        [
          t("Thanks", "Agradecimiento"),
          t("Only thanks or confirms", "Solo da las gracias o confirma"),
          [act("archive")],
        ],
      ],
    ),
    make(
      "support",
      t("Technical support", "Soporte técnico"),
      t("Passes each case to a colleague", "Pasa cada caso a un compañero"),
      t(
        "Detect requests for technical help and how serious they are.",
        "Detecta las peticiones de ayuda técnica y su gravedad.",
      ),
      () => [
        [
          t("Serious fault", "Fallo grave"),
          t(
            "They cannot work, lost data or several people are affected",
            "No puede trabajar, perdió datos o afecta a varias personas",
          ),
          [
            act("forward", {
              to: "",
              note: t(
                "Serious fault. Please look at it first.",
                "Fallo grave. Míralo primero, por favor.",
              ),
            }),
            act("star"),
          ],
        ],
        [
          t("Technical question", "Duda técnica"),
          t("Asks how to do something", "Pregunta cómo se hace algo"),
          [
            act("mail", {
              to: "",
              text: t(
                "Hello. A technical question has arrived. Can you take care of it?",
                "Hola. Ha llegado una duda técnica. ¿Puedes encargarte?",
              ),
            }),
          ],
        ],
      ],
    ),
    make(
      "alert",
      t("Emergency", "Emergencia"),
      t("Answers at once and alerts someone", "Responde al momento y avisa"),
      t(
        "Detect real emergencies: a breakdown, an urgent block or a safety problem. Advertising is never an emergency.",
        "Detecta emergencias reales: una avería, un bloqueo urgente o un problema de seguridad. La publicidad nunca es una emergencia.",
      ),
      () => [
        [
          t("It is an emergency", "Es una emergencia"),
          t(
            "Describes damage or danger that cannot wait",
            "Describe un daño o un peligro que no puede esperar",
          ),
          [
            act("send", {
              text: t(
                "We have received your urgent message. If you need help right now, call [PENDING: phone number].",
                "Hemos recibido tu aviso urgente. Si necesitas ayuda ahora mismo, llama al [PENDIENTE: teléfono].",
              ),
            }),
            act("forward", { to: "" }),
            act("star"),
          ],
        ],
      ],
    ),
    make(
      "sales",
      t("Sales", "Ventas"),
      t("Who wants to buy", "Quién quiere comprar"),
      t(
        "Detect who wants to buy or asks for a price.",
        "Detecta a quien quiere comprar o pide un precio.",
      ),
      () => [
        [
          t("Asks for a price", "Pide presupuesto"),
          t("Wants a price or a proposal", "Quiere un precio o una propuesta"),
          [
            act("star"),
            act("label", { to: t("Sales", "Ventas") }),
            act("reply", {
              note: t(
                "Thank them and ask what they need",
                "Da las gracias y pregunta qué necesita",
              ),
            }),
          ],
        ],
        [
          t("Ready to buy", "Listo para comprar"),
          t(
            "Accepts a proposal or wants to place an order",
            "Acepta una propuesta o quiere hacer un pedido",
          ),
          [act("star"), act("remind", { when: "later", days: 1 })],
        ],
      ],
    ),
    make(
      "app",
      t("Tell another app", "Avisar a otra app"),
      t("n8n, Make or your own", "n8n, Make o la tuya"),
      t(
        "Detect confirmed orders and delivery problems.",
        "Detecta pedidos confirmados y problemas de envío.",
      ),
      () => [
        [
          t("Order", "Pedido"),
          t("Confirms an order or a payment", "Confirma un pedido o un pago"),
          [act("hook", { url: "" })],
        ],
        [
          t("Delivery problem", "Problema de envío"),
          t(
            "Late, returned or sent to a wrong address",
            "Retrasado, devuelto o con la dirección mal",
          ),
          [act("hook", { url: "" }), act("star")],
        ],
      ],
    ),
  ];
}
