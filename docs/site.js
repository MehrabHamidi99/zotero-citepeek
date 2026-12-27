const images = {
  preview: "A citation opens a paper preview with a title, an abstract, and links in the Zotero PDF reader.",
  save: "The destination menu shows My Library, Literature, Transformers and the Save + PDF button.",
  outline: "The section outline and its source sentences sit next to the open paper."
};
const buttons = document.querySelectorAll(".views button");
const screenImage = document.getElementById("screen");
const enlarge = document.getElementById("enlarge");
buttons.forEach((button, index) => {
  button.addEventListener("click", () => {
    const name = button.dataset.view;
    screenImage.alt = images[name];
    screenImage.src = enlarge.href = name + ".png";
    document.getElementById("number").textContent = index + 1;
    buttons.forEach(b => b.setAttribute("aria-pressed", String(button === b)));
  });
});

// Only offer binaries from this project's published, stable releases. The
// static links remain usable if GitHub is offline or rate-limits the request.
async function loadRelease() {
  const repo = "MehrabHamidi99/zotero-citepeek";
  const response = await fetch("https://api.github.com/repos/" + repo + "/releases?per_page=20", { credentials: "omit", cache: "no-store" });
  if (!response.ok) return;
  const releases = await response.json();
  const release = releases.find(r => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name));
  const status = document.getElementById("release");
  if (!release) {
    status.firstChild.textContent = "Check ";
    return;
  }
  const version = release.tag_name.slice(1);
  const filename = "citepeek-" + version + ".xpi";
  if (!release.assets.some(a => a.name === filename && a.state === "uploaded")) return;
  const link = document.createElement("a");
  link.href = "https://github.com/" + repo + "/releases/download/" + release.tag_name + "/" + filename;
  link.textContent = filename;
  const range = version === "0.1.0" ? "10.0.x" : "6–11";
  status.replaceChildren("Download ", link, " for Zotero " + range + " on desktop. Keep the file zipped.");
  const get = document.getElementById("get");
  get.firstChild.textContent = "Download " + release.tag_name + " ";
  get.href = link.href;
}
loadRelease().catch(() => {});
