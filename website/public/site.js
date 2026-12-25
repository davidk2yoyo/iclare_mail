(() => {
  const $ = (s) => document.querySelector(s);
  const en = document.documentElement.lang === "en";
  const t = (es, english) => (en ? english : es);
  const menu = $("#menu");
  async function checkRelease() {
    const repo = $("#downloads").dataset.repository;
    const github = "https://github.com/" + repo;
    const api = "https://api.github.com/repos/" + repo + "/";
    const status = $("#releaseStatus");
    const packages = document.querySelectorAll(".package");
    const pending = t("Próximamente", "Coming soon");
    const setLabel = (label) => {
      for (const link of packages)
        link.querySelector(".action").textContent = label;
    };
    const loading = t("Consultando GitHub…", "Checking GitHub…");
    status.textContent = loading;
    setLabel(loading);
    try {
      const options = {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      };
      const response = await fetch(api + "releases/latest", options);
      const missing = response.status === 404;
      if (!response.ok && !missing) throw Error();
      if (missing) {
        status.textContent = t(
          "Estamos preparando la primera versión gratuita.",
          "Our first free release is in the works.",
        );
        setLabel(pending);
        // A repository may exist before it has a stable release.
        const list = await fetch(api + "releases?per_page=1", options);
        if (list.status === 404) return;
        if (!list.ok) throw Error();
      }
      for (const link of document.querySelectorAll(".gitMark")) {
        link.href = github;
        link.title = repo;
        link.querySelector("span").textContent = t(
          "Ver proyecto",
          "View project",
        );
      }
      const notes = $("#releaseNotes");
      notes.href = github + "/releases";
      notes.hidden = false;
      if (missing) return;
      const data = await response.json();
      if (
        data.draft !== false ||
        data.prerelease !== false ||
        !Array.isArray(data.assets) ||
        !/^v\d+\.\d+\.\d+$/.test(data.tag_name)
      )
        throw Error();
      const files = new Set(
        data.assets
          .filter((a) => a.state === "uploaded" && a.size > 0)
          .map((a) => a.name),
      );
      setLabel(pending);
      let available = 0;
      for (const link of packages) {
        if (!files.has(link.dataset.file)) continue;
        link.href = github + "/releases/latest/download/" + link.dataset.file;
        link.removeAttribute("aria-disabled");
        link.querySelector(".action").textContent = t("Descargar", "Download");
        available++;
      }
      status.textContent =
        data.tag_name +
        " · " +
        (available
          ? t(
              "Descarga gratuita sin registro.",
              "Free download. No account needed.",
            )
          : t("Paquetes en preparación.", "Packages coming soon."));
    } catch {
      setLabel(t("Sin verificar", "Not verified"));
      status.textContent = t(
        "No pudimos consultar GitHub. ",
        "We couldn’t reach GitHub. ",
      );
      const retry = document.createElement("button");
      retry.textContent = t("Reintentar", "Retry");
      retry.onclick = checkRelease;
      status.append(retry);
    }
  }
  checkRelease();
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
