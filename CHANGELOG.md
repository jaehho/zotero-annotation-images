# Changelog

## 0.2.0 — 2026-11-30

- One folder per tag: the new pref `extensions.zotero-annotation-images.folders` maps each tag to its folder (`{"figure:lab": "~/projects/lab/notes/figures"}`), so each project can have its own tag. An annotation with two such tags goes to both folders. It replaces the `folder` and `tag` prefs, which this version no longer reads: set `folders` when updating.

## 0.1.0 — 2026-11-30

- Image annotations tagged `figure` are kept as `<annotationKey>.png` in the folder pref. A moved rectangle replaces the file; removing the tag, trashing or deleting the annotation removes it. Tools → Update Annotation Images backfills and removes stray `<key>.png` files.
