(function (CP) {
  "use strict";

  const css = `
    :host { all:initial; display:block; position:fixed; z-index:2147483600;
      width:min(580px, calc(100vw - 24px)); color-scheme:light; text-align:left;
      --surface:#fff; --ink:#202124; --muted:#62656b; --line:#dadce0;
      --link:#1911aa; --pill:#d6e6fc; --wash:#f5f8fd; --focus:#2466d0;
      font:normal 15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;
      color:var(--ink); user-select:text; -moz-user-select:text; }
    :host([data-dark]) { color-scheme:dark; --surface:#242529; --ink:#efeff3; --muted:#b9bec8;
      --line:#52545b; --link:#a5c4ff; --pill:#28416b; --wash:#31343d; --focus:#9db8ff; }
    * { box-sizing:border-box }
    .shade { position:fixed; inset:0; background:rgba(12,18,30,.32);
      opacity:0; pointer-events:none; transition:opacity 220ms ease; }
    :host([data-expanded]) .shade { opacity:1; pointer-events:auto; }
    :host([data-dark]) .shade { background:rgba(0,0,0,.48); }
    .card { position:relative; background:var(--surface); border:1px solid var(--line);
      box-shadow:0 7px 25px #0002,0 2px 5px #0001; border-radius:3px;
      display:flex; flex-direction:column; max-height:calc(100vh - 28px); overflow:auto;
      overscroll-behavior:contain; overflow-anchor:none; overflow-wrap:anywhere; scroll-padding-top:52px;
      transition:box-shadow 220ms ease; }
    .card:focus { outline:none; }
    :host([data-expanded]) .card { box-shadow:0 16px 54px #0004,0 3px 10px #0002; }
    @media(prefers-reduced-motion:reduce) { .shade, .card { transition:none; } }
    header, .row, .links, .pills, .form { display:flex; align-items:center; gap:12px; }
    header { padding:11px 12px 11px 16px; border-bottom:1px solid var(--line);
      flex:none; position:sticky; top:0; background:var(--surface); z-index:1; }
    header strong { flex:1; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; font-weight:650; }
    button, input, select { font:inherit; color:inherit; }
    button { color:var(--link); border:0; background:none; padding:0; cursor:pointer; line-height:inherit;
      text-align:left; flex:none; font-size:13.5px; user-select:none; }
    button:hover { text-decoration:underline; }
    button:focus-visible, input:focus-visible, select:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
    button[disabled] { opacity:.6; cursor:default; }
    button.close { font-size:26px; line-height:27px; font-weight:350; padding:0 4px; color:var(--muted); }
    button.close:hover { text-decoration:none; color:var(--ink); }
    main { padding:16px; flex:none; }
    .title { font-size:17px; line-height:1.32; color:var(--link); overflow-wrap:anywhere; }
    .meta, .source { color:var(--muted); font-size:13px; margin-top:5px; }
    .meta { text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }
    .source { font-size:11px; }
    .abstract { margin:7px 0 10px; white-space:pre-line; overflow:hidden; }
    .cut { height:5.6em; mask-image:linear-gradient(#000 70%,transparent); }
    .links, .pills { flex-wrap:wrap; gap:9px 17px; padding-top:14px; }
    .links button { display:flex; align-items:center; gap:5px; }
    .links button svg { width:16px; height:16px; }
    .pills { gap:8px 12px; }
    .pill, .primary { border:1px solid var(--line); padding:7px 20px; border-radius:24px;
      font-size:15px; text-align:center; max-width:100%; overflow-wrap:anywhere; }
    .pill:hover, .primary:hover { text-decoration:none; filter:brightness(.96); background:var(--wash); }
    .pill.first { background:var(--pill); }
    .mark { font-size:18px; line-height:1; }
    .form { align-items:center; gap:9px; flex-wrap:wrap; margin-top:13px; padding:12px;
      background:var(--wash); border-radius:6px; font-size:13px; }
    .form:empty { display:none; }
    .form select, .form input, .picker, .query { min-width:0; flex:1; padding:8px 9px;
      border:1px solid var(--line); border-radius:5px; color:var(--ink); background:var(--surface); }
    .primary { background:#174fbd; border-color:#174fbd; color:#fff; font-size:13.5px; padding:7px 15px; }
    .primary:hover { background:#133e95; }
    .picker { font-size:13px; max-width:100%; margin:0 0 12px; width:100%; }
    .full { width:100%; }
    .copy { white-space:pre-wrap; line-height:1.45; user-select:all; }
    .small { font-size:13px; color:var(--muted); }
    .choice { padding:10px 0; width:100%; display:block; border-bottom:1px solid var(--line); font-size:15px; }
    .choice .meta { display:block; }
    .row { justify-content:space-between; flex-wrap:wrap; }
    .wrap { margin:8px 0; }
    .query { width:100%; font-size:14px; }
    @media(max-width:420px) { .pill { font-size:13.5px; padding:7px 12px; }
      .form select, .form input { flex-basis:100%; } main { padding:12px; } }
  `;
  let closeActive;
  const destinationPref = "citepeek.destination";

  function place(x, y, width, height, viewportWidth, viewportHeight, expanded = false) {
    if (expanded) return { left: (viewportWidth - width) / 2, top: (viewportHeight - height) / 2 };
    const margin = 12, gap = 17;
    let left = Math.max(margin, Math.min(x - width / 2, viewportWidth - width - margin));
    let top = y + gap;
    if (top + height > viewportHeight - margin) {
      if (y - gap - height >= margin) top = y - gap - height;
      else {
        top = viewportHeight - height - margin;
        if (x > width + gap + margin) left = x - gap - width;
        else if (x + width + gap + margin < viewportWidth) left = x + gap;
      }
    }
    return { left, top: Math.max(margin, top) };
  }

  function metadata(p, expanded = false) {
    const names = p.authors || [];
    if (expanded) return [names.join(", "), [p.venue, p.year].filter(Boolean).join(", ")].filter(Boolean).join(" – ");
    const byline = names.slice(0, 4).map(name => {
      const words = name.split(/\s+/);
      const surname = words.pop();
      return [words.map(w => w[0]).join(""), surname].filter(Boolean).join(" ");
    }).join(", ");
    const max = 55;
    const author = byline.slice(0, max) + (names.length > 4 || byline.length > max ? "…" : "");
    const venue = (p.venue || (p.arxivId ? "arXiv" : "")).replace(/^arXiv \(.*\)$/i, "arXiv");
    const source = venue.length > 30 ? venue.slice(0, 28) + "…" : venue;
    return [author, [source, p.year].filter(Boolean).join(", ")].filter(Boolean).join(" – ");
  }

  function open({ reader, doc, sourceDoc, x, y, label, reference, goTo, sources, paper }) {
    closeActive?.();
    const win = doc.defaultView;
    const host = doc.createElement("div");
    host.id = "citepeek-popup";
    host.className = "reference-row";
    const dark = doc.documentElement.dataset.colorScheme || (win.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    host.toggleAttribute("data-dark", dark === "dark");
    const root = host.attachShadow({ mode: "open" });
    function el(parent, tag, cls, value) {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (value != null) node.textContent = value;
      parent.append(node);
      return node;
    }
    function button(parent, name, handle, cls = "", title) {
      const b = el(parent, "button", cls, name);
      b.type = "button";
      if (title) b.title = title;
      b.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        Promise.resolve().then(() => handle(b)).catch(error => {
          Zotero.logError(error);
          if (b.isConnected) {
            b.disabled = false;
            el(b.parentNode, "div", "small full", "Couldn’t complete that action. Please try again.");
          }
        });
      });
      return b;
    }
    function select(parent, options, description, cls) {
      const input = el(parent, "select", cls);
      input.setAttribute("aria-label", description);
      for (const [key, caption] of options) el(input, "option", "", caption).value = key;
      return input;
    }
    const showURL = url => () => CP.tools.open(url);
    el(root, "style", "", css);
    const shade = el(root, "div", "shade");
    shade.setAttribute("aria-hidden", "true");
    const card = el(root, "section", "card");
    card.tabIndex = -1;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "CitePeek reference preview");
    const header = el(card, "header");
    const heading = el(header, "strong", "", label || "CitePeek");
    heading.title = heading.textContent;
    const nav = el(header, "div", "row");
    const close = button(header, "×", () => dismiss(true), "close", "Close (Esc)");
    close.setAttribute("aria-label", "Close preview");
    const main = el(card, "main");
    main.setAttribute("aria-live", "polite");
    const docs = new Set([doc, sourceDoc, reader?._internalReader?._primaryView?._iframeWindow?.document,
      reader?._internalReader?._secondaryView?._iframeWindow?.document].filter(Boolean));
    let current = 0, collapse;
    let motions = [];
    function stopMotion() {
      for (const motion of motions) motion.cancel();
      motions = [];
    }
    function setExpanded(onCollapse) {
      collapse = onCollapse;
      host.toggleAttribute("data-expanded", !!collapse);
      card.setAttribute("aria-modal", String(!!collapse));
      close.title = collapse ? "Close preview" : "Close (Esc)";
    }
    shade.addEventListener("click", () => collapse?.());
    shade.addEventListener("wheel", e => e.preventDefault(), { passive: false });
    function connected(token) {
      return current === token && host.isConnected && closeActive === dismiss;
    }
    function position() {
      const bounds = host.getBoundingClientRect();
      const { left, top } = place(x, y, bounds.width, bounds.height, win.innerWidth, win.innerHeight, !!collapse);
      host.style.left = left + "px";
      host.style.top = top + "px";
    }
    function resize() {
      stopMotion();
      position();
    }
    function outside(e) {
      if (!e.composedPath().includes(host)) dismiss();
    }
    function key(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (collapse) collapse();
        else dismiss(true);
      } else if (collapse && e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Zotero's window handler moves focus to the toolbar before this
        // document handler runs. The original target still identifies the control.
        const controls = [...card.querySelectorAll("button:enabled, select:enabled, input:enabled")];
        if (e.shiftKey) controls.reverse();
        const next = controls.indexOf(e.composedPath()[0]) + 1;
        e.preventDefault();
        e.stopImmediatePropagation();
        (controls[next] || controls[0]).focus();
      }
    }
    function dismiss(restore) {
      ++current;
      if (closeActive === dismiss) closeActive = null;
      observer?.disconnect();
      stopMotion();
      win.removeEventListener("resize", resize);
      win.removeEventListener("unload", dismiss);
      for (const d of docs) {
        try {
          d.removeEventListener("pointerdown", outside, true);
          d.removeEventListener("keydown", key, true);
        } catch (_) { /* A split view was closed. */ }
      }
      host.remove();
      if (restore === true) reader?.focus();
    }
    // During a transition the host already sits at its destination. Re-anchoring
    // it on each intermediate height would pull the card away from its path.
    const observer = win.ResizeObserver && new win.ResizeObserver(() => {
      if (!motions.length) position();
    });
    closeActive = dismiss;
    doc.body.append(host);
    observer?.observe(host);
    win.addEventListener("resize", resize);
    win.addEventListener("unload", dismiss);
    for (const d of docs) {
      d.addEventListener("pointerdown", outside, true);
      d.addEventListener("keydown", key, true);
    }
    for (const type of ["keydown", "keyup", "pointerdown", "pointerup", "wheel", "click"]) {
      host.addEventListener(type, e => e.stopPropagation());
    }

    function clear() {
      stopMotion();
      setExpanded(null);
      main.replaceChildren();
      card.scrollTop = 0;
      return ++current;
    }
    function reveal(node) {
      win.requestAnimationFrame(() => {
        if (!node.isConnected) return;
        if (!motions.length) position();
        if (node.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom) {
          card.scrollTop = card.scrollHeight;
        }
      });
    }

    const refs = sources?.length ? sources : [{ reference, goTo }];
    let refIndex = 0;
    function step(by) {
      refIndex += by;
      const { reference } = refs[refIndex];
      nav.replaceChildren();
      if (refs.length > 1) {
        button(nav, "‹", () => step(-1), "mark", "Previous reference").disabled = refIndex === 0;
        el(nav, "span", "small", (refIndex + 1) + " / " + refs.length);
        button(nav, "›", () => step(1), "mark", "Next reference").disabled = refIndex === refs.length - 1;
      }
      if (paper) show(paper);
      else if (reference) lookup(reference);
      else search("");
    }

    function jump(parent) {
      const go = refs[refIndex].goTo;
      if (go) button(parent, "See in References", () => { dismiss(); return go(); }, "pill");
    }

    function search(query, message) {
      clear();
      if (message) el(main, "div", "", message);
      const form = el(main, "form", "row wrap");
      const input = el(form, "input", "query");
      input.placeholder = "Title, reference, DOI or arXiv ID";
      input.setAttribute("aria-label", input.placeholder);
      input.value = query;
      const submit = () => { if (input.value.trim()) lookup(input.value.trim()); };
      form.addEventListener("submit", e => { e.preventDefault(); submit(); });
      button(form, "Look up", submit, "primary");
      const actions = el(main, "div", "pills");
      button(actions, "Search Google Scholar ↗", () => CP.tools.open(CP.tools.scholar(input.value)), "pill");
      jump(actions);
      el(main, "div", "source", "Lookup sends this reference to public metadata services.");
      input.focus();
    }

    async function lookup(query) {
      const token = clear();
      el(main, "div", "", "Looking up reference…");
      el(main, "div", "small wrap", query);
      jump(el(main, "div", "pills"));
      position();
      try {
        const papers = await CP.lookup.resolve(query, CP.tools.request);
        if (!connected(token)) return;
        if (papers.length) show(papers[0], papers, query);
        else search(query, "No clear match. Try the title, DOI or arXiv ID.");
      } catch (_) {
        if (connected(token)) search(query, "Couldn’t reach the metadata service. Check your connection or try again.");
      }
    }

    function expandable(abstract, meta, shortByline) {
      let previewScroll = 0;
      abstract.id = "abstract";
      abstract.classList.add("cut");
      const more = button(main, "Show more  ⛶", () => toggle(!collapse), "expand");
      more.setAttribute("aria-controls", abstract.id);
      more.setAttribute("aria-expanded", "false");

      function toggle(expand) {
        if (!more.isConnected) return;
        // Measure the visible frame before interrupting a previous animation.
        // Translating the card and revealing lines keeps the text at its real size.
        const parts = [card, meta, abstract];
        const before = parts.map(node => node.getBoundingClientRect());
        if (expand) previewScroll = card.scrollTop;
        stopMotion();
        setExpanded(expand ? () => toggle(false) : null);
        abstract.classList.toggle("cut", !expand);
        meta.style.whiteSpace = expand ? "normal" : "";
        meta.textContent = expand ? meta.title : shortByline;
        more.setAttribute("aria-expanded", String(expand));
        more.textContent = expand ? "Show less" : "Show more  ⛶";
        position();
        card.scrollTop = expand ? 0 : previewScroll;
        if (expand) card.focus({ preventScroll: true });
        // Zotero also queues a return to the PDF on Escape.
        else win.setTimeout(() => {
          if (!collapse && more.isConnected) more.focus({ preventScroll: true });
        }, 0);
        if (!card.animate || win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        const after = parts.map(node => node.getBoundingClientRect());
        const timing = { duration: expand ? 260 : 210, easing: "cubic-bezier(.2,0,0,1)" };
        motions = parts.map((node, i) => {
          const from = { height: before[i].height + "px" };
          const to = { height: after[i].height + "px" };
          if (node === card) {
            from.transform = "translate(" + (before[i].left - after[i].left) + "px," +
              (before[i].top - after[i].top) + "px)";
            to.transform = "none";
          }
          return node.animate([from, to], timing);
        });
        const active = motions;
        active[0].onfinish = () => {
          if (motions !== active) return;
          motions = [];
          position();
        };
      }
    }

    function show(p, matches = [p], query = refs[refIndex].reference || p.title, back) {
      const token = clear();
      const returnHere = () => show(p, matches, query, back);
      if (back) button(main, "‹ Back to results", back, "wrap");
      if (matches.length > 1) {
        const picker = select(main, matches.map((m, i) =>
          [i, "Match " + (i + 1) + " of " + matches.length + "   ·   " + m.title]), "Possible matches", "picker");
        picker.value = String(matches.indexOf(p));
        picker.onchange = async () => {
          const index = Number(picker.value);
          picker.disabled = true;
          matches[index] = await CP.lookup.enrich(matches[index], CP.tools.request).catch(() => matches[index]);
          if (connected(token)) show(matches[index], matches, query, back);
        };
      }
      if (p.url) button(main, p.title, showURL(p.url), "title", "Open paper in browser");
      else el(main, "div", "title", p.title);
      const meta = el(main, "div", "meta", metadata(p));
      meta.title = metadata(p, true);
      const abstract = el(main, "div", "abstract", p.abstract || "No abstract available from the metadata sources.");
      if (p.abstract && abstract.scrollHeight > 84) expandable(abstract, meta, meta.textContent);
      const actions = el(main, "div", "links");
      function symbol(b, path) {
        const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
        const shape = doc.createElementNS(svg.namespaceURI, "path");
        svg.setAttribute("viewBox", "0 0 20 20");
        svg.setAttribute("aria-hidden", "true");
        shape.setAttribute("d", path);
        shape.setAttribute("stroke", "currentColor");
        shape.setAttribute("stroke-width", 1.4);
        shape.setAttribute("fill", "none");
        svg.append(shape);
        b.prepend(svg);
      }
      const save = button(actions, "Save", () => edit("save"), "save", "Save into a Zotero collection");
      symbol(save, "M10 1.5l2.5 5.3 5.9.8-4.3 4.2 1 5.9-5.1-2.8-5.1 2.8 1-5.9L1.6 7.6l5.9-.8Z");
      save.disabled = !(p.arxivId || p.doi);
      if (save.disabled) save.title = "Saving requires a DOI or arXiv ID";
      symbol(button(actions, "Cite", () => edit("cite"), "cite"), "M2 4h6v7l-3 5H2l2-5H2ZM12 4h6v7l-3 5h-3l2-5h-2Z");
      const count = Number.isFinite(p.citedByCount) ? " " + p.citedByCount.toLocaleString() : "";
      button(actions, "Cited by" + count, () => discover(p, "citing", returnHere), "citing", "Citations indexed by OpenAlex");
      button(actions, "Related articles", () => discover(p, "related", returnHere), "related");
      button(actions, p.versions?.length ? "All " + p.versions.length + " versions" : "Versions",
        () => discover(p, "versions", returnHere), "versions");
      const form = el(main, "div", "form");
      const pills = el(main, "div", "pills");
      const pdf = p.versions?.find(v => v.versionLabel?.startsWith("PDF"));
      if (p.arxivId) {
        button(pills, "[PDF] arxiv.org", showURL("https://arxiv.org/pdf/" + p.arxivId), "pill first");
      } else if (pdf) {
        button(pills, "[PDF] " + new URL(pdf.url).hostname, showURL(pdf.url), "pill first");
      } else if (p.url) {
        button(pills, "[HTML] " + new URL(p.url).hostname, showURL(p.url), "pill first");
      }
      if (!back) jump(pills);
      const footer = el(main, "div", "row");
      el(footer, "span", "source", p.source);
      button(footer, "Edit lookup", () => search(query), "source");
      position();

      function edit(which) {
        form.replaceChildren();
        form.dataset.mode = form.dataset.mode === which ? "" : which;
        if (form.dataset.mode === "cite") citation(form, p);
        if (form.dataset.mode === "save") destination(form, p, save);
        reveal(form);
      }
    }

    async function destination(form, p, save) {
      const status = el(form, "div", "small full", "Loading collections…");
      let choices;
      try {
        choices = await CP.library.destinations(Zotero);
      } catch (error) {
        Zotero.logError(error);
      }
      if (!status.isConnected) return;
      if (!choices?.length) {
        status.textContent = "No writable collections available. Check library permissions.";
        return;
      }
      status.textContent = p.arxivId ? "Save the item and its arXiv PDF to" : "Save the reference to Zotero. No arXiv PDF found.";
      const options = choices.map(c => [c.key, c.label]);
      const picker = select(form, options, "Zotero collection", "collection");
      const previous = Zotero.Prefs.get(destinationPref);
      if (previous && choices.some(c => c.key === previous)) picker.value = previous;
      function describe() { picker.title = picker.selectedOptions[0]?.textContent || ""; }
      picker.onchange = describe;
      describe();
      const submit = button(form, p.arxivId ? "Save + PDF" : "Save to Zotero", async b => {
        const key = picker.value;
        describe();
        picker.disabled = b.disabled = true;
        b.textContent = "Saving…";
        try {
          const result = await CP.library.save(Zotero, p, key);
          Zotero.Prefs.set(destinationPref, key);
          if (!status.isConnected) return;
          save.textContent = "★  Saved";
          status.textContent = result.warning || ((result.duplicate ? "Reused existing item" : "Saved") +
            (result.attached ? " with PDF" : "") + " · " + picker.title);
          if (!result.warning) {
            form.replaceChildren(status);
            button(form, "Show in Zotero", async b => {
              b.disabled = true;
              await CP.library.showItem(Zotero, reader, result.itemID);
              dismiss();
            });
            return;
          }
        } catch (error) {
          Zotero.logError(error);
          status.textContent = "Couldn’t save. Check that this collection is still writable.";
        }
        b.textContent = "Retry";
        picker.disabled = b.disabled = false;
      }, "primary");
      submit.title = "Remember this collection for next time";
      reveal(form);
    }

    function citation(form, paper) {
      const picker = select(form, CP.tools.styles, "Citation format");
      const copy = button(form, "Copy", b => {
        Zotero.Utilities.Internal.copyTextToClipboard(output.textContent);
        b.textContent = "Copied";
      }, "primary");
      const output = el(form, "div", "copy full");
      async function format() {
        const style = picker.value;
        copy.disabled = true;
        copy.textContent = "Copy";
        try {
          const result = await CP.tools.cite(paper, style);
          if (style !== picker.value) return;
          output.textContent = result;
          copy.disabled = false;
        } catch (error) {
          Zotero.logError(error);
          output.textContent = "This style is unavailable. Select another format or install it in Zotero.";
        }
        reveal(form);
      }
      picker.onchange = format;
      format();
    }

    async function discover(p, type, back) {
      const token = clear();
      button(main, "‹ Back to paper", back);
      el(main, "div", "wrap", { citing: "Citing papers", related: "Related articles", versions: "Available versions" }[type]);
      const status = el(main, "div", "small", "Checking OpenAlex…");
      const results = await CP.lookup.discover(p, type, CP.tools.request).catch(() => null);
      if (!connected(token)) return;
      status.textContent = !results ? "Couldn’t reach OpenAlex." : !results.length ? "No records available in OpenAlex." : "";
      for (const result of results || []) {
        const b = button(main, result.title, async () => {
          if (type === "versions") { CP.tools.open(result.url); return; }
          b.disabled = true;
          const enriched = await CP.lookup.enrich(result, CP.tools.request).catch(() => result);
          if (connected(token)) show(enriched, [enriched], result.title, () => discover(p, type, back));
        }, "choice");
        el(b, "span", "meta", result.versionLabel || metadata(result));
      }
      button(main, "Search Google Scholar ↗", showURL(CP.tools.scholar(p.title)), "wrap");
    }

    step(0);
    position();
  }

  CP.popup = { open, stop: () => closeActive?.(), place, metadata };
})(CitePeek);
