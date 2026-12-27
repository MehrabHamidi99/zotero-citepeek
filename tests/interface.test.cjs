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
