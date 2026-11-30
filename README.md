# Annotation Images for Zotero

A Zotero 10 plugin that keeps image (area) annotations as `<annotationKey>.png` files in folders you choose, one folder per project, and keeps those folders current. Each project has a tag and a folder (`fig:lab` → the lab's notes, `fig:thesis` → the thesis), so each figure goes where it is used; an annotation with two such tags goes to both folders. A project can also be paired with a collection, whose area annotations then get its tag without you adding it. Notes in a git repo or an Obsidian vault can then link `figures/<key>.png` by a relative path, next to the `zotero://open-pdf/...&annotation=<key>` link that opens the annotation.

- Tagging an image annotation writes its file into that tag's folder; removing the tag removes it from that folder, and trashing or deleting the annotation removes it from all of them.
- Pairing a collection tags the area annotations in it and its subcollections: those already there once you confirm their count, each one made there later, and those of each item that joins it. The plugin only adds tags: one you remove stays removed, and an item that leaves the collection keeps its tags.
- Changing the rectangle replaces the file under the same name, whether you edit it in the reader or the edit arrives by sync.
- **Tools → Update Annotation Images** writes every tagged annotation now and removes `<key>.png` files that no annotation tagged for that folder has. Run it once after installing, and after changes made while the plugin was off.
- Files whose names are not Zotero keys (`notes.png`, `README.md`) are never touched. The plugin runs no git; you commit.

## Install

Download the `.xpi` from the [latest release](https://github.com/jaehho/zotero-annotation-images/releases/latest) and install it in Zotero under Tools → Plugins (gear menu → Install Plugin From File). Zotero updates it from the release afterwards.

## Settings

Settings → Annotation Images lists the projects, one row each: the tag, the folder (type it, or Choose…), and the paired collection, if any. Each change is saved at once, and a changed tag or folder runs Tools → Update Annotation Images. A leading `~/` is your home folder, and a folder is created if its parent exists. Two projects may share a folder. A project you remove keeps its files.

The page stores the projects in one pref, `extensions.zotero-annotation-images.projects`, a JSON array:

```json
[{"tag": "fig:lab", "folder": "~/projects/lab/notes/figures", "collection": "1/ABCD2345"}]
```

`collection` is `<libraryID>/<collectionKey>`. Version 0.2's `extensions.zotero-annotation-images.folders` pref is moved into it on the first start. Don't set the pref in `user.js`: Zotero reapplies `user.js` at every start, over what you change on the page.

## How it works

Zotero renders each image annotation to `<data dir>/cache/library/<key>.png` and deletes that file when the rectangle changes. The reader renders a new one right after an edit; an edit that arrives by sync is rendered only on request. The plugin listens for item and tag changes, asks `Zotero.PDFWorker.renderAttachmentAnnotations` for any image that is missing, and copies the cache file into each folder the annotation is tagged for, skipping the write when the bytes are unchanged. The reader saves its new image about a second after the moved rectangle, in a save that sends plugins no notice, so the plugin also wraps `Zotero.Annotations.saveCacheImage` to copy each image as it is saved. For a paired collection it also listens for items joining collections. An annotation whose PDF is not downloaded has no image; its last file stays until the PDF is there and you run the update.

## Development

`make help` lists the targets. `make check` runs the unit tests and the live suite (`addon/selftest.js`) in a headless Zotero with a fresh profile and data directory under `~/.local/share/annotation-images-test`; it never touches your profile, library or running Zotero. `make release` tags the version in `addon/manifest.json` and publishes the `.xpi` with its `updates.json`.

## License

MIT
