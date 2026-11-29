/* Live suite, run inside an isolated Zotero by scripts/live-test.sh, which arms
 * it and asserts on the JSON report it writes. It imports tests/fixtures/red-blue.pdf
 * (a 200x100 pt page: left half red, right half blue) and annotates it.
 */
"use strict";

var AnnotationImagesSelfTest = (() => {
  const FOLDER_PREF = "extensions.zotero-annotation-images.folder";
  const RED = [10, 10, 90, 90]; // inside the red half, in PDF points
  const BLUE = [110, 10, 190, 90]; // inside the blue half

  async function run(plugin, { fixture, folder, report }) {
    const checks = [];
    const ok = (name, pass, detail = "") => {
      checks.push({ name, pass: !!pass, detail: String(detail) });
      Zotero.debug(`Annotation Images selftest: ${pass ? "ok" : "FAIL"} ${name}`);
    };
    const file = (item) => PathUtils.join(folder, item.key + ".png");
    // Long enough for the plugin's debounce timer to fire and queue its pass.
    const settle = async () => {
      await Zotero.Promise.delay(1000);
      await plugin.work;
    };

    try {
      const label = await toolsMenuLabel();
      ok("Tools menu item", label === "Update Annotation Images", label);

      // The folder does not exist yet; its parent does.
      Zotero.Prefs.set(FOLDER_PREF, folder, true);
      const attachment = await Zotero.Attachments.importFromFile({
        file: fixture,
        libraryID: Zotero.Libraries.userLibraryID,
      });
      ok("fixture is a PDF attachment", attachment.isPDFAttachment());

      // A new annotation, as a sync delivers it: there is no cache image, so the plugin renders one.
      const a = await annotate(attachment, "image", RED, ["figure"]);
      ok("tagged image written, folder created", await until(() => IOUtils.exists(file(a))));
      ok("file shows the red region", isColor(await color(file(a)), "red"), await color(file(a)));
      ok(
        "file equals Zotero's cache image",
        same(await IOUtils.read(file(a)), await IOUtils.read(Zotero.Annotations.getCacheImagePath(a))),
      );

      const b = await annotate(attachment, "image", BLUE, []);
      const c = await annotate(attachment, "ink", RED, ["figure"]);
      await settle();
      ok("untagged image not written", !(await IOUtils.exists(file(b))));
      ok("tagged ink annotation not written", !(await IOUtils.exists(file(c))));

      // A moved rectangle, as a sync delivers it: Zotero deletes the cache image; the plugin renders again.
      a.annotationPosition = JSON.stringify({ pageIndex: 0, rects: [BLUE] });
      await a.saveTx();
      ok(
        "synced move replaces the file",
        await until(async () => isColor(await color(file(a)), "blue")),
        await color(file(a)),
      );

      // A moved rectangle, as the reader saves it (Zotero.Reader#onSaveAnnotations): the
      // annotation, then the image the reader rendered, then the notifier queue.
      const green = await solidPng("rgb(0, 200, 0)");
      const queue = new Zotero.Notifier.Queue();
      await Zotero.Annotations.saveFromJSON(
        attachment,
        { ...readerJSON(a), position: { pageIndex: 0, rects: [RED] } },
        { notifierQueue: queue },
      );
      await Zotero.Annotations.saveCacheImage(a, new (Zotero.getMainWindow().Blob)([green]));
      await Zotero.Notifier.commit(queue);
      ok(
        "reader's image copied as rendered",
        await until(async () => same(await IOUtils.read(file(a)), green)),
      );

      a.removeTag("figure");
      await a.saveTx();
      ok("tag removed: file removed", await until(async () => !(await IOUtils.exists(file(a)))));
      a.addTag("figure");
      await a.saveTx();
      ok("tag added back: file written", await until(() => IOUtils.exists(file(a))));

      await Zotero.Items.trashTx([a.id]);
      ok("trashed: file removed", await until(async () => !(await IOUtils.exists(file(a)))));
      a.deleted = false;
      await a.saveTx();
      ok("restored from trash: file written", await until(() => IOUtils.exists(file(a))));

      await a.eraseTx();
      ok("deleted: file removed", await until(async () => !(await IOUtils.exists(file(a)))));

      // Tools → Update Annotation Images, after changes the plugin missed.
      const d = await annotate(attachment, "image", RED, ["figure"]);
      const e = await annotate(attachment, "image", BLUE, ["figure"]);
      await until(async () => (await IOUtils.exists(file(d))) && (await IOUtils.exists(file(e))));
      await settle();
      await IOUtils.remove(file(d));
      await IOUtils.write(file(e), new Uint8Array([1, 2, 3]));
      const stray = PathUtils.join(folder, "22222222.png");
      const kept = ["notes.png", "README.md", "abcdefgh.png"].map((name) => PathUtils.join(folder, name));
      for (const path of [stray, ...kept]) await IOUtils.writeUTF8(path, "x");
      const counts = await clickToolsMenuItem(plugin);
      ok(
        "update counts",
        counts?.written === 2 && counts.unchanged === 0 && counts.removed === 1 && counts.unrendered === 0,
        JSON.stringify(counts),
      );
      ok("update restored a missing file", isColor(await color(file(d)), "red"));
      ok("update rewrote a wrong file", isColor(await color(file(e)), "blue"));
      ok("update removed a stray <key>.png", !(await IOUtils.exists(stray)));
      let allKept = true;
      for (const path of kept) allKept &&= await IOUtils.exists(path);
      ok("update kept other files", allKept);

      // A PDF that is not downloaded (file sync on demand): no image, the last file stays.
      const remote = await Zotero.Attachments.importFromFile({
        file: fixture,
        libraryID: Zotero.Libraries.userLibraryID,
      });
      await IOUtils.remove(await remote.getFilePathAsync());
      const g = await annotate(remote, "image", RED, ["figure"]);
      await settle();
      ok("PDF not downloaded: no file", !(await IOUtils.exists(file(g))));
      const remoteCounts = await plugin.updateAll();
      ok(
        "PDF not downloaded: update counts it",
        remoteCounts?.unrendered === 1 && remoteCounts.unchanged === 2,
        JSON.stringify(remoteCounts),
      );

      Zotero.Prefs.set(FOLDER_PREF, "", true);
      const f = await annotate(attachment, "image", RED, ["figure"]);
      await settle();
      ok("no folder pref: nothing written", !(await IOUtils.exists(file(f))));
      ok("no folder pref: update stops", (await plugin.updateAll()) === null);
    } catch (e) {
      ok("suite ran to the end", false, `${e}\n${e.stack || ""}`);
    }

    const failed = checks.filter((c) => !c.pass).map((c) => c.name);
    await IOUtils.writeJSON(report, {
      at: new Date().toISOString(),
      passed: checks.length - failed.length,
      failed,
      checks,
    });
  }

  async function annotate(attachment, type, rect, tags) {
    const item = new Zotero.Item("annotation");
    item.libraryID = attachment.libraryID;
    item.parentID = attachment.id;
    item.annotationType = type;
    item.annotationColor = "#ffd400";
    item.annotationPageLabel = "1";
    item.annotationSortIndex = "00000|000000|00000";
    item.annotationPosition = JSON.stringify(
      type === "ink"
        ? { pageIndex: 0, width: 2, paths: [[rect[0], rect[1], rect[2], rect[3]]] }
        : { pageIndex: 0, rects: [rect] },
    );
    for (const tag of tags) item.addTag(tag);
    await item.saveTx();
    return item;
  }

  function readerJSON(item) {
    return {
      key: item.key,
      type: item.annotationType,
      color: item.annotationColor,
      comment: item.annotationComment || "",
      pageLabel: item.annotationPageLabel,
      sortIndex: item.annotationSortIndex,
      position: JSON.parse(item.annotationPosition),
      tags: item.getTags().map((t) => ({ name: t.tag })),
    };
  }

  // Opens the Tools menu the way the menubar does, calls use(our item), and
  // closes the menu, which drops the command listener MenuManager added on opening.
  async function withToolsMenuItem(use) {
    const win = Zotero.getMainWindow();
    const popup = win.document.getElementById("menu_ToolsPopup");
    popup.dispatchEvent(new win.Event("popupshowing"));
    try {
      const item = popup.querySelector('[data-l10n-id="annotation-images-menu-update"]');
      return item ? await use(item) : null;
    } finally {
      popup.dispatchEvent(new win.Event("popuphidden"));
      await new Promise((resolve) => win.requestIdleCallback(resolve));
    }
  }

  function toolsMenuLabel() {
    return withToolsMenuItem(async (item) => {
      await item.ownerDocument.l10n.translateElements([item]);
      return item.getAttribute("label");
    }).then((label) => label ?? "missing");
  }

  // Returns the update's counts. The command event reaches the plugin a tick later.
  function clickToolsMenuItem(plugin) {
    return withToolsMenuItem(async (item) => {
      const before = plugin.work;
      item.doCommand();
      return (await until(() => plugin.work !== before)) ? plugin.work : null;
    });
  }

  async function until(test, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await test()) return true;
      await Zotero.Promise.delay(100);
    }
    return false;
  }

  function same(a, b) {
    return AnnotationImagesFolder.sameBytes(a, b);
  }

  // The colour at the centre of a PNG file, as [r, g, b], or null when there is
  // no file or it is not an image.
  async function color(path) {
    if (!(await IOUtils.exists(path))) return null;
    const win = Zotero.getMainWindow();
    const blob = new win.Blob([await IOUtils.read(path)], { type: "image/png" });
    const bitmap = await win.createImageBitmap(blob).catch(() => null);
    if (!bitmap) return null;
    const canvas = new win.OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const [r, g, b] = ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data;
    return [r, g, b];
  }

  function isColor(rgb, name) {
    if (!rgb) return false;
    const [r, g, b] = rgb;
    if (name === "red") return r > 180 && g < 80 && b < 80;
    if (name === "blue") return b > 180 && r < 80 && g < 80;
    return false;
  }

  async function solidPng(fill) {
    const win = Zotero.getMainWindow();
    const canvas = new win.OffscreenCanvas(8, 8);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 8, 8);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return new Uint8Array(await blob.arrayBuffer());
  }

  return { run };
})();
