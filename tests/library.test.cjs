const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const code = fs.readFileSync(path.join(__dirname, "../plugin/library.js"), "utf8");
const paper = {
  title: "Citations in context", arxivId: "2406.01234v2", year: "2024",
  abstract: "A short abstract.", authors: ["Jane Smith"], source: "arXiv"
};

function setup() {
  const CitePeek = {};
  vm.runInNewContext(code, { CitePeek });
  const user = {
    name: "My Library", libraryID: 1, libraryType: "user", editable: true,
    filesEditable: true, async waitForDataLoad() {}
  };
  const group = { ...user, libraryType: "group", libraryID: 2, groupID: 87, name: "Lab" };
  const libraries = [
    user, group, { ...group, libraryID: 3, groupID: 99, editable: false },
    { ...user, libraryID: 4, libraryType: "feed" }
  ];
  const collections = [
    { libraryID: 1, id: 31, key: "MEETINGS", name: "Meetings" },
    { libraryID: 1, id: 32, key: "READINGS", name: "Readings", parentID: 31 },
    { libraryID: 1, id: 33, key: "REMOVED", name: "Old", deleted: true },
    { libraryID: 2, id: 44, key: "READINGS", name: "Readings" }
  ];
  const items = [], downloads = [], errors = [];
  const Z = {
    Libraries: { getAll: () => libraries },
    Collections: {
      getByLibrary(libraryID, recursive) {
        assert.equal(recursive, true);
        return collections.filter(c => c.libraryID === libraryID);
      },
      getByLibraryAndKey: (libraryID, key) => collections.find(c => c.libraryID === libraryID && c.key === key)
    },
    Item: class {
      constructor(type) { this.itemTypeID = type; }
      fields = {};
      collections = [];
      pdfs = 0;
      saves = 0;
      getField(key) { return this.fields[key] || ""; }
      setField(key, value) { this.fields[key] = value; }
      setCreators(creators) { this.creators = creators; }
      isRegularItem() { return this.itemTypeID !== "attachment"; }
      addToCollection(id) { this.collections.push(id); }
      inCollection(id) { return this.collections.includes(id); }
      numPDFAttachments() { return this.pdfs; }
      async saveTx() {
        this.saves++;
        if (!this.id) this.id = items.push(this);
      }
    },
    Search: class {
      conditions = [];
      addCondition(field, operator, term) {
        if (field === "joinMode") return assert.equal(operator, "any");
        assert.equal(operator, "contains");
        this.conditions.push([field, term.toLowerCase()]);
      }
      async search() {
        return items.filter(item => item.libraryID === this.libraryID &&
          this.conditions.some(([field, term]) => item.getField(field).toLowerCase().includes(term))
        ).map(item => item.id);
      }
    },
    Items: { getAsync: async ids => ids.map(id => items[id - 1]) },
    ItemFields: { isValidForType: () => true },
    Utilities: {
      cleanAuthor(name, creatorType) {
        const [firstName, lastName] = name.split(" ");
        return { firstName, lastName, creatorType };
      }
    },
    Attachments: {
      async importFromURL(options) {
        downloads.push(options);
        await new Promise(resolve => setImmediate(resolve));
        items[options.parentItemID - 1].pdfs++;
      }
    },
    logError(error) { errors.push(error); }
  };
  return { ...CitePeek.library, Z, items, group, collections, downloads, errors };
}

test("writable destinations include nested paths and remain stable across renames", async () => {
  const { Z, destinations, collections } = setup();
  const choices = await destinations(Z);
  assert.deepEqual(Array.from(choices, c => c.label), [
    "My Library", "My Library / Meetings", "My Library / Meetings / Readings",
    "Group · Lab", "Group · Lab / Readings"
  ]);
  assert.notEqual(choices[2].key, choices[4].key);
  collections[0].name = "Renamed";
  const afterRename = (await destinations(Z))[2];
  assert.equal(afterRename.key, choices[2].key);
  assert.match(afterRename.label, /Renamed/);
});

test("saving an arXiv preprint attaches the cited version to its parent in the chosen collection", async () => {
  const { Z, save, items, downloads } = setup();
  const result = await save(Z, paper, "user/READINGS");
  const [item] = items;
  assert.deepEqual({ ...result }, { itemID: item.id, duplicate: false, attached: true });
  assert.deepEqual(item.collections, [32]);
  assert.equal(item.itemTypeID, "preprint");
  assert.equal(item.fields.repository, "arXiv");
  assert.equal(item.fields.archiveID, "arXiv:2406.01234");
  assert.equal(item.fields.DOI, "10.48550/arXiv.2406.01234");
  assert.equal(item.fields.abstractNote, paper.abstract);
  assert.equal(item.fields.url, "https://arxiv.org/abs/2406.01234v2");
  assert.equal(item.creators[0].lastName, "Smith");
  assert.equal(downloads[0].url, "https://arxiv.org/pdf/2406.01234v2");
  assert.equal(downloads[0].contentType, "application/pdf");
  assert.equal(downloads[0].parentItemID, item.id);
  assert.equal(downloads[0].collections, undefined);
});

test("simultaneous saves reuse a single parent and download, preserving every chosen collection", async () => {
  const { Z, save, items, downloads } = setup();
  const [first, second] = await Promise.all([
    save(Z, paper, "user/READINGS"),
    save(Z, paper, "user/MEETINGS")
  ]);
  assert.equal(first.itemID, second.itemID);
  assert.equal(second.duplicate, true);
  assert.deepEqual(items[0].collections, [32, 31]);
  await save(Z, { ...paper, arxivId: "2406.01234" }, "user/READINGS");
  assert.equal(items.length, 1);
  assert.equal(downloads.length, 1);
  assert.equal(items[0].saves, 2);
});

test("existing items match complete identifiers only, independent of case and version", async () => {
  const { Z, save, items, downloads } = setup();
  for (const [type, fields, deleted] of [
    ["journalArticle", { DOI: "10.1234/BIRD5" }],
    ["preprint", { archiveID: "arXiv:2406.01234" }, true],
    ["attachment", { url: "https://arxiv.org/pdf/2406.01234" }],
    ["journalArticle", { extra: "arXiv:2406.01234v1 [cs.IR]" }],
    ["journalArticle", { DOI: "https://doi.org/10.1234/BIRD", title: "User-edited" }]
  ]) {
    const item = new Z.Item(type);
    Object.assign(item, { libraryID: 1, fields, deleted });
    await item.saveTx();
  }
  const result = await save(Z, { ...paper, doi: "10.1234/bird" }, "user/READINGS");
  assert.equal(result.itemID, 5);
  assert.equal(result.duplicate, true);
  assert.equal(items[4].fields.title, "User-edited");
  assert.deepEqual(items[4].collections, [32]);
  assert.equal(downloads.length, 1);
  const other = await save(Z, paper, "user");
  assert.equal(other.itemID, 4);
  assert.equal(items.length, 5);
});

test("DOI-only references save metadata, including organization authors, with no PDF request", async () => {
  const { Z, save, downloads, items } = setup();
  const record = {
    title: "A paper", venue: "Proceedings", itemType: "conferencePaper", pages: "21–26",
    doi: "10.1234/abc", creators: [{ name: "Research Group" }], url: "https://example.org/untrusted.pdf"
  };
  await save(Z, record, "user");
  const again = await save(Z, record, "user");
  assert.equal(again.duplicate, true);
  assert.equal(again.attached, false);
  assert.equal(items.length, 1);
  assert.equal(items[0].fields.url, "https://doi.org/10.1234/abc");
  assert.equal(items[0].fields.proceedingsTitle, record.venue);
  assert.equal(items[0].fields.pages, record.pages);
  assert.equal(items[0].creators[0].name, "Research Group");
  assert.equal(downloads.length, 0);
});

test("a publisher DOI with an arXiv link finds a previously saved DOI URL", async () => {
  const { Z, save, items, downloads } = setup();
  const existing = new Z.Item("preprint");
  existing.libraryID = 1;
  existing.setField("url", "https://doi.org/10.48550/arXiv.2406.01234");
  existing.pdfs = 1;
  await existing.saveTx();
  const result = await save(Z, { ...paper, doi: "10.1234/article" }, "user");
  assert.ok(result.duplicate && result.attached);
  assert.equal(items.length, 1);
  assert.equal(downloads.length, 0);
});

test("preserves the published DOI in Extra when the Zotero item type lacks a DOI field", async () => {
  const { Z, save, items, downloads } = setup();
  Z.ItemFields.isValidForType = field => field !== "DOI";
  const published = { ...paper, doi: "10.1234/chapter", itemType: "bookSection" };
  await save(Z, published, "user");
  assert.equal(items[0].fields.extra, "arXiv:2406.01234v2\nDOI: 10.1234/chapter");
  const again = await save(Z, { ...published, arxivId: "" }, "user");
  assert.equal(again.duplicate, true);
  assert.equal(downloads.length, 1);
});

test("network failure preserves metadata and the next save retries without duplicating it", async () => {
  const { Z, save, items, errors, downloads } = setup();
  const original = Z.Attachments.importFromURL;
  Z.Attachments.importFromURL = async () => { throw new Error("offline"); };
  const first = await save(Z, paper, "user");
  assert.equal(first.attached, false);
  assert.match(first.warning, /retry/);
  assert.equal(errors.length, 1);
  Z.Attachments.importFromURL = original;
  const second = await save(Z, paper, "user");
  assert.equal(second.duplicate, true);
  assert.equal(second.attached, true);
  assert.equal(items.length, 1);
  assert.equal(downloads.length, 1);
});

test("writes and duplicate detection are scoped to the selected library and respect file permissions", async () => {
  const { Z, save, group, items, downloads, destinations } = setup();
  const record = { ...paper, arxivId: "hep-th/9901001" };
  await save(Z, record, "user");
  assert.equal(downloads[0].url, "https://arxiv.org/pdf/hep-th/9901001");
  group.filesEditable = false;
  assert.match((await destinations(Z)).at(-1).label, /metadata only/);
  const result = await save(Z, record, "group-87/READINGS");
  assert.equal(result.duplicate, false);
  assert.equal(result.attached, false);
  assert.match(result.warning, /uploads/);
  assert.equal(items[1].libraryID, 2);
  assert.deepEqual(items[1].collections, [44]);
  assert.equal(downloads.length, 1);
});

test("invalid IDs, inaccessible libraries and removed collections never fall back to a different destination", async () => {
  const { Z, save, items, downloads } = setup();
  for (const key of ["group-99", "user/REMOVED", "user/NOPE", "user/READINGS/OTHER", ""]) {
    await assert.rejects(save(Z, paper, key));
  }
  for (const arxivId of ["", "../1234567", "2406.01234?query", "https://example.org", "2423.01234"]) {
    await assert.rejects(save(Z, { ...paper, arxivId }, "user"));
  }
  await assert.rejects(save(Z, { ...paper, doi: "10.48550/arXiv.2406.01235" }, "user"), /different papers/);
  assert.equal(items.length, 0);
  assert.equal(downloads.length, 0);
});

function libraryPane(calls) {
  return {
    document: { defaultView: { focus() { calls.push("focus"); } } },
    async selectItem(...args) { calls.push(args); }
  };
}

test("Show in Zotero uses the current reader owner and lets Zotero 11 choose the matching library tab", async () => {
  const { Z, showItem } = setup();
  const calls = [];
  Z.Utilities.Internal = { getActiveZoteroPaneOrOpen() { assert.fail("Unexpected fallback"); } };
  const pane = libraryPane(calls);
  pane.libraryView = {};
  pane.loadedPromise = Promise.resolve().then(() => calls.push("ready"));
  await showItem(Z, { _window: { ZoteroPane: pane } }, 72);
  assert.deepEqual(calls, ["ready", [72], "focus"]);
});

test("Zotero 11 reader-only windows use the native open-or-focus library action", async () => {
  const { Z, showItem } = setup();
  const calls = [];
  Z.Utilities.Internal = {
    async getActiveZoteroPaneOrOpen() { calls.push("resolve pane"); return libraryPane(calls); }
  };
  await showItem(Z, { _window: { ZoteroPane: { libraryView: null } } }, 22);
  assert.deepEqual(calls, ["resolve pane", [22], "focus"]);
});

test("detached readers in Zotero 7–10 wait for a reopened main window and its item tree", async () => {
  const { Z, showItem } = setup();
  const calls = [];
  let pane;
  Z.getActiveZoteroPane = () => pane;
  Z.openMainWindow = () => { calls.push("open"); };
  Z.Promise = { async delay() {
    if (!pane) pane = libraryPane(calls);
    else {
      pane.collectionsView = {};
      pane.itemsView = { async waitForLoad() { calls.push("loaded"); } };
    }
  } };
  await showItem(Z, { _window: {} }, 65);
  assert.deepEqual(calls, ["open", "loaded", [65], "focus"]);
});

test("Show in Zotero reports failed selection without focusing an unrelated item", async () => {
  const { Z, showItem } = setup();
  const calls = [];
  Z.Utilities.Internal = { async getActiveZoteroPaneOrOpen() {
    return { ...libraryPane(calls), selectItem: async () => false };
  } };
  await assert.rejects(showItem(Z, {}, 123), /Could not select/);
  assert.deepEqual(calls, []);
});
