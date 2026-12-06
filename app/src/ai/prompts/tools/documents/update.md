Rewrite a document's whole body. The content replaces everything, so use it only to reshape a document from end to end: to change a passage use edit_document, to add to the end use append_document, and to rename or move it use move_document. The writer's comments stay on any passage the new body keeps word for word; the result lists the ones that went.

## path

The document's path from the project root.

## content

The whole new body, in Markdown. A link to another document is its path from this one, ending in .md, with %20 for each space.
