/* Keeps every image annotation that carries a project's tag as <annotationKey>.png
 * in that project's folder, and tags the image annotations of a project's paired
 * collection (the projects pref, edited in Settings → Annotation Images).
 *
 * Zotero keeps a rendered PNG of each image annotation in
 * <data dir>/cache/library/<key>.png and deletes it when the rectangle changes
 * (Zotero.Item#_saveData). The reader renders a new one right after an edit in
 * this window; an edit that arrives by sync is rendered only on request, so the
 * plugin asks Zotero.PDFWorker.renderAttachmentAnnotations for any image that
 * is missing, then copies the cache file into each folder the annotation belongs in.
 */
"use strict";

const PROJECTS_PREF = "extensions.zotero-annotation-images.projects";
// Version 0.2's tag -> folder object, moved into PROJECTS_PREF once on startup.
const FOLDERS_PREF = "extensions.zotero-annotation-images.folders";
// Annotations tagged per transaction when a collection is paired, so a large
// collection does not hold the database in one long transaction.
const TAG_BATCH = 50;
// Coalesces the events of one change (item add/modify, item-tag, the render's
// own modify) into one pass.
const SETTLE_MS = 250;
const F = AnnotationImagesFolder;

function log(msg) {
  Zotero.debug(`Annotation Images: ${msg}`);
}

class AnnotationImagesPlugin {
  constructor({ id, rootURI }) {
    this.id = id;
    this.rootURI = rootURI;
    this.pending = new Map(); // annotation key -> item ID, or null once deleted
    this.timer = null;
    this.work = Promise.resolve();
    this.observerID = null;
    this.menuID = null;
    this.saveCacheImage = null;
    this.pane = null;
  }

  start() {
    this.migrateFolders();
    this.observerID = Zotero.Notifier.registerObserver(
      this,
      ["item", "item-tag", "collection-item"],
      "annotationImages",
    );
    this.hookCacheImages();
    void Zotero.PreferencePanes.register({
      pluginID: this.id,
      src: this.rootURI + "preferences.xhtml",
      stylesheets: [this.rootURI + "preferences.css"],
    });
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
    this.unhookCacheImages();
  }

  // The reader saves the image of a moved rectangle about a second after the move, in a save
  // that changes no field and so sends no notifier event; only this call marks the moment the
  // final image exists. Zotero has no event for it, so the plugin wraps the call.
  hookCacheImages() {
    const original = Zotero.Annotations.saveCacheImage;
    const plugin = this;
    const hooked = async function (annotation, blob) {
      const file = await original.call(this, annotation, blob);
      if (plugin.saveCacheImage === hooked) {
        const id = Zotero.Items.getIDFromLibraryAndKey(annotation.libraryID, annotation.key);
        if (id) plugin.schedule(annotation.key, id);
      }
      return file;
    };
    hooked.original = original;
    Zotero.Annotations.saveCacheImage = hooked;
    this.saveCacheImage = hooked;
  }

  // Restores the original only if no one wrapped it after us; otherwise our wrapper
  // stays in the chain and does nothing once this.saveCacheImage no longer points to it.
  unhookCacheImages() {
    const hooked = this.saveCacheImage;
    this.saveCacheImage = null;
    if (hooked && Zotero.Annotations.saveCacheImage === hooked) {
      Zotero.Annotations.saveCacheImage = hooked.original;
    }
  }

  // Called by preferences.xhtml when Settings shows the pane.
  initPane(root) {
    this.pane = new AnnotationImagesPane(this, root);
    this.pane.init();
  }

  confirm(win, text) {
    return Services.prompt.confirm(win, "Annotation Images", text);
  }

  addToWindow(win) {
    win.MozXULElement.insertFTLIfNeeded("annotation-images.ftl");
  }

  removeFromWindow(win) {
    win.document.querySelector('[href="annotation-images.ftl"]')?.remove();
  }

  // -- prefs ---------------------------------------------------------------

  migrateFolders() {
    if (Services.prefs.prefHasUserValue(PROJECTS_PREF) || !Services.prefs.prefHasUserValue(FOLDERS_PREF)) return;
    try {
      const projects = F.projectsFromFolders(Zotero.Prefs.get(FOLDERS_PREF, true));
      Zotero.Prefs.set(PROJECTS_PREF, JSON.stringify(projects), true);
      Zotero.Prefs.clear(FOLDERS_PREF, true);
      log(`moved ${FOLDERS_PREF} into ${PROJECTS_PREF}`);
    } catch (e) {
      log(`left ${FOLDERS_PREF} alone: ${e.message}`);
    }
  }

  // The projects pref with absolute folders, or null when it is not valid JSON of
  // that shape. Folders need not exist yet.
  projects() {
    const pref = Zotero.Prefs.get(PROJECTS_PREF, true);
    let projects;
    try {
      projects = F.parseProjects(pref, Services.dirsvc.get("Home", Ci.nsIFile).path);
    } catch (e) {
      log(`${PROJECTS_PREF} is ${e.message}: ${pref}`);
      return null;
    }
    return projects.filter(({ folder }) => {
      if (PathUtils.isAbsolute(folder)) return true;
      log(`skipping ${folder}: not an absolute path`);
      return false;
    });
  }

  // The projects as a Map of folder -> Set of tags, or null when the pref is invalid.
  folders() {
    const projects = this.projects();
    return projects && F.foldersOf(projects);
  }

  wanted(item, tags) {
    return (
      item.isAnnotation() &&
      item.annotationType === "image" &&
      !item.deleted &&
      item.getTags().some(({ tag }) => tags.has(tag))
    );
  }

  // -- notifier ------------------------------------------------------------

  notify(event, type, ids, extraData) {
    if (type === "collection-item") {
      if (event !== "add") return;
      // collection-item IDs are "<collectionID>-<itemID>"
      const joined = ids.map((id) => String(id).split("-").map(Number));
      void this.enqueue(() => this.tagJoined(joined));
      return;
    }
    if (type === "item" && event === "add") {
      const added = Zotero.Items.get(ids).filter((item) => item?.isAnnotation());
      if (added.length) void this.enqueue(() => this.tagCreated(added));
    }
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
    const folders = this.folders();
    if (!folders?.size) return;
    for (const [key, itemID] of batch) {
      const item = itemID && Zotero.Items.get(itemID);
      try {
        const targets = new Set(
          [...folders].filter(([, tags]) => item && this.wanted(item, tags)).map(([folder]) => folder),
        );
        const bytes = targets.size ? await this.cacheImage(item) : null;
        for (const folder of folders.keys()) {
          if (!targets.has(folder)) await this.remove(key, folder);
          else if (bytes) await this.write(key, bytes, folder);
        }
      } catch (e) {
        Zotero.logError(e);
      }
    }
  }

  // -- files ---------------------------------------------------------------

  // The annotation's cache image, rendered first if Zotero has none, or null
  // when it cannot be rendered (no local PDF).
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

  // Returns "written" or "unchanged". The folder is created if its parent exists.
  async write(key, bytes, folder) {
    await IOUtils.makeDirectory(folder, { createAncestors: false, ignoreExisting: true });
    const dest = PathUtils.join(folder, key + ".png");
    if ((await IOUtils.exists(dest)) && F.sameBytes(await IOUtils.read(dest), bytes)) return "unchanged";
    await IOUtils.write(dest, bytes, { tmpPath: dest + ".part" });
    log(`wrote ${dest}`);
    return "written";
  }

  async remove(key, folder) {
    const path = PathUtils.join(folder, key + ".png");
    if (!(await IOUtils.exists(path))) return false;
    await IOUtils.remove(path);
    log(`removed ${path}`);
    return true;
  }

  // -- paired collections ----------------------------------------------------

  // The projects whose paired collection is collectionID or one of its ancestors.
  projectsPairedWith(projects, collectionID) {
    const lineage = new Set();
    for (let c = Zotero.Collections.get(collectionID); c; c = c.parentID && Zotero.Collections.get(c.parentID)) {
      lineage.add(c.id);
    }
    return projects.filter(({ collection }) => {
      const paired = collection && Zotero.Collections.getByLibraryAndKey(collection.libraryID, collection.key);
      return paired && lineage.has(paired.id);
    });
  }

  // The image annotations, not in the trash, of a top-level item's attachments
  // (or of the item itself when it is an attachment).
  imageAnnotationsOf(item) {
    const attachments = item.isRegularItem() ? Zotero.Items.get(item.getAttachments()) : [item];
    return attachments
      .filter((attachment) => attachment?.isFileAttachment() && attachment.getAnnotations)
      .flatMap((attachment) => attachment.getAnnotations())
      .filter((annotation) => annotation.annotationType === "image" && !annotation.deleted);
  }

  // The image annotations in a collection and its subcollections that lack the tag.
  untaggedInCollection(collection, tag) {
    const collections = [collection, ...Zotero.Collections.getByParent(collection.id, true)];
    const annotations = new Map();
    for (const c of collections) {
      for (const item of c.getChildItems()) {
        if (item.deleted) continue;
        for (const annotation of this.imageAnnotationsOf(item)) {
          if (annotation.isEditable() && !annotation.hasTag(tag)) annotations.set(annotation.id, annotation);
        }
      }
    }
    return [...annotations.values()];
  }

  // Adds the tag to each annotation; the notifier events that follow write the files.
  async tagAll(annotations, tag) {
    for (let i = 0; i < annotations.length; i += TAG_BATCH) {
      await Zotero.DB.executeTransaction(async () => {
        for (const annotation of annotations.slice(i, i + TAG_BATCH)) {
          if (annotation.addTag(tag)) await annotation.save();
        }
      });
    }
    log(`tagged ${annotations.length} annotation(s) ${tag}`);
  }

  // New image annotations get the tags of the projects paired with a collection
  // their item is in.
  async tagCreated(annotations) {
    const projects = this.projects()?.filter((project) => project.collection);
    if (!projects?.length) return;
    for (const annotation of annotations) {
      if (annotation.annotationType !== "image" || annotation.deleted || !annotation.isEditable()) continue;
      const attachment = annotation.parentItem;
      const top = attachment?.parentItem || attachment;
      if (!top) continue;
      const tags = new Set(
        top.getCollections().flatMap((id) => this.projectsPairedWith(projects, id).map((p) => p.tag)),
      );
      const missing = [...tags].filter((tag) => !annotation.hasTag(tag));
      if (!missing.length) continue;
      for (const tag of missing) annotation.addTag(tag);
      await annotation.saveTx();
      log(`tagged new ${annotation.key} ${missing.join(", ")}`);
    }
  }

  // An item that joins a paired collection gets the project's tag on its image annotations.
  async tagJoined(joined) {
    const projects = this.projects()?.filter((project) => project.collection);
    if (!projects?.length) return;
    for (const [collectionID, itemID] of joined) {
      const item = Zotero.Items.get(itemID);
      if (!item || item.deleted) continue;
      for (const { tag } of this.projectsPairedWith(projects, collectionID)) {
        const untagged = this.imageAnnotationsOf(item).filter((a) => a.isEditable() && !a.hasTag(tag));
        if (untagged.length) await this.tagAll(untagged, tag);
      }
    }
  }

  // -- Tools → Update Annotation Images -----------------------------------

  updateAll() {
    return this.enqueue(() => this.reconcile());
  }

  // Writes every wanted annotation into its folders and removes <key>.png files
  // that belong to none, for backfill and for changes made while the plugin was off.
  async reconcile() {
    const progress = new Zotero.ProgressWindow({ closeOnClick: true });
    progress.changeHeadline("Annotation Images");
    const line = new progress.ItemProgress(null, "Finding tagged image annotations…");
    progress.show();

    const folders = this.folders();
    if (!folders?.size) {
      line.setError();
      line.setText(
        folders
          ? "Add a project in Settings → Annotation Images first."
          : `${PROJECTS_PREF} is not a JSON array of projects.`,
      );
      progress.startCloseTimer(10000);
      return null;
    }

    const items = await this.taggedImages(new Set([...folders.values()].flatMap((tags) => [...tags])));
    const counts = { written: 0, unchanged: 0, unrendered: 0, removed: 0 };
    for (const [i, item] of items.entries()) {
      line.setText(`Writing ${i + 1} of ${items.length}`);
      line.setProgress((100 * i) / items.length);
      const bytes = await this.cacheImage(item);
      for (const [folder, tags] of folders) {
        if (!this.wanted(item, tags)) continue;
        counts[bytes ? await this.write(item.key, bytes, folder) : "unrendered"]++;
      }
    }

    const isKey = (key) => Zotero.Utilities.isValidObjectKey(key);
    for (const [folder, tags] of folders) {
      if (!(await IOUtils.exists(folder))) continue;
      const keys = new Set(items.filter((item) => this.wanted(item, tags)).map((item) => item.key));
      const names = (await IOUtils.getChildren(folder)).map((path) => PathUtils.filename(path));
      for (const name of F.strayFiles(names, keys, isKey)) {
        await IOUtils.remove(PathUtils.join(folder, name));
        counts.removed++;
      }
    }

    line.setProgress(100);
    let text = `${counts.written} written, ${counts.unchanged} unchanged, ${counts.removed} removed`;
    if (counts.unrendered) text += `, ${counts.unrendered} without an image (PDF not downloaded?)`;
    line.setText(text);
    progress.startCloseTimer(counts.unrendered ? 12000 : 5000);
    log(`update: ${text}`);
    return counts;
  }

  // Image annotations, in any library, that carry one of the tags.
  async taggedImages(tags) {
    const items = new Map();
    for (const tag of tags) {
      const tagID = Zotero.Tags.getID(tag);
      if (!tagID) continue;
      for (const { libraryID } of Zotero.Libraries.getAll()) {
        for (const item of Zotero.Items.get(await Zotero.Tags.getTagItems(libraryID, tagID))) {
          if (item && this.wanted(item, tags)) items.set(item.id, item);
        }
      }
    }
    return [...items.values()];
  }
}
