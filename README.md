# CitePeek for Zotero

Click a citation in a PDF, read the abstract and save the paper to a Zotero collection without leaving the page. CitePeek brings the reference preview workflow from [Google Scholar PDF Reader](https://chromewebstore.google.com/detail/google-scholar-pdf-reader/dahenjhkoodjbpjheillcadbppiidmhp) into Zotero's desktop reader.

[Website](https://mehrabhamidi99.github.io/zotero-citepeek/) · [All downloads](https://mehrabhamidi99.github.io/zotero-citepeek/#downloads) · [Releases](https://github.com/MehrabHamidi99/zotero-citepeek/releases) · [Practice PDF](https://mehrabhamidi99.github.io/zotero-citepeek/try-citepeek.pdf) · [Report an issue](https://github.com/MehrabHamidi99/zotero-citepeek/issues)

![CitePeek showing the title, abstract, citation links, arXiv PDF and bibliography jump for a reference in Zotero](docs/preview.png)

## Install or update

**[Download CitePeek 0.2.1 (.xpi)](https://github.com/MehrabHamidi99/zotero-citepeek/releases/download/v0.2.1/citepeek-0.2.1.xpi)**. Zotero 7–11 on desktop include full citation previews, citation formatting, related papers and section outlines. The same installer includes a simpler popup for existing Zotero 6 users. For a new installation, use the [latest version of Zotero](https://www.zotero.org/download/).

1. In **Zotero 7–11**, open **Tools → Plugins**. In **Zotero 6**, open **Tools → Add-ons**.
2. Drag the downloaded XPI into that window and confirm. Keep the XPI intact. Restart Zotero if prompted. [Zotero's plugin guide](https://www.zotero.org/support/plugins) covers installation and removal.
3. Open the [practice PDF](https://mehrabhamidi99.github.io/zotero-citepeek/try-citepeek.pdf) inside Zotero. Click **[1]** on page 1. Click the title to open the paper or press **Esc** to keep reading.

| Zotero desktop | Reader support | Tested versions on macOS |
| --- | --- | --- |
| 11 | Modern reader, including separate reader windows and library tabs | 11.0 |
| 7–10 | Modern reader, including citation formatting, discovery and section outlines. The Night theme is available when supported by Zotero. | 7.0, 7.0.32, 8.0, 8.0.5, 9.0, 9.0.6, 10.0, 10.0.11 |
| 6 (legacy) | Citation popups, selected-text lookup, abstracts, bibliography jumps, collection saving and arXiv PDF attachments | 6.0.37 |

[Zotero 6 introduced the built-in PDF reader](https://www.zotero.org/blog/zotero-6/). Earlier releases lack the reader this plugin extends. Only the original CitePeek 0.1.0 required Zotero 10.0.x. You can install the current version over an older copy of CitePeek.

## Save an arXiv paper

In Zotero 7–11 choose **Save** in the card. Select a collection such as **My Library / Literature / Transformers**, then choose **Save + PDF**. CitePeek creates a Zotero item and attaches the arXiv PDF. The next save starts in the last collection you used. You can switch collections before confirming.

In Zotero 6 the collection picker is already in the popup. Pick the destination and click **Save + arXiv PDF**. If the reference is missing, select the full reference, DOI, arXiv ID or title and click **CitePeek**.

![Save an arXiv PDF into a nested Zotero collection](docs/save.png)

- Create collections in Zotero first. Personal and editable group libraries are supported. File permissions still apply to groups.
- Saving requires a DOI or arXiv ID. If there is no matched arXiv copy, **Save to Zotero** adds the bibliographic record. A PDF link from a different provider opens in your browser.
- CitePeek checks identifiers within the destination library to reuse existing items. If the item already has a PDF, CitePeek keeps that attachment. After a download failure, the record remains available and you can retry.
- Check the title and authors before saving. When results are ambiguous, try a different match or **Edit lookup** and enter the DOI.

## Reading in Zotero

These controls apply to Zotero 7–11.

| To do this | Use this control |
| --- | --- |
| Inspect a citation | Click once with the pointer tool. Use the arrows when several references share a marker. The card stays open until dismissed. |
| Read the full abstract | **Show more** centers the preview and dims the PDF. Scroll inside the preview. Choose **Show less**, click the dimmed area or press **Esc** to return to the citation. Press **Esc** again or click **×** to close. The animation follows your system’s reduced-motion setting. |
| Open the bibliography | **See in References** jumps to the entry when Zotero provides its location. Use Zotero's Back button to return. |
| Look up a missing citation | Select the full reference, DOI, arXiv ID or title and choose **CitePeek** in the selection toolbar. You can also choose **[+] → Look up a paper…**. |
| Copy a citation before saving | **Cite** offers APA, MLA, Chicago, Harvard, IEEE and BibTeX. Formatted citations use your installed Zotero styles. |
| Explore the literature | **Cited by** and **Related articles** show a selection of indexed works. **Versions** opens the available locations. **[+] → Cite or explore this paper** uses the parent item's metadata. |
| Change the view | **[+]** includes Light, Dark and Night modes and a per-tab switch for citation underlines. Your annotations stay in Zotero. |
| Follow a figure or table | Click a linked mention or a recognized plain-text label near its caption. Use Zotero's Back button to return. |

### Section outlines and optional local AI

The outline button next to **[+]** groups the PDF into sections and picks key sentences on your computer. Click a sentence to jump to its passage. Outlines work offline without a model.

![The Zotero reading pane alongside an outline with clickable excerpts](docs/outline.png)

For generated summaries, run a current version of [Ollama](https://ollama.com/download) on the same computer. Install a local text model, for example with `ollama pull qwen3:0.6b`. Open the outline, choose **Local AI**, select the model and click **Summarize**. Click each point to check the original text. Generated summaries can omit details or make mistakes. **Use excerpts** returns to the original sentences.

## Data and limitations

CitePeek is an independent project. It uses Zotero for your library and annotations, public indexes for discovery, and an optional local model for summaries. It does not connect to a Google account, sync with a Scholar library, or run Google's proprietary AI.

- A lookup can send the selected reference, a title, author, year or identifier to [OpenAlex](https://openalex.org/), [Crossref](https://www.crossref.org/), [DataCite](https://datacite.org/) or [Europe PMC](https://europepmc.org/). These services see normal network information, including your IP address. Avoid looking up confidential text. The plugin does not upload your whole PDF to these services.
- In Zotero 7–11, metadata results are cached in memory for up to 15 minutes. Abstracts, versions and preprint matches depend on provider coverage. Citation counts come from OpenAlex and can differ from Google Scholar. Public services may limit requests. **Search Google Scholar** opens a browser search only when clicked.
- Saving a PDF contacts arXiv. Zotero's own sync settings apply to saved items. Zotero checks GitHub for plugin updates. CitePeek has no analytics or developer-operated server.
- **Local AI** lists models at `127.0.0.1:11434` and checks for local text support. **Summarize** sends the chosen section excerpts to that local Ollama process. No model is bundled or downloaded automatically.
- Automatic detection works best with selectable text and a structured bibliography. Scans need OCR. If a citation is missing or the match looks wrong, use selection or manual lookup.

## Build from source

Download the [source ZIP](https://github.com/MehrabHamidi99/zotero-citepeek/archive/refs/heads/main.zip), extract it and open a terminal in the extracted folder. With Python 3.9 or later, run

```sh
python3 scripts/build.py
```

On Windows, `py -3 scripts/build.py` also works. Install the resulting `dist/citepeek-0.2.1.xpi` using the steps above. Building the plugin requires no third-party packages.

See the [development and release guide](DEVELOPMENT.md) for testing, architecture and publishing. To report a missed reference, include your Zotero version, operating system, citation label and a public PDF link if available. Please keep private PDFs and library information out of public issues.

[MIT license](LICENSE) · Unaffiliated with Zotero and Google.
