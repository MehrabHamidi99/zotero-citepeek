"""Verify the install and update paths for all supported Zotero readers."""
import hashlib
import json
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
manifest = json.loads((root / "plugin/manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
app = manifest["applications"]["zotero"]
xpi = dist / f"citepeek-{version}.xpi"
with ZipFile(xpi) as build:
    assert build.testzip() is None
    assert set(build.namelist()) == {
        "manifest.json", "icon.svg", "bootstrap.js", "reader.js", "lookup.js",
        "library.js", "tools.js", "popup.js", "toolbar.js", "outline.js",
        "install.rdf", "legacy/bootstrap.js", "legacy/lookup.js", "legacy/reader.js"
    }
    assert json.loads(build.read("manifest.json")) == manifest
    rdf = ElementTree.fromstring(build.read("install.rdf"))
    ns = {"em": "http://www.mozilla.org/2004/em-rdf#"}
    def field(key):
        return rdf.findtext(".//em:" + key, namespaces=ns)
    assert field("version") == version and field("id") == app["id"]
    assert field("bootstrap") == "true" and field("updateURL") == app["update_url"]
    assert field("minVersion") == "6.0" and field("maxVersion") == "6.0.*"

update = json.loads((dist / "updates.json").read_text())["addons"][app["id"]]["updates"][0]
checksum = hashlib.sha256(xpi.read_bytes()).hexdigest()
assert update["version"] == version and update["update_hash"] == "sha256:" + checksum
assert (dist / "SHA256SUMS").read_text() == f"{checksum}  {xpi.name}\n"
assert update["update_link"] == app["update_url"].replace("latest/download/updates.json", f"download/v{version}/{xpi.name}")
assert update["applications"]["gecko"] == {"strict_min_version": "60.9", "strict_max_version": "60.9"}
assert update["applications"]["zotero"] == {"strict_min_version": "7.0", "strict_max_version": "11.*"}
for key in ("strict_min_version", "strict_max_version"):
    assert app[key] == update["applications"]["zotero"][key]
print(f"Verified {xpi.name} for Zotero 6 and 7–11 and checked the update manifest.")
