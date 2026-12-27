const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function load(Zotero = {}) {
  const CitePeek = {};
  for (const file of ["tools", "popup"]) {
    const code = fs.readFileSync(path.join(__dirname, "../plugin/" + file + ".js"), "utf8");
    vm.runInNewContext(code, { CitePeek, Zotero, URL });
  }
  return CitePeek;
}

test("the card fits near all four corners of wide and narrow readers", () => {
  const { place } = load().popup;
  for (const [vw, vh] of [[1500, 820], [400, 530], [265, 250]]) {
    const w = Math.min(580, vw - 24), h = Math.min(380, vh - 28);
    for (const x of [0, vw / 2, vw]) for (const y of [0, vh / 2, vh]) {
      const { left, top } = place(x, y, w, h, vw, vh);
      assert.ok(left >= 12 && top >= 12 && left + w <= vw - 12 && top + h <= vh - 12);
    }
  }
  assert.equal(place(500, 380, 580, 360, 1500, 820).top, 397);
  assert.ok(place(500, 805, 580, 360, 1500, 820).top < 805 - 360);
});

test("expanded abstracts stay centered regardless of citation position and reader size", () => {
  const { place } = load().popup;
  for (const [width, height] of [[1520, 918], [511, 700], [311, 239]]) {
    const w = Math.min(580, width - 24), h = Math.min(730, height - 28);
    for (const [x, y] of [[0, 0], [width, height], [width * .8, 35]]) {
      const { left, top } = place(x, y, w, h, width, height, true);
      assert.equal(left + w / 2, width / 2);
      assert.equal(top + h / 2, height / 2);
    }
  }
});

// Model only the layout and DOM events used by the popup. Zotero's own reader
// handles the PDF scroll position in a separate iframe.
function openPreview(t, { reduced = false, lines = 12 } = {}) {
  const elements = [], animations = [];
  let active, host;
  function element(tag) {
    const node = {
      tag, style: {}, dataset: {}, events: {}, classList: { add() {}, toggle() {} },
      scrollTop: 0, scrollHeight: 21 * lines, isConnected: true,
      append() {}, prepend() {}, replaceChildren() {}, remove() { this.isConnected = false; },
      attachShadow() { host = this; return element("shadow"); },
      addEventListener(type, handler) { this.events[type] = handler; },
      removeEventListener(type) { delete this.events[type]; },
      setAttribute(name, value) { this[name] = value; },
      toggleAttribute(name, value) { this[name] = value; },
      querySelectorAll() { return elements.filter(n => n.tag === "button" && !n.disabled); },
      getBoundingClientRect() {
        return { left: parseFloat(host.style.left), top: parseFloat(host.style.top),
          width: 580, height: host["data-expanded"] ? 615 : 345 };
      },
      focus() { active = this; },
      animate(frames) {
        const motion = { frames, cancel() { this.canceled = true; } };
        animations.push(motion);
        return motion;
      }
    };
    elements.push(node);
    return node;
  }
  const win = Object.assign(element("win"), {
    innerWidth: 1140, innerHeight: 850, setTimeout: fn => fn(),
    matchMedia: query => ({ matches: reduced && query.includes("reduced-motion") })
  });
  const doc = Object.assign(element("doc"), {
    defaultView: win, documentElement: element("html"), body: element("body"),
    createElement: element, createElementNS: (_, tag) => element(tag)
  });
  const { popup } = load({ logError: error => assert.fail(error) });
  t.after(popup.stop);
  popup.open({ doc, x: 110, y: 90, paper: { title: "Test", abstract: "Full abstract", authors: ["Ada Lee"] } });
  const get = cls => elements.find(n => n.className === cls);
  const event = { preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, composedPath: () => [active] };
  const key = (key, shiftKey = false) => doc.events.keydown({ ...event, key, shiftKey });
  const click = async cls => {
    elements.find(n => n.className === cls && n.events.click).events.click(event);
    await new Promise(resolve => setImmediate(resolve));
  };
  return { win, doc, get, click, key, host, animations, active: () => active };
}

test("Show more moves the existing card, keeps keyboard focus inside, and restores the preview on Escape", async t => {
  const { get, click, key, host, animations, active } = openPreview(t);
  const initial = { ...host.style };
  get("card").scrollTop = 23;
  await click("expand");
  assert.equal(get("card")["aria-modal"], "true");
  assert.equal(get("expand")["aria-expanded"], "true");
  assert.equal(get("card").scrollTop, 0);
  assert.equal(get("meta").textContent, "Ada Lee");
  assert.equal(active(), get("card"));
  assert.equal(host.style.left, "280px");
  assert.equal(host.style.top, "117.5px");
  assert.equal(animations[0].frames[0].transform, "translate(-268px,-10.5px)");
  animations[0].onfinish();
  key("Tab");
  assert.equal(active(), get("close"));
  key("Tab", true);
  assert.equal(active().textContent, "Edit lookup");
  key("Tab");
  assert.equal(active(), get("close"));
  key("Escape");
  assert.deepEqual(host.style, initial);
  assert.equal(host["data-expanded"], false);
  assert.equal(get("expand")["aria-expanded"], "false");
  assert.equal(get("card").scrollTop, 23);
  assert.equal(active(), get("expand"));
  key("Escape");
  assert.ok(!host.isConnected);
});

test("quick toggles, backdrop clicks, resizing and switching to lookup reset any unfinished motion", async t => {
  const { get, click, host, win, animations } = openPreview(t);
  await click("expand");
  await click("shade");
  assert.equal(host["data-expanded"], false);
  assert.ok(animations[0].canceled);
  await click("expand");
  animations[0].onfinish();
  win.innerWidth = 800;
  win.events.resize();
  assert.ok(animations.every(motion => motion.canceled));
  assert.equal(host.style.left, "110px");
  assert.equal(host["data-expanded"], true);
  await click("source");
  assert.equal(host["data-expanded"], false);
  assert.equal(get("card")["aria-modal"], "false");
});

test("reduced motion skips transitions, and a short abstract never needs a toggle", async t => {
  const { click, host, animations } = openPreview(t, { reduced: true });
  await click("expand");
  assert.ok(host["data-expanded"]);
  await click("expand");
  assert.equal(host["data-expanded"], false);
  assert.equal(animations.length, 0);
  assert.equal(openPreview(t, { lines: 4 }).get("expand"), undefined);
});

test("collapsed bylines are compact and full bylines preserve every name", () => {
  const { metadata } = load().popup;
  const p = { authors: ["Kim Lee", "Ada Tan", "Alberto Rios", "Joe Jay", "Aly Maz"], venue: "Journal", year: "2017" };
  assert.equal(metadata(p), "K Lee, A Tan, A Rios, J Jay… – Journal, 2017");
  assert.equal(metadata(p, true), p.authors.join(", ") + " – Journal, 2017");
  assert.equal(metadata({ authors: [], arxivId: "1706.03762" }), "arXiv");
});

test("provider requests are anonymous and bounded, external links require HTTPS", async () => {
  const opened = [], sent = [];
  const { tools } = load({ launchURL: url => opened.push(url), HTTP: {
    async request(method, url, options) {
      sent.push({ method, url, options });
      return { responseText: "ok" };
    }
  } });
  const link = "https://api.openalex.org/works?search=paper";
  assert.equal(await tools.request(link), "ok");
  assert.equal(sent[0].options.anon, true);
  assert.ok(sent[0].options.timeout <= 10000);
  assert.equal(sent[0].method, "GET");
  for (const bad of ["file:///sample", "javascript:void(0)", "http://api.openalex.org", "https://a:b@api.openalex.org/", "https://api.openalex.org:8888/"]) {
    assert.throws(() => tools.open(bad));
    await assert.rejects(tools.request(bad));
  }
  await assert.rejects(tools.request("https://api.openalex.org.example.org/"));
  assert.equal(sent.length, 1);
  tools.open(tools.scholar("A & B?"));
  assert.deepEqual(opened, ["https://scholar.google.com/scholar?q=A%20%26%20B%3F"]);
});

test("disabling the plugin cancels unfinished requests and prevents new requests", async () => {
  const { tools } = load({ HTTP: {
    request(method, url, options) {
      return new Promise((_, reject) => options.cancellerReceiver(() => reject(Error("Cancelled"))));
    }
  } });
  const request = () => tools.request("https://api.crossref.org/works");
  const pending = request();
  tools.stop();
  await assert.rejects(pending, /Cancelled/);
  await assert.rejects(request(), /unavailable/);
});

test("BibTeX for an unsaved preprint includes the eprint and escapes TeX characters", async () => {
  const citation = await load().tools.cite({ title: "A & B", year: "2024", itemType: "preprint",
    creators: [{ firstName: "J", lastName: "Lee" }], arxivId: "2401.01234" }, "bibtex");
  assert.match(citation, /^@misc\{Lee2024A/);
  assert.ok(citation.includes("A \\& B"));
  assert.ok(citation.includes("eprint = {2401.01234}"));
});

test("CSL bibliographies use a temporary record and release the engine on failure", async () => {
  let freed = false;
  const engine = {
    sys: {}, updateItems() {}, free() { freed = true; },
    makeBibliography() {
      assert.equal(this.sys.retrieveItem().title, "Sample");
      throw Error("Style failed");
    }
  };
  const { tools } = load({ Styles: { init() {}, get: () => ({ getCiteProc: () => engine }) } });
  await assert.rejects(tools.cite({ title: "Sample", authors: [] }, "apa"), /Style failed/);
  assert.ok(freed);
});

test("the Zotero 11 citation engine works without a free method", async () => {
  const engine = { sys: {}, updateItems() {}, makeBibliography() { return [{}, ["Sample (2025)."]]; } };
  const { tools } = load({ Styles: { init() {}, get: () => ({ getCiteProc: () => engine }) } });
  assert.equal(await tools.cite({ title: "Sample", authors: [] }, "apa"), "Sample (2025).");
});
