(() => {
  const $ = (s) => document.querySelector(s);
  const en = document.documentElement.lang === "en";
  const t = (es, english) => (en ? english : es);
  const menu = $("#menu");
  const repo = $("#downloads").dataset.repository;
  const releases = "https://github.com/" + repo + "/releases";
  const packages = Array.from(document.querySelectorAll(".package"));
  const status = $("#releaseStatus");
  const stamp = document.querySelectorAll("[data-version]");
  const date = new Intl.DateTimeFormat(en ? "en" : "es", { dateStyle: "long" });
  const size = new Intl.NumberFormat(en ? "en" : "es", {
    maximumFractionDigits: 1,
  });
  // /latest skips prereleases. Only accept our exact public tag and asset conventions.
  function parse(r) {
    if (
      r?.draft !== false ||
      !Array.isArray(r.assets) ||
      typeof r.tag_name !== "string"
    )
      return;
    const match = /^(beta-|v)(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(r.tag_name);
    if (!match || r.prerelease !== (match[1] === "beta-")) return;
    const files = new Map(
      r.assets
        .filter(
          (a) =>
            a?.state === "uploaded" &&
            Number.isSafeInteger(a.size) &&
            a.size > 0,
        )
        .map((a) => [a.name, a.size]),
    );
    if (!packages.some((link) => files.has(link.dataset.file))) return;
    const version = match.slice(2).join(".");
    const label = (r.prerelease ? "Beta " : "v") + version;
    const text = typeof r.body === "string" ? r.body : "";
    const note =
      text
        .split(en ? "## English" : "## Español")[1]
        ?.trim()
        .split(/\r?\n/)[0] ||
      (!text.includes("##") && text.trim().split(/\r?\n/)[0]);
    return {
      key: [...match.slice(2).map(Number), Number(!r.prerelease)],
      tag: r.tag_name,
      beta: r.prerelease,
      label,
      files,
      note: note ? note.slice(0, 480) : "",
      published: Date.parse(r.published_at),
    };
  }
  function rank(a, b) {
    for (let i = 0; i < a.key.length; i++)
      if (a.key[i] !== b.key[i]) return b.key[i] - a.key[i];
    return 0;
  }
  function showReleases(items) {
    const current = items[0];
    const base = current ? releases + "/download/" + current.tag + "/" : "";
    for (const el of stamp) {
      el.hidden = !current;
      el.textContent = current?.label || "";
    }
    $("#published").textContent = Number.isFinite(current?.published)
      ? date.format(current.published)
      : "";
    status.textContent = current
      ? t(
          "Descarga gratuita, sin registro.",
          "Free download. No sign-up required.",
        )
      : t(
          "Todavía no hay instaladores publicados.",
          "No installers have been published yet.",
        );
    $("#testWarning").hidden = !current?.beta;
    $("#releaseNotes").href = current
      ? releases + "/tag/" + current.tag
      : releases;
    const sums = $("#checksums");
    sums.hidden = !current?.files.has("SHA256SUMS.txt");
    if (sums.hidden) sums.removeAttribute("href");
    else sums.href = base + "SHA256SUMS.txt";
    for (const link of packages) {
      const bytes = current?.files.get(link.dataset.file);
      link.querySelector(".fileSize").textContent = bytes
        ? " · " + size.format(bytes / 1000000) + " MB"
        : "";
      const requirements = link.parentElement.querySelector(".requirements");
      requirements.hidden = !bytes;
      if (link.parentElement.dataset.system === "linux") {
        const bundlesNode =
          current && rank(current, { key: [0, 43, 1, 0] }) <= 0;
        link.querySelector(".packageFormat").textContent = bundlesNode
          ? "Ubuntu 22.04 / 24.04 x64 · .deb"
          : "Ubuntu 24.04 x64 · .deb";
        requirements.textContent = bundlesNode
          ? t(
              "Incluye Node.js 24. Instala el .deb con APT.",
              "Includes Node.js 24. Install the .deb with APT.",
            )
          : t(
              "Requiere Node.js 24 instalado como paquete del sistema.",
              "Requires Node.js 24 installed as a system package.",
            );
      }
      link.parentElement.classList.toggle(
        "preferred",
        !!bytes && link.parentElement.dataset.system === system,
      );
      const action = link.querySelector(".action");
      if (bytes) {
        link.href = base + link.dataset.file;
        link.removeAttribute("aria-disabled");
        action.textContent = current.beta
          ? t("Descargar beta", "Download beta")
          : t("Descargar", "Download");
      } else {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
        action.textContent = t("No disponible", "Unavailable");
      }
    }
    $(".entries").replaceChildren(
      ...items.slice(0, 3).map((r) => {
        const article = document.createElement("article");
        const heading = document.createElement("h3");
        const link = document.createElement("a");
        link.href = releases + "/tag/" + r.tag;
        link.textContent = r.label;
        heading.append(link);
        if (Number.isFinite(r.published)) {
          const when = document.createElement("time");
          when.textContent = date.format(r.published);
          heading.append(when);
        }
        const body = document.createElement("p");
        body.textContent =
          r.note ||
          t("Consulta los cambios en GitHub.", "See release notes on GitHub.");
        article.append(heading, body);
        return article;
      }),
    );
  }
  let checking = false,
    lastCheck = 0;
  async function checkRelease() {
    if (checking) return;
    checking = true;
    lastCheck = Date.now();
    status.textContent = t("Consultando GitHub…", "Checking GitHub…");
    try {
      const response = await fetch(
        "https://api.github.com/repos/" + repo + "/releases?per_page=30",
        {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-cache",
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw Error();
      const data = await response.json();
      showReleases(data.map(parse).filter(Boolean).sort(rank));
    } catch {
      status.textContent = $(".package[href]")
        ? t(
            "Mostramos la última versión consultada. ",
            "Showing the last version checked. ",
          )
        : t("No pudimos consultar GitHub. ", "We couldn’t reach GitHub. ");
      const retry = document.createElement("button");
      retry.textContent = t("Reintentar", "Retry");
      retry.onclick = checkRelease;
      status.append(retry);
    } finally {
      checking = false;
    }
  }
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

    const badge = document.createElement("small");
    badge.textContent = t("Tu sistema", "Your OS");
    card.prepend(badge);
  }
  checkRelease();
  function refresh() {
    if (!document.hidden && Date.now() - lastCheck > 300000) checkRelease();
  }
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
  $("#shareSite").onclick = async () => {
    const url = "https://iclaremail-public.vercel.app/" + (en ? "en.html" : "");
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
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      showMenu(false);
      menu.focus();
    }
  });
})();
