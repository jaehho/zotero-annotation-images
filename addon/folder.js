/* Pure helpers for projects and their folders, shared by the plugin and node's unit tests. */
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

  // The projects pref, a JSON array of {tag, folder, collection}, where collection is
  // "<libraryID>/<collectionKey>" or absent. Returns the projects with tags trimmed,
  // folders through folderPath and collections as {libraryID, key} or null; drops
  // projects without a tag or a folder. Throws when the pref is not such an array.
  function parseProjects(pref, home) {
    const data = JSON.parse(pref || "[]");
    if (!Array.isArray(data)) throw new Error("not a JSON array of projects");
    const projects = [];
    for (const [i, project] of data.entries()) {
      const { tag = "", folder = "", collection = null } = project ?? {};
      if (typeof tag !== "string" || typeof folder !== "string") {
        throw new Error(`project ${i + 1} needs a tag and a folder as strings`);
      }
      const path = folderPath(folder, home);
      if (!tag.trim() || !path) continue;
      projects.push({ tag: tag.trim(), folder: path, collection: parseCollection(collection) });
    }
    return projects;
  }

  function parseCollection(ref) {
    const match = typeof ref === "string" && /^(\d+)\/(\w+)$/.exec(ref);
    return match ? { libraryID: Number(match[1]), key: match[2] } : null;
  }

  // The projects as a Map of folder -> Set of tags, so two projects may share a folder.
  function foldersOf(projects) {
    const folders = new Map();
    for (const { tag, folder } of projects) {
      if (!folders.has(folder)) folders.set(folder, new Set());
      folders.get(folder).add(tag);
    }
    return folders;
  }

  // Version 0.2's pref, a JSON object of tag -> folder, as the projects pref's array.
  function projectsFromFolders(pref) {
    const data = JSON.parse(pref || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("not a JSON object of tag to folder");
    }
    return Object.entries(data)
      .filter(([tag, folder]) => tag.trim() && typeof folder === "string" && folder.trim())
      .map(([tag, folder]) => ({ tag: tag.trim(), folder: folder.trim() }));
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

  return { sameBytes, folderPath, parseProjects, foldersOf, projectsFromFolders, strayFiles };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = AnnotationImagesFolder;
}
