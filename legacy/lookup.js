// Gecko 60 lacks optional chaining and Unicode property escapes.
(function (CP) {
  "use strict";

  function clean(value) {
    return String(value || "").slice(0, 32000).replace(/<[^>]*>/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/\s+/g, " ").trim();
  }

  function identifiers(text) {
    const raw = text.replace(/%2f/ig, "/").replace(/doi\.org\/(?=\d{4,9}\/)/i, "doi.org/10.");
    const doi = (raw.match(/\b10\.\d{4,9}\/[-._;():/+a-z\d]+/i) || [""])[0].replace(/[.,;:)]+$/, "");
    const id = raw.match(/(?:\barxiv(?:\s*[:.]\s*|\.org\/(?:abs|pdf|html)\/)|\bcorr[,\s]+abs\/|^)(\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?\b/i);
    return { doi, arxivId: id ? id[1] : "" };
  }

  function fromDataCite(data) {
    const r = data.attributes;
    const id = identifiers(r.doi).arxivId;
    if (!id || !r.titles || !r.titles.length) return null;
    const abstract = (r.descriptions || []).find(d => d.descriptionType === "Abstract");
    return {
      title: clean(r.titles[0].title), abstract: clean(abstract && abstract.description),
      year: clean(r.publicationYear), doi: r.doi, arxivId: id,
      authors: (r.creators || []).map(a => a.name), source: "DataCite",
      url: "https://arxiv.org/abs/" + id, itemType: "preprint", venue: "arXiv"
    };
  }

  function fromCrossref(r) {
    const doi = identifiers(r.DOI || "").doi;
    if (!doi || !r.title || !r.title[0]) return null;
    return {
      title: clean(r.title[0]), abstract: clean(r.abstract), doi,
      year: clean(r.published && r.published["date-parts"][0][0]),
      authors: (r.author || []).map(a => a.name || clean([a.given, a.family].join(" "))),
      source: "Crossref", itemType: "journalArticle", venue: clean((r["container-title"] || [])[0]),
      url: "https://doi.org/" + doi
    };
  }

  function titleKey(s) {
    return clean(s).toLowerCase().replace(/[\s\W_]+/g, "");
  }

  async function lookup(text, request) {
    const get = async url => JSON.parse((await request(url)).responseText);
    const crossref = "https://api.crossref.org/works";
    const datacite = "https://api.datacite.org/dois";
    const { doi, arxivId } = identifiers(text);
    if (arxivId) {
      const response = await get(datacite + "/10.48550/arXiv." + arxivId);
      const paper = fromDataCite(response.data);
      return paper && paper.arxivId.toLowerCase() === arxivId.toLowerCase() ? [paper] : [];
    }
    if (!doi && !/[a-zÀ-ž]{2}/i.test(text)) return [];
    const response = await get(crossref + (doi ? "/" + encodeURIComponent(doi) :
      "?rows=3&query.bibliographic=" + encodeURIComponent(text.slice(0, 900))));
    const results = (doi ? [response.message] : response.message.items).map(fromCrossref).filter(Boolean);
    const first = results[0];
    if (!first || (doi && first.doi.toLowerCase() !== doi.toLowerCase())) return [];
    if (!first.abstract) {
      try {
        const data = await get("https://api.openalex.org/works/https://doi.org/" +
          first.doi.split("/").map(encodeURIComponent).join("/"));
        const words = [];
        for (const [word, positions] of Object.entries(data.abstract_inverted_index || {})) {
          for (const i of positions) if (Number.isInteger(i) && i >= 0 && i < 5000) words[i] = word;
        }
        first.abstract = clean(words.join(" "));
        for (const location of data.locations || []) {
          const id = identifiers([location.landing_page_url, location.pdf_url].join(" ")).arxivId;
          if (id) first.arxivId = id;
        }
      } catch (_) { /* Crossref metadata is still useful. */ }
    }
    if (!first.abstract && !first.arxivId) {
      try {
        const data = await get("https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=" +
          encodeURIComponent('DOI:"' + first.doi + '"') + "&format=json&resultType=core&pageSize=1");
        const record = data.resultList.result[0];
        if (record && record.doi && record.doi.toLowerCase() === first.doi.toLowerCase()) {
          first.abstract = clean(record.abstractText);
        }
      } catch (_) { /* Keep the record when no abstract is available. */ }
    }
    // A title hit can suggest a separate preprint. Require an exact title
    // and a matching first author before offering that PDF on the record.
    if (!first.arxivId && first.authors.length && titleKey(first.title).length >= 14) {
      try {
        const hits = await get(datacite + "?query=" + encodeURIComponent('prefix:10.48550 AND titles.title:"' +
          first.title.replace(/["\\]/g, " ").slice(0, 240) + '"') + "&page%5Bsize%5D=3");
        const surname = first.authors[0].split(" ").pop().toLowerCase();
        const preprint = hits.data.map(fromDataCite).find(p => p && titleKey(p.title) === titleKey(first.title) &&
          p.authors.length && p.authors[0].toLowerCase().split(/[, ]+/).includes(surname));
        if (preprint) first.arxivId = preprint.arxivId;
      } catch (_) { /* Keep the published record. */ }
    }
    return results;
  }

  CP.lookup = { identifiers, lookup };
})(CitePeek);
