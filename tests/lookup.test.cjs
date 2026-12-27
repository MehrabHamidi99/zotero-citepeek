const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const context = { CitePeek: {} };
vm.runInNewContext(readFileSync(join(__dirname, "../plugin/lookup.js"), "utf8"), context);
const { resolve, parse, enrich, discover } = context.CitePeek.lookup;

const doi = "10.1016/j.jpsychires.2021.05.011";
const title = "Advances in repetitive transcranial magnetic stimulation for posttraumatic stress disorder: A systematic review";
const article = {
  id: "https://openalex.org/W3162698527", doi: "https://doi.org/" + doi, title,
  type: "review", publication_year: 2021, ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/33992983" },
  authorships: [{ author: { display_name: "Bradley E. Belsher" } }],
  primary_location: { source: { display_name: "Journal of Psychiatric Research" } },
  biblio: { volume: "138", issue: null, first_page: "598", last_page: "606" },
  cited_by_count: 45,
};
const reference = "[12] Belsher, B. E., Beech, E. H., Reddy, M. K., Smolenski, D. J., et al. (2021). " +
  title + ". Journal of Psychiatric Research, 138, 598–606.";
const preprint = {
  id: "https://openalex.org/W2626778328", doi: "https://doi.org/10.48550/arxiv.1706.03762",
  title: "Attention Is All You Need", publication_year: 2017, type: "preprint", cited_by_count: 0,
  authorships: [{ author: { display_name: "Ashish Vaswani" } }],
  abstract_inverted_index: { model: [1], A: [0], "attention.": [3], with: [2] },
};
const published = {
  ...preprint, doi: "https://doi.org/10.1234/article", publication_year: 2018,
  type: "conference-paper", id: "https://openalex.org/W1", cited_by_count: 123,
};
const crossref = {
  DOI: doi, title: [title], type: "journal-article", author: [{ given: "Bradley E.", family: "Belsher" }],
  published: { "date-parts": [[2021]] }, "container-title": ["Journal of Psychiatric Research"],
};
function mock(handler) {
  const calls = [];
  const request = async url => {
    calls.push(url);
    return JSON.stringify(await handler(new URL(url)));
  };
  return { calls, request };
}

test("parses old, versioned and DOI forms of arXiv references, ignoring trailing punctuation", () => {
  for (const input of ["1706.03762v2", "arXiv: 1706.03762v2.", "https://arxiv.org/pdf/1706.03762v2.pdf",
    "https://arxiv.org/abs/1706.03762v2#page=2", "arXiv preprint arXiv:1706.03762v2"]) {
    assert.equal(parse(input).arxivId, "1706.03762v2", input);
  }
  assert.equal(parse("https://doi.org/10.48550/arXiv.1706.03762").arxivId, "1706.03762");
  assert.equal(parse("arXiv:hep-th/9711200v3").arxivId, "hep-th/9711200v3");
  assert.equal(parse("arXiv:math.GT/0309136").arxivId, "math/0309136");
  assert.equal(parse("arXiv:1213.0001").arxivId, "");
  assert.equal(parse("arXiv:1706.03762/../../foo").arxivId, "");
  assert.equal(parse("Journal, vol. 2010.1234").arxivId, "");
});

test("parses DOI links, repairing labelled prefixes and preserving balanced parentheses", () => {
  for (const input of ["https://doi.org/1016/j.jpsychires.2021.05.011", "DOI: .1016/j.jpsychires.2021.05.011",
    "(doi: " + doi + ").", "https://dx.doi.org/" + doi.replace("/", "%2F") + "].",
    "https://doi.org/" + doi + "?token=private", "10. 1016/ j.jpsychires.2021.05.011"]) {
    assert.equal(parse(input).doi, doi, input);
  }
  assert.equal(parse("(doi:10.1016/S0012-1234(99)5).").doi, "10.1016/S0012-1234(99)5");
  assert.equal(parse("10.1234/chapter(1))").doi, "10.1234/chapter(1)");
  assert.equal(parse("10.1234/../../path").doi, "");
  assert.equal(parse("Journal 1016/123456").doi, "");
});

test("extracts APA, quoted and proceedings titles without conflating them with author/year labels", () => {
  assert.equal(parse(reference).title, title);
  assert.equal(parse("B. Belsher et al., “" + title + "” JPR 2021.").title, title);
  const text = "[7] He, K., Zhang, X., Ren, S., Sun, J. Deep Residual Learning for Image Recognition. In CVPR, 2016.";
  assert.equal(parse(text).title, "Deep Residual Learning for Image Recognition");
  assert.equal(parse(text).surname, "");
  assert.equal(parse("(Belsher et al., 2021)").surname, "Belsher");
  assert.equal(parse("Díaz & Wong, 2023a").surname, "Díaz");
});

test("numeric markers and unsupported URLs make no network requests", async () => {
  const { request, calls } = mock(() => ({}));
  for (const input of ["[7]", "[18, 20]", "12", "", "https://unknown.example/a?private"]) {
    assert.equal((await resolve(input, request)).length, 0, input);
  }
  assert.equal(calls.length, 0);
});

test("the screenshot's full reference resolves to a PubMed abstract and OpenAlex counts", async () => {
  const { calls, request } = mock(url => {
    if (url.hostname === "api.openalex.org") return { results: [preprint, article] };
    return { resultList: { result: [{ doi, abstractText: "<p>First &amp; last.</p>" }] } };
  });
  const results = await resolve(reference, request);
  assert.equal(results.length, 1);
  const p = results[0];
  assert.equal(p.title, title);
  assert.equal(p.doi, doi);
  assert.equal(p.url, "https://doi.org/" + doi);
  assert.equal(p.venue, "Journal of Psychiatric Research");
  assert.equal(p.authors[0], "Bradley E. Belsher");
  assert.equal(p.year, "2021");
  assert.equal(p.pages, "598-606");
  assert.equal(p.itemType, "journalArticle");
  assert.equal(p.abstract, "First & last.");
  assert.equal(p.arxivId, "");
  assert.equal(p.openAlexId, "W3162698527");
  assert.equal(p.citedByCount, 45);
  assert.match(p.source, /Europe PMC/);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /filter=title.search:advances%20in/);
  assert.equal(new URL(calls[1]).hostname, "www.ebi.ac.uk");
  assert.equal(new URL(calls[1]).searchParams.get("query"), 'DOI:"' + doi + '"');
});

test("direct DOI avoids disclosing surrounding text and never borrows an unrelated abstract", async () => {
  const { calls, request } = mock(url => {
    if (url.hostname === "www.ebi.ac.uk") return { resultList: { result: [{ doi: "10.5555/wrong", abstractText: "Wrong." }] } };
    if (url.hostname === "api.crossref.org") return { message: { ...crossref, abstract: "<jats:p>Correct &#945;.</jats:p>" } };
    if (url.search) return { results: [] };
    return article;
  });
  const [p] = await resolve("private note (" + doi + ").", request);
  assert.equal(p.abstract, "Correct α.");
  assert.equal(calls.some(url => url.includes("private")), false);
  assert.ok(calls.every(url => new URL(url).protocol === "https:"));
});

test("arXiv keeps version-specific URL, reconstructs abstract and reuses lookups", async () => {
  const { calls, request } = mock(() => preprint);
  const [first, second] = await Promise.all([resolve("arXiv:1706.03762v3", request),
    resolve("https://arxiv.org/pdf/1706.03762v3.pdf", request)]);
  assert.equal(first[0].arxivId, "1706.03762v3");
  assert.equal(first[0].url, "https://arxiv.org/abs/1706.03762v3");
  assert.equal(first[0].doi, "10.48550/arXiv.1706.03762");
  assert.equal(first[0].abstract, "A model with attention.");
  assert.equal(first[0].openAlexId, "W2626778328");
  assert.equal(first[0].citedByCount, 0);
  assert.equal(first[0].itemType, "preprint");
  assert.equal(first, second);
  assert.equal(calls.length, 1);
});

test("arXiv uses DataCite for the original record when OpenAlex canonicalizes to a published DOI", async () => {
  const { request } = mock(url => {
    if (url.hostname === "api.openalex.org") return { ...published, ids: { arxiv: "https://arxiv.org/abs/1706.03762" } };
    return { data: { attributes: {
      doi: "10.48550/arxiv.1706.03762", titles: [{ title: preprint.title }], publicationYear: 2017,
      creators: [{ givenName: "Ashish", familyName: "Vaswani" }, { name: "Research Team" }],
      descriptions: [{ descriptionType: "Abstract", description: "Preprint abstract." }],
    } } };
  });
  const [p] = await resolve("1706.03762", request);
  assert.equal(p.abstract, "Preprint abstract.");
  assert.equal(p.creators[0].lastName, "Vaswani");
  assert.equal(p.authors[1], "Research Team");
  assert.equal(p.year, "2017");
  assert.equal(p.citedByCount, 123);
  assert.equal(p.openAlexId, "W1");
});

test("a publication can link an exact preprint, but different authors or conflicting IDs are excluded", async () => {
  for (const [results, expected] of [
    [[preprint], "1706.03762"],
    [[{ ...preprint, authorships: [{ author: { display_name: "Carol Vaswani" } }] }], ""],
    [[{ ...preprint, title: "Attention Is All You Need Today" }], ""],
    [[{ ...preprint, publication_year: 2011 }], ""],
    [[preprint, { ...preprint, doi: "10.48550/arXiv.1706.12345" }], ""],
  ]) {
    const { request } = mock(url => url.search ? { results } : published);
    const [p] = await resolve("10.1234/article", request);
    assert.equal(p.arxivId, expected);
    assert.equal(p.doi, "10.1234/article");
    assert.equal(p.citedByCount, 123);
  }
});

test("grouped matches rank the cited year first and keep different works separate", async () => {
  const survey = { ...article, publication_year: 2018, title: "Attention Is All You Need: A Survey" };
  const { request } = mock(() => ({ results: [article, survey, preprint, published] }));
  const results = await resolve("Vaswani, A. (2018). Attention Is All You Need. Proceedings.", request);
  assert.equal(results.length, 1);
  assert.equal(results[0].arxivId, "1706.03762");
  assert.equal(results[0].doi, "10.1234/article");
  const more = mock(() => ({ results: [published, preprint, { ...preprint, doi: "10.48550/arXiv.1706.12345" }] }));
  const choices = await resolve("Vaswani, A. (2018). Attention Is All You Need. Proceedings.", more.request);
  assert.equal(choices.length, 3);
  assert.equal(choices[0].arxivId, "");
});

test("short author/year links are filtered by first author and expose alternate choices for lazy enrichment", async () => {
  const { request, calls } = mock(url => {
    if (url.hostname === "api.crossref.org") return { message: { items: [
      { ...crossref, author: [{ family: "Smith" }] }, crossref,
      { ...crossref, DOI: "10.1234/other", title: ["A different article"] },
      { ...crossref, published: { "date-parts": [[2019]] } },
    ] } };
    if (url.hostname === "www.ebi.ac.uk") return { resultList: { result: [{ doi, abstractText: "An abstract." }] } };
    if (url.search) return { results: [] };
    return url.pathname.endsWith("/other") ? { ...published, doi: "10.1234/other" } : article;
  });
  const choices = await resolve("(Belsher et al., 2021)", request);
  assert.equal(choices.length, 2);
  assert.equal(choices[0].abstract, "An abstract.");
  assert.equal(choices[0].openAlexId, "W3162698527");
  assert.equal(choices[1].abstract, "");
  assert.equal(calls.some(url => url.includes("other")), false);
  assert.equal((await enrich(choices[1], request)).abstract, "A model with attention.");
  assert.equal(new URL(calls[0]).searchParams.get("query.author"), "Belsher");
});

test("only verified metadata is accepted when APIs disagree with the requested identifier", async () => {
  const { request } = mock(url => {
    if (url.hostname === "api.datacite.org") return { data: { attributes: { doi: "10.48550/arxiv.1706.11111" } } };
    if (url.hostname === "api.crossref.org") return { message: crossref };
    return article;
  });
  assert.equal((await resolve("10.9999/missing", request)).length, 0);
  assert.equal((await resolve("arXiv:1706.03762", request)).length, 0);
});

test("transient failures are retryable and unavailable optional services preserve a usable card", async () => {
  let offline = true;
  const { request } = mock(url => {
    if (offline || url.search || url.hostname !== "api.openalex.org") throw new Error("network");
    return article;
  });
  await assert.rejects(resolve(doi, request), /network/);
  offline = false;
  const [p] = await resolve(doi, request);
  assert.equal(p.title, title);
  assert.equal(p.abstract, "");
});

test("versions are deduplicated safe HTTPS links, excluding the current article and private endpoints", async () => {
  const { request, calls } = mock(() => ({ ...preprint, locations: [
    { landing_page_url: "https://arxiv.org/abs/1706.03762", pdf_url: "https://arxiv.org/pdf/1706.03762" },
    { landing_page_url: "https://repository.example.edu/work", version: "acceptedVersion" },
    { landing_page_url: "https://repository.example.edu/work" },
    ...["javascript:alert(1)", "file:///tmp/z", "http://insecure.example/work", "https://localhost/",
      "https://example.org@evil.example/", "https://127.0.0.1/", "https://example.org:8123/"].map(landing_page_url => ({ landing_page_url })),
  ] }));
  const [p] = await resolve("1706.03762", request);
  const links = await discover(p, "versions", request);
  assert.equal(links.length, 2);
  assert.equal(links[0].url, "https://arxiv.org/pdf/1706.03762");
  assert.match(links[0].versionLabel, /PDF/);
  assert.match(links[1].versionLabel, /Accepted manuscript/);
  assert.equal(calls.length, 1);
});

test("related and citing filters use validated IDs, exclude the source and cache each list separately", async () => {
  const { request, calls } = mock(() => ({ results: [article, preprint] }));
  const p = { openAlexId: "W3162698527" };
  const citing = await discover(p, "citing", request);
  assert.equal(citing.length, 1);
  assert.equal(citing[0].arxivId, "1706.03762");
  assert.equal(await discover(p, "citing", request), citing);
  assert.equal((await discover(p, "related", request)).length, 1);
  assert.equal((await discover({ openAlexId: "W123&filter=bad" }, "citing", request)).length, 0);
  assert.equal((await discover({}, "related", request)).length, 0);
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0]).searchParams.get("filter"), "cites:W3162698527");
  assert.equal(new URL(calls[1]).searchParams.get("filter"), "related_to:W3162698527");
});

test("CoRR bibliography entries identify arXiv copies without matching arbitrary abs paths", () => {
  assert.equal(parse("A. Author. A title. CoRR, abs/1412.3555, 2014.").arxivId, "1412.3555");
  assert.equal(parse("Other index. https://example.org/abs/1412.3555").arxivId, "");
});
