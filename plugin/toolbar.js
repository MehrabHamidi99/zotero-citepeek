(function (CP) {
  "use strict";
  const buttons = new Map();
  let hideMenu;
  function theme(reader, id, initial) {
    const view = reader._internalReader;
    if (!view) return;
    const automatic = id === "auto";
    // Zotero 7 supports color schemes but has no separate PDF theme API.
    view.setLightTheme?.(automatic ? initial.light : null);
    view.setDarkTheme?.(automatic ? initial.dark : id === "night" ? "black" : "dark");
    view.setColorScheme?.(automatic ? initial.scheme : id === "light" ? "light" : "dark");
  }

  function toolbar({ reader, doc, append }) {
    if (reader.type !== "pdf") return;
    const win = doc.defaultView;
    const old = buttons.get(win);
    if (old?.bar.isConnected) return;
    old?.cleanup();
    const bar = doc.createElement("div");
    bar.className = "citepeek-tools";
    bar.style.cssText = "display:flex;align-items:center;gap:1px";
    let initial;
    function icon(name, path, fn) {
      const button = doc.createElement("button");
      button.className = "toolbar-button";
      button.type = "button";
      button.title = name;
      button.setAttribute("aria-label", name);
      button.setAttribute("data-tabstop", "1");
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 20 20");
      svg.setAttribute("width", 20);
      svg.setAttribute("height", 20);
      const shape = doc.createElementNS(svg.namespaceURI, "path");
      shape.setAttribute("d", path);
      shape.setAttribute("stroke", "currentColor");
      shape.setAttribute("stroke-width", "1.6");
      shape.setAttribute("stroke-linecap", "round");
      shape.setAttribute("stroke-linejoin", "round");
      shape.setAttribute("fill", "none");
      svg.append(shape);
      button.append(svg);
      button.addEventListener("click", () => fn(button));
      bar.append(button);
    }
    function outline() {
      hideMenu?.();
      CP.popup.stop();
      CP.outline.open(Zotero, reader, doc);
    }
    function menu(button) {
      const alreadyOpen = doc.getElementById("citepeek-menu");
      hideMenu?.();
      if (alreadyOpen) return;
      const bounds = button.getBoundingClientRect();
      const container = doc.createElement("div");
      container.id = "citepeek-menu";
      container.className = "reference-row";
      container.style.cssText = "position:fixed;z-index:2147483599;width:218px;box-sizing:border-box;padding:7px;display:grid;gap:2px;" +
        "background:Canvas;color:CanvasText;color-scheme:light dark;box-shadow:0 5px 20px #0003;border:1px solid #8885;border-radius:8px;" +
        "font:13px/1.5 system-ui;max-height:calc(100vh - 55px);overflow:auto;top:" + (bounds.bottom + 5) +
        "px;right:" + Math.max(8, win.innerWidth - bounds.right) + "px";
      const views = [doc, reader._internalReader?._primaryView?._iframeWindow?.document,
        reader._internalReader?._secondaryView?._iframeWindow?.document].filter(Boolean);
      function outside(event) {
        if (!container.contains(event.target) && !bar.contains(event.target)) hideMenu?.();
      }
      function key(event) {
        if (event.key === "Escape") { event.stopPropagation(); hideMenu?.(); button.focus(); }
      }
      hideMenu = () => {
        hideMenu = null;
        container.remove();
        for (const d of views) {
          try {
            d.removeEventListener("pointerdown", outside, true);
            d.removeEventListener("keydown", key, true);
          } catch (_) { /* Reader closed. */ }
        }
      };
      for (const d of views) {
        d.addEventListener("pointerdown", outside, true);
        d.addEventListener("keydown", key, true);
      }
      function group(title) {
        const h = doc.createElement("strong");
        h.style.cssText = "font-weight:600;opacity:.7;padding:6px 9px;font-size:12px";
        h.textContent = title;
        container.append(h);
      }
      function action(title, fn) {
        const b = doc.createElement("button");
        b.style.cssText = "display:block;cursor:pointer;font:inherit;padding:6px 9px;text-align:left;white-space:nowrap;" +
          "color:inherit;background:transparent;border:none;border-radius:4px;width:100%;height:auto";
        b.textContent = title;
        b.onmouseenter = b.onfocus = () => { b.style.background = "#5286de30"; };
        b.onmouseleave = b.onblur = () => { b.style.background = "transparent"; };
        b.onclick = () => { hideMenu?.(); fn(); };
        container.append(b);
      }
      function preview(reference, label) {
        CP.popup.open({ reader, doc, x: bounds.left, y: bounds.bottom, reference, label });
      }
      group("CitePeek");
      action("Look up a paper…", () => preview("", "Look up a paper"));
      const parent = Zotero.Items.get(reader.itemID)?.parentItem;
      if (parent) {
        const id = parent.getField("DOI") || CP.lookup.parse(parent.getField("url")).arxivId;
        const title = parent.getField("title");
        if (id || title) action("Cite or explore this paper", () => preview(id || title, "This paper"));
      }
      action("Section outline", outline);
      action(CP.reader.linksVisible(reader) ? "Hide citation underlines" : "Show citation underlines",
        () => CP.reader.toggleLinks(reader));
      group("Reading mode");
      for (const [id, title] of [["auto", "Use Zotero theme"], ["light", "Light"], ["dark", "Dark"], ["night", "Night"]]) {
        if (id === "night" && !reader._internalReader?.setDarkTheme) continue;
        action(title, () => {
          const state = reader._internalReader._state;
          initial ||= { light: state.lightTheme?.id, dark: state.darkTheme?.id, scheme: state.colorScheme };
          theme(reader, id, initial);
          if (id === "auto") initial = null;
        });
      }
      doc.body.append(container);
      container.querySelector("button").focus();
    }
    icon("CitePeek · Section outline and local AI", "M3 5h7M3 10h11M3 15h11M15 2v6M12 5h6", outline);
    icon("CitePeek · Lookup and reading modes", "M7 3H3v14h4M13 3h4v14h-4M10 6v8M7 10h6", menu);
    function cleanup() {
      win.removeEventListener("unload", cleanup);
      if (doc.getElementById("citepeek-menu")) hideMenu?.();
      buttons.delete(win);
      bar.remove();
      if (initial && !reader._isUninitialized) theme(reader, "auto", initial);
    }
    buttons.set(win, { bar, cleanup });
    win.addEventListener("unload", cleanup);
    append(bar);
  }

  function start(id) {
    Zotero.Reader.registerEventListener("renderToolbar", toolbar, id);
    for (const reader of Zotero.Reader._readers || []) {
      const doc = reader._iframeWindow?.document;
      const target = doc?.querySelector(".toolbar .end .custom-sections");
      if (target) toolbar({ reader, doc, append: node => target.append(node) });
    }
  }
  function stop() {
    Zotero.Reader.unregisterEventListener("renderToolbar", toolbar);
    hideMenu?.();
    for (const { cleanup } of buttons.values()) {
      try { cleanup(); } catch (_) { /* A tab closed first. */ }
    }
    buttons.clear();
  }
  CP.toolbar = { start, stop };
})(CitePeek);
