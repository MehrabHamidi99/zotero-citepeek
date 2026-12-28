const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../docs");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const site = fs.readFileSync(path.join(root, "site.js"), "utf8");
const readme = fs.readFileSync(path.join(root, "../README.md"), "utf8");
const repo = "https://github.com/MehrabHamidi99/zotero-citepeek";
const current = "0.2.1";
const xpi = version => repo + "/releases/download/v" + version + "/citepeek-" + version + ".xpi";

function simulate() {
  const elements = {};
  for (const [tag, id] of html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)) {
    assert.ok(!(id in elements), "Duplicate id " + id);
    elements[id] = { href: tag.match(/\bhref="([^"]+)"/)?.[1] };
  }
  const buttons = [...html.matchAll(/data-view="([^"]+)"/g)].map(([, view]) => ({
    dataset: { view },
    addEventListener(event, cb) { this[event] = cb; },
    setAttribute(name, value) { this[name] = value; }
  }));
  const document = { querySelectorAll: () => buttons, getElementById: id => elements[id] };
  vm.runInNewContext(site, { document });
  return { ...elements, buttons };
}

test("local links, fragments and full-size screenshot links point to existing examples", () => {
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (url.startsWith("#")) assert.ok(html.includes('id="' + url.slice(1) + '"'));
    else if (!url.startsWith("https://")) assert.ok(fs.existsSync(path.join(root, url)));
  }
  const page = simulate();
  assert.equal(page.buttons.length, 3);
  for (const button of page.buttons) {
    button.click();
    assert.ok(fs.existsSync(path.join(root, page.enlarge.href)));
    assert.equal(page.screen.src, button.dataset.view + ".png");
    assert.equal(page.enlarge.href, page.screen.src);
    assert.equal(page["full-size"].href, page.screen.src);
    assert.ok(page.screen.alt);
    assert.equal(page.buttons.filter(b => b["aria-pressed"] === "true").length, 1);
  }
});

test("the website and README show the single desktop range covered by both manifests", () => {
  const manifest = require("../plugin/manifest.json").applications.zotero;
  const rdf = fs.readFileSync(path.join(root, "../legacy/install.rdf"), "utf8");
  const first = rdf.match(/<em:minVersion>(\d+)/)[1];
  assert.equal(Number(rdf.match(/<em:maxVersion>(\d+)/)[1]) + 1, parseInt(manifest.strict_min_version));
  const range = "Zotero " + first + "–" + parseInt(manifest.strict_max_version) + " on desktop";
  const [intro, downloads] = html.split('id="downloads"');
  for (const copy of [intro, downloads, readme]) {
    assert.ok(copy.includes(range));
    assert.doesNotMatch(copy, /\blegacy\b|limited features|Zotero 10\.0\.x only|Previous releases/i);
  }
  assert.ok(html.includes('id="install"'), "Preserve links to the installation guide");
});

test("only the current installer and matching notes are offered even without scripts", () => {
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(links.filter(url => url.endsWith(".xpi")), [xpi(current)]);
  assert.deepEqual(links.filter(url => url.includes("/releases/tag/")), [repo + "/releases/tag/v" + current]);
  assert.deepEqual(readme.match(/https:\/\/[^\s)]+\.xpi/g), [xpi(current)]);
  assert.ok(html.includes("Install CitePeek " + current));
  assert.ok(html.includes('aria-label="Download .xpi for CitePeek ' + current + '"'));
});

test("Add-on Market instructions are linked from the intro and work without scripts", () => {
  const [intro, downloads] = html.split('id="downloads"');
  assert.ok(intro.includes('href="#market"'));
  const market = downloads.match(/<section id="market">([\s\S]*?)<\/section>/)[1];
  for (const copy of [market, readme]) {
    assert.ok(copy.includes("https://github.com/syt2/zotero-addons#usage"));
    assert.ok(copy.includes("Tools → Add-on Market"));
    assert.match(copy, /Search for .*CitePeek.*right-click.*Install.*Refresh/i);
  }
});

test("the main button and installation guide always use the single current download", () => {
  const { get, release, installer } = simulate();
  assert.equal(installer.href, xpi(current));
  assert.equal(get.href, installer.href);
  assert.equal(release.href, installer.href);
  for (const id of ["get", "release"]) {
    assert.ok(html.match(/<a [^>]+>/g).some(tag =>
      tag.includes('id="' + id + '"') && tag.includes('href="#downloads"')));
  }
});
