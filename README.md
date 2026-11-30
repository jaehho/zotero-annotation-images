# Annotation Images for Zotero

A Zotero 10 plugin that keeps image (area) annotations as `<annotationKey>.png` files in folders you choose, one folder per tag, and keeps those folders current. A tag per project (`figure:lab` → the lab's notes, `figure:thesis` → the thesis) sends each figure where it is used; an annotation with two such tags goes to both folders. Notes in a git repo or an Obsidian vault can then link `figures/<key>.png` by a relative path, next to the `zotero://open-pdf/...&annotation=<key>` link that opens the annotation.

- Tagging an image annotation writes its file into that tag's folder; removing the tag removes it from that folder, and trashing or deleting the annotation removes it from all of them.
- Changing the rectangle replaces the file under the same name, whether you edit it in the reader or the edit arrives by sync.
- **Tools → Update Annotation Images** writes every tagged annotation now and removes `<key>.png` files that no annotation tagged for that folder has. Run it once after installing, and after changes made while the plugin was off.
- Files whose names are not Zotero keys (`notes.png`, `README.md`) are never touched. The plugin runs no git; you commit.

## Install

Download the `.xpi` from the [latest release](https://github.com/jaehho/zotero-annotation-images/releases/latest) and install it in Zotero under Tools → Plugins (gear menu → Install Plugin From File). Zotero updates it from the release afterwards.

## Settings

One pref, set in Settings → Advanced → Config Editor: `extensions.zotero-annotation-images.folders`, a JSON object that maps each tag to its folder. The default, `{}`, turns the plugin off.

```json
{"figure:lab": "~/projects/lab/notes/figures", "figure:thesis": "~/projects/thesis/figures"}
```

A leading `~/` is your home folder, and a folder is created if its parent exists. Two tags may share a folder. After changing the pref, run Tools → Update Annotation Images; a folder you drop from the pref keeps its files.

## How it works

Zotero renders each image annotation to `<data dir>/cache/library/<key>.png` and deletes that file when the rectangle changes. The reader renders a new one right after an edit; an edit that arrives by sync is rendered only on request. The plugin listens for item and tag changes, asks `Zotero.PDFWorker.renderAttachmentAnnotations` for any image that is missing, and copies the cache file into each folder the annotation is tagged for, skipping the write when the bytes are unchanged. An annotation whose PDF is not downloaded has no image; its last file stays until the PDF is there and you run the update.

## Development

`make help` lists the targets. `make check` runs the unit tests and the live suite (`addon/selftest.js`) in a headless Zotero with a fresh profile and data directory under `~/.local/share/annotation-images-test`; it never touches your profile, library or running Zotero. `make release` tags the version in `addon/manifest.json` and publishes the `.xpi` with its `updates.json`.

## License

MIT
