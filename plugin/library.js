(function (CP) {
  "use strict";

  // This module is also loaded by Zotero 6 (Gecko 60).
  // Use Zotero keys instead of localized names or paths, which change on rename.
  function libraryKey(library) {
    return library.libraryType === "user" ? "user" : "group-" + library.groupID;
  }

  function writableLibraries(Z) {
    return Z.Libraries.getAll().filter(library =>
      ["user", "group"].includes(library.libraryType) && library.editable && !library.archived
    );
  }

  async function destinations(Z) {
    const choices = [];
    for (const library of writableLibraries(Z)) {
      await library.waitForDataLoad("collection");
      const key = libraryKey(library);
      const group = library.libraryType === "group";
      const label = (group ? "Group · " : "") + library.name +
        (library.filesEditable ? "" : " (metadata only)");
      choices.push({ key, label });

      // getByLibrary(..., true) returns each parent before its children.
      const paths = new Map();
      for (const collection of Z.Collections.getByLibrary(library.libraryID, true)) {
        const parent = collection.parentID ? paths.get(collection.parentID) : label;
        if (collection.deleted || !parent) continue;
        const path = parent + " / " + collection.name;
        paths.set(collection.id, path);
        choices.push({ key: key + "/" + collection.key, label: path });
      }
    }
    return choices;
  }

  function doiValue(text) {
    const value = (text || "").trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, "");
    return /^10\.\d{4,9}\/\S+$/i.test(value) ? value : "";
  }

  function identifiers(paper) {
    const doi = doiValue(paper.doi);
    const doiID = (doi.match(/^10\.48550\/arxiv\.(.+)$/i) || [])[1];
    const arxiv = paper.arxivId || doiID || "";
    const validID = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z-]{1,20}\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/i;
    if (arxiv && !validID.test(arxiv)) {
      throw new Error("Invalid arXiv identifier.");
    }
    if (doiID && arxivValue(doiID) !== arxivValue(arxiv)) {
      throw new Error("The arXiv identifier and DOI refer to different papers.");
    }
    if (!(paper.title || "").trim() || (!arxiv && !doi)) {
      throw new Error("Saving requires a title and a DOI or arXiv identifier.");
    }
    const base = arxiv.replace(/v\d+$/i, "");
    return { arxiv, base, doi: doi || "10.48550/arXiv." + base };
  }

  function arxivValue(text) {
    const id = text.trim()
      .replace(/^(?:arxiv:\s*|10\.48550\/arxiv\.|https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/)/i, "")
      .split(/[\s?#]/, 1)[0];
    return id.replace(/\.pdf$/i, "").replace(/v\d+$/i, "").toLowerCase();
  }

  async function existingItem(Z, libraryID, { doi, base }) {
    const search = new Z.Search();
    search.libraryID = libraryID;
    search.addCondition("joinMode", "any");
    // Fetch candidates, then compare complete IDs. The same prefix can identify
    // distinct papers, and older Zotero imports stored identifiers in Extra.
    for (const field of ["DOI", "url", "extra"]) search.addCondition(field, "contains", doi);
    if (base) {
      for (const field of ["DOI", "archiveID", "url", "extra"]) search.addCondition(field, "contains", base);
    }
    let preprint;
    const candidates = await Z.Items.getAsync(await search.search());
    for (const item of candidates) {
      if (item.libraryID !== libraryID || item.deleted || !item.isRegularItem()) continue;
      const extra = item.getField("extra");
      const doiFields = [item.getField("DOI"), item.getField("url"), (extra.match(/^doi:\s*(.+)$/im) || [])[1]];
      if (doiFields.some(value => doiValue(value).toLowerCase() === doi.toLowerCase())) return item;
      const ids = [item.getField("archiveID"), ...doiFields, (extra.match(/^arxiv:\s*(.+)$/im) || [])[1]];
      if (base && ids.some(value => value && arxivValue(doiValue(value) || value) === base.toLowerCase())) {
        preprint = item;
      }
    }
    return preprint;
  }

  function newItem(Z, libraryID, paper, { arxiv, base, doi }) {
    const supported = ["journalArticle", "conferencePaper", "book", "bookSection", "preprint"];
    const type = supported.includes(paper.itemType) ? paper.itemType :
      /^10\.48550\/arxiv\./i.test(doi) ? "preprint" : "journalArticle";
    const item = new Z.Item(type);
    item.libraryID = libraryID;
    const fields = {
      title: paper.title, abstractNote: paper.abstract, date: paper.year,
      libraryCatalog: paper.source, DOI: doi, volume: paper.volume,
      issue: paper.issue, pages: paper.pages,
      url: arxiv ? "https://arxiv.org/abs/" + arxiv :
        "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/")
    };
    const venueField = {
      journalArticle: "publicationTitle", conferencePaper: "proceedingsTitle",
      bookSection: "bookTitle", preprint: "repository"
    }[type];
    if (venueField) fields[venueField] = paper.venue;
    if (arxiv) {
      fields.extra = "arXiv:" + arxiv;
      if (type === "preprint") {
        fields.repository = "arXiv";
        fields.archiveID = "arXiv:" + base;
      }
    }
    // Older schemas do not have a DOI field on every item type.
    if (!Z.ItemFields.isValidForType("DOI", item.itemTypeID)) {
      fields.extra = [fields.extra, "DOI: " + doi].filter(Boolean).join("\n");
    }
    for (const [field, value] of Object.entries(fields)) {
      if (value && Z.ItemFields.isValidForType(field, item.itemTypeID)) item.setField(field, value);
    }
    const creators = paper.creators && paper.creators.length
      ? paper.creators.map(creator => ({ ...creator, creatorType: "author" }))
      : (paper.authors || []).filter(Boolean).map(name => Z.Utilities.cleanAuthor(name, "author", name.includes(",")));
    if (creators.length) item.setCreators(creators);
    return item;
  }

  async function saveParent(Z, paper, ids, destinationKey) {
    if (!destinationKey) throw new Error("Choose a Zotero destination.");
    const [key, collectionKey] = destinationKey.split("/");
    const library = writableLibraries(Z).find(lib => libraryKey(lib) === key);
    if (!library) throw new Error("Choose a writable Zotero library.");
    const libraryID = library.libraryID;
    await library.waitForDataLoad("collection");
    await library.waitForDataLoad("item");
    const existing = await existingItem(Z, libraryID, ids);
    // Revalidate on save in case the user removed the collection while reading.
    const collection = collectionKey && Z.Collections.getByLibraryAndKey(libraryID, collectionKey);
    if (destinationKey !== key && (!collection || collection.deleted || destinationKey !== key + "/" + collection.key)) {
      throw new Error("Choose an existing Zotero collection.");
    }
    const item = existing || newItem(Z, libraryID, paper, ids);
    const add = collection && !item.inCollection(collection.id);
    if (add) item.addToCollection(collection.id);
    if (!existing || add) await item.saveTx({ skipDateModifiedUpdate: !!existing });
    return { item, library, duplicate: !!existing };
  }

  // Serialize duplicate checks and metadata writes, but let unrelated PDFs
  // download concurrently. A failed transfer leaves an item ready for retry.
  let writes = Promise.resolve();
  const downloading = new Map();

  async function save(Z, paper, destinationKey) {
    const ids = identifiers(paper);
    const write = writes.then(() => saveParent(Z, paper, ids, destinationKey));
    writes = write.then(() => {}, () => {});
    const { item, library, duplicate } = await write;
    const result = { itemID: item.id, duplicate, attached: item.numPDFAttachments() > 0 };
    if (!ids.arxiv || result.attached) return result;
    if (!library.filesEditable) {
      result.warning = "Saved metadata. This library does not allow file uploads.";
      return result;
    }
    try {
      if (!downloading.has(item.id)) {
        const download = Z.Attachments.importFromURL({
          libraryID: library.libraryID, parentItemID: item.id,
          url: "https://arxiv.org/pdf/" + ids.arxiv, title: "Preprint PDF",
          contentType: "application/pdf", renameIfAllowedType: true
        });
        downloading.set(item.id, download.finally(() => downloading.delete(item.id)));
      }
      await downloading.get(item.id);
      result.attached = true;
    } catch (error) {
      Z.logError(error);
      result.warning = "Saved metadata. The arXiv PDF could not be attached. Save again to retry.";
    }
    return result;
  }

  async function showItem(Z, reader, itemID) {
    // A reader can move between windows, so resolve its owner at click time.
    const owner = reader && reader._window;
    let pane = owner && !owner.closed && owner.ZoteroPane;
    if (Z.Utilities.Internal && Z.Utilities.Internal.getActiveZoteroPaneOrOpen) {
      // Zotero 11 can have reader-only windows. selectItem chooses the tab
      // showing the saved item's library, creating a library tab if needed.
      if (!pane || !pane.libraryView) pane = await Z.Utilities.Internal.getActiveZoteroPaneOrOpen();
      await pane.loadedPromise;
    } else {
      // In 7–10 detached readers survive closing the Mac main window.
      // openMainWindow returns void, and the trees load after window load.
      if (!pane) pane = Z.getActiveZoteroPane();
      if (!pane) Z.openMainWindow();
      for (let i = 0; !pane || !pane.collectionsView || !pane.itemsView; i++) {
        if (i === 100) throw new Error("The Zotero library window did not finish opening.");
        await Z.Promise.delay(100);
        pane = Z.getActiveZoteroPane();
      }
      await pane.itemsView.waitForLoad();
    }
    // Older selectItem implementations return undefined on success.
    if (await pane.selectItem(itemID) === false) throw new Error("Could not select the saved item.");
    pane.document.defaultView.focus();
  }

  CP.library = { destinations, save, showItem };
})(CitePeek);
