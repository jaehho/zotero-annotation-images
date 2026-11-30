/* Live suite, run inside an isolated Zotero by scripts/live-test.sh, which arms
 * it and asserts on the JSON report it writes. It imports tests/fixtures/red-blue.pdf
 * (a 200x100 pt page: left half red, right half blue) and annotates it.
 */
"use strict";

var AnnotationImagesSelfTest = (() => {
  const PROJECTS_PREF = "extensions.zotero-annotation-images.projects";
  const FOLDERS_PREF = "extensions.zotero-annotation-images.folders";
  // scripts/live-test.sh starts Zotero with version 0.2's pref set to this.
  const OLD_FOLDERS = { "figure:old": "~/old-figures" };
  const RED = [10, 10, 90, 90]; // inside the red half, in PDF points
  const BLUE = [110, 10, 190, 90]; // inside the blue half
  // Two projects, each with its own tag and folder; `figure` alone is mapped to none.
  const TAG_A = "figure:a";
  const TAG_B = "figure:b";
  const TAG_C = "figure:c"; // the project paired with a collection

  async function run(plugin, { fixture, root, report }) {
    const checks = [];
    const ok = (name, pass, detail = "") => {
      checks.push({ name, pass: !!pass, detail: String(detail) });
      Zotero.debug(`Annotation Images selftest: ${pass ? "ok" : "FAIL"} ${name}`);
    };
    // Neither folder exists yet; their parent does.
    const folderA = PathUtils.join(root, "a");
    const folderB = PathUtils.join(root, "b");
    const fileA = (item) => PathUtils.join(folderA, item.key + ".png");
    const fileB = (item) => PathUtils.join(folderB, item.key + ".png");
    const folderC = PathUtils.join(root, "c");
    const fileC = (item) => PathUtils.join(folderC, item.key + ".png");
    const exists = (path) => IOUtils.exists(path);
    const gone = async (path) => !(await IOUtils.exists(path));
    // Long enough for the plugin's debounce timer to fire and queue its pass.
    const settle = async () => {
      await Zotero.Promise.delay(1000);
      await plugin.work;
    };

    try {
      ok(
        "0.2's folders pref moved into projects on startup",
        Zotero.Prefs.get(PROJECTS_PREF, true) ===
          JSON.stringify(Object.entries(OLD_FOLDERS).map(([tag, folder]) => ({ tag, folder }))) &&
          !Services.prefs.prefHasUserValue(FOLDERS_PREF),
        Zotero.Prefs.get(PROJECTS_PREF, true),
      );

      const label = await toolsMenuLabel();
      ok("Tools menu item", label === "Update Annotation Images", label);

      Zotero.Prefs.set(
        PROJECTS_PREF,
        JSON.stringify([
          { tag: TAG_A, folder: folderA },
          { tag: TAG_B, folder: folderB },
        ]),
        true,
      );
      const attachment = await Zotero.Attachments.importFromFile({
        file: fixture,
        libraryID: Zotero.Libraries.userLibraryID,
      });
      ok("fixture is a PDF attachment", attachment.isPDFAttachment());

      // A new annotation, as a sync delivers it: there is no cache image, so the plugin renders one.
      const a = await annotate(attachment, "image", RED, [TAG_A]);
      ok("tagged image written to its folder, folder created", await until(() => exists(fileA(a))));
      ok("file shows the red region", isColor(await color(fileA(a)), "red"), await color(fileA(a)));
      ok(
        "file equals Zotero's cache image",
        same(await IOUtils.read(fileA(a)), await IOUtils.read(Zotero.Annotations.getCacheImagePath(a))),
      );
      ok("not written to the other project's folder", await gone(fileB(a)));

      const b = await annotate(attachment, "image", BLUE, ["figure"]);
      const c = await annotate(attachment, "ink", RED, [TAG_A]);
      await settle();
      ok("image with an unmapped tag not written", (await gone(fileA(b))) && (await gone(fileB(b))));
      ok("tagged ink annotation not written", await gone(fileA(c)));

      // A moved rectangle, as a sync delivers it: Zotero deletes the cache image; the plugin renders again.
      a.annotationPosition = JSON.stringify({ pageIndex: 0, rects: [BLUE] });
      await a.saveTx();
      ok(
        "synced move replaces the file",
        await until(async () => isColor(await color(fileA(a)), "blue")),
        await color(fileA(a)),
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
        await until(async () => same(await IOUtils.read(fileA(a)), green)),
      );

      // A moved rectangle, as the user drags it in the reader: the reader saves the new
      // position, then renders the region and saves the image as a separate change.
      const reader = await Zotero.Reader.open(attachment.id);
      await reader._initPromise;
      const view = reader._internalReader._primaryView;
      await view.initializedPromise;
      await until(() => !!view._pdfRenderer);
      const annotations = reader._internalReader._annotationManager;
      await until(() => annotations._annotations.some((x) => x.id === a.key));
      await Zotero.Promise.delay(1000);
      annotations.updateAnnotations(
        Components.utils.cloneInto(
          [{ id: a.key, position: { pageIndex: 0, rects: [BLUE] }, sortIndex: a.annotationSortIndex }],
          reader._iframeWindow,
        ),
      );
      ok(
        "move in the reader replaces the file",
        await until(async () => isColor(await color(fileA(a)), "blue")),
        await color(fileA(a)),
      );
      Zotero.getMainWindow().Zotero_Tabs.close(reader.tabID);

      // The same move with a reader on screen, which renders the region itself: it saves the
      // position at once and its image about a second later, in a second save that changes no
      // field and so sends no notifier event. The file must end as the reader's image.
      const moved = new Zotero.Notifier.Queue();
      await Zotero.Annotations.saveFromJSON(
        attachment,
        { ...readerJSON(a), position: { pageIndex: 0, rects: [RED] } },
        { notifierQueue: moved },
      );
      await Zotero.Notifier.commit(moved);
      await Zotero.Promise.delay(1000);
      const magenta = await solidPng("rgb(200, 0, 200)");
      await Zotero.Annotations.saveCacheImage(a, new (Zotero.getMainWindow().Blob)([magenta]));
      ok(
        "reader's image saved after the move is copied",
        await until(async () => same(await IOUtils.read(fileA(a)), magenta)),
        await color(fileA(a)),
      );

      a.addTag(TAG_B);
      await a.saveTx();
      ok("second project's tag: written to both folders", await until(() => exists(fileB(a))));
      a.removeTag(TAG_A);
      await a.saveTx();
      ok("first tag removed: removed from its folder", await until(() => gone(fileA(a))));
      ok("first tag removed: kept in the other folder", await exists(fileB(a)));
      a.addTag(TAG_A);
      await a.saveTx();
      ok("tag added back: file written", await until(() => exists(fileA(a))));

      await Zotero.Items.trashTx([a.id]);
      ok(
        "trashed: removed from both folders",
        await until(async () => (await gone(fileA(a))) && (await gone(fileB(a)))),
      );
      a.deleted = false;
      await a.saveTx();
      ok(
        "restored from trash: written to both folders",
        await until(async () => (await exists(fileA(a))) && (await exists(fileB(a)))),
      );

      await a.eraseTx();
      ok(
        "deleted: removed from both folders",
        await until(async () => (await gone(fileA(a))) && (await gone(fileB(a)))),
      );

      // Tools → Update Annotation Images, after changes the plugin missed.
      const d = await annotate(attachment, "image", RED, [TAG_A]);
      const e = await annotate(attachment, "image", BLUE, [TAG_A, TAG_B]);
      await until(async () => (await exists(fileA(d))) && (await exists(fileA(e))) && (await exists(fileB(e))));
      await settle();
      await IOUtils.remove(fileA(d));
      await IOUtils.write(fileA(e), new Uint8Array([1, 2, 3]));
      const strays = [PathUtils.join(folderA, "22222222.png"), PathUtils.join(folderB, d.key + ".png")];
      const kept = ["notes.png", "README.md", "abcdefgh.png"].map((name) => PathUtils.join(folderA, name));
      for (const path of [...strays, ...kept]) await IOUtils.writeUTF8(path, "x");
      const counts = await clickToolsMenuItem(plugin);
      ok(
        "update counts",
        counts?.written === 2 && counts.unchanged === 1 && counts.removed === 2 && counts.unrendered === 0,
        JSON.stringify(counts),
      );
      ok("update restored a missing file", isColor(await color(fileA(d)), "red"));
      ok("update rewrote a wrong file", isColor(await color(fileA(e)), "blue"));
      let straysGone = true;
      for (const path of strays) straysGone &&= await gone(path);
      ok("update removed <key>.png files no tag of that folder has", straysGone);
      let allKept = true;
      for (const path of kept) allKept &&= await exists(path);
      ok("update kept other files", allKept);

      // A PDF that is not downloaded (file sync on demand): no image, the last file stays.
      const remote = await Zotero.Attachments.importFromFile({
        file: fixture,
        libraryID: Zotero.Libraries.userLibraryID,
      });
      await IOUtils.remove(await remote.getFilePathAsync());
      const g = await annotate(remote, "image", RED, [TAG_A]);
      await settle();
      ok("PDF not downloaded: no file", await gone(fileA(g)));
      const remoteCounts = await plugin.updateAll();
      ok(
        "PDF not downloaded: update counts it",
        remoteCounts?.unrendered === 1 && remoteCounts.unchanged === 3,
        JSON.stringify(remoteCounts),
      );

      await pairing({ plugin, attachment, fixture, root, folderC, fileC, ok, settle });

      Zotero.Prefs.set(PROJECTS_PREF, "{not json", true);
      const f = await annotate(attachment, "image", RED, [TAG_A]);
      await settle();
      ok("invalid projects pref: nothing written", await gone(fileA(f)));
      ok("invalid projects pref: update stops", (await plugin.updateAll()) === null);
      Zotero.Prefs.set(PROJECTS_PREF, "[]", true);
      ok("empty projects pref: update stops", (await plugin.updateAll()) === null);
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

  // Settings → Annotation Images, driven through the pane: a third project paired with a
  // collection that has a subcollection. plugin.confirm stands in for the modal prompt.
  async function pairing({ plugin, fixture, root, folderC, fileC, ok, settle }) {
    const libraryID = Zotero.Libraries.userLibraryID;
    const paired = new Zotero.Collection({ libraryID, name: "Paired" });
    await paired.saveTx();
    const sub = new Zotero.Collection({ libraryID, name: "Sub", parentID: paired.id });
    await sub.saveTx();
    const inSub = await Zotero.Attachments.importFromFile({ file: fixture, libraryID, collections: [sub.id] });
    const p1 = await annotate(inSub, "image", RED, []);
    const p2 = await annotate(inSub, "image", BLUE, []);
    const ink = await annotate(inSub, "ink", RED, []);
    const tagged = await annotate(inSub, "image", RED, [TAG_C]);

    const paneID = Zotero.PreferencePanes.pluginPanes.find((pane) => pane.pluginID === plugin.id)?.id;
    ok("settings pane registered", !!paneID);
    const before = plugin.pane;
    const win = Zotero.Utilities.Internal.openPreferences(paneID);
    try {
      ok("settings pane opens", await until(() => plugin.pane && plugin.pane !== before));
      const pane = plugin.pane;
      ok("pane lists the projects", pane.rows.map((row) => row.tag.value).join(" ") === `${TAG_A} ${TAG_B}`);

      pane.add.doCommand();
      const row = pane.rows.at(-1);
      const edit = async (input, value) => {
        input.value = value;
        input.dispatchEvent(new win.Event("change"));
        await Zotero.Promise.delay(100);
      };
      // Picks a collection as a person does: a click opens the menu, then a click on the item.
      const pick = async (menulist, value) => {
        const r = menulist.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        const shown = new Promise((resolve) => menulist.menupopup.addEventListener("popupshown", resolve, { once: true }));
        win.windowUtils.sendMouseEvent("mousedown", x, y, 0, 1, 0);
        win.windowUtils.sendMouseEvent("mouseup", x, y, 0, 1, 0);
        const opened = await Promise.race([shown.then(() => true), Zotero.Promise.delay(2000).then(() => false)]);
        if (!opened) return false;
        const chosen = new Promise((resolve) => menulist.addEventListener("command", resolve, { once: true }));
        menulist.menupopup.activateItem(menulist.menupopup.querySelector(`menuitem[value="${value}"]`));
        await chosen;
        await Zotero.Promise.delay(100);
        return true;
      };
      // Better BibTeX's pane has a <popupset>; once loaded, it stays in this window, hidden.
      const hiddenPopupset = win.document.createXULElement("vbox");
      hiddenPopupset.hidden = true;
      hiddenPopupset.append(win.document.createXULElement("popupset"));
      win.document.documentElement.prepend(hiddenPopupset);

      await edit(row.tag, TAG_C);
      await edit(row.folder, folderC);
      ok(
        "new project saved",
        JSON.parse(Zotero.Prefs.get(PROJECTS_PREF, true)).some((p) => p.tag === TAG_C && p.folder === folderC),
      );
      ok("new project's tagged image written", await until(() => IOUtils.exists(fileC(tagged))));

      let asked = null;
      plugin.confirm = (_win, text) => {
        asked = text;
        return false;
      };
      ok("collection menu opens on a click, beside a hidden popupset", await pick(row.collection, `${libraryID}/${paired.key}`));
      ok("pairing asks with the count", /\b2 area annotations\b/.test((asked ?? "").replace(/[\u2068\u2069]/g, "")), asked);
      ok(
        "declined: collection reset, nothing tagged",
        row.collection.value === "" && row.collection.selectedIndex === 0 && !p1.hasTag(TAG_C) &&
          !JSON.parse(Zotero.Prefs.get(PROJECTS_PREF, true)).some((p) => p.collection),
      );

      plugin.confirm = () => true;
      await pick(row.collection, `${libraryID}/${paired.key}`);
      ok("accepted: subcollection's image annotations tagged", await until(() => p1.hasTag(TAG_C) && p2.hasTag(TAG_C)));
      ok("accepted: ink not tagged", !ink.hasTag(TAG_C));
      ok("accepted: their images written", await until(async () => (await IOUtils.exists(fileC(p1))) && (await IOUtils.exists(fileC(p2)))));
      ok(
        "pairing saved",
        JSON.parse(Zotero.Prefs.get(PROJECTS_PREF, true)).some((p) => p.collection === `${libraryID}/${paired.key}`),
      );

      const created = await annotate(inSub, "image", BLUE, []);
      ok("new annotation in a paired collection tagged", await until(() => created.hasTag(TAG_C)));
      ok("new annotation's image written", await until(() => IOUtils.exists(fileC(created))));

      const outside = await Zotero.Attachments.importFromFile({ file: fixture, libraryID });
      const joiner = await annotate(outside, "image", RED, []);
      await settle();
      ok("annotation outside the collection not tagged", !joiner.hasTag(TAG_C));
      outside.addToCollection(paired.id);
      await outside.saveTx();
      ok("item joining the collection: annotations tagged", await until(() => joiner.hasTag(TAG_C)));
      ok("item joining the collection: image written", await until(() => IOUtils.exists(fileC(joiner))));

      p1.removeTag(TAG_C);
      await p1.saveTx();
      ok("tag removed by hand: file removed", await until(async () => !(await IOUtils.exists(fileC(p1)))));
      await settle();
      ok("tag removed by hand: stays removed", !p1.hasTag(TAG_C));
      outside.removeFromCollection(paired.id);
      await outside.saveTx();
      await settle();
      ok("item leaving the collection keeps its tags", joiner.hasTag(TAG_C));

      row.remove.click();
      ok("removed project dropped from the pref", !Zotero.Prefs.get(PROJECTS_PREF, true).includes(TAG_C));
      await settle();
      ok("removed project's folder keeps its files", await IOUtils.exists(fileC(p2)));
    } finally {
      delete plugin.confirm;
      win.close();
    }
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
