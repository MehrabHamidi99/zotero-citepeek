"""Reproducible Zotero XPI and release update manifest. Requires only Python 3."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo
from xml.etree import ElementTree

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

contents = {name: (plugin / name).read_bytes() for name in files}
contents["install.rdf"] = (root / "legacy/install.rdf").read_bytes()
for name in ("bootstrap.js", "lookup.js", "reader.js"):
    contents["legacy/" + name] = (root / "legacy" / name).read_bytes()
# The legacy installer and the modern updater need one consistent identity.
rdf = ElementTree.fromstring(contents["install.rdf"])
for key, expected in {"id": app["id"], "version": version, "updateURL": app["update_url"]}.items():
    if rdf.findtext(".//{http://www.mozilla.org/2004/em-rdf#}" + key) != expected:
        raise ValueError(f"Legacy manifest mismatch for {key}")

with ZipFile(xpi, "w") as package:
    for name, data in sorted(contents.items()):
        info = ZipInfo(name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        package.writestr(info, data)

digest = hashlib.sha256(xpi.read_bytes()).hexdigest()
compatibility = {k: v for k, v in app.items() if k.startswith("strict_")}
update = {
    "version": version,
    "update_link": f"{repo}/releases/download/v{version}/{xpi.name}",
    "update_hash": f"sha256:{digest}",
    "applications": {
        "zotero": compatibility,
        # Zotero 6 checks the platform version in applications.gecko.
        "gecko": {"strict_min_version": "60.9", "strict_max_version": "60.9"}
    }
}
updates = {"addons": {app["id"]: {"updates": [update]}}}
(dist / "updates.json").write_text(json.dumps(updates, indent=2) + "\n", encoding="utf-8")
(dist / "SHA256SUMS").write_text(f"{digest}  {xpi.name}\n", encoding="utf-8")
print(f"{xpi.name}  sha256:{digest}")
