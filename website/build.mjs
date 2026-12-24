// Compile two static documents. The public directory never includes the mail client.
import { icons } from "@iconify-json/tabler";
import fluent from "./fluent.json" with { type: "json" };
import { writeFileSync } from "node:fs";
const names = new Set(
  "inbox star archive x chevron-right pencil sparkles arrow-back-up device-floppy color-mail color-star color-document-edit color-document-folder color-calendar color-clock color-news color-mic".split(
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
      if (name.startsWith("color-")) {
        const { size, body } = fluent[name.slice(6)];
        return `<symbol id="i-${name}" viewBox="0 0 ${size} ${size}">${body}</symbol>`;
      }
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
    ["features", t("Agentes de IA", "AI agents")],
    ["for-you", t("Para quién", "Who it’s for")],
    ["updates", t("Novedades", "Updates")],
    ["community", t("Comunidad", "Community")],
  ];
  const repo = "https://github.com/davidk2yoyo/iclare_mail";
  const github = `<a class="gitMark" href="${repo}" target="_blank" rel="noopener noreferrer" title="${t("GitHub · Repositorio privado", "GitHub · Private repository")}"><img src="assets/github.svg" width="24" height="24" alt="GitHub"><span>${t("Acceso privado", "Private access")}</span></a>`;
  const trial = t("Probar gratis", "Try for free");
  const heading = t("Tu correo,", "Your email,");
  const twist = t("tus agentes.", "your agents.");
  const intro = t(
    "Reúne tus cuentas y pídele a la IA que ordene tu correo, resuma lo importante o prepare una respuesta.",
    "Bring your accounts together. Ask AI to sort your mail, sum up what matters or draft a reply.",
  );
  const audiences = [
    [
      "color-person",
      t("Personas", "Individuals"),
      t("Cada cuenta en su sitio", "Keep your accounts straight"),
      t(
        "Cambia de bandeja sin perder tu firma, tu logo ni tus colores.",
        "Switch inboxes and keep each account’s signature, logo and colors.",
      ),
    ],
    [
      "color-building",
      t("Empresas", "Businesses"),
      t("¿Qué cliente espera respuesta?", "Which client needs a reply?"),
      t(
        "Encuentra los pendientes y revisa el borrador de tu agente.",
        "Spot open requests and review your agent’s draft.",
      ),
    ],
    [
      "color-people-community",
      t("Comunidades", "Communities"),
      t("Primero, tu comunidad", "Members come first"),
      t(
        "Aparta los boletines para leer primero a tus miembros.",
        "Set newsletters aside to read your members’ messages first.",
      ),
    ],
  ];
  const faq = [
    [
      t("¿Es gratis?", "Is it free?"),
      t(
        "Sí, para todos. La IA es opcional. Si conectas un modelo de pago, tu proveedor factura el consumo.",
        "Yes, for everyone. AI is optional. If you connect a paid model, the provider bills you for usage.",
      ),
    ],
    [
      t("¿Qué puedo probar?", "What can I try?"),
      t(
        "La demo simula agentes y dictado con mensajes ficticios. No graba ni envía nada. Recarga para empezar de nuevo. La app de escritorio está en pruebas privadas.",
        "The demo simulates agents and dictation with fictional mail. Nothing is recorded or sent. Reload to reset. The desktop app is in private testing.",
      ),
    ],
    [
      t("¿Puedo seguir usando mi correo?", "Can I keep my address?"),
      t(
        "Sí. La app de escritorio admite Gmail, Microsoft 365 y servidores IMAP, POP3 y SMTP compatibles.",
        "Yes. The desktop app supports Gmail, Microsoft 365 and compatible IMAP, POP3 and SMTP servers.",
      ),
    ],
    [
      t("¿Quién elige la IA?", "Who chooses the AI?"),
      t(
        "Tú. Usa Ollama en tu equipo o tu propia clave de API. Para dictar con Whisper necesitas una clave de OpenAI. Tú autorizas qué datos se comparten.",
        "You do. Run Ollama locally or bring your own API key. Whisper dictation needs an OpenAI key. You decide what to share.",
      ),
    ],
    [
      t("¿Qué licencia tiene?", "What’s the license?"),
      t(
        "El código original de Mail usa Apache 2.0. El repositorio sigue privado. La licencia no cubre iClare 360 ni Health.",
        "Mail’s original code uses Apache 2.0. The repository is still private. The license excludes iClare 360 and Health.",
      ) + ` <a href="Apache-2.0.txt">${t("Leer licencia", "Read license")}</a>`,
    ],
  ];
  const products = [
    [
      "Innovaly",
      "innovaly.png",
      "https://innovaly.solutions/",
      t(
        "Consultoría y desarrollo de software",
        "Consulting and software development",
      ),
    ],
    [
      "iClare 360",
      "360.webp",
      "https://www.iclare360.com/",
      t("Clientes, ventas y proyectos", "Customers, sales and projects"),
    ],
    [
      "iClare Health",
      "health-preview.svg",
      "https://innovaly.solutions/productos/iclare-health",
      t("Citas y seguimiento clínico", "Appointments and clinical care"),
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
 <div class="topActions">${github}
  <a class="lang" href="${en ? "index.html" : "en.html"}" aria-label="${languageLabel}" title="${languageLabel}">${icon("world")}${lang.toUpperCase()}${icon("chevron-down")}</a>
  <a class="button dark get" aria-label="${t("Descargar", "Download")}" href="#downloads">${icon("download")}<span>${t("Descargar", "Download")}</span></a>
  <button id="menu" aria-expanded="false" aria-controls="navigation" aria-label="${t("Menú", "Menu")}">${icon("menu-2")}</button>
 </div>
</header>
<main id="main">
 <section class="hero">
  <div class="flight left" aria-hidden="true"><svg viewBox="0 0 400 180"><path d="M-8 154C110 184 215 57 151 66S151 210 337 34"/></svg><img src="assets/plane.svg" alt=""></div>
  <div class="flight right" aria-hidden="true"><svg viewBox="0 0 400 180"><path d="M404 141C221 113 231 22 268 42S248 193 73 65"/></svg><img src="assets/plane.svg" alt=""></div>
  <div class="overline">${icon("color-shield-checkmark")}${t("Gratis · Licencia Apache 2.0", "Free · Apache 2.0 license")}</div>
  <h1>${heading} <em>${twist}</em></h1>
  <p>${intro}</p>
  <div class="calls">
    <button class="button blue" data-open>${t("Probar la demo", "Try the demo")} ${icon("arrow-right")}</button>
    <button class="button glass" data-tour>${icon("player-play-filled")}${t("Ver cómo funciona", "See how it works")}</button>
  </div>
 </section>
 <div id="preview">
  <section class="window" id="window" aria-label="${t("Demo interactiva con datos ficticios", "Interactive demo with fictional data")}">
    <div class="appbar">
      <div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
      <button class="fold" aria-label="${t("Carpetas", "Folders")}" aria-controls="folders" aria-expanded="false">${icon("layout-sidebar")}</button>
      <label class="find">${icon("search")}<input type="search" id="query" placeholder="${t("Buscar en el correo", "Search mail")}" aria-label="${t("Buscar en el correo", "Search mail")}"><kbd>⌘ K</kbd></label>
      <button class="ask" aria-pressed="true" aria-controls="copilot">${icon("color-bot-sparkle")} ${t("iClare IA", "iClare AI")}</button>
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
  <div class="eyebrow">${t("Agentes de IA · Demo", "AI agents · Demo")}</div>
  <h2>${t("¿Qué quieres", "What do you need")} <em>${t("hacer hoy?", "today?")}</em></h2>
  <div class="benefits">
  ${[
    [
      "today",
      "color-text-bullet-list-square-sparkle",
      t("Resumen diario", "Daily briefing"),
      t("¿Qué necesita mi atención?", "What needs my attention?"),
    ],
    [
      "archive",
      "color-mail-multiple",
      t("Organización", "Inbox cleanup"),
      t("Archiva los boletines", "Archive my newsletters"),
    ],
    [
      "voice",
      "color-mic",
      t("Dictado con Whisper", "Whisper dictation"),
      t("Confirma el jueves a las diez", "Confirm Thursday at ten"),
    ],
  ]
    .map(
      ([id, ic, a, b]) =>
        `<button data-agent="${id}">${icon(ic)}<span><small>${a}</small><strong>${b}</strong></span>${icon("arrow-up-right")}</button>`,
    )
    .join("")}
  </div>
  <div class="providerLine">
   <h3>${t("Tus cuentas y modelos en la app de escritorio", "Your accounts and models in the desktop app")}</h3>
   <ul class="providers">${[
     ["gmail", "Gmail"],
     ["microsoft", "Microsoft 365"],
     ["openai", "OpenAI"],
     ["claude", "Claude"],
     ["gemini", "Gemini"],
     ["ollama", "Ollama"],
     ["openrouter", "OpenRouter"],
     ["nebius", "Nebius"],
   ]
     .map(
       ([id, label]) =>
         `<li><img src="assets/${id}.svg" alt="" width="44" height="44" class="${id}">${label}</li>`,
     )
     .join("")}</ul>
  </div>
 </section>
 <section id="for-you" class="audience wrap block">
  <div class="eyebrow">${t("Para quién", "Who it’s for")}</div>
  <h2>${t("Un correo para", "Email for")} <em>${t("todos.", "everyone.")}</em></h2>
  <div class="switcher" role="group" aria-label="${t("Elige tu perfil", "Choose your profile")}">
  ${audiences.map(([ic, label], i) => `<button aria-pressed="${i === 0}" data-view="${i}">${icon(ic)}${label}</button>`).join("")}</div>
  ${audiences
    .map(
      ([, label, a, b], i) => `<article class="story" ${i ? "hidden" : ""}>
    <div class="storyCopy"><h3>${a}</h3><p>${b}</p><button class="textLink" data-open>${t("Explorar la demo", "Explore the demo")} ${icon("arrow-right")}</button></div>
    <div class="scene scene${i}" aria-hidden="true">${icon(["color-mail-multiple", "color-briefcase", "color-people-team"][i])}
    ${[
      [
        ["color-person", t("Personal", "Personal")],
        ["color-building", t("Trabajo", "Work")],
        ["color-people-home", t("Familia", "Family")],
      ],
      [
        ["color-checkmark-circle", t("Propuesta enviada", "Proposal sent")],
        ["color-clock", t("Seguimiento pendiente", "Follow-up due")],
        ["color-document-edit", t("Borrador listo", "Draft ready")],
      ],
      [
        ["color-star", t("Miembros", "Members")],
        ["color-calendar", t("Próximo encuentro", "Next event")],
        ["color-news", t("Boletines", "Newsletters")],
      ],
    ][i]
      .map(([ic, label]) => `<span>${icon(ic)} ${label}</span>`)
      .join("")}</div>
  </article>`,
    )
    .join("")}
 </section>
 <section class="downloads block" id="downloads">
  <div class="wrap">
   <div class="eyebrow">iClare Mail · 0.10.0</div>
   <h2>${t("Elige tu", "Choose your")} <em>${t("sistema.", "platform.")}</em></h2>
   <p>${t("Las versiones de escritorio son privadas y aún no están firmadas. Para descargarlas necesitas acceso al repositorio.", "Desktop builds are private and unsigned. Downloads require repository access.")}</p>
   <div class="systems">${[
     [
       "windows",
       "Windows",
       "x64 · Setup.exe",
       "17802061874",
       t(
         "Extrae el ZIP y abre iClare-Mail-Setup.exe. Incluye Node 24.",
         "Extract the ZIP and open iClare-Mail-Setup.exe. Node 24 included.",
       ),
     ],
     [
       "mac",
       "macOS",
       "Portable · tar.gz",
       "17801478512",
       t(
         "Descomprime el ZIP y el tar.gz. Requiere Node 24 y WebKit.",
         "Unpack the ZIP and tar.gz. Requires Node 24 and WebKit.",
       ),
     ],
     [
       "linux",
       "Linux",
       "Ubuntu 24.04 · tar.gz",
       "17802235634",
       t(
         "Extrae ambos archivos. Requiere Node 24 y WebKitGTK 4.1.",
         "Extract both archives. Requires Node 24 and WebKitGTK 4.1.",
       ),
     ],
   ]
     .map(
       ([
         id,
         label,
         format,
         artifact,
         note,
       ]) => `<article data-system="${id}"><h3><img src="assets/${id}.svg" width="34" height="34" alt="">${label}</h3>
   <a class="package" href="${repo}/actions/runs/51667848439/artifacts/${artifact}" target="_blank" rel="noopener noreferrer"><span>${t("Descargar ZIP", "Download ZIP")}<small>${format}</small></span>${icon("lock")}</a><p>${note}</p></article>`,
     )
     .join("")}</div>
   <div class="offline"><div>${icon("world")}<span><b>${t("Demo sin conexión", "Offline demo")}</b><small>${t("Para todos · Datos ficticios · Sin instalación", "For everyone · Fictional data · No installation")}</small></span></div>
   <a href="iClare-Mail-Demo.html" download class="button blue">${icon("download")}${t("Descargar demo", "Download demo")}</a></div>
  </div>
 </section>
 <section class="wrap block journal" id="updates">
  <div><div class="eyebrow">${t("Historial de cambios", "Change log")}</div><h2>${t("Lo", "What’s")} <em>${t("nuevo.", "new.")}</em></h2></div>
  <div class="entries">${[
    [
      "0.10.0",
      t("Configura tu correo paso a paso", "Guided account setup"),
      t(
        "Elige el idioma, personaliza tus cuentas y configura IMAP, POP3 y SMTP desde la app. Windows estrena instalador.",
        "Choose a language, personalize your accounts and set up IMAP, POP3 and SMTP in the app. Windows now has an installer.",
      ),
    ],
    [
      "v9",
      t("Agentes con aprobación", "Agent approvals"),
      t(
        "Revisa las acciones propuestas, aprueba solo las que quieras y deshaz los cambios compatibles.",
        "Review proposals, approve selected actions and undo supported changes.",
      ),
    ],
    [
      "v8",
      t("Todas tus cuentas juntas", "All your accounts together"),
      t(
        "Una bandeja unificada con colores por cuenta, adjuntos bajo demanda y confirmación antes de enviar.",
        "One inbox with account colors, on-demand attachments and confirmation before sending.",
      ),
    ],
  ]
    .map(
      ([v, a, b]) =>
        `<article><small>${v}</small><h3>${a}</h3><p>${b}</p></article>`,
    )
    .join("")}</div>
 </section>
 <section id="community" class="wrap community"><h2>${t("Participa en", "Join")} <em>iClare Mail.</em></h2>
 <div>${github}<button id="shareDemo">${icon("share")}${t("Compartir demo", "Share demo")}</button>
 <a href="https://innovaly.solutions/#contacto" target="_blank" rel="noopener noreferrer">${t("Proponer una idea", "Suggest an idea")}${icon("arrow-up-right")}</a></div><output id="shared"></output></section>
 <section id="ecosystem" class="ecosystem block">
  <div class="wrap">
   <div class="eyebrow">${t("Ecosistema", "Ecosystem")}</div>
   <h2>${t("Conoce a", "Meet")} <em>Innovaly.</em></h2>
   <p>${t("Integraciones con Mail en desarrollo.", "Mail integrations in development.")}</p>
   <div class="products">${products
     .map(
       ([
         name,
         img,
         href,
         desc,
       ]) => `<a href="${href}" target="_blank" rel="noopener noreferrer">
     <h3>${name === "Innovaly" ? `<img class="innovaly" src="assets/${img}" alt="${name}" width="561" height="145">` : `<img src="assets/${img}" alt="" width="54" height="54">${name}`}${icon("arrow-up-right")}</h3>
     <p>${desc}</p>
   </a>`,
     )
     .join("")}</div>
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
<footer class="wrap">${logo}<span>© 2026 INNOVALY BUSINESS</span><a href="#ecosystem">${t("Ecosistema", "Ecosystem")}</a><a href="#faq">FAQ</a><a href="credits.txt">${t("Créditos", "Credits")}</a><a href="#top">${t("Volver arriba", "Back to top")} ${icon("arrow-up")}</a></footer>
<dialog id="demo" aria-label="${t("Demo de iClare Mail", "iClare Mail demo")}"><div class="demoTop"></div><div id="stage"></div></dialog>
${sprite()}
</body></html>`;
  writeFileSync(
    new URL("./public/" + (en ? "en" : "index") + ".html", import.meta.url),
    doc,
  );
}

await import("./offline.mjs");
