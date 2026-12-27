(function (CP) {
  "use strict";

  const providers = new Set(["api.datacite.org", "api.crossref.org", "api.openalex.org", "www.ebi.ac.uk"]);
  const pending = new Set();
  let stopped = false;

  function https(input) {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port) {
      throw new Error("Unsupported link");
    }
    return url;
  }

  async function request(input) {
    const url = https(input);
    if (stopped || !providers.has(url.hostname)) throw new Error("Lookup unavailable");
    let cancel;
    try {
      const response = await Zotero.HTTP.request("GET", url.href, {
        timeout: 8000, errorDelayMax: 0, noRetryOnThrottle: true, anon: true,
        headers: { Accept: "application/json" },
        cancellerReceiver(fn) { cancel = fn; pending.add(fn); }
      });
      return response.responseText;
    } finally {
      pending.delete(cancel);
    }
  }

  function stop() {
    stopped = true;
    for (const cancel of pending) cancel();
    pending.clear();
  }

  function open(input) {
    Zotero.launchURL(https(input).href);
  }

  function scholar(title) {
    return "https://scholar.google.com/scholar?q=" + encodeURIComponent(title.slice(0, 480));
  }

  const styles = [
    ["apa", "APA"], ["modern-language-association", "MLA"], ["chicago-author-date", "Chicago"],
    ["harvard-cite-them-right", "Harvard"], ["ieee", "IEEE"], ["bibtex", "BibTeX"]
  ];

  function authors(p) {
    const names = p.creators?.length ? p.creators :
      p.authors.map(name => Zotero.Utilities.cleanAuthor(name, "author", name.includes(",")));
    return names.map(a => a.name || a.fieldMode ? { literal: a.name || a.lastName } :
      { family: a.lastName, given: a.firstName });
  }

  function bibtex(p, names) {
    const type = { book: "book", conferencePaper: "inproceedings", bookSection: "incollection",
      preprint: "misc" }[p.itemType] || "article";
    const key = ((names[0]?.family || "paper") + (p.year || "") +
        (p.title.split(/\s+/)[0] || "")).replace(/[^A-Za-z0-9]/g, "") || "paper";
    const fields = { title: p.title,
      author: names.map(a => a.literal || [a.family, a.given].filter(Boolean).join(", ")).join(" and "),
      year: p.year, journal: type === "article" && p.venue,
      booktitle: ["inproceedings", "incollection"].includes(type) && p.venue,
      volume: p.volume, number: p.issue, pages: p.pages, doi: p.doi, url: p.url,
      eprint: p.arxivId, archivePrefix: p.arxivId && "arXiv" };
    const escape = s => String(s).replace(/[\\{}]/g, "").replace(/([%&#_$])/g, "\\$1");
    return "@" + type + "{" + key + ",\n" + Object.entries(fields).filter(([,value]) => value)
      .map(([k,v]) => "  " + k + " = {" + escape(v) + "}").join(",\n") + "\n}";
  }

  // An independent citeproc instance avoids saving an item just to copy a citation.
  async function cite(p, styleID) {
    const author = authors(p);
    if (styleID === "bibtex") return bibtex(p, author);
    await Zotero.Styles.init();
    const style = Zotero.Styles.get("http://www.zotero.org/styles/" + styleID);
    if (!style) throw new Error("Install this style in Zotero Settings → Cite, or select another format.");
    const engine = style.getCiteProc("en-US", "text");
    try {
      const data = {
        id: "citepeek", title: p.title, author,
        type: { preprint: "article", book: "book", bookSection: "chapter",
          conferencePaper: "paper-conference" }[p.itemType] || "article-journal",
        "container-title": p.venue || "", volume: p.volume || "", issue: p.issue || "",
        page: p.pages || "", DOI: p.doi || "", URL: p.url || ""
      };
      if (p.year) data.issued = { "date-parts": [[Number(p.year)]] };
      engine.sys.retrieveItem = () => JSON.parse(JSON.stringify(data));
      engine.updateItems([data.id]);
      const entries = engine.makeBibliography()?.[1];
      if (!entries?.length) throw new Error("No bibliography");
      return entries.join("").trim();
    } finally {
      // Zotero 11 removed the no-op cleanup method from the JS engine.
      engine.free?.();
    }
  }

  CP.tools = { open, scholar, request, stop, cite, styles };
})(CitePeek);
