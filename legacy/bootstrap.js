// Zotero 6 loads restartless extensions in a Gecko 60 sandbox.
var CitePeek = {};
var stopped = false;
var stopWaiting;

function startup(data) {
  stopped = false;
  var services = Components.utils.import("resource://gre/modules/Services.jsm", {}).Services;
  var observer = function (window) {
    window.addEventListener("load", function () {
      if (!stopped && stopWaiting && window.Zotero && window.ZoteroPane) {
        stopWaiting();
        startReader(window.Zotero, data);
      }
    }, { once: true });
  };
  var win = services.wm.getMostRecentWindow("navigator:browser");
  if (win && win.Zotero) return startReader(win.Zotero, data);
  services.obs.addObserver(observer, "domwindowopened");
  stopWaiting = function () {
    services.obs.removeObserver(observer, "domwindowopened");
    stopWaiting = null;
  };
}

function startReader(Z, data) {
  var loader = Components.classes["@mozilla.org/moz/jssubscript-loader;1"]
    .getService(Components.interfaces.mozIJSSubScriptLoader);
  var scope = { CitePeek: CitePeek, Components: Components };
  Z.initializationPromise.then(function () {
    if (stopped) return;
    for (var name of ["library", "legacy/lookup", "legacy/reader"]) {
      loader.loadSubScript(data.resourceURI.spec + name + ".js", scope, "UTF-8");
    }
    CitePeek.reader.start(Z);
  }).catch(function (error) { Z.logError(error); });
}

function shutdown() {
  stopped = true;
  if (stopWaiting) stopWaiting();
  if (CitePeek.reader) CitePeek.reader.stop();
}
function install() {}
function uninstall() {}
