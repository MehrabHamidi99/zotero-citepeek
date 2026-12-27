const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function outline() {
  const CitePeek = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../plugin/outline.js"), "utf8"), { CitePeek });
  return CitePeek.outline;
}

const first = "We evaluated the prototype on a fixed sample of twenty documents.";
const second = "Longer passages showed a larger improvement than the short passages.";
const position = (pageIndex, y) => ({ pageIndex, rects: [[10, y, 10, y]] });
const bookmark = (title, page, y, items) => ({ title, items, location: { position: position(page, y) } });
const active = () => true;
const progress = () => {};

function makeReader(pages, tree) {
  const jumps = [], reads = [];
  const pdf = {
    numPages: pages.length,
    async getOutline2() { return tree; },
    async getPageData({ pageIndex }) {
      reads.push(pageIndex);
      if (pages[pageIndex] === null) throw new Error("Missing page");
      const chars = pages[pageIndex].flatMap((line, i) => {
        const row = [];
        for (const c of line) {
          if (c === " ") row.at(-1).spaceAfter = true;
          else {
            const x = 10 + row.length, y = 700 - i * 15;
            row.push({ c, rect: [x, y - 10, x + 1, y] });
          }
        }
        row.at(-1).lineBreakAfter = true;
        return row;
      });
      return { chars };
    }
  };
  const view = { _iframeWindow: { PDFViewerApplication: { pdfDocument: pdf } } };
  const reader = {
    _internalReader: { _primaryView: view },
    async navigate(location) { jumps.push(location); }
  };
  return { reader, pdf, view, jumps, reads };
}

test("outline resolves nested PDF destinations and retains multiple passages on one page", async () => {
  const { reader } = makeReader([["Procedure", first, "Alternatives", second]], [
    bookmark("Procedure", 0, 709, [bookmark("Alternatives", 0, 678)])
  ]);
  const { sections } = await outline().readDocument(reader, active, progress);
  assert.deepEqual(Array.from(sections, s => s.depth), [0, 1]);
  assert.deepEqual(Array.from(sections, s => s.points[0].text), [first, second]);
  assert.equal(sections[1].location.position.rects[0][3], 678);
  assert.equal(sections[1].points[0].location.position.rects[0][3], 655);
});

test("raw bookmarks without a matching heading use the closest line to the PDF.js destination", async () => {
  const { reader, pdf, view } = makeReader([[first, second]]);
  pdf.getOutline = async () => [{ title: "A", dest: "one" }, { title: "B", dest: "two" }];
  view._getPositionFromDestination = async dest => ({ pageIndex: 0, x: 10, y: dest === "one" ? 701 : 686 });
  const { sections } = await outline().readDocument(reader, active, progress);
  assert.deepEqual(Array.from(sections, s => s.points[0].text), [first, second]);
});

test("inferred headings avoid front matter and citation lists, and dehyphenated text keeps source rectangles", async () => {
  const { reader } = makeReader([
    ["A LONG ARTICLE TITLE WITH A LIST OF AFFILIATIONS", "Abstract", first,
      "1. Methods", "We compared alternative measures of repro-", "ducibility on two samples."],
    ["1.1. Results", second, "References", "1. First Author and Coauthor", first]
  ]);
  const { sections } = await outline().readDocument(reader, active, progress);
  assert.deepEqual(Array.from(sections, s => s.title), ["Abstract", "1. Methods", "1.1. Results", "References"]);
  assert.match(sections[1].points[0].text, /reproducibility/);
  assert.equal(sections[1].points[0].location.position.rects.length, 2);
  assert.equal(sections[2].location.position.pageIndex, 1);
  assert.equal(sections[2].depth, 1);
  assert.equal(sections[3].points.length, 0);
});

test("unstructured or scanned PDFs retain page navigation and failed reads can be retried", async () => {
  const api = outline();
  const { reader, reads } = makeReader([[], [first, first, first], null, [second]]);
  const { sections, failed } = await api.readDocument(reader, active, progress);
  assert.equal(failed, 1);
  assert.equal(sections.length, 4);
  assert.equal(sections[0].location.pageIndex, 0);
  assert.equal(sections[0].points.length, 0);
  assert.equal(sections[1].points.length, 1);
  assert.equal(sections[3].title, "Page 4");
  await api.readDocument(reader, active, progress);
  assert.equal(reads.length, 8);
});

test("cancelled reads stop early, completed outlines are cached until plugin shutdown", async () => {
  const api = outline();
  const { reader, reads } = makeReader([[first], [second]]);
  const result = await api.readDocument(reader, () => !reads.length, progress);
  assert.equal(result, undefined);
  assert.deepEqual(reads, [0]);
  await api.readDocument(reader, active, progress);
  await api.readDocument(reader, active, progress);
  assert.equal(reads.length, 3);
  api.stop();
  await api.readDocument(reader, active, progress);
  assert.equal(reads.length, 5);
});

function server(responses) {
  const calls = [];
  const Z = { HTTP: {
    async request(method, url, options) {
      assert.match(url, /^http:\/\/127\.0\.0\.1:11434\/api\/(tags|show|generate)$/);
      assert.equal(options.followRedirects, false);
      assert.equal(options.logBodyLength, 0);
      assert.equal(options.anon, true);
      calls.push({ method, url, body: options.body && JSON.parse(options.body) });
      const response = responses.shift();
      if (!response) throw new Error("Unexpected request");
      return { responseText: JSON.stringify(response) };
    }
  } };
  return { Z, calls };
}

test("only local Ollama text models receive excerpts, and generated claims need a valid source", async () => {
  const api = outline();
  const { reader } = makeReader([[first]]);
  const { sections } = await api.readDocument(reader, active, progress);
  const { Z, calls } = server([
    { models: [{ name: "test:latest" }, { name: "another:cloud" }, { name: "remote", remote_host: "example.org" }] },
    { capabilities: ["completion"] },
    { response: JSON.stringify({ points: [
      { text: "The study used twenty documents.", source: 1 },
      { text: "Unsupported claim", source: 42 }
    ] }) }
  ]);
  const names = await api.models(Z, {});
  assert.deepEqual(Array.from(names), ["test:latest"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body, undefined);
  let generated;
  await api.generate(Z, {}, names[0], sections, (i, points) => { generated = points; });
  assert.equal(calls[1].body.model, "test:latest:local");
  assert.equal(calls[1].body.prompt, undefined);
  assert.equal(calls[2].body.model, "test:latest:local");
  assert.equal(JSON.parse(calls[2].body.prompt).passages[0].text, first);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].quote, first);
  assert.equal(generated[0].location, sections[0].points[0].location);
});

test("cloud aliases, embedding models and cancelled jobs never receive passage text", async () => {
  const api = outline();
  const { Z, calls } = server([
    { capabilities: ["completion"], remote_model: "remote" }, { capabilities: ["embedding"] }
  ]);
  for (const name of ["alias", "embed", "model:cloud"]) {
    await assert.rejects(api.generate(Z, {}, name, [], progress));
  }
  await assert.rejects(api.generate(Z, { cancelled: true }, "test", [], progress));
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.url.endsWith("/show") && !call.body.prompt));
});

function documentStub() {
  const nodes = [];
  function createElement(tag) {
    const node = {
      tag, children: [], events: {}, style: {},
      append(...elements) { this.children.push(...elements); },
      setAttribute(name, value) { this[name] = value; },
      removeAttribute(name) { delete this[name]; },
      replaceChildren(...elements) { this.children = elements; },
      addEventListener(name, fn) { this.events[name] = fn; },
      removeEventListener(name) { delete this.events[name]; },
      click() { return this.events.click({ currentTarget: this }); },
      querySelector() { return null; },
      remove() { this.removed = true; }
    };
    nodes.push(node);
    return node;
  }
  const doc = { defaultView: createElement("win"), createElement, body: createElement("body"), querySelector() { return null; } };
  doc.defaultView.innerWidth = 960;
  return { doc, nodes };
}

test("toolbar toggle opens offline, jumps to the clicked passage, and removes unload listeners", async () => {
  const api = outline();
  const { doc, nodes } = documentStub();
  const { reader, jumps } = makeReader([["Methods", first], ["Results", second]]);
  const { Z, calls } = server([]);
  await api.open(Z, reader, doc);
  assert.equal(calls.length, 0);
  const panel = nodes.find(n => n.id === "citepeek-outline");
  const points = nodes.filter(n => n.className === "cp-point");
  assert.equal(points.length, 2);
  points[1].click();
  assert.equal(jumps[0].position.pageIndex, 1);
  assert.equal(panel.removed, undefined);
  await nodes.find(n => n.textContent === "Local AI").click();
  assert.equal(calls.length, 1);
  assert.match(nodes.find(n => n.className === "cp-status").textContent, /unavailable/);
  await api.open(Z, reader, doc);
  assert.ok(panel.removed);
  assert.equal(doc.defaultView.events.unload, undefined);
});

test("Zotero 7 without Intl.Segmenter keeps separate sentences with source coordinates", async () => {
  const CitePeek = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../plugin/outline.js"), "utf8"), { CitePeek, Intl: {} });
  const { reader } = makeReader([[first + " " + second]]);
  const { sections } = await CitePeek.outline.readDocument(reader, active, progress);
  const passages = sections.flatMap(s => s.passages);
  assert.deepEqual(Array.from(passages, p => p.text).sort(), [first, second].sort());
  assert.ok(passages.every(p => p.location.position.rects.length));
});
