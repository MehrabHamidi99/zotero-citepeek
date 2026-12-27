/* Shared entry point. Zotero 6 must be able to parse this file on Gecko 60. */
var CitePeek = {};
var legacyScope;

function startup(data, reason) {
  // Zotero 6 provides an nsIURI. Zotero 7+ provides a rootURI string.
  if (data.resourceURI && !data.rootURI) {
    var loader = Components.classes["@mozilla.org/moz/jssubscript-loader;1"]
      .getService(Components.interfaces.mozIJSSubScriptLoader);
    legacyScope = { Components: Components };
    loader.loadSubScript(data.resourceURI.spec + "legacy/bootstrap.js", legacyScope, "UTF-8");
    return legacyScope.startup(data, reason);
  }
  return startModern(data);
}

async function startModern({ id, rootURI }) {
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

function shutdown(data, reason) {
  if (legacyScope) {
    legacyScope.shutdown(data, reason);
    legacyScope = undefined;
    return;
  }
  for (const name of ["reader", "toolbar", "popup", "outline", "tools"]) {
    try { if (CitePeek[name]) CitePeek[name].stop(); } catch (error) { Zotero.logError(error); }
  }
}

function install() {}
function uninstall() {}
function onMainWindowLoad() {}
function onMainWindowUnload() {}
