# MenuManager reads the label through l10nID, so the attribute form is required.
annotation-images-menu-update =
    .label = Update Annotation Images

annotation-images-pane-projects = Projects
annotation-images-pane-intro = Each project writes the area (image) annotations that carry its tag into its folder, one PNG file per annotation, named by the annotation's key. Pairing a collection tags the area annotations in it and its subcollections: those there now, once you confirm, and each one made or added later. Removing a tag from an annotation is left to you.
annotation-images-pane-tag = Tag
annotation-images-pane-folder = Folder
annotation-images-pane-collection = Paired collection
annotation-images-pane-add =
    .label = Add Project
annotation-images-pane-choose = Choose…
annotation-images-pane-remove = Remove
annotation-images-pane-no-collection =
    .label = None
annotation-images-pane-choose-title = Folder for { $tag } images
annotation-images-pane-confirm = Tag { $count } area annotations in “{ $collection }” and its subcollections with { $tag }? Their images will be written to { $folder }.
annotation-images-pane-invalid = The projects setting is not valid ({ $error }). Fix extensions.zotero-annotation-images.projects in the Config Editor; this page will not change it until then.
