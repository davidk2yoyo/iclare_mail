// A self-contained, fictional mailbox. Nothing in this script uses the network.
(() => {
  const $ = (s) => document.querySelector(s);
  const en = document.documentElement.lang === "en";
  const t = (es, english) => (en ? english : es);
  const icon = (n) =>
    `<svg class="icon" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const escape = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const mail = $("#window"),
    dialog = $("#demo"),
    query = $("#query"),
    menu = $("#menu");
  const platform =
    navigator.userAgentData?.platform || navigator.platform || "";
  const system =
    /Android|iPhone|iPad/.test(navigator.userAgent) ||
    (/Mac/.test(platform) && navigator.maxTouchPoints > 1)
      ? null
      : /^Win/.test(platform)
        ? "windows"
        : /^Mac/.test(platform)
          ? "mac"
          : /^Linux/.test(platform)
            ? "linux"
            : null;
  if (system) {
    const card = $('[data-system="' + system + '"]');
    card.classList.add("preferred");
    const badge = document.createElement("small");
    badge.textContent = t("Tu sistema", "Your OS");
    card.prepend(badge);
  }
  $("#shareDemo").onclick = async () => {
    const url =
      "https://iclaremail-public.vercel.app/" +
      (en ? "en.html" : "") +
      "#preview";
    try {
      if (navigator.share)
        return await navigator.share({ title: "iClare Mail", url });
      await navigator.clipboard.writeText(url);
      $("#shared").textContent = t("Enlace copiado", "Link copied");
    } catch (error) {
      if (error.name !== "AbortError") $("#shared").textContent = url;
    }
  };
  function showMenu(value) {
    menu.setAttribute("aria-expanded", value);
    $("#navigation").classList.toggle("open", value);
  }
  menu.onclick = () => showMenu(menu.getAttribute("aria-expanded") !== "true");
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#menu")) showMenu(false);
  });
  const views = document.querySelectorAll("[data-view]");
  views.forEach(
    (button, i) =>
      (button.onclick = () => {
        views.forEach((el, n) => el.setAttribute("aria-pressed", i === n));
        document
          .querySelectorAll(".story")
          .forEach((el, n) => (el.hidden = n !== i));
      }),
  );
  const list = [
    [
      "Valentina Ruiz",
      t("Propuesta de colaboración", "Partnership proposal"),
      t(
        "Me encantó la idea del proyecto. ¿Podemos hablar el jueves para definir los siguientes pasos?",
        "I loved your project idea. Can we meet on Thursday to discuss next steps?",
      ),
      "10:42",
      t("Confirmar la reunión del jueves", "Confirm Thursday’s meeting"),
      t(
        "El jueves me viene bien. ¿Te parece si nos reunimos a las 10 para revisar la propuesta?",
        "Thursday works well for me. Does 10 work for a quick review of the proposal?",
      ),
    ],
    [
      "Daniel Torres",
      t("Diseños para el lanzamiento", "Launch designs"),
      t(
        "Te comparto la última versión. ¿Qué opinas de la nueva portada?",
        "Here is the latest version. What do you think of the new cover?",
      ),
      "10:15",
      t("Revisar la nueva portada", "Review the new cover"),
      t(
        "Voy a revisar la nueva portada con el equipo y te cuento cómo la vemos.",
        "I’ll review the new cover with the team and share our feedback.",
      ),
    ],
    [
      "Sara López",
      t("Presupuesto del evento", "Event budget"),
      t(
        "Actualicé los costos de producción. Necesito tu visto bueno antes del viernes.",
        "I updated the production costs. I need your approval before Friday.",
      ),
      "09:50",
      t("Revisar el presupuesto", "Check the budget"),
      t(
        "Revisaré los costos antes del viernes y te confirmaré si tenemos algún ajuste.",
        "I’ll check the costs before Friday and let you know about any changes.",
      ),
    ],
    [
      "Tomás Chen",
      t("Notas de la reunión semanal", "Weekly meeting notes"),
      t(
        "Aquí van los acuerdos del equipo y las tareas para esta semana.",
        "Here are the team decisions and action items for the week.",
      ),
      "09:26",
    ],
    [
      "Club Creativo",
      t("Boletín de la comunidad", "Community newsletter"),
      t(
        "Esta semana abrimos la convocatoria para nuestro encuentro anual.",
        "Applications for our annual meeting open this week.",
      ),
      "08:33",
    ],
    [
      "Estudio Norte",
      t("Novedades de diseño", "Design updates"),
      t(
        "Tres maneras de mejorar tu proceso creativo y compartir ideas.",
        "Three ways to improve your creative process and share ideas.",
      ),
      "08:12",
    ],
  ].map(([name, subject, body, time, task, reply], i) => ({
    id: i,
    name,
    subject,
    body,
    time,
    task,
    reply,
    star: i === 0 || i === 2,
    unread: i < 3,
    folder: "inbox",
  }));
  const labels = {
    inbox: t("Recibidos", "Inbox"),
    star: t("Destacados", "Starred"),
    drafts: t("Borradores", "Drafts"),
    archive: t("Archivados", "Archive"),
  };
  const glyphs = [
    "color-mail",
    "color-star",
    "color-document-edit",
    "color-document-folder",
  ];
  let folder = "inbox",
    filter = "all",
    current = null,
    tour = -1,
    agent = "today",
    timer,
    undo = null;
  const box = $("#mailbox"),
    panel = $("#copilot");
  const filters = {
    all: t("Todos", "All"),
    unread: t("No leídos", "Unread"),
    priority: t("Prioritarios", "Priority"),
  };
  const phone = matchMedia("(max-width: 780px)");
  const compact = matchMedia("(max-width: 980px)");
  const members = (id) =>
    list.filter((m) => (id === "star" ? m.star : m.folder === id));
  const initials = (m) =>
    m.name
      .split(" ")
      .map((w) => w[0])
      .slice(0, 2)
      .join("");
  const face = (m) =>
    `<span class="face face${m.id < 4 ? m.id : 4 + (m.id % 2)}" aria-hidden="true">${m.id < 4 ? "" : escape(initials(m))}</span>`;
  const action = (id, ic, text) =>
    `<button data-action="${id}" aria-label="${text}" title="${text}">${icon(ic)}</button>`;
  function notify(msg, restore) {
    const el = $(".toast");
    undo = restore;
    el.innerHTML =
      escape(msg) +
      (restore
        ? `<button data-action="undo">${t("Deshacer", "Undo")}</button>`
        : "");
    clearTimeout(timer);
    timer = setTimeout(() => {
      el.replaceChildren();
      undo = null;
    }, 5500);
  }
  function showFolders(open) {
    mail.classList.toggle("withFolders", open);
    $(".fold").setAttribute("aria-expanded", open);
    if (open && compact.matches) assistant(false);
  }
  function assistant(open) {
    mail.classList.toggle("withAI", open);
    $(".ask").setAttribute("aria-pressed", open);
    if (open && compact.matches) showFolders(false);
  }
  function renderFolders() {
    $("#folders").innerHTML =
      `<button class="compose" data-action="compose">${icon("pencil")}${t("Redactar", "Compose")}</button>` +
      Object.entries(labels)
        .map(
          ([key, label], i) =>
            `<button data-folder="${key}" aria-pressed="${folder === key}">${icon(glyphs[i])}${label}<small>${members(key).length || ""}</small></button>`,
        )
        .join("") +
      `<div class="folderFoot">${icon("lock")}${t("Modo demo", "Demo mode")}</div>`;
  }
  function renderMessages() {
    const q = query.value.trim().toLowerCase();
    const items = members(folder).filter(
      (m) =>
        (filter === "all" || (filter === "priority" ? m.task : m.unread)) &&
        [m.name, m.subject, m.body].join(" ").toLowerCase().includes(q),
    );
    box.innerHTML = `<div class="boxTitle"><strong>${labels[folder]}</strong><span>${items.length}</span><label class="filterBtn"><select aria-label="${t("Filtrar mensajes", "Filter messages")}">${Object.entries(
      filters,
    )
      .map(
        ([id, label]) =>
          `<option value="${id}" ${filter === id ? "selected" : ""}>${label}</option>`,
      )
      .join("")}</select>${icon("chevron-down")}</label></div>
 <div class="messages">${
   items
     .map(
       (
         m,
       ) => `<div class="msg ${m.unread ? "unread" : ""}"><button class="openMail" data-id="${m.id}">${face(m)}<span class="snippet"><b>${escape(m.name)}</b><strong>${escape(m.subject)}</strong><span>${escape(m.body)}</span></span><time>${m.time}</time></button>
 <button class="star" data-star="${m.id}" aria-label="${labels.star} · ${escape(m.name)}" aria-pressed="${m.star}">${icon("star")}</button></div>`,
     )
     .join("") ||
   `<p class="empty">${t("No hay mensajes en esta vista.", "No messages in this view.")}</p>`
 }</div>`;
  }
  function renderPanel() {
    const todo = members("inbox").filter((m) => m.task);
    panel.innerHTML = `<div class="aiTitle">${icon("color-bot-sparkle")}${t("Resumen de hoy", "Today’s briefing")}${action("hide", "x", t("Cerrar resumen", "Close briefing"))}</div>
 <div class="aiBody"><div class="brief"><b>${t("Buenos días, Alex", "Good morning, Alex")}</b>
 <p>${t("Tienes", "You have")} <strong>${todo.length} ${todo.length === 1 ? t("correo prioritario", "priority email") : t("correos prioritarios", "priority emails")}</strong> ${t("y", "and")} ${members("inbox").length - todo.length} ${t("más en tu bandeja.", "others in your inbox.")}</p></div>
 ${
   agent === "archive"
     ? archivePreview()
     : `<div class="tasks">${todo.map((m) => `<button data-id="${m.id}">${icon(["color-calendar", "color-document-edit", "color-clock"][m.id])}<span>${m.task}</span>${icon("chevron-right")}</button>`).join("")}</div>
 <button class="organize" data-action="organize">${icon("archive")}${t("Organizar mi bandeja", "Organize my inbox")}</button>`
 }
 <small>${t("IA simulada · Datos ficticios", "Simulated AI · Fictional data")}</small></div>`;
  }
  function archivePreview() {
    const candidates = members("inbox").filter((m) => m.id === 4 || m.id === 5);
    return `<div class="plan"><b>${t("Archivar boletines", "Archive newsletters")}</b>${candidates.map((m) => `<label><input type="checkbox" checked value="${m.id}">${m.name}</label>`).join("") || t("No hay boletines.", "No newsletters.")}${candidates.length ? `<button class="organize" data-action="approve">${t("Aprobar selección", "Approve selection")}</button>` : ""}<button data-action="cancel">${t("Volver", "Back")}</button></div>`;
  }
  function refresh() {
    current = null;
    box.scrollTop = 0;
    renderFolders();
    renderMessages();
    renderPanel();
  }
  function openList(next = "inbox") {
    folder = next;
    query.value = "";
    filter = "all";
    agent = "today";
    refresh();
    if (phone.matches) showFolders(false);
    if (compact.matches) assistant(false);
  }
  function openMessage(m) {
    if (!m) return;
    box.scrollTop = 0;
    current = m;
    m.unread = false;
    if (compact.matches) assistant(false);
    if (phone.matches) showFolders(false);
    if (m.folder === "drafts") return write(m);
    const archived = m.folder === "archive";
    box.innerHTML = `<div class="boxTitle">${action("back", "arrow-back-up", t("Volver", "Back"))}<b>${labels[folder]}</b>${action("archive", archived ? "inbox" : "archive", archived ? t("Restaurar", "Restore") : t("Archivar", "Archive"))}</div>
 <article class="reading"><h3>${escape(m.subject)}</h3><div>${face(m)}${escape(m.name)}</div><p>${escape(m.body)}</p>
 <button data-action="reply" class="compose">${icon("sparkles")}${t("Preparar respuesta", "Draft reply")}</button></article>`;
  }
  function write(m, dictation = false) {
    const existing = m?.folder === "drafts";
    const body = dictation
      ? t(
          "Hola Valentina,\n\n¡Nos vemos el jueves a las 10!\n\nAlex",
          "Hi Valentina,\n\nSee you Thursday at 10 am!\n\nAlex",
        )
      : existing
        ? m.body
        : m
          ? `${t("Hola", "Hi")} ${m.name.split(" ")[0]},\n\n${m.reply || t("Gracias por la información. La revisaré con el equipo.", "Thanks for the update. I’ll review it with the team.")}\n\nAlex`
          : "";
    box.innerHTML = `<div class="boxTitle">${action("back", "arrow-back-up", t("Volver", "Back"))}<b>${t("Borrador de prueba", "Demo draft")}</b></div>
 <form id="draft"><input required maxlength="70" placeholder="${t("Para", "To")}" aria-label="${t("Para", "To")}" value="${escape(m?.name || "")}">
 <input required maxlength="110" placeholder="${t("Asunto", "Subject")}" aria-label="${t("Asunto", "Subject")}" value="${m ? (existing ? "" : "Re: ") + escape(m.subject) : ""}">
 <textarea required maxlength="1800" aria-label="${t("Mensaje", "Message")}" placeholder="${t("Escribe un mensaje ficticio…", "Write a fictional message…")}">${escape(body)}</textarea>
 <small>${t("Solo para esta demo. No se envían mensajes.", "Demo only. Nothing will be sent.")}</small>
 <button type="submit" class="compose">${icon("device-floppy")}${t("Guardar borrador", "Save draft")}</button></form>`;
    const form = $("#draft");
    if (dictation) {
      const note = document.createElement("div");
      note.className = "voiceExample";
      note.innerHTML = `${icon("color-mic")}<div><b>${t("Dictado simulado · Sin micrófono", "Simulated dictation · No microphone")}</b><p>${t("«Confirma el jueves a las diez»", "“Confirm Thursday at ten”")}</p></div>`;
      const textarea = form.querySelector("textarea");
      const tone = document.createElement("button");
      tone.type = "button";
      tone.className = "textLink tone";
      const formal = t("Usar tono formal", "Make formal");
      const original = t("Volver al original", "Restore original");
      let isFormal = false;
      tone.innerHTML = icon("sparkles") + formal;
      tone.onclick = () => {
        isFormal = !isFormal;
        textarea.value = isFormal
          ? t(
              "Estimada Valentina:\n\nLe confirmo nuestra reunión del jueves a las 10:00.\n\nUn cordial saludo,\nAlex",
              "Dear Valentina,\n\nI’m writing to confirm our meeting on Thursday at 10:00 am.\n\nKind regards,\nAlex",
            )
          : body;
        tone.innerHTML = icon("sparkles") + (isFormal ? original : formal);
      };
      textarea.addEventListener("input", () => tone.remove(), { once: true });
      textarea.before(note);
      textarea.after(tone);
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      const [name, subject, body] = [...form.elements].map((el) =>
        el.value.trim(),
      );
      if (!name || !subject || !body)
        return notify(t("Completa los tres campos.", "Complete all fields."));
      const data = { name, subject, body };
      if (existing) Object.assign(m, data);
      else
        list.unshift({
          ...data,
          folder: "drafts",
          id: list.length,
          star: false,
          time: t("Ahora", "Now"),
        });
      openList("drafts");
      notify(t("Borrador guardado en la demo", "Saved to demo drafts"));
    };
    form.elements[m ? 2 : 0].focus({ preventScroll: true });
  }
  function archive(items, target) {
    const before = items.map((m) => [m, m.folder]);
    for (const m of items) m.folder = target;
    agent = "today";
    refresh();
    if (compact.matches) assistant(false);
    notify(t("Mensajes movidos · ", "Messages moved · ") + items.length, () => {
      for (const [m, old] of before) m.folder = old;
      refresh();
    });
  }
  const actions = {
    back: () => refresh(),
    compose: () => write(),
    reply: () => write(current),
    archive: () =>
      archive([current], current.folder === "archive" ? "inbox" : "archive"),
    hide: () => assistant(false),
    organize: () => {
      agent = "archive";
      renderPanel();
    },
    cancel: () => {
      agent = "today";
      renderPanel();
    },
    approve: () => {
      const ids = [...panel.querySelectorAll("input:checked")].map((i) =>
        Number(i.value),
      );
      const targets = members("inbox").filter(
        (m) => [4, 5].includes(m.id) && ids.includes(m.id),
      );
      if (!targets.length)
        return notify(t("Selecciona un boletín", "Select a newsletter"));
      archive(targets, "archive");
    },
    undo: () => {
      undo?.();
      notify(t("Acción deshecha", "Undone"));
    },
  };
  box.onchange = (e) => {
    if (e.target.matches(".filterBtn select")) {
      filter = e.target.value;
      renderMessages();
      $(".filterBtn select").focus({ preventScroll: true });
    }
  };
  mail.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.action) actions[d.action]();
    if (d.folder) openList(d.folder);
    if (d.id) openMessage(list.find((m) => m.id === Number(d.id)));
    if (d.star) {
      const m = list.find((m) => m.id === Number(d.star));
      m.star = !m.star;
      renderFolders();
      renderMessages();
      box
        .querySelector('[data-star="' + m.id + '"]')
        ?.focus({ preventScroll: true });
    }
  };
  query.oninput = () => {
    current = null;
    renderMessages();
    if (compact.matches) assistant(false);
    if (phone.matches) showFolders(false);
  };
  $(".fold").onclick = () =>
    showFolders(!mail.classList.contains("withFolders"));
  $(".ask").onclick = () => assistant(!mail.classList.contains("withAI"));
  function adapt() {
    showFolders(!phone.matches);
    assistant(!compact.matches);
  }
  phone.addEventListener("change", adapt);
  compact.addEventListener("change", adapt);
  adapt();
  refresh();

  const steps = [
    t(
      "Explora tus cuentas y busca un mensaje por remitente o asunto.",
      "Browse your mail and search by sender or subject.",
    ),
    t(
      "Revisa qué boletines puedes archivar y elige cuáles aprobar.",
      "Review the suggested newsletters and choose which ones to archive.",
    ),
    t(
      "Revisa y edita una respuesta sugerida. Solo tú decides qué guardar.",
      "Review and edit a suggested reply. You decide what to save.",
    ),
  ];
  function guide() {
    const bar = $(".demoTop");
    if (tour < 0) {
      bar.innerHTML = `<b>${icon("sparkles")} ${t("Demo interactiva", "Interactive demo")}</b><span>${t("Datos ficticios · Sin envíos reales", "Fictional data · No real delivery")}</span>`;
      return;
    }
    bar.innerHTML = `<b>${tour + 1} / 3</b><span aria-live="polite">${steps[tour]}</span>
 ${tour > 0 ? action("prev", "chevron-left", t("Anterior", "Previous")) : ""}
 <button data-action="next">${tour < 2 ? t("Siguiente", "Next") : t("Explorar", "Explore")}${icon("arrow-right")}</button>`;
    openList();
    adapt();
    if (tour === 1) {
      agent = "archive";
      assistant(true);
      renderPanel();
    }
    if (tour === 2) {
      const m = list.find((m) => m.id === 0);
      openMessage(m);
      write(m);
    }
  }
  $(".demoTop").onclick = (e) => {
    const a = e.target.closest("button")?.dataset.action;
    if (!a) return;
    tour = a === "prev" ? tour - 1 : tour === 2 ? -1 : tour + 1;
    guide();
  };
  function launch(guided) {
    tour = guided ? 0 : -1;
    $("#stage").append(mail);
    dialog.showModal();
    document.body.classList.add("modalOpen");
    guide();
    $("#exit").focus({ preventScroll: true });
  }
  document
    .querySelectorAll("[data-open],[data-tour]")
    .forEach((b) => (b.onclick = () => launch(b.hasAttribute("data-tour"))));
  document.querySelectorAll("[data-agent]").forEach((button) => {
    button.onclick = () => {
      launch(false);
      openList();
      if (button.dataset.agent === "voice") {
        assistant(false);
        write(
          list.find((message) => message.id === 0),
          true,
        );
        box.scrollTop = 0;
        return;
      }
      if (button.dataset.agent === "archive") actions.organize();
      assistant(true);
      panel.scrollTop = 0;
    };
  });
  $("#exit").onclick = () => dialog.close();
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.onclose = () => {
    $("#preview").append(mail);
    document.body.classList.remove("modalOpen");
    if (tour >= 0) {
      openList();
      adapt();
    }
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !dialog.open) {
      if (menu.getAttribute("aria-expanded") === "true") menu.focus();
      showMenu(false);
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      (mail.contains(document.activeElement) || dialog.open)
    ) {
      e.preventDefault();
      query.focus();
    }
  });
})();
