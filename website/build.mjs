// Compile two static documents. The public directory never includes the mail client.
import { icons } from "@iconify-json/tabler";
import fluent from "./fluent.json" with { type: "json" };
import { writeFileSync } from "node:fs";
import release from "./release.json" with { type: "json" };
/** The public address. Change it here and in site.js for a domain of your own. */
const site = "https://iclaremail-public.vercel.app/";
/** Day of the last change in the content, for the search engines. */
const updated = "2026-12-31";
const facts = {};
const names = new Set();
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
    ["automations", t("Automatizaciones", "Automations")],
    ["for-you", t("Para quién", "Who it’s for")],
    ["updates", t("Novedades", "Updates")],
    ["community", t("Comunidad", "Community")],
  ];
  const github = `<a class="gitMark" href="https://github.com/${release.repository}" title="${release.repository}"><img src="assets/github.svg" width="24" height="24" alt="GitHub"><span>${t("Ver proyecto", "View project")}</span></a>`;
  const download = t("Descargar gratis", "Download free");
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
        "Encuentra los pendientes y revisa el borrador que prepara Clara.",
        "Spot open requests and review the draft Clara prepares.",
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
      t("¿Qué es iClare Mail?", "What is iClare Mail?"),
      t(
        "Es una aplicación de correo gratuita y de código abierto para Windows, Mac y Linux. Reúne varias cuentas en una sola ventana, ayuda a redactar y resumir con la IA que elijas y automatiza tareas con tu permiso.",
        "It is a free, open-source email app for Windows, Mac and Linux. It brings several accounts into one window, helps you write and summarize with the AI you choose, and automates tasks with your permission.",
      ),
    ],
    [
      t("¿Qué puedo automatizar?", "What can I automate?"),
      t(
        "Mover, archivar, etiquetar o destacar correos, leer el total y el vencimiento de una factura, recibir un aviso, preparar una respuesta o tener un resumen semanal. Necesitas una cuenta conectada por IMAP y la aplicación abierta.",
        "Move, archive, label or star messages, read the total and due date of an invoice, get a reminder, prepare a reply or receive a weekly summary. You need an account connected through IMAP and the app open.",
      ),
    ],
    [
      t(
        "¿Envía correos sin preguntarme?",
        "Does it send email without asking?",
      ),
      t(
        "No. Las automatizaciones preparan las respuestas y tú las envías. Para cambios como mover o archivar eliges si te pregunta antes o lo hace sola. Esos cambios se pueden deshacer.",
        "No. Automations prepare replies and you send them. For changes such as moving or archiving, you choose whether it asks first or acts alone. Those changes can be undone.",
      ),
    ],
    [
      t("¿Es gratis?", "Is it free?"),
      t(
        "Sí, para todos. La IA es opcional. Si conectas un modelo de pago, tu proveedor factura el consumo.",
        "Yes, for everyone. AI is optional. If you connect a paid model, the provider bills you for usage.",
      ),
    ],
    [
      t("¿Cómo consigo la aplicación?", "How can I get the app?"),
      t(
        "Elige tu sistema en Descargas. Puedes bajar la aplicación sin una cuenta de GitHub. Las versiones beta son de prueba y pueden contener errores.",
        "Choose your platform under Downloads. You can download the app without a GitHub account. Beta versions are test builds and may contain bugs.",
      ),
    ],
    [
      t("¿Funciona en mi Mac?", "Does it work on my Mac?"),
      t(
        "Sí, si tiene chip Apple (M1 o posterior) y macOS 13.5 o una versión más nueva. El instalador está firmado y verificado por Apple, e incluye todo lo necesario. Los Mac con procesador Intel no son compatibles.",
        "Yes, if it has an Apple chip (M1 or later) and macOS 13.5 or newer. The installer is signed and checked by Apple, and includes everything it needs. Macs with Intel processors are not supported.",
      ),
    ],
    [
      t("¿Dónde se guardan mis cuentas?", "Where are my accounts stored?"),
      t(
        "Cifradas en tu equipo. La clave la protege tu sistema: Windows, el Llavero de Mac o el llavero de Linux. Siguen ahí al cerrar la aplicación, hasta que las desconectes.",
        "Encrypted on your computer. Your system protects the key: Windows, the Mac Keychain or the Linux keyring. They are still there after you close the app, until you disconnect them.",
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
        "El código original de Mail usa Apache 2.0. La licencia no cubre iClare 360 ni Health.",
        "Mail’s original code uses Apache 2.0. The license excludes iClare 360 and Health.",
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
  /** A picture of the app that follows the theme of the visitor. */
  const shot = (name, alt, w, h, small) => {
    const file = (kind, theme) => `assets/shot-${kind}-${lang}-${theme}.webp`;
    const phone = small
      ? `<source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="${file(small, "dark")}"><source media="(max-width: 600px)" srcset="${file(small, "light")}">`
      : "";
    return `<picture>${phone}<source media="(prefers-color-scheme: dark)" srcset="${file(name, "dark")}"><img src="${file(name, "light")}" alt="${alt}" width="${w}" height="${h}" loading="lazy" decoding="async"></picture>`;
  };
  const title = t(
    "iClare Mail · Correo gratis con IA y automatizaciones",
    "iClare Mail · Free email app with AI and automations",
  );
  const summary = t(
    "Aplicación de correo gratuita y de código abierto para Windows, Mac y Linux. Une tus cuentas y automatiza tareas dibujándolas, con la IA que elijas.",
    "Free, open-source email app for Windows, Mac and Linux. Bring your accounts together and draw your automations, with the AI you choose.",
  );
  const page = en ? "en.html" : "";
  const org = {
    "@type": "Organization",
    "@id": site + "#org",
    name: "INNOVALY BUSINESS",
    url: "https://innovaly.solutions/",
  };
  // Only what is also written on the page.
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      org,
      {
        "@type": "WebSite",
        "@id": site + "#site",
        name: "iClare Mail",
        url: site,
        inLanguage: ["es", "en"],
        publisher: { "@id": org["@id"] },
      },
      {
        "@type": "SoftwareApplication",
        "@id": site + "#app",
        name: "iClare Mail",
        url: site + page,
        description: summary,
        inLanguage: lang,
        applicationCategory: "CommunicationApplication",
        operatingSystem: "Windows 10, Windows 11, macOS 13.5, Ubuntu 22.04, Ubuntu 24.04",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        downloadUrl: `https://github.com/${release.repository}/releases`,
        sameAs: `https://github.com/${release.repository}`,
        screenshot: ["flow", "list", "activity"].map(
          (x) => `${site}assets/shot-${x}-${lang}-light.webp`,
        ),
        publisher: { "@id": org["@id"] },
      },
      {
        "@type": "FAQPage",
        "@id": site + page + "#faq",
        inLanguage: lang,
        mainEntity: faq.map(([name, text]) => ({
          "@type": "Question",
          name,
          acceptedAnswer: {
            "@type": "Answer",
            text: text.replace(/<a .*<\/a>/, "").trim(),
          },
        })),
      },
    ],
  };
  facts[lang] = { summary, faq: graph["@graph"][3].mainEntity };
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
<title>${title}</title>
<meta name="description" content="${summary}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${site}${page}">
<link rel="alternate" hreflang="es" href="${site}">
<link rel="alternate" hreflang="en" href="${site}en.html">
<link rel="alternate" hreflang="x-default" href="${site}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="iClare Mail">
<meta property="og:url" content="${site}${page}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:locale" content="${en ? "en_US" : "es_ES"}">
<meta property="og:locale:alternate" content="${en ? "es_ES" : "en_US"}">
<meta property="og:image" content="${site}assets/og-${lang}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${t("Una automatización de iClare Mail dibujada con bloques", "An iClare Mail automation drawn with blocks")}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#eaf5ff">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src https://api.github.com/repos/${release.repository}/; object-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' data:; font-src 'self' data:">
<link rel="icon" href="assets/mark.svg">
<link rel="preload" href="assets/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/serif.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
<script type="application/ld+json">${JSON.stringify(graph).replaceAll("<", "\\u003c")}</script>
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
  <a class="overline" href="#downloads">${icon("color-shield-checkmark")}<strong data-version hidden></strong>${t("Gratis · Apache 2.0", "Free · Apache 2.0")}</a>
  <h1>${heading} <em>${twist}</em></h1>
  <p>${intro}</p>
  <div class="calls">
    <a class="button blue" href="#downloads">${icon("download")}${download}</a>
    <a class="button glass" href="#updates">${t("Novedades", "What’s new")} ${icon("arrow-right")}</a>
  </div>
 </section>
 <section class="features wrap block" id="features" aria-label="${t("Funciones", "Features")}">
  <div class="benefits">
  ${[
    [
      "color-text-bullet-list-square-sparkle",
      t("Resumen diario", "Daily briefing"),
      t(
        "Descubre qué correos necesitan respuesta.",
        "See which messages need a reply.",
      ),
    ],
    [
      "color-mail-multiple",
      t("Organización", "Inbox cleanup"),
      t(
        "Revisa qué va a archivar Clara y dale el visto bueno.",
        "Review and approve what Clara archives.",
      ),
    ],
    [
      "color-mic",
      t("Dictado con Whisper", "Whisper dictation"),
      t(
        "Dicta una respuesta y ajusta el tono antes de enviarla.",
        "Dictate a reply and fine-tune its tone before sending.",
      ),
    ],
  ]
    .map(
      ([ic, a, b]) =>
        `<article>${icon(ic)}<div><h3>${a}</h3><p>${b}</p></div></article>`,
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
 <section id="automations" class="automations wrap block">
  <div class="eyebrow">${t("Automatizaciones", "Automations")}</div>
  <h2>${t("Dibújalo y", "Draw it and")} <em>${t("se hace solo.", "it’s done.")}</em></h2>
  <p>${t("Une bloques para decidir qué pasa con cada correo. También puedes escribirlo o dictarlo y aparece dibujado. No hace falta programar.", "Join blocks to decide what happens to each message. You can also type it or say it and see it drawn. No coding needed.")}</p>
  <figure class="shot">${shot(
    "flow",
    t(
      "Dibujo de una automatización de iClare Mail: cuando llega una factura, lee el total y el vencimiento, la etiqueta, avisa tres días antes y la mueve a Pagos",
      "Drawing of an iClare Mail automation: when an invoice arrives, it reads the total and due date, labels it, reminds you three days before and moves it to Payments",
    ),
    1640,
    1140,
    "flow-small",
  )}<figcaption>${t("Pruébala con un correo tuyo. Se ilumina el camino que seguiría y no cambia nada.", "Test it with a message of yours. The way it would follow lights up and nothing changes.")}</figcaption></figure>
  <div class="shots">
   <figure><h3>${t("Todo en una lista", "All in one list")}</h3><p>${t("Cada una se explica en una frase. La enciendes o la apagas con un interruptor.", "Each one is explained in a sentence. Turn it on or off with a switch.")}</p>${shot("list", t("Lista de automatizaciones de iClare Mail con su interruptor y lo que hicieron hoy", "List of iClare Mail automations with their switch and what they did today"), 1200, 772)}</figure>
   <figure><h3>${t("Tú das el sí", "You say yes")}</h3><p>${t("Ves qué pasó con cada correo y apruebas los cambios. Las respuestas las envías tú.", "See what happened to each message and approve the changes. You send the replies.")}</p>${shot("activity", t("Una factura leída por iClare Mail, con su total, su vencimiento y el botón para aprobar moverla a Pagos", "An invoice read by iClare Mail, with its total, due date and the button to approve moving it to Payments"), 1200, 608)}</figure>
  </div>
  <p class="fine">${t("Disponible desde la beta 0.36.0. Requiere una cuenta conectada por IMAP y la aplicación abierta. Correos inventados.", "Available from beta 0.36.0. Requires an account connected through IMAP and the app open. Fictional messages.")}</p>
 </section>
 <section id="for-you" class="audience wrap block">
  <div class="eyebrow">${t("Para quién", "Who it’s for")}</div>
  <h2>${t("Un correo para", "Email for")} <em>${t("todos.", "everyone.")}</em></h2>
  <div class="switcher" role="group" aria-label="${t("Elige tu perfil", "Choose your profile")}">
  ${audiences.map(([ic, label], i) => `<button aria-pressed="${i === 0}" data-view="${i}">${icon(ic)}${label}</button>`).join("")}</div>
  ${audiences
    .map(
      ([, label, a, b], i) => `<article class="story" ${i ? "hidden" : ""}>
    <div class="storyCopy"><h3>${a}</h3><p>${b}</p></div>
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
 <section class="downloads block" id="downloads" data-repository="${release.repository}">
  <div class="wrap">
   <div class="channel"><span class="releaseBadge" data-version hidden></span><time id="published"></time></div>
   <h2>${t("Elige tu", "Choose your")} <em>${t("sistema.", "platform.")}</em></h2>
   <p id="releaseStatus" role="status">${t("Activa JavaScript para consultar las descargas.", "Enable JavaScript to check downloads.")}</p>

   <div class="systems">${[
     [
       "windows",
       "Windows",
       "x64 · Setup.exe",
       t(
         "Windows 10 y 11. Incluye Node.js 24.",
         "Windows 10 and 11. Includes Node.js 24.",
       ),
     ],
     [
       "mac",
       "macOS",
       "Apple Silicon · .pkg",
       t(
         "Chip Apple (M1 o posterior) y macOS 13.5. Incluye Node.js 24.",
         "Apple chip (M1 or later) and macOS 13.5. Includes Node.js 24.",
       ),
     ],
     [
       "linux",
       "Linux",
       "Ubuntu 24.04 x64 · .deb",
       t(
         "Requiere Node.js 24 instalado como paquete del sistema.",
         "Requires Node.js 24 installed as a system package.",
       ),
     ],
   ]
     .map(
       ([
         id,
         label,
         format,
         note,
       ]) => `<article data-system="${id}"><h3><img src="assets/${id}.svg" width="34" height="34" alt="">${label}</h3>
   <a class="package" data-file="${release.packages[id]}" aria-disabled="true"><span><span class="action">${t("Sin verificar", "Not verified")}</span><small><span class="packageFormat">${format}</span><span class="fileSize"></span></small></span>${icon("download")}</a><p class="requirements">${note}</p></article>`,
     )
     .join("")}</div>
   <p id="testWarning" hidden>${t("Versión de prueba. El instalador de Mac está firmado y verificado por Apple. Los de Windows y Linux no tienen firma de editor. Verifica el archivo antes de instalar y mantén activas las protecciones de tu equipo.", "Test build. The Mac installer is signed and checked by Apple. The Windows and Linux ones have no publisher signature. Verify the file before installing and keep your device protections on.")}</p>
   <div class="releaseLinks">
    <a id="releaseNotes" href="https://github.com/${release.repository}/releases">${icon("history")}${t("Versiones en GitHub", "GitHub releases")}</a>
    <a id="checksums" hidden>${icon("shield-check")}SHA-256</a>
    <a href="https://github.com/${release.repository}/issues/new">${icon("message-circle")}${t("Informar de un problema", "Report an issue")}</a>
   </div>
  </div>
 </section>
 <section class="wrap block journal" id="updates">
  <div><div class="eyebrow">${t("Historial de cambios", "Change log")}</div><h2>${t("Lo", "What’s")} <em>${t("nuevo.", "new.")}</em></h2></div>
  <div><div class="entries"></div><a class="historyLink" href="https://github.com/${release.repository}/releases">${t("Ver todo el historial", "View all releases")} ${icon("arrow-up-right")}</a></div>
 </section>
 <section id="community" class="wrap community"><h2>${t("Participa en", "Join")} <em>iClare Mail.</em></h2>
 <div>${github}<button id="shareSite">${icon("share")}${t("Compartir web", "Share website")}</button>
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
  <a class="button blue" href="#downloads">${download} ${icon("arrow-right")}</a>
 </section>
</main>
<footer class="wrap">${logo}<span>© 2026 INNOVALY BUSINESS</span><a href="#ecosystem">${t("Ecosistema", "Ecosystem")}</a><a href="#faq">FAQ</a><a href="credits.txt">${t("Créditos", "Credits")}</a><a href="#top">${t("Volver arriba", "Back to top")} ${icon("arrow-up")}</a></footer>
${sprite()}
</body></html>`;
  writeFileSync(
    new URL("./public/" + (en ? "en" : "index") + ".html", import.meta.url),
    doc,
  );
}
const write = (name, text) =>
  writeFileSync(new URL("./public/" + name, import.meta.url), text);
write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`);
const other = ["es", "en", "x-default"]
  .map(
    (l) =>
      `<xhtml:link rel="alternate" hreflang="${l}" href="${site}${l === "en" ? "en.html" : ""}"/>`,
  )
  .join("");
write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${["", "en.html"].map((p) => `<url><loc>${site}${p}</loc><lastmod>${updated}</lastmod>${other}</url>`).join("\n")}
</urlset>
`,
);
// The same facts as the page, in plain text, for assistants that read it.
write(
  "llms.txt",
  `# iClare Mail

> ${facts.en.summary}

- Website: ${site}en.html (English), ${site} (Spanish)
- Source code: https://github.com/${release.repository} (Apache 2.0)
- Downloads: https://github.com/${release.repository}/releases
- Made by: INNOVALY BUSINESS, https://innovaly.solutions/

${facts.en.faq.map((q) => `## ${q.name}\n\n${q.acceptedAnswer.text}\n`).join("\n")}
# iClare Mail en español

> ${facts.es.summary}

${facts.es.faq.map((q) => `## ${q.name}\n\n${q.acceptedAnswer.text}\n`).join("\n")}`,
);
