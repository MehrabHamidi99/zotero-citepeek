const images = {
  preview: "A citation opens a paper preview with a title, an abstract, and links in the Zotero PDF reader.",
  save: "The destination menu shows My Library, Literature, Transformers and the Save + PDF button.",
  outline: "The section outline and its source sentences sit next to the open paper."
};
const buttons = document.querySelectorAll(".views button");
const screenImage = document.getElementById("screen");
const enlarge = document.getElementById("enlarge");
const fullSize = document.getElementById("full-size");
buttons.forEach(button => {
  button.addEventListener("click", () => {
    const name = button.dataset.view;
    screenImage.alt = images[name];
    screenImage.src = enlarge.href = fullSize.href = name + ".png";
    buttons.forEach(b => b.setAttribute("aria-pressed", String(button === b)));
  });
});

// Keep every shortcut tied to the installer described in Downloads.
// Without JavaScript both shortcuts lead to the same section.
const installer = document.getElementById("installer");
document.getElementById("get").href = installer.href;
document.getElementById("release").href = installer.href;
