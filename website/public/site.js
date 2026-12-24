(() => {
  const $ = (s) => document.querySelector(s);
  const en = document.documentElement.lang === "en";
  const t = (es, english) => (en ? english : es);
  const menu = $("#menu");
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
