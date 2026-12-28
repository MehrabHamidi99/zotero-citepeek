const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../docs");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const site = fs.readFileSync(path.join(root, "site.js"), "utf8");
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

test("the current download describes both reader versions and distinguishes legacy features", () => {
  const manifest = require("../plugin/manifest.json").applications.zotero;
  const range = "Zotero " + parseInt(manifest.strict_min_version) + "–" + parseInt(manifest.strict_max_version);
  const legacy = fs.readFileSync(path.join(root, "../legacy/install.rdf"), "utf8");
  const legacyVersion = legacy.match(/<em:minVersion>(\d+)/)[1];
  const [main] = html.split("Previous releases");
  assert.ok(main.includes(range + " on desktop"));
  assert.ok(main.includes("<dt>" + range + "</dt>"));
  assert.ok(main.includes("Zotero " + legacyVersion + " (limited features)"));
  assert.ok(main.includes("<dt>Zotero " + legacyVersion + " (legacy)</dt>"));
  assert.doesNotMatch(html, /Zotero 10 and 11|Zotero 6–11/);
  assert.ok(main.includes("<h3>CitePeek " + current + "</h3>"));
  assert.ok(main.includes('aria-label="Download .xpi for CitePeek ' + current + '"'));
});

test("all releases have direct downloads and matching notes even without scripts", () => {
  const downloads = html.match(/<section [^>]*id="downloads"[^>]*>([\s\S]*?)<\/section>/)[1];
  const [latest, archive] = downloads.split("<h3>Previous releases</h3>");
  const previous = [...archive.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(match => match[1]);
  assert.equal(previous.length, 2);
  for (const [row, version] of [[latest, current], [previous[0], "0.2.0"], [previous[1], "0.1.0"]]) {
    assert.ok(row.includes("CitePeek " + version));
    assert.ok(row.includes('href="' + repo + '/releases/tag/v' + version + '"'));
    assert.ok(row.includes('href="' + xpi(version) + '"'));
  }
  assert.match(previous[0], /Zotero 7–11 and limited support for Zotero 6/);
  assert.match(previous[1], /Zotero 10\.0\.x only/);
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
