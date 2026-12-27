const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const code = fs.readFileSync(path.join(__dirname, "../plugin/reader.js"), "utf8");
function adapter() {
  const CitePeek = {};
  vm.runInNewContext(code, { CitePeek });
  return CitePeek.reader;
}

// The viewer stores space / line-break flags on the preceding glyph.
function glyphs(text) {
  const chars = [];
  for (const c of text) {
    if (c === " ") chars.at(-1).spaceAfter = true;
    else if (c === "\n") chars.at(-1).lineBreakAfter = true;
    else {
      const offset = chars.length;
      chars.push({ c, offset, rect: [offset, 0, offset + 1, 1] });
    }
  }
  return chars;
}

const position = pageIndex => ({ pageIndex, rects: [[32, 74, 106, 82]] });
const tick = () => new Promise(resolve => setImmediate(resolve));

function element() {
  return {
    events: new Map(),
    timers: new Set(),
    setTimeout(cb) { this.timers.add(cb); return cb; },
    clearTimeout(cb) { this.timers.delete(cb); },
    runTimer() {
      const next = this.timers.values().next().value;
      if (next) {
        this.timers.delete(next);
        next();
      }
    },
    addEventListener(name, handle) { this.events.set(name, handle); },
    removeEventListener(name, handle) {
      if (this.events.get(name) === handle) this.events.delete(name);
    },
    emit(name, data) { this.events.get(name)?.(data); },
    getBoundingClientRect() { return { left: 101, top: 60, width: 42, bottom: 80 }; },
    remove() { this.removed = true; },
    setAttribute(name, value) { this[name] = value; }
  };
}

async function setup(t, lines, overlay, loading = false) {
  const api = adapter();
  const calls = [], errors = [], navigations = [], pagesRead = [], styles = [], buttons = [];
  const doc = {
    head: { append(style) { styles.push(style); } },
    createElement: element,
    querySelectorAll() { return buttons; }
  };
  const pdf = {
    numPages: lines.length,
    async getPageData({ pageIndex }) {
      pagesRead.push(pageIndex);
      return { chars: glyphs(lines[pageIndex]) };
    }
  };
  const win = { ...element(), document: {}, PDFViewerApplication: { pdfDocument: pdf } };
  const view = {
    _iframeWindow: loading ? null : win,
    _iframe: element(),
    _tool: { type: "pointer" },
    _selectionRanges: [{ collapsed: true }],
    _pdfPages: { 0: { chars: glyphs(lines[0]), overlays: overlay ? [overlay] : [] } },
    _getSelectableOverlay() { return overlay; },
    pointerEventToPosition() { return this.pointerDownPosition; },
    _clearPointerAction() { this.pointerDownPosition = null; this.action = null; }
  };
  const reader = {
    type: "pdf",
    _initPromise: Promise.resolve(),
    _iframeWindow: { ...element(), document: doc },
    _internalReader: { _primaryView: view, _lastView: view },
    navigate({ position }) { navigations.push(position); }
  };
  const events = new Map();
  const Zotero = {
    logError(error) { errors.push(error); },
    Reader: {
      _readers: [reader],
      registerEventListener(name, cb, id) { assert.equal(id, "test"); events.set(name, cb); },
      unregisterEventListener(name, cb) { assert.equal(events.get(name), cb); events.delete(name); }
    }
  };
  function click(index, modifiers = {}, action = {}) {
    win.emit("pointerdown");
    view.action = { type: "selectText", ...action };
    view.pointerDownPosition = { pageIndex: 0, rects: [[index + 0.5, 0.5, index + 0.5, 0.5]] };
    win.emit("pointerup", { clientX: 80, clientY: 45, button: 0, ...modifiers });
  }
  api.start(Zotero, context => calls.push(context), "test");
  t.after(() => { api.stop(); assert.deepEqual(errors, []); });
  await tick();
  return { api, reader, doc, view, win, pdf, click, calls, navigations, events, pagesRead, buttons, styles };
}

test("an author, its year and the gap between them resolve to the same reference", () => {
  const api = adapter();
  const chars = glyphs("(Lee, 2018; García et al., 2021)");
  const first = { type: "citation", word: chars.slice(1, 4), references: [{ text: "First" }] };
  const offset = chars.findIndex(ch => ch.c === "G");
  const second = { type: "citation", word: chars.slice(offset, offset + 6), references: [{ text: "Second" }] };
  const page = { chars, overlays: [first, second] };
  for (let i = offset; i < chars.length; i++) {
    const hit = api.resolveClick(page, i === offset ? second : undefined, [i + 0.5, 0.5]);
    assert.equal(hit.label, "García et al., 2021");
    assert.equal(hit.refs[0].text, "Second");
  }
  assert.equal(api.resolveClick(page, first, [2, 0.5]).label, "Lee, 2018");
});

test("reference formatting restores spaces and prioritizes intact embedded identifiers", () => {
  const api = adapter();
  const chars = glyphs("A paper\nwith a broken DOI 10.1016/j.\nx");
  chars[2].url = "https://doi.org/1016%2Fj.x?tracking=1";
  assert.equal(api.referenceText({ chars, text: "A paperwith..." }),
    "https://doi.org/10.1016/j.x A paper with a broken DOI 10.1016/j. x");
  const ref = { text: "A complete entry" };
  const page = { overlays: [{ type: "reference", references: [ref], position: position(3) }] };
  assert.equal(api.resolveClick(page, null, [50, 78]).refs[0], ref);
});

test("citation click deduplicates sources and offers native navigation", async t => {
  const refs = [{ text: "One", position: position(3) }, { text: "Two", position: position(8) }];
  const s = await setup(t, ["See [1, 2]."], { type: "citation", references: [...refs, refs[0]] });
  s.click(4);
  assert.equal(s.view.action, null);
  assert.equal(s.calls.length, 1);
  const [card] = s.calls;
  assert.equal(card.label, "[1, 2]");
  assert.equal(card.reference, "One");
  assert.equal(card.sources.length, 2);
  assert.equal(card.doc, s.doc);
  assert.equal(card.sourceDoc, s.win.document);
  assert.equal(card.x, 181);
  assert.equal(card.y, 105);
  assert.deepEqual(s.navigations, []);
  await card.sources[1].goTo();
  assert.deepEqual(s.navigations, [position(8)]);
  assert.match(s.styles[0].textContent, /:has\(> #citepeek-popup\).*\.citation-popup/);
  assert.deepEqual(s.pagesRead, []);
});

test("modified clicks, right clicks, selected text, drags and annotation tools are left alone", async t => {
  const s = await setup(t, ["[7]"], { type: "citation", references: [{ text: "Seven" }] });
  for (const m of [{ altKey: true }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { button: 2 }]) {
    s.click(1, m);
    assert.ok(s.view.action);
  }
  s.click(1, {}, { triggered: true });
  s.click(1, {}, { type: "drag" });
  s.view._tool.type = "highlight";
  s.click(1);
  s.view._tool.type = "pointer";
  s.view._selectionRanges[0].collapsed = false;
  s.click(1);
  assert.equal(s.calls.length, 0);
});

test("DOI and arXiv link clicks exclude query parameters and leave other links untouched", () => {
  const api = adapter();
  function hit(url) { return api.resolveClick({}, { type: "external-link", url }, [1, 1]); }
  for (const url of ["https://doi.org/10.1000/x", "https://doi.org/1000/x", "https://arxiv.org/pdf/2401.01234.pdf"]) {
    assert.equal(hit(url + "?private=x").refs[0].text, url);
  }
  assert.equal(hit("https://example.org/doi.org/10.1000/x"), undefined);
  assert.equal(hit("https://arxiv.org.evil.example/abs/2105.00001"), undefined);
});

test("a numbered link reads only its local destination and stops at the next entry", async t => {
  const link = { type: "internal-link", position: { rects: [[3, 0, 6, 1]] }, destinationPosition: position(2) };
  const s = await setup(t, ["See [2].", "Other data", "[2] Doe, J. (2024). Text retrieval.\n10.1234/x\n[3] Other. 2024."], link);
  s.click(4);
  await tick();
  assert.deepEqual(s.pagesRead, [2]);
  assert.equal(s.calls[0].reference, "[2] Doe, J. (2024). Text retrieval. 10.1234/x");
  await s.calls[0].goTo();
  assert.equal(s.navigations[0].pageIndex, 2);
});

test("an unresolved internal link follows the original destination", async t => {
  const link = { type: "internal-link", position: { rects: [[0, 0, 3, 1]] }, destinationPosition: position(1) };
  const s = await setup(t, ["[7]", "Appendix"], link);
  s.click(1);
  await tick();
  assert.equal(s.calls.length, 0);
  assert.deepEqual(s.navigations, [position(1)]);
});

test("an unlinked author-year marker requires a bibliography heading and a matching year", async t => {
  const s = await setup(t, [
    "(Smith, 2020) studied this.",
    "Smith, J. (2020). Not a bibliography.",
    "References\nSmith, J. (2019). Wrong year.\nSmith, J. (2020). The cited paper.\nZhang, T. (2003). Next."
  ]);
  s.click(3);
  await tick();
  assert.equal(s.calls[0].reference, "Smith, J. (2020). The cited paper.");
});

test("plain figure and table references use native navigation and recycle caption positions", async t => {
  const s = await setup(t, [
    "See Fig. 5 and Table 3.",
    "Figure 5 shows this result.\nTable 3: Measures.",
    "Figure 5. Experimental results."
  ]);
  s.click(3);
  await tick();
  assert.deepEqual(s.pagesRead, [1, 2]);
  assert.equal(s.navigations[0].pageIndex, 2);
  s.click(12);
  await tick();
  assert.equal(s.navigations[1].pageIndex, 1);
  assert.deepEqual(s.pagesRead, [1, 2]);
  assert.equal(s.calls.length, 0);
  const native = { type: "internal-link", position: { rects: [[3, 0, 8, 1]] }, destinationPosition: position(2) };
  assert.equal(s.api.resolveClick(s.view._pdfPages[0], native, [4.5, 0.5]), undefined);
});

test("the selection action accepts a full reference and unregisters cleanly", async t => {
  const s = await setup(t, ["Selected reference"]);
  const append = button => s.buttons.push(button);
  const params = { annotation: { text: "  arXiv:2401.01234  " } };
  s.events.get("renderTextSelectionPopup")({ reader: s.reader, doc: s.doc, params, append });
  s.buttons[0].emit("click");
  assert.equal(s.calls[0].reference, "arXiv:2401.01234");
  s.api.stop();
  assert.equal(s.buttons[0].removed, true);
  assert.equal(s.styles[0].removed, true);
  assert.equal(s.events.size, 0);
  assert.equal(s.win.events.size, 0);
  s.buttons[0].emit("click");
  assert.equal(s.calls.length, 1);
});

test("a late fallback cannot open a card after another click or reader shutdown", async t => {
  const s = await setup(t, ["[1]", "References\n[1] Example (2025). A reference."]);
  s.click(1);
  s.win.emit("pointerdown");
  await tick();
  assert.equal(s.calls.length, 0);
  s.click(1);
  s.api.stop();
  await tick();
  assert.equal(s.calls.length, 0);
});

test("plain arXiv markers and selected bracketed citations resolve without web searches for numbers", async t => {
  const s = await setup(t, ["Read arXiv:2401.01234 today.", "References\n[1] Lee (2024). Study of reading."]);
  s.click(8);
  assert.equal(s.calls[0].reference, "arXiv:2401.01234");
  const append = button => {
    button.isConnected = true;
    s.buttons.push(button);
  };
  const params = { annotation: { text: "[1]" } };
  s.events.get("renderTextSelectionPopup")({ reader: s.reader, doc: s.doc, params, append });
  s.buttons[0].emit("click");
  await tick();
  assert.equal(s.calls[1].reference, "[1] Lee (2024). Study of reading.");
});

test("late split views attach once and are detached when their reader closes", async t => {
  const s = await setup(t, ["[1]"]);
  const split = { ...s.view, _iframeWindow: { ...element(), document: {} } };
  s.reader._internalReader._secondaryView = split;
  s.reader._iframeWindow.emit("load");
  await tick();
  assert.ok(split._iframeWindow.events.has("pointerup"));
  s.events.get("renderToolbar")({ reader: s.reader });
  await tick();
  assert.equal(s.styles.length, 1);
  s.reader._iframeWindow.emit("unload");
  assert.equal(split._iframeWindow.events.size, 0);
  assert.equal(s.win.events.size, 0);
});

test("an empty native overlay leaves Zotero's navigation action alone", async t => {
  const s = await setup(t, ["[3]"], { type: "citation", references: [{ text: "" }] });
  s.click(1);
  assert.ok(s.view.action);
  assert.equal(s.calls.length, 0);
});

test("the PDF initialization promise covers a missed iframe load event", async t => {
  const s = await setup(t, ["[1]"]);
  let loaded;
  const split = { ...s.view, _iframeWindow: null, initializedPromise: new Promise(resolve => { loaded = resolve; }) };
  s.reader._internalReader._secondaryView = split;
  s.reader._iframeWindow.emit("load");
  await tick();
  assert.equal(s.reader._iframeWindow.timers.size, 1);
  split._iframeWindow = { ...element(), document: {} };
  loaded();
  await tick();
  assert.ok(split._iframeWindow.events.has("pointerup"));
  assert.equal(s.reader._iframeWindow.timers.size, 0);
});

test("an initial reader with a delayed frame starts listening after a bounded retry", async t => {
  const s = await setup(t, ["[7]"], { type: "citation", references: [{ text: "Seven" }] }, true);
  const outer = s.reader._iframeWindow;
  assert.equal(s.win.events.size, 0);
  outer.runTimer();
  s.view._iframeWindow = s.win;
  outer.runTimer();
  assert.equal(outer.timers.size, 0);
  s.click(1);
  assert.equal(s.calls[0].reference, "Seven");
});

test("deferred frame events work after retries expire and stop cancels pending work", async t => {
  const s = await setup(t, ["[7]"], undefined, true);
  const outer = s.reader._iframeWindow;
  for (let i = 0; i < 15; i++) outer.runTimer();
  assert.equal(outer.timers.size, 0);
  outer.emit("webviewerloaded");
  s.view._iframeWindow = s.win;
  await tick();
  assert.ok(s.win.events.has("pointerup"));
  s.reader._internalReader._secondaryView = { ...s.view, _iframeWindow: null };
  outer.emit("webviewerloaded");
  await tick();
  assert.equal(outer.timers.size, 1);
  outer.emit("load");
  s.api.stop();
  await tick();
  assert.equal(outer.timers.size, 0);
  assert.equal(s.win.events.size, 0);
});

test("underlines include the intervening words and separate lines of a split marker", () => {
  const api = adapter();
  const chars = glyphs("(Belsher et\nal., 2021)");
  const overlays = [1, chars.length - 2].map(index => ({
    type: "citation", word: [chars[index]], references: [{ text: "Belsher" }]
  }));
  const rects = api.citationRects({ chars, overlays });
  assert.equal(JSON.stringify(rects), JSON.stringify([[0, 0, 10, 1], [10, 0, chars.length, 1]]));
});

test("underlines skip uncertain links and can be switched off in one tab", () => {
  const api = adapter();
  const reader = {}, other = {};
  const chars = glyphs("Gray");
  const overlays = [{ type: "citation", references: [{}], word: chars }, { type: "internal-link" }];
  assert.equal(api.citationRects({ chars, overlays }).length, 0);
  api.toggleLinks(reader);
  assert.equal(api.linksVisible(reader), false);
  assert.equal(api.linksVisible(other), true);
  api.toggleLinks(reader);
  assert.equal(api.linksVisible(reader), true);
});

test("numbered bibliography entries survive hanging indents before the year", () => {
  const api = adapter();
  const lines = [
    { text: "[13] Lee and Khan. A long title.", pageIndex: 10, rect: [108, 331, 420, 347], paragraph: true },
    { text: "Research Journal, 7(3), 2003.", pageIndex: 10, rect: [129, 312, 415, 329] },
    { text: "[14] Next paper. 2004.", pageIndex: 10, rect: [108, 285, 415, 305] }
  ];
  const entry = api.findEntry(lines, { number: 13 }, true);
  assert.equal(entry.text, lines[0].text + " " + lines[1].text);
  lines[1].rect[0] = 108;
  assert.equal(api.findEntry(lines, { number: 13 }, true), undefined);
});

test("numbered internal links underline an entire group once and preserve individual targets", () => {
  const api = adapter();
  const chars = glyphs("See [13, 7] and Appendix A.");
  const overlays = [[4, 6, 10], [7, 8, 8], [12, 20, 15]].map(([l, r, page]) => ({
    type: "internal-link", position: { rects: [[l, 0, r, 1]] }, destinationPosition: position(page)
  }));
  const page = { chars, overlays };
  assert.equal(JSON.stringify(api.citationRects(page)), "[[3,0,9,1]]");
  assert.equal(api.resolveClick(page, overlays[0], [4.5, 0.5]).query.number, 13);
  assert.equal(api.resolveClick(page, overlays[1], [7.5, 0.5]).query.number, 7);
});

test("Zotero 11 recovers citation labels and intervening clicks from rectangles alone", () => {
  const api = adapter();
  const chars = glyphs("Read (Rivera et al., 2024) now.");
  const ref = { text: "Rivera (2024). Sample." };
  const overlay = { type: "citation", position: { rects: [[5, 0, 11, 1]] }, references: [ref] };
  const page = { chars, overlays: [overlay] };
  const [line] = api.citationRects(page);
  assert.equal(line[0], 4);
  assert.equal(line[2], chars.findIndex(c => c.c === ")") + 1);
  assert.equal(api.resolveClick(page, overlay, [6, 0.5]).label, "(Rivera et al., 2024)");
  assert.equal(api.resolveClick(page, undefined, [13.5, 0.5]).refs[0], ref);
});

test("Zotero 7–9 click completion clears both native fields without calling cancel", async t => {
  const overlay = { type: "citation", references: [{ text: "Sample paper" }] };
  const s = await setup(t, ["[5]"], overlay);
  delete s.view._clearPointerAction;
  s.view.cancel = () => assert.fail("legacy cancellation resets the selection");
  s.click(1);
  assert.equal(s.calls.length, 1);
  assert.equal(s.view.pointerDownPosition, null);
  assert.equal(s.view.action, null);
});
