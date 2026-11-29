/* Keeps every image annotation that carries a tag as <annotationKey>.png in a folder.
 *
 * Zotero keeps a rendered PNG of each image annotation in
 * <data dir>/cache/library/<key>.png and deletes it when the rectangle changes
 * (Zotero.Item#_saveData). The reader renders a new one right after an edit in
 * this window; an edit that arrives by sync is rendered only on request, so the
 * plugin asks Zotero.PDFWorker.renderAttachmentAnnotations for any image that
 * is missing, then copies the cache file into the folder.
 */
"use strict";

const PREF = "extensions.zotero-annotation-images.";
// Coalesces the events of one change (item add/modify, item-tag, the render's
// own modify) into one pass.
const SETTLE_MS = 250;
const F = AnnotationImagesFolder;

function log(msg) {
  Zotero.debug(`Annotation Images: ${msg}`);
}

class AnnotationImagesPlugin {
  constructor({ id }) {
    this.id = id;
    this.pending = new Map(); // annotation key -> item ID, or null once deleted
    this.timer = null;
    this.work = Promise.resolve();
    this.observerID = null;
    this.menuID = null;
  }

  start() {
    this.observerID = Zotero.Notifier.registerObserver(this, ["item", "item-tag"], "annotationImages");
    this.menuID = Zotero.MenuManager.registerMenu({
      menuID: "annotation-images-update",
      pluginID: this.id,
      target: "main/menubar/tools",
      menus: [
        {
          menuType: "menuitem",
          l10nID: "annotation-images-menu-update",
          onCommand: () => void this.updateAll(),
        },
      ],
    });
  }

  stop() {
    clearTimeout(this.timer);
    Zotero.Notifier.unregisterObserver(this.observerID);
    Zotero.MenuManager.unregisterMenu(this.menuID);
  }

  addToWindow(win) {
    win.MozXULElement.insertFTLIfNeeded("annotation-images.ftl");
  }

  removeFromWindow(win) {
    win.document.querySelector('[href="annotation-images.ftl"]')?.remove();
  }

  // -- prefs ---------------------------------------------------------------

  tag() {
    return Zotero.Prefs.get(PREF + "tag", true);
  }

  // The folder pref as an absolute path, or null when unset or relative. The
  // folder itself need not exist yet.
  folder() {
    const pref = Zotero.Prefs.get(PREF + "folder", true);
    const path = F.folderPath(pref, Services.dirsvc.get("Home", Ci.nsIFile).path);
    if (path && !PathUtils.isAbsolute(path)) {
      log(`folder pref is not an absolute path: ${pref}`);
      return null;
    }
    return path;
  }

  wanted(item) {
    return (
      item.isAnnotation() && item.annotationType === "image" && !item.deleted && item.hasTag(this.tag())
    );
  }

  // -- notifier ------------------------------------------------------------

  notify(event, type, ids, extraData) {
    if (type === "item" && event === "delete") {
      for (const id of ids) {
        const key = extraData?.[id]?.key;
        if (key) this.schedule(key, null);
      }
      return;
    }
    if (type === "item" && !["add", "modify", "trash", "refresh"].includes(event)) return;
    for (const id of ids) {
      // item-tag IDs are "<itemID>-<tagID>"
      const itemID = type === "item-tag" ? parseInt(String(id).split("-")[0]) : id;
      const item = Zotero.Items.get(itemID);
      if (item?.isAnnotation()) this.schedule(item.key, item.id);
    }
  }

  schedule(key, itemID) {
    this.pending.set(key, itemID);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.enqueue(() => this.drain()), SETTLE_MS);
  }

  // One task at a time, so a menu update and a notifier pass never interleave.
  enqueue(task) {
    const next = this.work.then(task);
    this.work = next.catch((e) => Zotero.logError(e));
    return next;
  }

  async drain() {
    const batch = [...this.pending];
    this.pending.clear();
    for (const [key, itemID] of batch) {
      const item = itemID && Zotero.Items.get(itemID);
      try {
        if (item && this.wanted(item)) await this.write(item);
        else await this.remove(key);
      } catch (e) {
        Zotero.logError(e);
      }
    }
  }

  // -- files ---------------------------------------------------------------

  // Copies the annotation's cache image into the folder, rendering it first if
  // Zotero has none. Returns "written", "unchanged", "unrendered" or "no-folder".
  async write(item) {
    const folder = this.folder();
    if (!folder) return "no-folder";
    const bytes = await this.cacheImage(item);
    if (!bytes) return "unrendered";
    await IOUtils.makeDirectory(folder, { createAncestors: false, ignoreExisting: true });
    const dest = PathUtils.join(folder, item.key + ".png");
    if ((await IOUtils.exists(dest)) && F.sameBytes(await IOUtils.read(dest), bytes)) return "unchanged";
    await IOUtils.write(dest, bytes, { tmpPath: dest + ".part" });
    log(`wrote ${dest}`);
    return "written";
  }

  async cacheImage(item) {
    const path = Zotero.Annotations.getCacheImagePath(item);
    if (!(await IOUtils.exists(path))) {
      const attachment = item.parentItem;
      if (!attachment?.isPDFAttachment()) return null;
      try {
        // Renders only the attachment's image and ink annotations that have no
        // cache image; returns 0 without reading anything when the PDF is not local.
        await Zotero.PDFWorker.renderAttachmentAnnotations(attachment.id);
      } catch (e) {
        log(`render ${item.key}: ${e}`);
        return null;
      }
      if (!(await IOUtils.exists(path))) {
        log(`no image for ${item.key} (is the PDF downloaded?)`);
        return null;
      }
    }
    return IOUtils.read(path);
  }

  async remove(key) {
    const folder = this.folder();
    if (!folder) return false;
    const path = PathUtils.join(folder, key + ".png");
    if (!(await IOUtils.exists(path))) return false;
    await IOUtils.remove(path);
    log(`removed ${path}`);
    return true;
  }

  // -- Tools → Update Annotation Images -----------------------------------

  updateAll() {
    return this.enqueue(() => this.reconcile());
  }

  // Writes every wanted annotation and removes <key>.png files that belong to
  // none, for backfill and for changes made while the plugin was off.
  async reconcile() {
    const progress = new Zotero.ProgressWindow({ closeOnClick: true });
    progress.changeHeadline("Annotation Images");
    const line = new progress.ItemProgress(null, "Finding tagged image annotations…");
    progress.show();

    const folder = this.folder();
    if (!folder) {
      line.setError();
      line.setText(`Set ${PREF}folder in the Config Editor first.`);
      progress.startCloseTimer(8000);
      return null;
    }

    const items = await this.wantedItems();
    const counts = { written: 0, unchanged: 0, unrendered: 0, removed: 0 };
    for (const [i, item] of items.entries()) {
      line.setText(`Writing ${i + 1} of ${items.length}`);
      line.setProgress((100 * i) / items.length);
      counts[await this.write(item)]++;
    }

    const wantedKeys = new Set(items.map((item) => item.key));
    const names = (await IOUtils.exists(folder))
      ? (await IOUtils.getChildren(folder)).map((path) => PathUtils.filename(path))
      : [];
    for (const name of F.strayFiles(names, wantedKeys, (key) => Zotero.Utilities.isValidObjectKey(key))) {
      await IOUtils.remove(PathUtils.join(folder, name));
      counts.removed++;
    }

    line.setProgress(100);
    let text = `${counts.written} written, ${counts.unchanged} unchanged, ${counts.removed} removed`;
    if (counts.unrendered) text += `, ${counts.unrendered} without an image (PDF not downloaded?)`;
    line.setText(text);
    progress.startCloseTimer(counts.unrendered ? 12000 : 5000);
    log(`update: ${text}`);
    return counts;
  }

  async wantedItems() {
    const tagID = Zotero.Tags.getID(this.tag());
    if (!tagID) return [];
    const items = [];
    for (const { libraryID } of Zotero.Libraries.getAll()) {
      const ids = await Zotero.Tags.getTagItems(libraryID, tagID);
      items.push(...Zotero.Items.get(ids).filter((item) => item && this.wanted(item)));
    }
    return items;
  }
}
