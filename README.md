# Annotation Images for Zotero

A Zotero 10 plugin that keeps every image (area) annotation carrying a tag, `figure` by default, as `<annotationKey>.png` in a folder you choose, and keeps that folder current. Notes in a git repo or an Obsidian vault can then link `figures/<key>.png` by a relative path, next to the `zotero://open-pdf/...&annotation=<key>` link that opens the annotation.

- Tagging an image annotation writes its file; removing the tag, trashing the annotation or deleting it removes the file.
- Changing the rectangle replaces the file under the same name, whether you edit it in the reader or the edit arrives by sync.
- **Tools → Update Annotation Images** writes every tagged annotation now and removes `<key>.png` files that no tagged annotation has. Run it once after installing, and after changes made while the plugin was off.
- Files whose names are not Zotero keys (`notes.png`, `README.md`) are never touched. The plugin runs no git; you commit.

## Install

Download the `.xpi` from the [latest release](https://github.com/jaehho/zotero-annotation-images/releases/latest) and install it in Zotero under Tools → Plugins (gear menu → Install Plugin From File). Zotero updates it from the release afterwards.

## Settings

Two prefs, set in Settings → Advanced → Config Editor:

| Pref | Default | Meaning |
| --- | --- | --- |
| `extensions.zotero-annotation-images.folder` | empty (off) | The folder for the PNG files. A leading `~/` is your home folder. The folder is created if its parent exists. |
| `extensions.zotero-annotation-images.tag` | `figure` | The tag that marks an image annotation. |

After changing either, run Tools → Update Annotation Images.

## How it works

Zotero renders each image annotation to `<data dir>/cache/library/<key>.png` and deletes that file when the rectangle changes. The reader renders a new one right after an edit; an edit that arrives by sync is rendered only on request. The plugin listens for item and tag changes, asks `Zotero.PDFWorker.renderAttachmentAnnotations` for any image that is missing, and copies the cache file into the folder, skipping the write when the bytes are unchanged. An annotation whose PDF is not downloaded has no image; its last file stays until the PDF is there and you run the update.

## Development

`make help` lists the targets. `make check` runs the unit tests and the live suite (`addon/selftest.js`) in a headless Zotero with a fresh profile and data directory under `~/.local/share/annotation-images-test`; it never touches your profile, library or running Zotero. `make release` tags the version in `addon/manifest.json` and publishes the `.xpi` with its `updates.json`.

## License

MIT
