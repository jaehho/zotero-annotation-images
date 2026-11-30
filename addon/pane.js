/* Settings → Annotation Images: one row per project, with its tag, folder and paired
 * collection. Every change is saved at once; pairing a collection, or changing a paired
 * project's tag, first asks before tagging the annotations already there. */
"use strict";

const HTML_NS = "http://www.w3.org/1999/xhtml";

class AnnotationImagesPane {
  constructor(plugin, root) {
    this.plugin = plugin;
    this.doc = root.ownerDocument;
    this.win = this.doc.defaultView;
    this.grid = root.querySelector("#annotation-images-projects");
    this.error = root.querySelector("#annotation-images-error");
    this.add = root.querySelector("#annotation-images-add");
    this.home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    this.rows = [];
    this.pref = null;
  }

  init() {
    this.pref = Zotero.Prefs.get(PROJECTS_PREF, true) || "[]";
    let projects;
    try {
      projects = JSON.parse(this.pref);
      if (!Array.isArray(projects)) throw new Error("not a JSON array");
    } catch (e) {
      // Saving from this page would overwrite what the user wrote by hand.
      this.doc.l10n.setAttributes(this.error, "annotation-images-pane-invalid", { error: e.message });
      this.error.hidden = false;
      this.add.disabled = true;
      return;
    }
    this.add.addEventListener("command", () => this.addRow({}).tag.focus());
    for (const project of projects) this.addRow(project);
    if (!projects.length) this.addRow({});
  }

  element(name, props = {}) {
    return Object.assign(this.doc.createElementNS(HTML_NS, name), props);
  }

  addRow(project) {
    const row = {
      tag: this.element("input", { type: "text", placeholder: "fig:thesis", value: project.tag ?? "" }),
      folder: this.element("input", {
        type: "text",
        placeholder: "~/projects/thesis/figures",
        value: project.folder ?? "",
      }),
      choose: this.element("button"),
      collection: this.collectionMenu(project.collection ?? ""),
      remove: this.element("button"),
    };
    this.doc.l10n.setAttributes(row.choose, "annotation-images-pane-choose");
    this.doc.l10n.setAttributes(row.remove, "annotation-images-pane-remove");
    for (const input of [row.tag, row.folder]) input.addEventListener("change", () => void this.changed(row));
    row.collection.addEventListener("command", () => void this.changed(row));
    row.choose.addEventListener("click", () => void this.chooseFolder(row));
    row.remove.addEventListener("click", () => this.removeRow(row));
    this.grid.append(row.tag, row.folder, row.choose, row.collection, row.remove);
    // After the append: the menulist picks its item when it connects, and falls back to None
    // when the paired collection no longer exists.
    row.saved = this.values(row);
    this.rows.push(row);
    return row;
  }

  // Collections of every editable library, indented under their library's name. This is a
  // XUL menulist, as in Zotero's own settings, because an HTML <select> here opens its list
  // inside the window's first <popupset>: once Better BibTeX's pane, which has one, is loaded
  // and hidden, the list can no longer open.
  collectionMenu(value) {
    const menulist = this.xul("menulist", { value });
    const popup = menulist.appendChild(this.xul("menupopup"));
    const none = popup.appendChild(this.xul("menuitem", { value: "" }));
    this.doc.l10n.setAttributes(none, "annotation-images-pane-no-collection");
    for (const library of Zotero.Libraries.getAll()) {
      if (!library.editable || !["user", "group"].includes(library.libraryType)) continue;
      const collections = Zotero.Collections.getByLibrary(library.libraryID, true);
      if (!collections.length) continue;
      popup.append(this.xul("menucaption", { label: library.name }));
      for (const c of collections) {
        const indent = "\u2003".repeat(c.level || 0);
        popup.append(this.xul("menuitem", { value: `${c.libraryID}/${c.key}`, label: indent + c.name }));
      }
    }
    return menulist;
  }

  xul(name, attributes = {}) {
    const element = this.doc.createXULElement(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  }

  values(row) {
    return { tag: row.tag.value.trim(), folder: row.folder.value.trim(), collection: row.collection.value };
  }

  restore(row, { tag, folder, collection }) {
    row.tag.value = tag;
    row.folder.value = folder;
    row.collection.value = collection;
  }

  async changed(row) {
    const now = this.values(row);
    const before = row.saved;
    let untagged = [];
    const pairing = now.tag && now.folder && now.collection;
    if (pairing && (now.collection !== before.collection || now.tag !== before.tag)) {
      const [libraryID, key] = now.collection.split("/");
      const collection = Zotero.Collections.getByLibraryAndKey(Number(libraryID), key);
      untagged = collection ? this.plugin.untaggedInCollection(collection, now.tag) : [];
      if (untagged.length) {
        const text = await this.doc.l10n.formatValue("annotation-images-pane-confirm", {
          count: untagged.length,
          collection: collection.name,
          tag: now.tag,
          folder: now.folder,
        });
        if (!(await this.plugin.confirm(this.win, text))) {
          this.restore(row, before);
          return;
        }
      }
    }
    row.saved = now;
    this.save();
    // After the save, so the drains these tags start already see the project's folder.
    if (untagged.length) await this.plugin.tagAll(untagged, now.tag);
  }

  removeRow(row) {
    for (const element of [row.tag, row.folder, row.choose, row.collection, row.remove]) element.remove();
    this.rows.splice(this.rows.indexOf(row), 1);
    this.save();
  }

  async chooseFolder(row) {
    const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    const picker = new FilePicker();
    const current = F.folderPath(row.folder.value, this.home);
    if (current && (await IOUtils.exists(current))) picker.displayDirectory = current;
    const title = await this.doc.l10n.formatValue("annotation-images-pane-choose-title", {
      tag: row.tag.value.trim() || "…",
    });
    picker.init(this.win, title, picker.modeGetFolder);
    if ((await picker.show()) !== picker.returnOK) return;
    const path = picker.file;
    row.folder.value = path.startsWith(this.home + "/") ? "~" + path.slice(this.home.length) : path;
    await this.changed(row);
  }

  // Writes the complete rows (tag and folder) as the pref, and updates the folders when
  // a project's tag or folder changed; a change of collection alone needs no update.
  save() {
    const projects = this.rows
      .map((row) => row.saved)
      .filter(({ tag, folder }) => tag && folder)
      .map(({ tag, folder, collection }) => (collection ? { tag, folder, collection } : { tag, folder }));
    const pref = JSON.stringify(projects);
    if (pref === this.pref) return;
    const folders = (json) => JSON.stringify(JSON.parse(json).map(({ tag, folder }) => [tag, folder]));
    const foldersChanged = folders(pref) !== folders(this.pref);
    Zotero.Prefs.set(PROJECTS_PREF, pref, true);
    this.pref = pref;
    if (foldersChanged && projects.length) void this.plugin.updateAll();
  }
}
