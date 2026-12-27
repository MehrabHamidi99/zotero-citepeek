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

const stable = { tag_name: "v0.1.0", assets: [{ name: "citepeek-0.1.0.xpi", state: "uploaded" }] };

test("drafts, prereleases, missing assets and API failures leave the install guide accessible", async () => {
  for (const release of [{ draft: true }, { prerelease: true }, { assets: [] }, { tag_name: "invalid" }]) {
    const { get } = await simulate([{ ...stable, ...release }]);
    assert.equal(get.href, undefined);
  }
  assert.equal((await simulate([], false)).get.href, undefined);
  assert.match(html, /href="#install" class="button" id="get"/);
});

test("publishing the GitHub release switches both download links to the versioned XPI", async () => {
  const { get, release } = await simulate([{ ...stable, draft: true }, stable]);
  assert.equal(get.href, repo + "/releases/download/v0.1.0/citepeek-0.1.0.xpi");
  assert.equal(release.children[1].href, get.href);
});

test("the compatibility update replaces the original single-version installer", async () => {
  const next = { tag_name: "v0.2.0", assets: [{ name: "citepeek-0.2.0.xpi", state: "uploaded" }] };
  const { get, release } = await simulate([next, stable]);
  assert.equal(get.href, repo + "/releases/download/v0.2.0/citepeek-0.2.0.xpi");
  assert.match(release.children[2], /Zotero 6–11/);
});
