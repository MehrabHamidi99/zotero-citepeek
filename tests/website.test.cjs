const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../docs");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const site = fs.readFileSync(path.join(root, "site.js"), "utf8");
const repo = "https://github.com/MehrabHamidi99/zotero-citepeek";

async function simulate(releases, ok = true) {
  function element() {
    return {
      firstChild: {}, dataset: {},
      addEventListener(event, cb) { this[event] = cb; },
      setAttribute(name, value) { this[name] = value; },
      replaceChildren(...children) { this.children = children; }
    };
  }
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], element()]));
  const buttons = [...html.matchAll(/data-view="([^"]+)"/g)].map(match => {
    const button = element();
    button.dataset.view = match[1];
    return button;
  });
  const document = { querySelectorAll: () => buttons, getElementById: id => elements[id], createElement: element };
  const fetch = async () => ({ ok, json: async () => releases });
  await vm.runInNewContext(site, { document, fetch });
  return { ...elements, buttons };
}

test("local links, fragments and all gallery controls point to existing examples", async () => {
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (url.startsWith("#")) assert.ok(html.includes('id="' + url.slice(1) + '"'));
    else if (!url.startsWith("https://")) assert.ok(fs.existsSync(path.join(root, url)));
  }
  const { buttons, enlarge, screen, number } = await simulate([]);
  assert.equal(buttons.length, 3);
  for (const [index, button] of buttons.entries()) {
    button.click();
    assert.ok(fs.existsSync(path.join(root, enlarge.href)));
    assert.equal(screen.src, button.dataset.view + ".png");
    assert.equal(number.textContent, index + 1);
    assert.ok(screen.alt);
    assert.equal(buttons.filter(b => b["aria-pressed"] === "true").length, 1);
  }
});

const stable = { tag_name: "v0.2.0", assets: [{ name: "citepeek-0.2.0.xpi", state: "uploaded" }] };
const previous = { tag_name: "v0.1.0", assets: [{ name: "citepeek-0.1.0.xpi", state: "uploaded" }] };

test("the static Downloads section lists both installers and their exact compatibility without JavaScript", () => {
  assert.match(html, /<nav\b[^>]*>[\s\S]*?href="#downloads">Downloads<\/a>/);
  const downloads = html.match(/<section [^>]*id="downloads"[^>]*>([\s\S]*?)<\/section>/)[1];
  const rows = [...downloads.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(match => match[1]);
  assert.equal(rows.length, 2);
  for (const [row, release, support] of [[rows[0], stable, "Zotero 10 and 11"], [rows[1], previous, "Zotero 10.0.x only"]]) {
    assert.ok(row.includes("<h3>" + support + "</h3>"));
    assert.ok(row.includes('href="' + repo + '/releases/tag/' + release.tag_name + '"'));
    assert.ok(row.includes('href="' + repo + '/releases/download/' + release.tag_name + '/' + release.assets[0].name + '"'));
    assert.ok(row.includes("Download " + release.tag_name));
  }
  assert.match(rows[0], /Recommended/);
  assert.doesNotMatch(rows[1], /Recommended|Zotero 11/);
});

test("drafts, prereleases, missing assets and API failures keep the link to all downloads", async () => {
  for (const release of [{ draft: true }, { prerelease: true }, { assets: [] }, { tag_name: "invalid" }]) {
    const { get } = await simulate([{ ...stable, ...release }]);
    assert.equal(get.href, undefined);
  }
  assert.equal((await simulate([], false)).get.href, undefined);
  assert.match(html, /href="#downloads" class="button" id="get"/);
});

test("the main button and install guide link to the stable, compatible XPI", async () => {
  const { get, release } = await simulate([{ ...stable, draft: true }, stable, previous]);
  assert.equal(get.href, repo + "/releases/download/v0.2.0/citepeek-0.2.0.xpi");
  assert.equal(release.children[1].href, get.href);
  assert.match(release.children[2], /Zotero 6–11/);
});

test("an outdated or re-ordered API result cannot promote the Zotero 10-only build", async () => {
  assert.equal((await simulate([previous])).get.href, undefined);
  assert.equal((await simulate([previous, stable])).get.href, repo + "/releases/download/v0.2.0/citepeek-0.2.0.xpi");
});
