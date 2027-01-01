// SPDX-License-Identifier: Apache-2.0
// The only program inside the sheet of a message. It draws what the window sends
// and tells it the height and the links pressed. The sheet has its own origin
// and no network, so nothing in a message reaches the accounts or the app.
(() => {
  const root = document.documentElement;
  const tell = (message) => parent.postMessage(message, "*");
  const drawn = [];
  let watcher, height, room;
  const pictures = () => [...document.images];
  // A picture that is still blocked keeps its place and its description.
  function wait(img) {
    const px = (v) => (/^\d+(px)?$/.test(v ?? "") ? parseInt(v) : 0);
    const w = px(img.getAttribute("width")),
      h = px(img.getAttribute("height"));
    if (img.hasAttribute("src") || !(img.dataset.m || img.dataset.c)) return;
    if (w < 40 || h < 18) return;
    const text = img.alt
      .trim()
      .slice(0, Math.floor(w / 7))
      .replace(/[&<>"]/g, " ");
    img.src =
      "data:image/svg+xml," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#eef2f8"/><text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Arial" font-size="12" fill="#56627a">${text}</text></svg>`,
      );
    img.dataset.wait = "";
  }
  function fit() {
    const body = document.body;
    if (!body) return;
    if (room !== innerWidth) {
      room = innerWidth;
      body.style.zoom = "";
      // A photo wider than the window shrinks. The design around it does not.
      for (const img of pictures())
        if (img.src && img.offsetWidth > room) {
          img.style.setProperty("max-width", "100%", "important");
          img.style.setProperty("height", "auto", "important");
        }
      const wide = root.scrollWidth;
      if (wide > room + 1) body.style.zoom = String(Math.max(0.5, room / wide));
    }
    const next = Math.ceil(root.getBoundingClientRect().height);
    if (next !== height) tell({ height: (height = next) });
  }
  const again = () => {
    room = undefined;
    fit();
  };
  function draw(html) {
    const page = new DOMParser().parseFromString(html, "text/html");
    for (const name of ["lang", "dir"])
      if (page.documentElement.hasAttribute(name))
        root.setAttribute(name, page.documentElement.getAttribute(name));
    // Another message, or a signature being edited, starts without the last one.
    drawn.splice(0).forEach((style) => style.remove());
    for (const style of page.head.querySelectorAll("style")) {
      drawn.push(document.adoptNode(style));
      document.head.append(style);
    }
    document.body.replaceWith(document.adoptNode(page.body));
    // "height:100%" would mean the frame, which takes its height from here.
    for (const part of [root, document.body]) {
      part.style.setProperty("height", "auto", "important");
      part.style.setProperty("min-height", "0", "important");
    }
    root.style.setProperty("margin", "0", "important");
    root.style.setProperty("overflow", "auto hidden", "important");
    for (const link of document.querySelectorAll("a[href],area[href]"))
      link.title = link.getAttribute("href");
    for (const img of pictures()) {
      wait(img);
      img.addEventListener("load", again);
    }
    watcher?.disconnect();
    watcher = new ResizeObserver(fit);
    watcher.observe(root);
    watcher.observe(document.body);
    again();
    document.fonts?.ready.then(again);
  }
  /** `list` by number, for the web. `parts` by name, for the attached ones. */
  function show({ from = 0, list = [], parts = {} }) {
    for (const img of pictures()) {
      const source = img.dataset.m
        ? list[Number(img.dataset.m) - from]
        : Object.hasOwn(parts, img.dataset.c ?? "")
          ? parts[img.dataset.c]
          : "";
      if (!source || (img.hasAttribute("src") && !("wait" in img.dataset)))
        continue;
      delete img.dataset.wait;
      img.src = source;
    }
    const fill = (css) =>
      css.replace(/data:,m-(\d+)-/g, (all, n) => list[Number(n) - from] || all);
    for (const node of document.querySelectorAll('[style*="data:,m-"]'))
      node.setAttribute("style", fill(node.getAttribute("style")));
    for (const style of document.querySelectorAll("style"))
      if (style.textContent.includes("data:,m-"))
        style.textContent = fill(style.textContent);
    again();
  }
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data) return;
    if (typeof e.data.html === "string") draw(e.data.html);
    if (e.data.pictures) show(e.data.pictures);
  });
  function press(e) {
    const link = e.target.closest?.("a,area");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    if (href && e.isTrusted && e.button < 2)
      tell({ link: href, text: (link.textContent ?? "").trim().slice(0, 200) });
  }
  addEventListener("click", press, true);
  addEventListener("auxclick", press, true);
  addEventListener("submit", (e) => e.preventDefault(), true);
  // The window keeps its shortcuts and closes its menus also from here.
  addEventListener("pointerdown", (e) => e.isTrusted && tell({ press: 1 }));
  addEventListener("keydown", (e) => {
    if (!e.isTrusted) return;
    const { key, ctrlKey, metaKey, shiftKey, altKey, repeat } = e;
    if (key === "Escape" || ((ctrlKey || metaKey) && /^[zf]$/i.test(key)))
      tell({ key: { key, ctrlKey, metaKey, shiftKey, altKey, repeat } });
  });
  addEventListener("resize", fit);
  addEventListener("DOMContentLoaded", () => tell({ ready: 1 }));
})();
