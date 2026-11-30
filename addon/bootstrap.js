/* Annotation Images for Zotero: tagged image annotations as <key>.png files, one folder per project. */

var AnnotationImages;

// The live suite (scripts/live-test.sh) arms itself with this file in the test
// data directory, so a daily profile, whose data directory never has it, never runs it.
const SELFTEST_ARM = "annotation-images-selftest.json";

function install() {}
function uninstall() {}

async function startup({ id, rootURI }) {
  Services.scriptloader.loadSubScript(rootURI + "folder.js");
  Services.scriptloader.loadSubScript(rootURI + "annotation-images.js");
  Services.scriptloader.loadSubScript(rootURI + "pane.js");
  AnnotationImages = new AnnotationImagesPlugin({ id, rootURI });
  // The settings pane's markup reaches the plugin through this.
  Zotero.AnnotationImages = AnnotationImages;
  AnnotationImages.start();
  for (const win of Zotero.getMainWindows()) AnnotationImages.addToWindow(win);

  const arm = PathUtils.join(Zotero.DataDirectory.dir, SELFTEST_ARM);
  if (await IOUtils.exists(arm)) {
    const options = await IOUtils.readJSON(arm);
    await IOUtils.remove(arm);
    Services.scriptloader.loadSubScript(rootURI + "selftest.js");
    void runSelfTest(options);
  }
}

async function runSelfTest(options) {
  // Saving items while the library is still loading breaks the load ("Item 1 not loaded").
  await Zotero.uiReadyPromise;
  await Zotero.Libraries.userLibrary.waitForDataLoad("item");
  await AnnotationImagesSelfTest.run(AnnotationImages, options);
}

function shutdown() {
  for (const win of Zotero.getMainWindows()) AnnotationImages?.removeFromWindow(win);
  AnnotationImages?.stop();
  delete Zotero.AnnotationImages;
  AnnotationImages = null;
}

function onMainWindowLoad({ window }) {
  AnnotationImages?.addToWindow(window);
}

function onMainWindowUnload({ window }) {
  AnnotationImages?.removeFromWindow(window);
}
