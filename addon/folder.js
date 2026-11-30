/* Pure helpers for the image folder, shared by the plugin and node's unit tests. */
"use strict";

var AnnotationImagesFolder = (() => {
  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  // The folder pref as a path: "~" and "~/x" expanded to the home folder, a
  // trailing slash dropped, or null when the pref is empty.
  function folderPath(pref, home) {
    let path = (pref || "").trim();
    if (!path) return null;
    if (path === "~") path = home;
    else if (path.startsWith("~/")) path = home + path.slice(1);
    return path.length > 1 ? path.replace(/\/+$/, "") : path;
  }

  // The folders pref, a JSON object of tag -> folder, as a Map of folder -> Set
  // of tags, so two tags may share a folder. Folders go through folderPath;
  // empty tags and folders are skipped. Throws when the pref is not such an object.
  function parseFolders(pref, home) {
    const data = JSON.parse(pref || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("not a JSON object of tag to folder");
    }
    const folders = new Map();
    for (const [tag, folder] of Object.entries(data)) {
      if (typeof folder !== "string") throw new Error(`the folder for tag "${tag}" is not a string`);
      const path = folderPath(folder, home);
      if (!tag.trim() || !path) continue;
      if (!folders.has(path)) folders.set(path, new Set());
      folders.get(path).add(tag);
    }
    return folders;
  }

  // Names in the folder that look like ours (<key>.png, where isKey accepts the
  // key) but belong to no annotation in wantedKeys. Other files are never listed.
  function strayFiles(names, wantedKeys, isKey) {
    return names.filter((name) => {
      if (!name.endsWith(".png")) return false;
      const key = name.slice(0, -".png".length);
      return isKey(key) && !wantedKeys.has(key);
    });
  }

  return { sameBytes, folderPath, parseFolders, strayFiles };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = AnnotationImagesFolder;
}
