"""Reproducible Zotero XPI and release update manifest. Requires only Python 3."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
plugin = root / "plugin"
dist = root / "dist"
dist.mkdir(exist_ok=True)
manifest = json.loads((plugin / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
app = manifest["applications"]["zotero"]
repo = app["update_url"].split("/releases/")[0]
xpi = dist / f"citepeek-{version}.xpi"
files = (
    "manifest.json", "icon.svg", "bootstrap.js", "reader.js", "lookup.js",
    "library.js", "tools.js", "popup.js", "toolbar.js", "outline.js"
)

with ZipFile(xpi, "w") as package:
    for name in sorted(files):
        info = ZipInfo(name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        package.writestr(info, (plugin / name).read_bytes())

digest = hashlib.sha256(xpi.read_bytes()).hexdigest()
compatibility = {k: v for k, v in app.items() if k.startswith("strict_")}
update = {
    "version": version,
    "update_link": f"{repo}/releases/download/v{version}/{xpi.name}",
    "update_hash": f"sha256:{digest}",
    "applications": {"zotero": compatibility}
}
updates = {"addons": {app["id"]: {"updates": [update]}}}
(dist / "updates.json").write_text(json.dumps(updates, indent=2) + "\n", encoding="utf-8")
(dist / "SHA256SUMS").write_text(f"{digest}  {xpi.name}\n", encoding="utf-8")
print(f"{xpi.name}  sha256:{digest}")
