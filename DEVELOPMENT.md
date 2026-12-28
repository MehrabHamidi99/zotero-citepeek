# Development and release guide

## How the reader works

One XPI contains both [supported manifest formats](https://www.zotero.org/support/dev/zotero_7_for_developers). Zotero 6 reads `install.rdf` and passes an nsIURI to `plugin/bootstrap.js`, which loads the modules under `legacy/`. Zotero 7–11 read `manifest.json` and pass a string root URI. Both paths use `plugin/library.js`. Keep this shared file and the entry point compatible with Gecko 60. The update manifest includes Zotero's app version range and the separate Gecko 60.9 range for Zotero 6.

The legacy reader uses a single PDF.js iframe and its text extractor. In Zotero 7–11, the reader uses separate frames for the interface and PDF views. [Zotero 11](https://www.zotero.org/support/dev/zotero_11_for_developers) can have several main windows, including ones with no library view. Select the saved item in the owning window if it has a library, with the app's active library as a fallback.

Zotero loads `plugin/bootstrap.js` and the modules it registers. The PDF reader adapter listens for clicks on Zotero's processed PDF overlays. It adds temporary underlines on rendered pages and removes listeners when a view closes. It uses internal reader APIs, so test against an actual Zotero installation before expanding the version range.

```mermaid
flowchart LR
    PDF["PDF click or selected text"] --> Reader["reader.js"]
    Reader --> Card["popup.js"]
    Menu["toolbar.js"] --> Card
    Menu --> Outline["outline.js"]
    Outline --> Source["Linked excerpts or local Ollama summaries"]
    Card --> Match["lookup.js"]
    Match --> Network["tools.js · public metadata"]
    Card --> Cite["tools.js · CSL and BibTeX"]
    Card --> Save["library.js · collection and duplicate checks"]
    Save --> Item["Zotero item and optional arXiv PDF"]
```

## Agent collaboration graph

The initial implementation split work across three workers. The coordinator owned integration and the user-facing controls. This graph documents the development workflow. The plugin itself runs without an agent service.

```mermaid
flowchart TD
    Lead["Coordinator · requirements and module interfaces"]
    Lead --> R["Reader worker"]
    Lead --> M["Lookup worker"]
    Lead --> L["Library and outline worker"]
    R --> Join["Coordinator · popup, tools, toolbar and integration"]
    M --> Join
    L --> Join
    Join --> Tests["Offline tests and isolated Zotero checks"]
    Tests --> Package["XPI, documentation and draft release"]
    Package --> Publish["Maintainer reviews and publishes"]
```

### Worker briefs for future changes

- **Reader** — Trace the click in Zotero's PDF viewer. Resolve numbered or author–year citations, preserve selection and annotations, and expose navigation to the bibliography. Test split views, delayed startup and teardown.
- **Lookup** — Normalize references and rank candidate works using public metadata. Confirm identifiers, handle unavailable abstracts and test mismatches with offline fixtures. Return plain data to the card.
- **Library and outline** — List writable destinations by stable key, check for duplicates and handle interrupted PDF downloads. Build section excerpts with source locations and keep local model use optional. Test against isolated records.
- **Coordinator** — Check interfaces, review privacy and failure cases, integrate the popup and reader controls, and run the packaged plugin in a disposable library. Check the public files before preparing the release.

## Local checks

Python 3.9+ builds the XPI. Node.js 22+ runs the test suite. Neither step uses an install script or a package registry.

```sh
node --test tests/*.test.cjs
python3 scripts/build.py
python3 tests/package.py
for xpi in dist/citepeek-*.xpi; do unzip -t "$xpi"; done
(cd dist && shasum -a 256 -c SHA256SUMS)
```

The allowlist in `scripts/build.py` controls the contents of the deterministic XPI. Update it when adding a new module. The SHA-256 checksum is also embedded in the release update manifest.

The [practice PDF](docs/try-citepeek.pdf) is already checked in. Only regeneration needs ReportLab and `python3 scripts/sample.py`. To preview the website locally run `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs`.

### Test a release candidate

Previous checks on macOS covered Zotero 6.0.37, 7.0, 7.0.32, 8.0, 8.0.5, 9.0, 9.0.6, 10.0, 10.0.11 and 11.0.

Use a test profile with a separate data directory. Create a collection and a subcollection. Install the built XPI via **Tools → Plugins**.

1. Open the practice PDF in Zotero and click **[1]**. Confirm the title is *Attention Is All You Need*. Expand the abstract, inspect **Cite**, and follow **See in References**. Use Back to return.
2. Save to the subcollection. Confirm the arXiv PDF opens. Repeat the save and verify that one parent and one PDF remain. Confirm the destination is remembered.
3. Test another PDF with author–year citations. Check the author, intervening text and year. Check drags, highlights, Escape, modifier clicks, split views and toggling citation underlines.
4. Inspect the section outline offline. With local Ollama available, check a generated point against its source. With Ollama unavailable, verify that excerpts still work.
5. Disable the plugin and check that the toolbar, decorations and click handlers are gone. Record the Zotero version and operating system alongside any issue.

For Zotero 6, test the legacy popup and its collection picker, attachment, library selection and selected-text lookup. For Zotero 11, also open a PDF in a new window without a library view and verify **Show in Zotero** selects the right record. On a Windows or Linux machine, run the same tests before claiming platform-specific verification.

In Zotero 7–11, click **Show more** on a long abstract. Check that the card moves smoothly to the center and the background dims. Try scrolling, tabbing between actions, resizing the window and quickly toggling the abstract. **Show less**, the dimmed area and **Esc** should restore the compact card without scrolling the PDF. Check that a second **Esc** closes it. With reduced motion enabled the card should center immediately.

## Publish a verified draft

1. Review [GitHub Actions](https://github.com/MehrabHamidi99/zotero-citepeek/actions) and the smoke tests above.
2. While signed in as a maintainer, open [Releases](https://github.com/MehrabHamidi99/zotero-citepeek/releases) and edit the draft. Check that the tag and XPI match the version in `plugin/manifest.json` and that the release also includes `updates.json` and `SHA256SUMS`.
3. Leave **Set as a pre-release** unchecked. Select **Set as the latest release** if offered. Click **Publish release**. [GitHub's release instructions](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) cover the controls.
4. Once the release is public, update the current version, release notes and `#installer` XPI link in `docs/index.html`. Both download shortcuts use that link. Keep one installer on the website and leave prior versions in GitHub Releases. Verify the supported range against both manifests in the published XPI. Update the README and `tests/website.test.cjs`, run the tests and push the site changes.
5. Check the [public download page](https://mehrabhamidi99.github.io/zotero-citepeek/#downloads) and [update manifest](https://github.com/MehrabHamidi99/zotero-citepeek/releases/latest/download/updates.json) while signed out. Download the XPI and test the downloaded copy in Zotero.
6. Share the website URL. To reach the Zotero community, consider posting the download, supported versions and privacy information in the [Zotero Forums](https://forums.zotero.org/). A forum post is optional.

## Prepare a future release

Bump `version` in `plugin/manifest.json` and `em:version` in `legacy/install.rdf`. Update the example filename in the README and write the new release notes. Commit and push the changes. Once the tests pass, build from the same clean commit and create a draft with the [GitHub CLI](https://cli.github.com/).

```sh
python3 scripts/build.py
version=$(node -p "require('./plugin/manifest.json').version")
gh release create "v$version" "dist/citepeek-$version.xpi" dist/updates.json dist/SHA256SUMS \
  --title "CitePeek $version for Zotero 6–11" --notes-file RELEASE_NOTES.md \
  --target "$(git rev-parse HEAD)" --draft
```

Keep the plugin ID stable. The manifest points to the latest stable release's `updates.json`. Each entry links to a versioned XPI and includes its checksum and target compatibility. Avoid replacing an already published XPI. Publish a new version instead.
