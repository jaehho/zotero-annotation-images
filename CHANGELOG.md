# Changelog

## 0.3.1 — 2026-11-30

- Fixed: the Paired collection list in Settings did not open once Better BibTeX's settings page had been visited (jaehho/zotero#24). It is now a menu like Zotero's own settings use.

## 0.3.0 — 2026-11-30

- Settings → Annotation Images: add, change and remove projects (tag, folder, paired collection) on a page instead of editing JSON. The projects live in the new `extensions.zotero-annotation-images.projects` pref; the 0.2 `folders` pref is moved into it on the first start.
- Pairing a collection tags its area annotations, and those of its subcollections, with the project's tag: those already there after you confirm their count, then each one made there or brought in by an item that joins. Tags are only added; one you remove stays removed.
- Fixed: a rectangle moved in the reader could leave the old image in the folder, because the reader saves its new image in a save that sends no notice (#1).

## 0.2.0 — 2026-11-30

- One folder per tag: the new pref `extensions.zotero-annotation-images.folders` maps each tag to its folder (`{"fig:lab": "~/projects/lab/notes/figures"}`), so each project can have its own tag. An annotation with two such tags goes to both folders. It replaces the `folder` and `tag` prefs, which this version no longer reads: set `folders` when updating.

## 0.1.0 — 2026-11-30

- Image annotations tagged `figure` are kept as `<annotationKey>.png` in the folder pref. A moved rectangle replaces the file; removing the tag, trashing or deleting the annotation removes it. Tools → Update Annotation Images backfills and removes stray `<key>.png` files.
