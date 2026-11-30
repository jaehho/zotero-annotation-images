# zotero-annotation-images

Tagged image annotations as `<key>.png` files, one folder per tag (jaehho/zotero#20). Shared Zotero plugin rules: `../AGENTS.md` (read it from `~/projects/zotero` if this session started here).

- `make check` before every commit and handoff: unit tests plus the live suite in a headless Zotero with a fresh profile, rebuilt each run. `make test` alone does not exercise the plugin.
- The live suite writes images only to a `mktemp` folder. Never point a test at a real notes folder (the lab's is `~/projects/lab/notes/figures/`).
- Gotchas: this repo's `gotcha` issues; shared Zotero traps: `gh issue list -R jaehho/zotero --label gotcha --state all`.
