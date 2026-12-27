const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CitePeek = {};
const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
for (const file of ["legacy/reader.js", "legacy/lookup.js"]) vm.runInNewContext(read(file), { CitePeek });

function glyphs(text) {
  const chars = [];
  let x = 0, y = 200;
  for (const c of text) {
    if (c === "\n") { y -= 14; x = 0; continue; }
    if (c !== " ") chars.push({ c, rect: [x, y, x + 5, y + 10], fontSize: 10 });
    x += 5;
  }
  return chars;
}

test("Zotero 6 manifest uses the matching release version, plugin ID and update URL", () => {
  const app = JSON.parse(read("plugin/manifest.json"));
  const legacy = read("legacy/install.rdf");
  assert.ok(legacy.includes("<em:version>" + app.version + "</em:version>"));
  assert.ok(legacy.includes("<em:id>" + app.applications.zotero.id + "</em:id>"));
  assert.ok(legacy.includes("<em:updateURL>" + app.applications.zotero.update_url + "</em:updateURL>"));
  assert.ok(legacy.includes("<em:id>zotero@chnm.gmu.edu</em:id>"));
});

test("legacy reader, bootstrap and library avoid unsupported Gecko 60 operators", () => {
  for (const name of ["plugin/bootstrap.js", "legacy/bootstrap.js", "legacy/reader.js", "legacy/lookup.js", "plugin/library.js"]) {
    const source = read(name);
    assert.doesNotMatch(source, /\?\.|\?\?|\|\|=|&&=|\.at\(|\.matchAll\(|\.flatMap\(|\\p\{/);
  }
});

test("Zotero 6 glyph coordinates reconstruct labels and lines without PDF.js text spans", () => {
  const lines = CitePeek.reader.lines(glyphs("See [1] here.\n(Belsher et al., 2021)"));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, "See [1] here.");
  assert.equal(CitePeek.reader.marker(lines[0].text, 5), "[1]");
  assert.equal(CitePeek.reader.marker(lines[1].text, 10), "(Belsher et al., 2021)");
  assert.equal(CitePeek.reader.marker("See Table 1.", 4), undefined);
});

test("numbered and author-year markers find the local bibliography with a jump position", async () => {
  const pages = [
    "Text [1] and (Lee, 2019)",
    "References\n[1] Smith, A.\nA paper. arXiv:2401.01234.\n[2] Another reference.",
    "Lee, A. (2019). Article. DOI:10.1234/ab\nSim, J. (2019). Another article."
  ];
  const raw = {
    PDFViewerApplication: { pdfDocument: { numPages: pages.length } },
    extractor: { async getPageChars(i) { return glyphs(pages[i]); } }
  };
  const first = await CitePeek.reader.reference(raw, "[1]");
  assert.equal(first.text, "[1] Smith, A. A paper. arXiv:2401.01234.");
  assert.equal(first.position.pageIndex, 1);
  const second = await CitePeek.reader.reference(raw, "(Lee, 2019)");
  assert.equal(second.position.pageIndex, 2);
  assert.equal(second.text, "Lee, A. (2019). Article. DOI:10.1234/ab");
});

test("arXiv metadata provides the paper target, abstract and validated identifier", async () => {
  const request = async url => {
    assert.equal(url, "https://api.datacite.org/dois/10.48550/arXiv.1706.03762");
    return { responseText: JSON.stringify({ data: { attributes: {
      doi: "10.48550/arXiv.1706.03762", titles: [{ title: "Attention Is All You Need" }],
      descriptions: [{ descriptionType: "Abstract", description: "<p>Research summary.</p>" }],
      creators: [{ name: "Author, A." }], publicationYear: 2017
    } } }) };
  };
  const [paper] = await CitePeek.lookup.lookup("A reference. arXiv:1706.03762v2.", request);
  assert.equal(paper.url, "https://arxiv.org/abs/1706.03762");
  assert.equal(paper.abstract, "Research summary.");
  assert.equal(paper.year, "2017");
  assert.equal(paper.arxivId, "1706.03762");
});

test("a DOI resolves through Crossref and reconstructs a missing abstract from OpenAlex", async () => {
  const [paper] = await CitePeek.lookup.lookup("doi.org/1234/abc", async url => {
    if (url.startsWith("https://api.crossref.org/works/10.1234%2Fabc")) {
      return { responseText: JSON.stringify({ message: { DOI: "10.1234/abc", title: ["Title"] } }) };
    }
    assert.equal(url, "https://api.openalex.org/works/https://doi.org/10.1234/abc");
    return { responseText: JSON.stringify({ abstract_inverted_index: { summary: [1], Trial: [0] } }) };
  });
  assert.equal(paper.abstract, "Trial summary");
  assert.equal(paper.url, "https://doi.org/10.1234/abc");
});

test("Zotero 6 handles a second line of authors before the year in a hanging indent", async () => {
  const page = glyphs("References\nRivera, A., Long, B.,\n    Gray, L. (2023). Data processing.\n    doi:10.1234/test\nZhu, E. (2024). Next article.");
  const raw = { PDFViewerApplication: { pdfDocument: { numPages: 1 } }, extractor: { getPageChars: () => page } };
  const result = await CitePeek.reader.reference(raw, "(Rivera et al., 2023)");
  assert.ok(result.text.endsWith("doi:10.1234/test"));
  assert.equal((await CitePeek.reader.reference(raw, "(West, 2020)")).unmatched, true);
  assert.equal((await CitePeek.lookup.lookup("[25]", () => assert.fail("No bare number searches"))).length, 0);
});

test("Zotero 6 checks alternate abstracts against the requested DOI", async () => {
  const request = async url => {
    let data = {};
    if (url.includes("crossref")) data = { message: { DOI: "10.1212/doc", title: ["Sample"] } };
    if (url.includes("europepmc")) data = { resultList: { result: [{ doi: "10.1212/doc", abstractText: "Original abstract." }] } };
    return { responseText: JSON.stringify(data) };
  };
  assert.equal((await CitePeek.lookup.lookup("10.1212/doc", request))[0].abstract, "Original abstract.");
  assert.equal((await CitePeek.lookup.lookup("10.1212/other", request)).length, 0);
});
