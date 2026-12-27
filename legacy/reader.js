// Zotero 6 uses a single PDF.js iframe. Its extractor exposes glyph boxes,
// without the matched reference overlays or extension events in newer readers.
(function (CP) {
  "use strict";
  let timer;
  const readers = new Map();

  function lines(chars) {
    const out = [];
    let previous, line;
    for (const glyph of chars) {
      const box = glyph.rect;
      const height = glyph.fontSize || 10;
      if (!line || box[0] < previous[0] - 1 || Math.abs(box[1] - previous[1]) > height * 0.65) {
        line = { text: "", boxes: [], rect: Array.from(box) };
        out.push(line);
      } else if (box[0] - previous[2] > height * 0.13) {
        line.text += " ";
      }
      line.boxes.push({ offset: line.text.length, rect: box });
      line.text += glyph.c;
      line.rect[2] = box[2];
      previous = box;
    }
    return out;
  }

  function marker(line, index) {
    const pattern = /\[\d{1,4}\]|\([^()]{1,100}\b(?:19|20)\d{2}[a-z]?\)|(?:arxiv\s*:\s*(?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?)|(?:10\.\d{4,9}\/[^\s,]+)/ig;
    let match;
    while ((match = pattern.exec(line))) {
      if (match.index <= index && index < match.index + match[0].length) {
        let part = match[0];
        let offset = match.index;
        for (const field of part.split(";")) {
          if (index < offset + field.length) {
            part = field.trim();
            break;
          }
          offset += field.length + 1;
        }
        return part;
      }
    }
  }

  async function reference(raw, label) {
    const number = label.match(/^\[(\d+)\]$/);
    const author = label.match(/^\(?([A-ZÀ-ÖØ-Þ][\wÀ-ž’'-]+).*?((?:19|20)\d{2}[a-z]?)/);
    if (!number && !author) return { text: label };
    const pages = raw.PDFViewerApplication.pdfDocument.numPages;
    let inside = false;
    for (let i = Math.max(0, pages - 10); i < pages; i++) {
      const page = lines(await raw.extractor.getPageChars(i));
      for (let j = 0; j < page.length; j++) {
        let text = page[j].text.trim();
        if (/^(?:\d+\.?\s*)?(references|bibliography|works cited)\s*[:.]?$/i.test(text)) {
          inside = true;
          continue;
        }
        if (!inside) continue;
        const prefix = text.match(/^(?:\[(\d+)\]|(\d+)[.)]\s)/);
        if (number ? !prefix || (prefix[1] || prefix[2]) !== number[1] :
            text.split(/[ ,]/)[0].toLowerCase() !== author[1].toLowerCase()) continue;
        for (let k = j + 1; k < Math.min(page.length, j + 10); k++) {
          const next = page[k];
          const indented = next.rect[0] > page[j].rect[0] + 2;
          if (/^(?:\[\d+\]|\d+[.)]\s)/.test(next.text) ||
              (!indented && /^[A-ZÀ-ÖØ-Þ][\wÀ-ž’'-]+,\s+[A-ZÀ-ÖØ-Þ]/.test(next.text)) ||
              page[k - 1].rect[1] - next.rect[1] > 30) break;
          text += " " + next.text;
        }
        if (author && !text.includes(author[2])) continue;
        return { text, position: { pageIndex: i, rects: [page[j].rect] } };
      }
    }
    // A bare number or surname and year can return unrelated search hits.
    return { text: label, unmatched: true };
  }

  function attach(Z, reader, win) {
    const doc = win.document;
    const raw = win.wrappedJSObject;
    let card, start, sequence = 0;
    const id = "citepeek-legacy";
    function close() {
      sequence++;
      if (card) card.remove();
      card = null;
    }
    function element(parent, tag, text, style) {
      const node = doc.createElement(tag);
      node.textContent = text || "";
      node.style.cssText = style || "";
      parent.appendChild(node);
      return node;
    }
    function button(parent, text, fn) {
      const node = element(parent, "button", text, "cursor:pointer;background:#eef4ff;color:#173f99;border:1px solid #c2d0eb;border-radius:6px;padding:6px 10px;margin:4px 6px 4px 0;font:13px sans-serif");
      node.addEventListener("click", fn);
      return node;
    }
    function place(x, y, compact) {
      close();
      const width = Math.min(compact ? 123 : 454, win.innerWidth - 24);
      const left = Math.max(8, Math.min(x, win.innerWidth - width - 12));
      const top = Math.max(8, Math.min(y + 10, win.innerHeight - (compact ? 86 : 420)));
      card = element(doc.body, "div", "", "position:fixed;z-index:2147483647;background:white;color:#202634;" +
        "padding:12px;box-sizing:border-box;border:1px solid #bbc5d4;box-shadow:0 4px 24px #0003;border-radius:8px;" +
        "font:14px/1.45 sans-serif;overflow:auto;left:" + left + "px;top:" + top + "px;width:" + width +
        "px;max-height:calc(100vh - " + (top + 12) + "px)");
      card.id = id;
      for (const type of ["click", "mousedown", "pointerdown", "pointerup", "keydown", "wheel"]) {
        card.addEventListener(type, event => event.stopPropagation());
      }
      return sequence;
    }

    async function show(label, x, y) {
      const token = place(x, y);
      const hide = button(card, "×", close);
      hide.style.float = "right";
      hide.title = "Close preview";
      element(card, "strong", label.slice(0, 84), "display:block;padding:7px 0 12px");
      const status = element(card, "div", "Looking up reference…");
      try {
        const ref = await reference(raw, label);
        if (token !== sequence) return;
        if (ref.unmatched) {
          status.textContent = "No bibliography entry found. Select a full title, DOI or arXiv ID and click CitePeek.";
          return;
        }
        if (ref.position) button(card, "See in References", () => {
          close();
          reader.navigate({ position: ref.position });
        });
        const results = await CP.lookup.lookup(ref.text, url =>
          Z.HTTP.request("GET", url, { timeout: 8000, anon: true, errorDelayMax: 0 }));
        if (token !== sequence) return;
        if (!results.length) {
          status.textContent = "No match. Select a full title, DOI or arXiv ID and click CitePeek.";
          element(card, "div", ref.text, "margin-top:8px;color:#525b6b");
          return;
        }
        const destinations = await CP.library.destinations(Z);
        if (token !== sequence) return;
        status.textContent = "";
        const body = element(card, "div");
        const render = p => {
          body.textContent = "";
          const title = button(body, p.title, () => Z.launchURL(p.url));
          title.style.cssText = "text-align:left;color:#143caa;cursor:pointer;font:600 17px/1.35 sans-serif;background:none;border:0;padding:6px 0";
          element(body, "div", [p.authors.join(", "), p.year, p.venue].filter(Boolean).join(" · "), "color:#5a6170;font-size:13px");
          element(body, "div", p.abstract || "Abstract unavailable.", "margin:10px 0;max-height:200px;overflow:auto;user-select:text");
          const options = element(body, "select", "", "width:100%;padding:5px;font-size:13px");
          options.title = "Destination library or collection";
          for (const c of destinations) element(options, "option", c.label).value = c.key;
          const pref = "citepeek.destination";
          const previous = Z.Prefs.get(pref);
          if (destinations.some(c => c.key === previous)) options.value = previous;
          const save = button(body, p.arxivId ? "Save + arXiv PDF" : "Save to Zotero", async () => {
            save.disabled = options.disabled = true;
            try {
              const result = await CP.library.save(Z, p, options.value);
              Z.Prefs.set(pref, options.value);
              save.textContent = result.warning || (result.attached ? "Saved with PDF" : "Saved");
              if (result.warning) save.disabled = options.disabled = false;
              if (!body.querySelector(".citepeek-show-item")) {
                const reveal = button(body, "Show in Library", async () => {
                  try {
                    await CP.library.showItem(Z, reader, result.itemID);
                    close();
                  } catch (error) {
                    Z.logError(error);
                    reveal.textContent = "Could not show item";
                  }
                });
                reveal.className = "citepeek-show-item";
              }
            } catch (error) {
              Z.logError(error);
              save.textContent = "Save failed · Retry";
              save.disabled = options.disabled = false;
            }
          });
          button(body, "Open paper", () => Z.launchURL(p.url));
          for (const other of results) if (other !== p) button(body, other.title, () => render(other));
        };
        render(results[0]);
      } catch (error) {
        Z.logError(error);
        status.textContent = "Could not look up this reference. Try selecting the title or DOI.";
      }
    }

    function point(e) {
      const page = e.target.closest && e.target.closest(".page[data-page-number]");
      if (!page || !raw.extractor) return null;
      const pageIndex = Number(page.dataset.pageNumber) - 1;
      const box = page.getBoundingClientRect();
      const vp = raw.PDFViewerApplication.pdfViewer.getPageView(pageIndex).viewport;
      const xy = vp.convertToPdfPoint(e.clientX - box.left, e.clientY - box.top);
      return { pageIndex, xy: Array.from(xy) };
    }
    function down(e) {
      if (card && card.contains(e.target)) return;
      close();
      start = e.button === 0 ? point(e) : null;
    }
    function up(e) {
      const a = start;
      start = null;
      if (!a || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const b = point(e);
      if (!b || a.pageIndex !== b.pageIndex || Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) < 4) return;
      const data = Components.utils.cloneInto({ pageIndex: a.pageIndex, anchor: a.xy, head: b.xy }, win);
      const selected = raw.extractor.extractRange(data);
      if (!selected || !selected.text || selected.text.length > 1600) return;
      place(e.clientX, e.clientY + 45, true);
      button(card, "CitePeek", () => show(selected.text.trim(), e.clientX, e.clientY));
    }
    function click(e) {
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || card) return;
      const pointHit = point(e);
      if (!pointHit) return;
      const link = e.target.closest("a");
      let label = link && /^https?:\/\/(?:doi\.org|arxiv\.org)\//i.test(link.href) && link.href;
      const [x, y] = pointHit.xy;
      const chars = raw.extractor.getPageCharsSync(pointHit.pageIndex);
      if (!label && chars) {
        for (const line of lines(chars)) {
          const hit = line.boxes.find(box => box.rect[0] <= x && x <= box.rect[2] + 1 &&
            box.rect[1] <= y && y <= box.rect[3]);
          if (hit) label = marker(line.text, hit.offset);
          if (label) break;
        }
      }
      if (!label) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      show(label, e.clientX, e.clientY);
    }
    function key(e) { if (e.key === "Escape") close(); }
    const handlers = { mousedown: down, mouseup: up, click, keydown: key };
    for (const name of Object.keys(handlers)) win.addEventListener(name, handlers[name], true);
    return () => {
      close();
      for (const name of Object.keys(handlers)) win.removeEventListener(name, handlers[name], true);
    };
  }

  function start(Z) {
    const main = Z.getMainWindow();
    function sync() {
      const current = new Set(Z.Reader._readers);
      for (const [reader, remove] of readers) {
        if (!current.has(reader)) {
          readers.delete(reader);
          try { remove(); } catch (_) { /* Disposed document */ }
        }
      }
      for (const reader of current) {
        const win = reader._iframeWindow;
        if (win && !readers.has(reader)) readers.set(reader, attach(Z, reader, win));
      }
    }
    // The pre-7 reader has no plugin events for newly opened PDF windows.
    timer = main.setInterval(sync, 500);
    sync();
    CP.reader.stop = () => {
      main.clearInterval(timer);
      for (const remove of readers.values()) {
        try { remove(); } catch (_) { /* Disposed document */ }
      }
      readers.clear();
    };
  }
  CP.reader = { start, lines, marker, reference };
})(CitePeek);
