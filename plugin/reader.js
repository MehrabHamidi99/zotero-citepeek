// Zotero's viewer draws links on a canvas. Its HTML selection popup has a
// public API, but a citation click requires the PDF view's overlay hit test.
(function (CP) {
  "use strict";

  const paperURL = /^https?:\/\/(?:(?:dx\.)?doi\.org\/(?:10\.)?\d{4,9}(?:\/|%2f)|(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/)/i;
  const year = /\b(?:18|19|20)\d{2}[a-z]?\b/i;
  const numbered = /^\s*(?:\[(\d{1,4})\]|\((\d{1,4})\)|(\d{1,4})[.):](?!\d))\s*/;
  const heading = /^(?:\d+\.?\s*)?(?:references|bibliography|literature cited|works cited)\s*[:.]?$/i;
  const figure = /\b(fig(?:ure)?|tab(?:le)?)\.?\s*(S?\d{1,3}(?:\.\d{1,3})?)[a-z]?\b/i;
  let shutdown;

  function textOf(chars) {
    let text = "";
    for (const ch of chars || []) {
      if (ch.ignorable) continue;
      text += ch.c;
      if (ch.spaceAfter || ch.lineBreakAfter || ch.paragraphBreakAfter) text += " ";
    }
    return text.replace(/\s+/g, " ").trim();
  }

  function referenceText(ref) {
    // ref.text can fuse words at line breaks. ref.chars uses the same spacing
    // flags as Zotero's own preview and also contains embedded link targets.
    let text = textOf(ref.chars) || ref.text?.trim() || "";
    // Prefer a complete link when the printed DOI is split across lines.
    const url = ref.chars?.find(ch => paperURL.test(ch.url))?.url
      .split(/[?#]/)[0].replace(/%2f/ig, "/").replace(/doi\.org\/(?=\d{4,9}\/)/i, "doi.org/10.");
    if (url && !text.includes(url.replace(/^.+?(?:doi\.org\/|arxiv\.org\/\w+\/)/i, ""))) text = url + " " + text;
    return text.trim();
  }

  function contains(rect, x, y) {
    return rect && rect[0] <= x && x <= rect[2] && rect[1] <= y && y <= rect[3];
  }

  // Zotero can expose the surname and year as two clickable overlays, with
  // the "et al.," between them unlinked. Keep each semicolon-delimited
  // citation separate and accept clicks anywhere within the same marker.
  function markerAt(chars, index) {
    if (index < 0) return;
    let start = ")]".includes(chars[index].c) ? index - 1 : index;
    let end = "([".includes(chars[index].c) ? index + 1 : index;
    while (start > 0 && index - start < 120 && !"[();]".includes(chars[start].c)) start--;
    while (end + 1 < chars.length && end - index < 120 && !"[();]".includes(chars[end].c)) end++;
    if (start < 0 || !chars[end] || !"([;".includes(chars[start].c) || !")];".includes(chars[end].c)) return;
    const raw = textOf(chars.slice(start, end + 1));
    const label = raw.startsWith(";") || raw.endsWith(";") ? raw.slice(1, -1).trim() : raw;
    const body = raw.slice(1, -1).trim();
    if (!year.test(body) && !/^\d{1,4}(?:\s*[,–-]\s*\d{1,4})*$/.test(body)) return;
    return { label, start, end };
  }

  function markerQuery(label) {
    const body = label.replace(/^[\[(]|[\])]$/g, "").trim();
    if (/^[1-9]\d{0,3}$/.test(body) && !year.test(body)) return { number: +body };
    const name = body.match(/^([\p{Lu}][\p{L}'’.-]+)/u)?.[1];
    const date = body.match(year)?.[0];
    if (name && date && body.endsWith(date)) return { name, date };
  }

  // Zotero 11 supplies rectangles instead of overlay.word. Recover the text
  // from the PDF glyphs. Cache just the matching run for each visible link.
  const wordsByOverlay = new WeakMap();
  function citationWord(page, overlay) {
    if (overlay.word?.length) return overlay.word;
    const rects = overlay.position?.rects;
    if (!rects?.length || !page.chars?.length) return [];
    const prior = wordsByOverlay.get(overlay);
    if (prior?.chars === page.chars) return prior.word;
    const word = [];
    for (let i = 0; i < page.chars.length; i++) {
      const ch = page.chars[i], r = ch.rect;
      if (!r) continue;
      if (rects.some(rect => contains(rect, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2))) {
        word.push({ c: ch.c, spaceAfter: ch.spaceAfter, offset: i });
      } else if (word.length) break;
    }
    wordsByOverlay.set(overlay, { chars: page.chars, word });
    return word;
  }

  // Mark the whole clickable author/year, including the spaces between PDF
  // words. A wrapped reference gets a separate underline on each line.
  function citationRects(page) {
    const chars = page.chars || [];
    const seen = new Set(), rects = [];
    // LaTeX often stores only an internal link on each numeral. Match those
    // glyphs to bracketed markers without tinting ordinary section links.
    const links = (page.overlays || []).filter(o =>
      o.type === "internal-link" && o.destinationPosition && o.position?.rects);
    const linked = [];
    if (links.length) {
      for (let i = 0; i < chars.length; i++) {
        if (!"([".includes(chars[i].c)) continue;
        const m = markerAt(chars, i);
        if (!m || m.start !== i) continue;
        for (let j = i + 1; j < m.end; j++) {
          const r = chars[j].rect;
          if (!r) continue;
          const x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2;
          if (links.some(link => link.position.rects.some(rect => contains(rect, x, y)))) {
            linked.push(m);
            break;
          }
        }
      }
    }
    for (const overlay of page.overlays || []) {
      if (overlay.type !== "citation" || !overlay.references?.length) continue;
      const word = citationWord(page, overlay);
      const index = word[0]?.offset;
      const marker = chars[index] && markerAt(chars, index);
      if (!marker) {
        if (year.test(textOf(word)) || /^\d+$/.test(textOf(word))) {
          rects.push(...(overlay.position?.rects || []));
        }
        continue;
      }
      linked.push(marker);
    }
    for (const marker of linked) {
      if (seen.has(marker.start)) continue;
      seen.add(marker.start);
      let line;
      for (let i = marker.start; i <= marker.end; i++) {
        const ch = chars[i];
        if (!ch.rect || (ch.c === ";" && i === marker.start)) continue;
        const [l, b, r, t] = ch.rect;
        if (!line || l < line[0] || b >= line[3] || t <= line[1]) {
          line = [l, b, r, t];
          rects.push(line);
        } else {
          line[1] = Math.min(b, line[1]);
          line[2] = Math.max(r, line[2]);
          line[3] = Math.max(t, line[3]);
        }
        if (ch.lineBreakAfter || ch.paragraphBreakAfter) line = null;
      }
    }
    return rects;
  }

  // These visual cues live only on rendered pages. They never modify the file,
  // create annotations, or receive mouse events.
  const decorations = new Set();
  const plain = new WeakSet();
  function toggleLinks(reader) {
    if (plain.has(reader)) plain.delete(reader);
    else plain.add(reader);
    for (const entry of decorations) if (entry.reader === reader) entry.refresh();
  }

  function decorate(view, reader, win, report) {
    const clock = reader._iframeWindow;
    const doc = win.document;
    let stopped = false, bus, timer, attempt;
    if (!doc.createElement) return () => {};
    const drawn = new WeakMap();
    function refresh() {
      if (stopped) return;
      try {
        for (const page of view._pages || []) {
          const data = view._pdfPages?.[page.pageIndex];
          const div = page.originalPage?.div;
          const viewport = page.originalPage?.viewport;
          if (!data || !div || !viewport?.convertToViewportPoint) continue;
          const previous = drawn.get(div);
          const dark = view._themeColorScheme === "dark";
          const key = [viewport.transform, dark, plain.has(reader)].join("/");
          if (previous?.data === data && previous.key === key && previous.layer.isConnected) continue;
          previous?.layer.remove();
          if (plain.has(reader)) continue;
          const layer = doc.createElement("div");
          layer.className = "citepeek-marks";
          layer.setAttribute("aria-hidden", "true");
          layer.style.cssText = "position:absolute;inset:0;pointer-events:none;user-select:none;overflow:clip";
          for (const rect of citationRects(data)) {
            const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
            const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
            const l = Math.min(x1, x2), t = Math.min(y1, y2);
            const r = Math.max(x1, x2), b = Math.max(y1, y2);
            const mark = doc.createElement("span");
            mark.style.cssText = "position:absolute;left:" + l + "px;top:" + t + "px;width:" + (r-l)
              + "px;height:" + (b-t) + "px;border-bottom:1px solid " + (dark ? "#87baff" : "#1911aa");
            if (!dark) {
              const tint = doc.createElement("i");
              tint.style.cssText = "position:absolute;inset:0;background:#1911aa;mix-blend-mode:screen";
              mark.append(tint);
            }
            layer.append(mark);
          }
          div.append(layer);
          drawn.set(div, { data, key, layer });
        }
      } catch (error) { report(error); }
    }
    // Processed references can arrive after the page itself has rendered.
    function schedule() {
      if (stopped) return;
      clock.clearTimeout(timer);
      attempt = 0;
      function update() {
        refresh();
        if (!stopped && attempt < 3) timer = clock.setTimeout(update, [180, 750, 2300][attempt++]);
      }
      timer = clock.setTimeout(update, 25);
    }
    const entry = { reader, refresh };
    decorations.add(entry);
    Promise.resolve(view.initializedPromise).then(() => {
      if (stopped) return;
      bus = win.PDFViewerApplication?.eventBus;
      bus?.on("pagerendered", schedule);
      bus?.on("updateviewarea", schedule);
      schedule();
    }).catch(report);
    return () => {
      stopped = true;
      decorations.delete(entry);
      clock.clearTimeout(timer);
      bus?.off("pagerendered", schedule);
      bus?.off("updateviewarea", schedule);
      for (const layer of doc.querySelectorAll(".citepeek-marks")) layer.remove();
    };
  }

  function figureKey(match) {
    return match[1][0].toLowerCase() + match[2].toLowerCase();
  }

  function textMatchAt(chars, index, pattern, radius) {
    if (index < 0) return;
    const start = Math.max(0, index - radius);
    const text = textOf(chars.slice(start, index + radius + 1));
    const cursor = textOf(chars.slice(start, index + 1)).length - 1;
    for (const match of text.matchAll(new RegExp(pattern.source, "ig"))) {
      if (cursor >= match.index && cursor < match.index + match[0].length) return match;
    }
  }

  function resolveClick(page, overlay, [x, y]) {
    if (overlay?.type === "external-link") {
      if (paperURL.test(overlay.url)) {
        const url = overlay.url.split(/[?#]/)[0];
        return { label: url, refs: [{ text: url }] };
      }
      return;
    }
    const chars = page.chars || [];
    const index = chars.findIndex((ch, i) => {
      const r = ch.rect;
      if (!r || y < r[1] || y > r[3] || x < r[0]) return false;
      // PDF kerning leaves narrow gaps, even between adjacent letters.
      const next = chars[i + 1]?.rect?.[0];
      return x <= r[2] || (!ch.lineBreakAfter && x < next && next - r[2] <= (ch.fontSize || 12));
    });
    const marker = markerAt(chars, index);
    if (overlay?.type === "citation" && overlay.references?.length) {
      return { label: marker?.label || textOf(citationWord(page, overlay)) || "Citation", refs: overlay.references };
    }
    if (!overlay) {
      for (const item of page.overlays || []) {
        if (item.type === "reference" && item.references?.length &&
            item.position.rects.some(rect => contains(rect, x, y))) {
          return { label: "Reference", refs: item.references };
        }
        if (!marker || item.type !== "citation" || !item.references?.length) continue;
        const offset = citationWord(page, item)[0]?.offset;
        if (marker.start <= offset && offset <= marker.end) {
          return { label: marker.label, refs: item.references };
        }
      }
      const caption = textMatchAt(chars, index, figure, 20);
      if (caption) return { caption: figureKey(caption) };
      const preprint = textMatchAt(chars, index,
        /\barxiv\s*:\s*(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?\b/i, 48);
      if (preprint) return { label: preprint[0], refs: [{ text: preprint[0] }] };
    }
    // Some PDFs have only an internal PDF link, without a citation overlay.
    // Never intercept an arbitrary figure, footnote, or section link.
    if (overlay && overlay.type !== "internal-link") return;
    const direct = overlay && textOf(chars.filter(ch => {
      const r = ch.rect;
      return r && overlay.position.rects.some(rect => contains(rect, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2));
    }));
    const label = marker?.label || direct;
    const query = label && (markerQuery(label) || (marker && direct && markerQuery(direct)));
    if (query && (marker || direct.startsWith("[") || direct.includes(","))) {
      return { label, query, destination: overlay?.destinationPosition };
    }
  }

  // Fallback for PDFs with only a few references, or pages not covered by
  // Zotero's automatic matching. Read locally, and only after a likely hit.
  function linesOf(chars, pageIndex) {
    const lines = [];
    let start = 0;
    for (let i = 0; i < chars.length; i++) {
      if (i + 1 < chars.length && !chars[i].lineBreakAfter && !chars[i].paragraphBreakAfter) continue;
      const line = chars.slice(start, i + 1);
      const text = textOf(line);
      if (text) {
        const [left, bottom, right, top] = line[0].rect;
        const rect = [left, bottom, Math.max(right, line.at(-1).rect[2]), top];
        lines.push({ text, pageIndex, rect, paragraph: !!chars[i].paragraphBreakAfter });
      }
      start = i + 1;
    }
    return lines;
  }

  function findEntry(lines, query, linked) {
    let inList = linked;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (heading.test(line.text)) {
        inList = true;
        continue;
      }
      if (!inList) continue;
      const prefix = line.text.match(numbered);
      if (query.number) {
        if (!prefix || Number(prefix[1] || prefix[2] || prefix[3]) !== query.number) continue;
      } else {
        const name = line.text.replace(numbered, "").split(/[\s,]/)[0];
        if (name.toLowerCase() !== query.name.toLowerCase()) continue;
      }
      let text = line.text;
      for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
        const next = lines[j];
        // A hanging indent often makes PDF.js flag the first line of a
        // entry as its own paragraph, even before the title or year.
        const continuation = next.rect[0] > line.rect[0] + 2 && next.rect[1] < line.rect[1];
        if (numbered.test(next.text) || heading.test(next.text) ||
            next.pageIndex !== line.pageIndex || (lines[j - 1].paragraph && !continuation) ||
            /^\d{1,4}$/.test(next.text) ||
            (!prefix && !continuation && /^[\p{Lu}][\p{L}’'-]+,\s+\p{Lu}/u.test(next.text))) break;
        text += " " + next.text;
      }
      if (text.length < 16 || text.length > 1800 || (query.date && !text.includes(query.date))) continue;
      if (!year.test(text) && !/\b(?:arxiv[:.]|10\.\d{4,9}\/)/i.test(text)) continue;
      return { text, position: { pageIndex: line.pageIndex, rects: [line.rect] } };
    }
  }

  async function pageLines(view, pageIndex) {
    const args = { pageIndex };
    const win = view._iframeWindow;
    const page = view._pdfPages[pageIndex] || await win.PDFViewerApplication.pdfDocument.getPageData(
      typeof Components === "undefined" ? args : Components.utils.cloneInto(args, win)
    );
    return linesOf(page.chars, pageIndex);
  }

  // Keep native links and their hover previews. For plain mentions, search
  // nearby pages first and retain only caption coordinates for repeat clicks.
  async function findCaption(view, key, origin, captions, valid) {
    const pdf = view._iframeWindow.PDFViewerApplication?.pdfDocument;
    if (!pdf?.getPageData) return;
    for (let distance = 0; distance <= 12; distance++) {
      for (const i of distance ? [origin.pageIndex + distance, origin.pageIndex - distance] : [origin.pageIndex]) {
        if (!valid()) return;
        if (i < 0 || i >= pdf.numPages) continue;
        if (!captions.has(i)) {
          const entries = [];
          for (const line of await pageLines(view, i)) {
            const match = line.text.match(figure);
            if (!match || match.index !== 0) continue;
            const tail = line.text.slice(match[0].length);
            if (tail && !/^\s*[:.—–\p{Lu}-]/u.test(tail)) continue;
            entries.push({ key: figureKey(match), rect: line.rect });
          }
          captions.set(i, entries);
        }
        for (const entry of captions.get(i)) {
          if (entry.key !== key) continue;
          const [x, y] = origin.rects[0];
          if (i === origin.pageIndex && contains(entry.rect, x, y)) continue;
          return { pageIndex: i, rects: [entry.rect] };
        }
      }
    }
  }

  async function searchBibliography(view, hit, valid) {
    const pdf = view._iframeWindow.PDFViewerApplication?.pdfDocument;
    if (!pdf?.getPageData) return;
    const linked = hit.destination?.pageIndex;
    const first = linked ?? Math.max(0, pdf.numPages - 8);
    const last = linked ?? pdf.numPages - 1;
    let inList = linked != null;
    for (let i = first; i <= last && valid(); i++) {
      const lines = await pageLines(view, i);
      if (!valid()) return;
      const ref = findEntry(lines, hit.query, inList);
      if (ref) return ref;
      if (!inList) inList = lines.some(line => heading.test(line.text));
    }
  }

  function dispatch(onCitation, context, label, refs) {
    const sources = [];
    for (const ref of refs) {
      const reference = referenceText(ref);
      if (!reference || sources.some(s => s.reference === reference)) continue;
      const goTo = ref.position ? () => context.reader.navigate({ position: ref.position }) : undefined;
      sources.push({ reference, goTo });
    }
    if (!sources.length) return false;
    onCitation({ ...context, label, ...sources[0], sources });
    return true;
  }

  function listenView(view, reader, doc, onCitation, report) {
    const win = view._iframeWindow;
    const captions = new Map();
    let serial = 0;
    function invalidate() { serial++; }
    function pointerUp(event) {
      try {
        if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
            !view.pointerDownPosition || !view.action || view.action.triggered ||
            view.action.type !== "selectText" || (view._tool && view._tool.type !== "pointer") ||
            view._selectionRanges?.some(range => !range.collapsed)) return;
        const pos = view.pointerEventToPosition(event);
        const down = view.pointerDownPosition;
        if (!pos || pos.pageIndex !== down.pageIndex) return;
        const [x, y] = pos.rects[0];
        if (Math.hypot(x - down.rects[0][0], y - down.rects[0][1]) > 5) return;
        const page = view._pdfPages?.[pos.pageIndex];
        if (!page) return;
        const overlay = view._getSelectableOverlay(pos);
        if (overlay && overlay !== view._getSelectableOverlay(down)) return;
        const hit = resolveClick(page, overlay, [x, y]);
        if (!hit) return;
        const frame = view._iframe.getBoundingClientRect();
        const context = {
          reader, doc, sourceDoc: win.document,
          x: frame.left + event.clientX, y: frame.top + event.clientY
        };
        // Let the normal pointerup handler clear hover, selection and cursor
        // state. Consume just the pending action that would jump to the PDF.
        if (hit.refs && !dispatch(onCitation, context, hit.label, hit.refs)) return;
        if (view._clearPointerAction) view._clearPointerAction();
        else {
          // The older cancel() touches selection state and can leave a stale
          // down position. Clear the same two fields as native pointerup.
          view.pointerDownPosition = null;
          view.action = null;
        }
        if (hit.refs) return;
        const current = ++serial;
        const valid = () => current === serial;
        if (hit.caption) {
          findCaption(view, hit.caption, pos, captions, valid).then(position => {
            // reader.navigate records a native history point, so Back works.
            if (valid() && position) return reader.navigate({ position });
          }).catch(report);
          return;
        }
        searchBibliography(view, hit, valid).catch(report).then(ref => {
          if (!valid()) return;
          if (ref) dispatch(onCitation, context, hit.label, [ref]);
          else if (hit.destination) return reader.navigate({ position: hit.destination });
        }).catch(report);
      } catch (error) { report(error); }
    }
    win.addEventListener("pointerdown", invalidate, true);
    win.addEventListener("pointerup", pointerUp, true);
    const unmark = decorate(view, reader, win, report);
    return () => {
      invalidate();
      win.removeEventListener("pointerdown", invalidate, true);
      win.removeEventListener("pointerup", pointerUp, true);
      unmark();
    };
  }

  function start(Zotero, onCitation, pluginID) {
    stop();
    const readers = new Map();
    const report = error => Zotero.logError(error);
    let active = true;

    function attach(reader) {
      const win = reader._iframeWindow;
      if (!active || reader._isUninitialized || !win || readers.has(win)) return;
      const doc = win.document;
      const style = doc.createElement("style");
      style.textContent = "body:has(> #citepeek-popup) .view-popup:is(.citation-popup, .reference-popup, .preview-popup) "
        + "{ visibility: hidden !important; pointer-events: none !important; }";
      doc.head.append(style);
      const views = new Map();
      const initializing = new WeakSet();
      let timer = null;
      let attempts = 0;
      function deferSync(event) {
        if (event?.type === "load" && event.target?.localName !== "iframe") return;
        // Zotero assigns _iframeWindow in its own webviewerloaded listener.
        // Wait until the current dispatch has finished before checking it.
        attempts = 0;
        Promise.resolve().then(syncViews);
      }
      function syncViews() {
        if (!active || !readers.has(win) || reader._isUninitialized) return;
        try {
          const inner = reader._internalReader;
          const current = [inner?._primaryView, inner?._secondaryView];
          for (const [view, remove] of views) {
            if (!current.includes(view)) {
              views.delete(view);
              try { remove(); } catch (_) { /* Split view already closed. */ }
            }
          }
          for (const view of current) {
            if (!view?._getSelectableOverlay || views.has(view)) continue;
            if (!view._iframeWindow) {
              if (view.initializedPromise && !initializing.has(view)) {
                initializing.add(view);
                Promise.resolve(view.initializedPromise).then(syncViews).catch(report);
              }
              continue;
            }
            views.set(view, listenView(view, reader, doc, onCitation, report));
          }
          // Cover initial construction before even the view or its promise
          // exists. Once the PDF is ready there is no background polling.
          const pending = !current[0] || (inner?._state?.splitType && !current[1])
            || current.some(view => view && !views.has(view));
          if (pending && timer === null && attempts < 12) {
            timer = win.setTimeout(() => {
              timer = null;
              syncViews();
            }, 35 * ++attempts);
          } else if (!pending && timer !== null) {
            win.clearTimeout(timer);
            timer = null;
          }
        } catch (error) { report(error); }
      }
      function removeReader() {
        readers.delete(win);
        if (timer !== null) win.clearTimeout(timer);
        for (const remove of views.values()) {
          try { remove(); } catch (_) { /* Closed frame. */ }
        }
        win.removeEventListener("load", deferSync, true);
        win.removeEventListener("webviewerloaded", deferSync);
        win.removeEventListener("unload", removeReader);
        style.remove();
        for (const button of doc.querySelectorAll(".citepeek-selection")) button.remove();
      }
      readers.set(win, removeReader);
      // PDF iframes load after renderToolbar, including new split views.
      win.addEventListener("load", deferSync, true);
      win.addEventListener("webviewerloaded", deferSync);
      win.addEventListener("unload", removeReader);
      syncViews();
    }
    function toolbar({ reader }) {
      if (reader.type !== "pdf") return;
      Promise.resolve(reader._initPromise).then(() => attach(reader)).catch(report);
    }
    function selection({ reader, doc, params, append }) {
      const text = params.annotation?.text?.trim();
      if (reader.type !== "pdf" || !text || text.length > 1800) return;
      const button = doc.createElement("button");
      button.className = "toolbar-button wide-button citepeek-selection";
      button.setAttribute("data-tabstop", "1");
      button.textContent = "CitePeek";
      button.title = "Look up the selected reference, DOI, arXiv ID or paper title";
      button.addEventListener("click", () => {
        if (!active) return;
        const rect = button.getBoundingClientRect();
        const view = reader._internalReader?._lastView;
        const sourceDoc = view?._iframeWindow?.document || doc;
        const context = { reader, doc, sourceDoc, x: rect.left + rect.width / 2, y: rect.bottom };
        // A short selection such as "[7]" is useful only after resolving it
        // to the full entry. Never replace an explicitly selected title.
        const query = /^[\[(].{1,120}[\])]$/.test(text) && markerQuery(text);
        if (query && view) {
          const selected = params.annotation.position;
          const overlays = view._pdfPages?.[selected?.pageIndex]?.overlays;
          const citation = overlays?.find(o => o.type === "citation" && o.references?.length &&
            o.position.rects.some(([l, b, r, t]) =>
              selected.rects.some(rect => contains(rect, (l + r) / 2, (b + t) / 2))));
          if (citation && dispatch(onCitation, context, text, citation.references)) return;
          const valid = () => active && button.isConnected;
          searchBibliography(view, { query }, valid).catch(report).then(ref => {
            if (valid()) dispatch(onCitation, context, text, [ref || { text }]);
          }).catch(report);
          return;
        }
        dispatch(onCitation, context, "Selected text", [{ text }]);
      });
      append(button);
    }
    shutdown = () => {
      active = false;
      Zotero.Reader.unregisterEventListener("renderToolbar", toolbar);
      Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", selection);
      for (const remove of readers.values()) {
        try { remove(); } catch (_) { /* Reader closed during shutdown. */ }
      }
      readers.clear();
    };
    Zotero.Reader.registerEventListener("renderToolbar", toolbar, pluginID);
    Zotero.Reader.registerEventListener("renderTextSelectionPopup", selection, pluginID);
    for (const reader of Zotero.Reader._readers || []) toolbar({ reader });
  }

  function stop() {
    shutdown?.();
    shutdown = undefined;
  }

  CP.reader = { start, stop, resolveClick, referenceText, findEntry, citationRects,
    toggleLinks, linksVisible: reader => !plain.has(reader) };
})(CitePeek);
