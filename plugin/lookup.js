// Network access is injected by bootstrap. No PDF, file path, library ID, or cookie is needed.
(function (CP) {
  "use strict";

  const alex = "https://api.openalex.org/works";
  const crossref = "https://api.crossref.org/works";
  const datacite = "https://api.datacite.org/dois/";
  const pmc = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
  const arxivPattern = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z-]{1,20}(?:\.[a-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/i;
  const caches = new WeakMap();

  function clean(text) {
    // These are display strings. They must still be rendered with textContent.
    const entities = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—" };
    return String(text ?? "").slice(0, 32000)
      .replace(/<\/?[a-z][^<>]{0,500}>/gi, " ")
      .replace(/&(#x[\da-f]+|#\d+|\w{2,8});/gi, (whole, key) => {
        if (!key.startsWith("#")) return Object.hasOwn(entities, key) ? entities[key] : whole;
        const cp = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/\s+/g, " ").trim();
  }

  function words(text) {
    return String(text || "").normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]+/gu) || [];
  }

  function doiOf(text) {
    const value = String(text ?? "").replace(/%2f/gi, "/")
      .replace(/\b(?:doi\s*:\s*|doi\.org\/\s*)\.?(?=\d{4,9}\/)/gi, " 10.")
      .replace(/\b10\.\s*(\d{4,9})\s*\/\s*/gi, "10.$1/");
    let doi = value.match(/\b10\.\d{4,9}\/[-._;()/:+a-z\d]+/i)?.[0].replace(/[.,:;]+$/, "") || "";
    while (doi.endsWith(")") && doi.split(")").length > doi.split("(").length) {
      doi = doi.slice(0, -1).replace(/[.,:;]+$/, "");
    }
    return doi && !/\/\.{1,2}(?:\/|$)/.test(doi) ? doi : "";
  }

  function arxivOf(text) {
    const input = String(text || "").trim();
    const labels = /\b(?:arxiv(?:\.org\/(?:abs|pdf|html)\/|\s*[:.]\s*|\s+)|corr[,\s]+abs\/)([a-z\d./-]+)/gi;
    const ids = [input, ...Array.from(input.matchAll(labels), m => m[1])];
    for (const id of ids) {
      const normalized = id.replace(/[./]+$/, "").replace(/\.pdf$/i, "").toLowerCase();
      if (arxivPattern.test(normalized)) return normalized.replace(/\.[a-z]{2}\//, "/");
    }
    return "";
  }

  function arxivDOI(id) {
    return "10.48550/arXiv." + id.replace(/v\d+$/, "");
  }

  function parse(raw) {
    const reference = String(raw ?? "").slice(0, 1600).normalize("NFKC")
      .replace(/\u00ad/g, "").replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1")
      .replace(/\s+/g, " ").replace(/^\s*(?!10\.\s*\d{4,9}\/)(?:\[\d+\]|\d+[.)])\s+/, "").trim();
    const doi = doiOf(reference);
    const arxivId = arxivOf(reference) || arxivOf(doi);
    const text = reference.replace(/https?:\/\/\S+/gi, "").trim();
    const year = text.match(/\b(?:18|19|20)\d{2}[a-z]?\b/i)?.[0].slice(0, 4) || "";
    const short = year && words(text).length <= 9 && !/\p{L}{3}\./u.test(text) &&
      /^[\p{L}\p{M}'’ .,&()\-]+(?:18|19|20)\d{2}[a-z]?[\s.)\]]*$/iu.test(text) &&
      (words(text).length <= 4 || /\bet al\.|\band\b|[&,]/i.test(text));
    const surname = short ? text.match(/[\p{L}\p{M}'’\-]+/u)?.[0] : "";

    // Prefer a quoted title (IEEE), then an author/date boundary (APA), then
    // a substantial sentence. Crossref can also search the complete citation.
    const quote = text.match(/["“]([^"”]{6,})["”]/)?.[1];
    const afterDate = text.match(/\b(?:18|19|20)\d{2}[a-z]?\)?[.,:]?\s+(.{8,})/i)?.[1];
    const segments = (afterDate || text).split(/[.?!]\s+/).filter(s => words(s).length > 1);
    const weight = s => s.length - 8 * (s.match(/,/g)?.length || 0);
    const title = quote || (afterDate && segments[0]) ||
      segments.sort((a, b) => weight(b) - weight(a))[0] || text;
    return { reference: text, doi, arxivId, year, surname, title };
  }

  function creators(authors) {
    return (authors || []).map(a => {
      const lastName = clean(a.family || a.familyName);
      return lastName ? { firstName: clean(a.given || a.givenName), lastName } : { name: clean(a.name) };
    }).filter(a => a.name || a.lastName);
  }

  function paper(data) {
    const { doi, arxivId = "" } = data;
    const url = arxivId && (!doi || /^10\.48550\//i.test(doi))
      ? "https://arxiv.org/abs/" + arxivId
      : doi ? "https://doi.org/" + doi : data.url;
    const authors = data.authors || data.creators.map(a => a.name || (a.firstName + " " + a.lastName).trim());
    return { ...data, url, authors, doi, arxivId, year: clean(data.year),
      title: clean(data.title), abstract: clean(data.abstract), venue: clean(data.venue) };
  }

  function fromDataCite(record, id) {
    if (!record || record.doi?.toLowerCase() !== arxivDOI(id).toLowerCase()) return null;
    return paper({
      source: "DataCite", arxivId: id, doi: arxivDOI(id), title: record.titles?.[0]?.title,
      creators: creators(record.creators), year: record.publicationYear, itemType: "preprint",
      abstract: record.descriptions?.find(d => d.descriptionType === "Abstract")?.description, venue: "arXiv",
    });
  }

  function fromCrossref(record) {
    const doi = doiOf(record.DOI);
    const type = { "proceedings-article": "conferencePaper", "journal-article": "journalArticle",
      "book-chapter": "bookSection", book: "book", "posted-content": "preprint" };
    return paper({
      source: "Crossref", doi, arxivId: arxivOf(doi), title: record.title?.[0],
      creators: creators(record.author), year: record.published?.["date-parts"]?.[0]?.[0],
      abstract: record.abstract, venue: record["container-title"]?.[0], itemType: type[record.type],
      volume: clean(record.volume), issue: clean(record.issue), pages: clean(record.page),
    });
  }

  // A location link opens only after the user clicks it. Never request an
  // arbitrary URL from the privileged metadata client.
  function versions(locations, primary) {
    const labels = { publishedVersion: "Published", acceptedVersion: "Accepted manuscript",
      submittedVersion: "Submitted manuscript" };
    const seen = new Set([primary?.toLowerCase()]);
    const result = [];
    for (const location of locations || []) {
      for (const url of [location.landing_page_url, location.pdf_url]) {
        if (typeof url !== "string" || url.length > 2048 || /[\s\\\x00-\x1f]/.test(url)) continue;
        const host = url.match(/^https:\/\/((?:[a-z\d-]+\.)+[a-z]{2,63})(?:\/|$)/i)?.[1];
        if (!host || /\.(?:local|internal|localhost|lan)$/i.test(host) || seen.has(url.toLowerCase())) continue;
        seen.add(url.toLowerCase());
        const kind = url === location.pdf_url ? "PDF" : labels[location.version] || "Record";
        const display = host === "doi.org" ? host + "/" + doiOf(url) : host;
        result.push({ url, versionLabel: kind + " · " + display });
      }
    }
    return result;
  }

  function fromOpenAlex(record) {
    const tokens = [];
    for (const [word, positions] of Object.entries(record.abstract_inverted_index || {})) {
      for (const i of positions) {
        if (Number.isInteger(i) && i >= 0 && i < 10000) tokens[i] = word;
      }
    }
    const doi = doiOf(record.doi);
    const links = (record.locations || []).flatMap(l => [l.landing_page_url, l.pdf_url]);
    const arxivId = arxivOf(doi) || arxivOf(record.ids?.arxiv)
      || arxivOf(links.find(url => /^https?:\/\/(?:www\.)?arxiv\.org\/(abs|pdf)\//i.test(url)));
    const type = { "conference-paper": "conferencePaper", article: "journalArticle", review: "journalArticle",
      "book-chapter": "bookSection", book: "book", preprint: "preprint" };
    const { volume, issue, first_page, last_page } = record.biblio || {};
    const result = paper({
      source: "OpenAlex", doi, arxivId, title: record.title, year: record.publication_year,
      authors: (record.authorships || []).map(a => clean(a.author?.display_name)).filter(Boolean),
      abstract: tokens.join(" "), venue: record.primary_location?.source?.display_name,
      url: /^https:\/\/openalex\.org\/W\d+$/.test(record.id) ? record.id : "",
      itemType: /^10\.48550\//i.test(doi) ? "preprint" : type[record.type],
      volume: clean(volume), issue: clean(issue), pages: [...new Set([first_page, last_page].filter(Boolean))].join("-"),
      hasPubMed: !!record.ids?.pmid,
      openAlexId: record.id?.match(/^https:\/\/openalex\.org\/(W\d+)$/)?.[1],
      citedByCount: Number.isSafeInteger(record.cited_by_count) ? record.cited_by_count : undefined,
    });
    result.versions = versions(record.locations, result.url);
    return result;
  }

  // Require matching authors as well as the full title before linking a
  // separately indexed preprint. A similar title alone isn't an identifier.
  function sameWork(a, b) {
    if (a.arxivId && b.arxivId && a.arxivId !== b.arxivId) return false;
    if (a.doi && a.doi.toLowerCase() === b.doi.toLowerCase()) return true;
    if (a.year && b.year && Math.abs(a.year - b.year) > 3) return false;
    if (words(a.title).join(" ") !== words(b.title).join(" ")) return false;
    const names = p => p.authors.slice(0, 3).map(name => {
      const parts = words(name);
      return parts.length ? parts[0][0] + " " + parts.at(-1) : "";
    });
    const first = names(a);
    const second = names(b);
    return first.length > 0 && first.length === second.length && first.every((s, i) => s && s === second[i]);
  }

  function matchScore(ref, p) {
    if (!p.title || !p.url) return 0;
    const first = words(p.authors[0]).at(-1);
    if (ref.surname) {
      return p.year === ref.year && first === words(ref.surname).at(-1) ? 1 : 0;
    }
    const all = new Set(words(ref.reference));
    const title = new Set(words(p.title));
    const overlap = [...title].filter(x => all.has(x)).length;
    if (!overlap || overlap < title.size * 0.7) return 0;
    const exact = words(ref.title).join(" ") === words(p.title).join(" ");
    const author = first && all.has(first);
    if (!exact && overlap < 3 && !author) return 0;
    const date = p.year && ref.year ? Math.abs(p.year - ref.year) : null;
    if (!author && date > 3) return 0;
    if (!exact && !author && (overlap < title.size * 0.9 || overlap < words(ref.title).length * 0.7)) return 0;
    return overlap / title.size + (exact ? 1 : 0) + (author ? 0.6 : 0)
      + (date === 0 ? 0.3 : 0) + (p.abstract ? 0.05 : 0);
  }

  function merge(a, b) {
    const arxivId = a.arxivId || b.arxivId || "";
    const abstract = a.abstract || b.abstract;
    const extra = (!a.abstract && abstract) || (!a.arxivId && arxivId);
    const source = extra ? [...new Set([...a.source.split(" · "), b.source])].join(" · ") : a.source;
    return { ...a, arxivId, abstract, source, versions: a.versions?.length ? a.versions : b.versions || [],
      openAlexId: a.openAlexId || b.openAlexId,
      citedByCount: a.citedByCount ?? b.citedByCount };
  }

  function rank(ref, papers) {
    const scored = papers.map(p => ({ p, score: matchScore(ref, p) }))
      .filter(hit => hit.score).sort((a, b) => b.score - a.score);
    const matches = scored.filter(hit => hit.score >= scored[0].score - 0.7);
    const results = [];
    // If the same title and authors lead to several different preprints,
    // leave them as separate choices. Never pick one for the journal result.
    const ambiguous = p => !p.arxivId && new Set(matches
      .filter(hit => hit.p.arxivId && sameWork(hit.p, p)).map(hit => hit.p.arxivId)).size > 1;
    for (const { p } of matches) {
      const i = results.findIndex(other => sameWork(other, p) && !ambiguous(p) && !ambiguous(other));
      if (i !== -1) results[i] = merge(results[i], p);
      else if (results.length < 5) results.push(p);
    }
    return results;
  }

  async function get(request, url) {
    return JSON.parse(await request(url));
  }

  async function searchOpenAlex(filter, request) {
    const fields = "id,title,doi,ids,publication_year,authorships,primary_location,locations,abstract_inverted_index,biblio,type,cited_by_count";
    const url = alex + "?filter=" + filter + "&per_page=8&select=" + fields;
    return (await get(request, url)).results.map(fromOpenAlex);
  }

  async function findTitle(title, request) {
    const query = words(title).slice(0, 32).join(" ");
    if (query.length < 4) return [];
    return searchOpenAlex("title.search:" + encodeURIComponent(query), request);
  }

  async function findCitation(ref, request) {
    const { surname, year, reference } = ref;
    const query = surname
      ? "query.author=" + encodeURIComponent(surname) + "&filter=from-pub-date:" + year + "-01-01,until-pub-date:" + year + "-12-31&rows=20"
      : "query.bibliographic=" + encodeURIComponent(reference.slice(0, 600)) + "&rows=8";
    const fields = "title,author,DOI,published,abstract,container-title,volume,issue,page,type";
    const result = await get(request, crossref + "?" + query + "&select=" + fields);
    return result.message.items.map(fromCrossref);
  }

  async function findDOI(doi, request) {
    const path = doi.split("/").map(encodeURIComponent).join("/");
    const record = await get(request, alex + "/https://doi.org/" + path);
    const result = fromOpenAlex(record);
    if (result.doi.toLowerCase() === doi.toLowerCase()) return result;
    if (result.arxivId && arxivDOI(result.arxivId).toLowerCase() === doi.toLowerCase()) return result;
    // OpenAlex sometimes canonicalizes an alias to a different DOI.
    const aliases = record.locations?.map(l => doiOf(l.landing_page_url).toLowerCase()) || [];
    return aliases.includes(doi.toLowerCase()) ? result : null;
  }

  async function findCrossrefDOI(doi, request) {
    const { message } = await get(request, crossref + "/" + encodeURIComponent(doi));
    const p = fromCrossref(message);
    return p.doi.toLowerCase() === doi.toLowerCase() ? p : null;
  }

  async function findArxiv(id, request) {
    const { data } = await get(request, datacite + arxivDOI(id));
    return fromDataCite(data?.attributes, id);
  }

  async function findPubMed(doi, request) {
    const url = pmc + "?query=" + encodeURIComponent('DOI:"' + doi + '"') + "&format=json&resultType=core&pageSize=1";
    const result = (await get(request, url)).resultList?.result?.[0];
    if (result?.doi?.toLowerCase() !== doi.toLowerCase()) return null;
    return { abstract: clean(result.abstractText), source: "Europe PMC" };
  }

  // Network failures during optional lookups leave the usable citation intact.
  async function complete(p, request, { searchedTitle, checkedDOI } = {}) {
    if (!checkedDOI && !p.openAlexId && p.source === "Crossref" && p.doi) {
      const other = await findDOI(p.doi, request).catch(() => null);
      if (other) p = { ...merge(p, other), hasPubMed: other.hasPubMed };
    }
    const checkPubMed = !p.abstract && p.doi && !p.arxivId && (p.hasPubMed || p.source.startsWith("Crossref"));
    const pubMed = checkPubMed && findPubMed(p.doi, request).catch(() => null);
    if (!p.arxivId && !searchedTitle && p.authors.length) {
      const candidates = await findTitle(p.title, request).catch(() => []);
      const preprints = candidates.filter(other => other.arxivId && sameWork(p, other));
      if (preprints.length === 1) p = merge(p, preprints[0]);
    }
    if (!p.abstract && p.arxivId && p.source !== "DataCite") {
      const preprint = await findArxiv(p.arxivId, request).catch(() => null);
      if (preprint) p = merge(p, preprint);
    }
    if (!p.abstract && p.doi && !p.arxivId) {
      if (pubMed) {
        const bio = await pubMed;
        if (bio) p = merge(p, bio);
      }
      if (!p.abstract && !p.source.startsWith("Crossref")) {
        const other = await findCrossrefDOI(p.doi, request).catch(() => null);
        if (other) p = merge(p, other);
      }
    }
    return p;
  }

  async function lookupArxiv(id, request) {
    const doi = arxivDOI(id);
    const url = "https://arxiv.org/abs/" + id;
    // OpenAlex can resolve an arXiv DOI to the journal publication. Require
    // an exact arXiv identifier and preserve the version the user clicked.
    const index = await findDOI(doi, request).catch(() => null);
    const verified = index?.arxivId && arxivDOI(index.arxivId) === doi && index.title;
    if (verified && index.abstract && index.doi.toLowerCase() === doi.toLowerCase()) {
      return { ...index, arxivId: id, doi, url };
    }
    // DataCite is the registration agency for arXiv and has its own author
    // metadata and original abstracts even when the published copy does not.
    const data = await findArxiv(id, request).catch(error => {
      if (!verified) throw error;
      return null;
    });
    if (data?.title) return verified ? merge(data, index) : data;
    return verified ? { ...index, arxivId: id, url } : null;
  }

  async function lookup(ref, request) {
    if (ref.arxivId) {
      const p = await lookupArxiv(ref.arxivId, request);
      return p ? [p] : [];
    }
    if (ref.doi) {
      let p = await findDOI(ref.doi, request).catch(() => null);
      if (!p?.title) p = await findCrossrefDOI(ref.doi, request);
      return p?.title ? [await complete(p, request, { checkedDOI: true })] : [];
    }
    if (!/\p{L}{2}/u.test(ref.reference) || ref.reference.length < 4) return [];
    let results = [];
    if (!ref.surname) results = rank(ref, await findTitle(ref.title, request).catch(() => []));
    const searchedTitle = results.length > 0;
    if (!results.length) results = rank(ref, await findCitation(ref, request));
    if (results.length) results[0] = await complete(results[0], request, { searchedTitle });
    return results;
  }

  // Bound memory and coalesce repeated clicks. Failures can be retried immediately.
  function cache(request, key, run) {
    if (!caches.has(request)) caches.set(request, new Map());
    const entries = caches.get(request);
    const existing = entries.get(key);
    if (existing && existing.until > Date.now()) return existing.promise;
    if (entries.size >= 64) entries.delete(entries.keys().next().value);
    const promise = run().catch(error => { entries.delete(key); throw error; });
    entries.set(key, { promise, until: Date.now() + 15 * 60 * 1000 });
    return promise;
  }

  function resolve(reference, request) {
    const ref = parse(reference);
    return cache(request, "ref:" + (ref.arxivId || ref.doi || ref.reference), () => lookup(ref, request));
  }

  function enrich(p, request) {
    return cache(request, "paper:" + p.url, () => complete(p, request));
  }

  async function discover(p, type, request) {
    if (type === "versions") return (p.versions || []).map(link => ({ ...p, ...link }));
    const field = type === "citing" ? "cites" : type === "related" ? "related_to" : "";
    if (!field || !/^W\d+$/.test(p.openAlexId)) return [];
    const filter = field + ":" + p.openAlexId + "&sort=cited_by_count:desc";
    return cache(request, filter, async () => {
      const results = await searchOpenAlex(filter, request);
      return results.filter(other => other.title && other.url && other.openAlexId !== p.openAlexId);
    });
  }

  CP.lookup = { resolve, enrich, discover, parse };
})(CitePeek);
