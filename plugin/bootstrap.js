/* Zotero loads each enabled plugin into its own sandbox. */
var CitePeek = {};

async function startup({ id, rootURI }) {
  await Zotero.initializationPromise;
  CitePeek = {};
  for (const name of ["lookup", "library", "reader", "outline", "tools", "popup", "toolbar"]) {
    Services.scriptloader.loadSubScriptWithOptions(rootURI + name + ".js", {
      target: globalThis, ignoreCache: true
    });
  }
  CitePeek.reader.start(Zotero, context => CitePeek.popup.open(context), id);
  CitePeek.toolbar.start(id);
}

function shutdown() {
  for (const name of ["reader", "toolbar", "popup", "outline", "tools"]) {
    try { CitePeek[name]?.stop(); } catch (error) { Zotero.logError(error); }
  }
}

function install() {}
function uninstall() {}
function onMainWindowLoad() {}
function onMainWindowUnload() {}
