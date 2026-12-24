// Compile two static documents. The public directory never includes the mail client.
import { icons } from "@iconify-json/tabler";
import { writeFileSync } from "node:fs";
const names = new Set(
  "inbox star send file-pencil archive search x chevron-left chevron-right check pencil sparkles arrow-right arrow-up-right arrow-back-up trash arrow-back mail-opened mail copy device-floppy notes clock arrow-up filter adjustments-horizontal".split(
    " ",
  ),
);
const icon = (name) => {
  names.add(name);
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
};
function sprite() {
  return `<svg class="sprite" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>${[
    ...names,
  ]
    .map((name) => {
      if (!icons.icons[name]) throw new Error(name);
      return `<symbol id="i-${name}" viewBox="0 0 24 24">${icons.icons[name].body}</symbol>`;
    })
    .join("")}</defs></svg>`;
}
for (const lang of ["es", "en"]) {
  const en = lang === "en";
  const t = (a, b) => (en ? b : a);
  const logo = `<a class="wordmark" href="#top" aria-label="iClare Mail"><img src="assets/mark.svg" alt="" width="42" height="42">iClare<span>Mail</span></a>`;
  const links = [
    ["features", t("Funciones", "Features")],
    ["for-you", t("Para quién", "Who it’s for")],
    ["ecosystem", t("Ecosistema", "Ecosystem")],
    ["faq", t("Preguntas", "FAQ")],
  ];
  const trial = t("Probar gratis", "Try for free");
  const heading = t("Tu correo,", "Your email,");
  const twist = t("a tu manera.", "your way.");
  const intro = t(
    "Todas tus cuentas en un solo lugar. Tus agentes de IA te ayudan a organizar, resumir y responder tus correos.",
    "All your accounts in one place. AI agents help you organize, summarize and reply to your emails.",
  );
  const audiences = [
    [
      "user",
      t("Personas", "Individuals"),
      t("Separa el trabajo de lo personal", "Keep work and life separate"),
      t(
        "Dale a cada cuenta su color, logo y firma. Revisa todos tus mensajes juntos o concéntrate en una sola bandeja.",
        "Give each account its own color, logo and signature. See everything at once or focus on a single inbox.",
      ),
    ],
    [
      "building",
      t("Empresas", "Businesses"),
      t("Que ningún cliente se quede esperando", "Keep customers in the loop"),
      t(
        "Encuentra las conversaciones que necesitan respuesta y prepara borradores para revisarlos antes de enviar.",
        "Spot conversations that need a reply and prepare drafts for review before sending.",
      ),
    ],
    [
      "users-group",
      t("Comunidades", "Communities"),
      t("Más tiempo para tu comunidad", "Make time for your community"),
      t(
        "Agrupa los boletines, destaca los mensajes de tus miembros y prepara respuestas para tu próximo encuentro.",
        "Group newsletters, star messages from members and prepare replies for your next gathering.",
      ),
    ],
  ];
  const faq = [
    [
      t("¿De verdad es gratis?", "Is it really free?"),
      t(
        "Sí. iClare Mail es un proyecto de software libre, gratuito para personas, comunidades y empresas. Funciona sin una suscripción de IA. Si eliges un modelo externo, tu proveedor puede cobrarte por el uso de su API.",
        "Yes. iClare Mail is a free software project for individuals, communities and businesses. It works without an AI subscription. If you choose an external model, your provider may charge for API usage.",
      ),
    ],
    [
      t("¿Qué puedo probar hoy?", "What can I try today?"),
      t(
        "Esta demo interactiva usa mensajes ficticios y respuestas simuladas. Puedes buscar, destacar, archivar y preparar borradores en esta pestaña. Al recargar se restablece todo. La aplicación de escritorio sigue en pruebas privadas.",
        "This interactive demo uses fictional messages and simulated replies. Search, star, archive and create drafts in this tab. Reload to reset. The desktop app is still in private testing.",
      ),
    ],
    [
      t(
        "¿Puedo conservar mi dirección de correo?",
        "Can I keep my email address?",
      ),
      t(
        "Sí. La versión de escritorio en pruebas admite Gmail y Microsoft 365 mediante OAuth, y servidores compatibles con IMAP, POP3 y SMTP. La configuración depende de cada proveedor. La demo web nunca pide credenciales.",
        "Yes. The desktop pilot supports Gmail and Microsoft 365 through OAuth as well as compatible IMAP, POP3 and SMTP servers. Setup depends on your provider. This web demo never asks for credentials.",
      ),
    ],
    [
      t("¿Quién tiene acceso a mis mensajes?", "Who can access my messages?"),
      t(
        "En la aplicación, tú eliges qué cuentas conectar y qué puede consultar un agente. Tu proveedor conserva tus correos. Los adjuntos se descargan a petición y las solicitudes a modelos externos requieren tu autorización.",
        "In the app, you choose which accounts to connect and what an agent can read. Your messages stay with your provider. Attachments load on demand and external AI requests require your approval.",
      ),
    ],
    [
      t(
        "¿Qué significa software libre en iClare Mail?",
        "What does free software mean for iClare Mail?",
      ),
      t(
        "El código original de Mail usa la licencia Apache 2.0, que permite estudiarlo, modificarlo y redistribuirlo bajo sus condiciones. El repositorio de la aplicación todavía es privado. La licencia no se extiende a iClare 360 ni a iClare Health.",
        "Mail’s original code uses the Apache 2.0 license, which allows study, modification and redistribution under its terms. The app repository is still private. The license does not apply to iClare 360 or iClare Health.",
      ) +
        ` <a href="Apache-2.0.txt">${t("Leer la licencia", "Read license")}</a>`,
    ],
    [
      t(
        "¿Necesito tener iClare 360 o iClare Health?",
        "Do I need iClare 360 or iClare Health?",
      ),
      t(
        "Puedes usar Mail por separado. Estamos trabajando en las conexiones con el ecosistema iClare. La demo no comparte datos con estas herramientas.",
        "Mail works independently. Connections to the iClare ecosystem are in development. This demo does not share data with those tools.",
      ),
    ],
  ];
  const products = [
    [
      "iClare",
      "orbit.svg",
      "https://innovaly.solutions/",
      t(
        "Conoce la familia de herramientas de Innovaly para conectar personas, procesos y negocios.",
        "Explore Innovaly’s family of tools for people, processes and businesses.",
      ),
    ],
    [
      "iClare 360",
      "360.webp",
      "https://www.iclare360.com/",
      t(
        "Gestiona clientes, ventas, cotizaciones y proyectos de tu empresa en un mismo lugar.",
        "Manage customers, sales, quotes and projects in one place.",
      ),
    ],
    [
      "iClare Health",
      null,
      "https://innovaly.solutions/productos/iclare-health",
      t(
        "Coordina citas, pacientes y seguimiento clínico en tu centro médico o consultorio.",
        "Coordinate scheduling, patient records and follow-ups for your clinic or practice.",
      ),
    ],
  ];
  const nav = links
    .map(([id, label]) => `<a href="#${id}">${label}</a>`)
    .join("");
  const languageLabel = t("Cambiar a inglés", "Switch to Spanish");
  const close = t("Cerrar", "Close");
  const doc = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="${intro}">
<meta property="og:title" content="iClare Mail · ${heading} ${twist}">
<meta property="og:description" content="${intro}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#eaf5ff">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' data:; font-src 'self' data:">
<link rel="alternate" hreflang="es" href="index.html">
<link rel="alternate" hreflang="en" href="en.html">
<link rel="icon" href="assets/mark.svg">
<link rel="preload" href="assets/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/serif.woff2" as="font" type="font/woff2" crossorigin>
<title>iClare Mail · ${heading} ${twist}</title>
<link rel="stylesheet" href="style.css">
<script defer src="site.js"></script>
</head>
<body id="top">
<a class="skip" href="#main">${t("Ir al contenido", "Skip to content")}</a>
<div class="sky" aria-hidden="true"></div>
<header class="topbar wrap">
 ${logo}
 <nav id="navigation" aria-label="${t("Principal", "Main")}">${nav}</nav>
 <div class="topActions">
  <a class="lang" href="${en ? "index.html" : "en.html"}" aria-label="${languageLabel}" title="${languageLabel}">${icon("world")}${lang.toUpperCase()}${icon("chevron-down")}</a>
  <button class="button dark" data-open>${trial} ${icon("arrow-up-right")}</button>
  <button id="menu" aria-expanded="false" aria-controls="navigation" aria-label="${t("Menú", "Menu")}">${icon("menu-2")}</button>
 </div>
</header>
<main id="main">
 <section class="hero">
  <div class="flight left" aria-hidden="true"><svg viewBox="0 0 400 180"><path d="M-8 154C110 184 215 57 151 66S151 210 337 34"/></svg><img src="assets/plane.svg" alt=""></div>
  <div class="flight right" aria-hidden="true"><svg viewBox="0 0 400 180"><path d="M404 141C221 113 231 22 268 42S248 193 73 65"/></svg><img src="assets/plane.svg" alt=""></div>
  <div class="overline">${icon("brand-open-source")}${t("Gratis · Licencia Apache 2.0", "Free · Apache 2.0 license")}</div>
  <h1>${heading} <em>${twist}</em></h1>
  <p>${intro}</p>
  <div class="calls">
    <button class="button blue" data-open>${t("Probar iClare Mail", "Try iClare Mail")} ${icon("arrow-right")}</button>
    <button class="button glass" data-tour>${icon("player-play-filled")}${t("Ver cómo funciona", "See how it works")}</button>
  </div>
 </section>
 <div id="preview">
  <section class="window" id="window" aria-label="${t("Demo interactiva con datos ficticios", "Interactive demo with fictional data")}">
    <div class="appbar">
      <div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
      <button class="fold" aria-label="${t("Carpetas", "Folders")}" aria-controls="folders" aria-expanded="false">${icon("layout-sidebar")}</button>
      <label class="find">${icon("search")}<input type="search" id="query" placeholder="${t("Buscar en el correo", "Search mail")}" aria-label="${t("Buscar en el correo", "Search mail")}"><kbd>⌘ K</kbd></label>
      <button class="ask" aria-pressed="true" aria-controls="copilot">${icon("sparkles")} ${t("iClare IA", "iClare AI")}</button>
      <button id="expand" aria-label="${t("Ampliar demo", "Expand demo")}" data-open>${icon("maximize")}</button>
      <button id="exit" aria-label="${close}">${icon("x")}</button>
    </div>
    <div class="mailgrid">
      <div id="folders"></div>
      <div id="mailbox"></div>
      <div id="copilot"></div>
    </div>
    <div class="toast" role="status"></div>
  </section>
 </div>
 <div class="caption">${icon("lock")}${t("Demo interactiva con datos ficticios. Sin registro.", "Interactive demo with fictional data. No sign-up.")}</div>
 <section class="features wrap block" id="features">
  <div class="eyebrow">${t("Funciones", "Features")}</div>
  <h2>${t("Tu bandeja. Tus agentes.", "Your inbox. Your agents.")} <em>${t("Tus reglas.", "Your rules.")}</em></h2>
  <div class="benefits">
  ${[
    [
      "mail-check",
      t("Unifica tus cuentas", "Unify your inboxes"),
      t(
        "Pasa de Gmail a Outlook o a tu correo de empresa sin cambiar de aplicación.",
        "Switch between Gmail, Outlook and your work email in one app.",
      ),
    ],
    [
      "microphone",
      t("Dicta o escribe", "Speak or type"),
      t(
        "Convierte una idea en un borrador. Elige el modelo de IA y ajusta el tono antes de responder.",
        "Turn an idea into a draft. Choose an AI model and fine-tune your tone before replying.",
      ),
    ],
    [
      "shield-check",
      t("Aprueba cada cambio", "Review changes"),
      t(
        "Pide al agente que agrupe mensajes. Revisa su propuesta y decide qué archivar.",
        "Ask the agent to group messages. Review its proposal and choose what to archive.",
      ),
    ],
  ]
    .map(
      ([ic, a, b]) =>
        `<article><div class="featureIcon">${icon(ic)}</div><h3>${a}</h3><p>${b}</p></article>`,
    )
    .join("")}
  </div>
  <div class="providers"><span>${t("Compatible con", "Works with")}</span>${[
    ["brand-gmail", "Gmail"],
    ["brand-windows", "Microsoft 365"],
    ["brand-openai", "OpenAI"],
    ["brand-claude", "Claude"],
    ["brand-google-gemini", "Gemini"],
    ["cloud-lock", "Ollama"],
  ]
    .map(([ic, label]) => `<b>${icon(ic)}${label}</b>`)
    .join("")}</div>
 </section>
 <section id="for-you" class="audience wrap block">
  <div class="eyebrow">${t("Para quién", "Who it’s for")}</div>
  <h2>${t("Una bandeja para", "One inbox for")} <em>${t("cada día.", "every day.")}</em></h2>
  <div class="switcher" role="group" aria-label="${t("Elige tu perfil", "Choose your profile")}">
  ${audiences.map(([ic, label], i) => `<button aria-pressed="${i === 0}" data-view="${i}">${icon(ic)}${label}</button>`).join("")}</div>
  ${audiences
    .map(
      ([, label, a, b], i) => `<article class="story" ${i ? "hidden" : ""}>
    <div class="storyCopy"><h3>${a}</h3><p>${b}</p><button class="textLink" data-open>${t("Explorar la demo", "Explore the demo")} ${icon("arrow-right")}</button></div>
    <div class="scene scene${i}" aria-hidden="true">${icon(["inbox", "sparkles", "users-group"][i])}
    ${[
      [
        ["user", t("Personal", "Personal")],
        ["building", t("Trabajo", "Work")],
        ["users", t("Familia", "Family")],
      ],
      [
        ["check", t("Propuesta enviada", "Proposal sent")],
        ["clock", t("Seguimiento pendiente", "Follow-up due")],
        ["file-pencil", t("Borrador listo", "Draft ready")],
      ],
      [
        ["star", t("Miembros", "Members")],
        ["calendar", t("Próximo encuentro", "Next event")],
        ["mail", t("Boletines", "Newsletters")],
      ],
    ][i]
      .map(([ic, label]) => `<span>${icon(ic)} ${label}</span>`)
      .join("")}</div>
  </article>`,
    )
    .join("")}
 </section>
 <section id="ecosystem" class="ecosystem block">
  <div class="wrap">
   <div class="eyebrow">${t("Ecosistema", "Ecosystem")}</div>
   <h2>${t("Descubre el universo", "Explore the world of")} <em>iClare.</em></h2>
   <p>${t("Mail funciona por sí solo. Estamos preparando sus conexiones con el resto de la familia iClare.", "Mail works on its own. We’re building connections with the rest of the iClare family.")}</p>
   <div class="products">${products.map(([name, img, href, desc]) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${img ? `<img src="assets/${img}" alt="" width="76" height="76">` : `<span class="health">${icon("heart-rate-monitor")}</span>`}<h3>${name} ${icon("arrow-up-right")}</h3><p>${desc}</p></a>`).join("")}</div>
  </div>
 </section>
 <section class="questions wrap block" id="faq">
   <div><div class="eyebrow">${t("Preguntas frecuentes", "FAQ")}</div><h2>${t("¿Alguna <em>duda?</em>", "Any <em>questions?</em>")}</h2></div>
   <div class="faqList">${faq.map(([q, a]) => `<details><summary>${q}${icon("plus")}</summary><p>${a}</p></details>`).join("")}</div>
 </section>
 <section class="end block"><img src="assets/mark.svg" width="86" height="86" alt=""><h2>${t("Haz tuyo el", "Make email")} <em>${t("correo.", "yours.")}</em></h2>
  <button class="button blue" data-open>${trial} ${icon("arrow-right")}</button>
 </section>
</main>
<footer class="wrap">${logo}<span>© 2026 INNOVALY BUSINESS</span><a href="credits.txt">${t("Créditos", "Credits")}</a><a href="#top">${t("Volver arriba", "Back to top")} ${icon("arrow-up")}</a></footer>
<dialog id="demo" aria-label="${t("Demo de iClare Mail", "iClare Mail demo")}"><div class="demoTop"></div><div id="stage"></div></dialog>
${sprite()}
</body></html>`;
  writeFileSync(
    new URL("./public/" + (en ? "en" : "index") + ".html", import.meta.url),
    doc,
  );
}
