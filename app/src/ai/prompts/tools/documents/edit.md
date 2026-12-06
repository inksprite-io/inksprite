Change one passage of a document, leaving the rest exactly as it is. Give the passage as it reads now and what it should read instead. This is how to revise: it sends only what changes, so prefer it over update_document for anything short of a rewrite. The passage has to match the document exactly and exactly once, so quote it as read_document gave it and include enough of it to be unique. The writer's comment markup can be left out of both. A comment whose highlighted words the edit changes is resolved with it, and the result lists any it resolved; a comment whose words come through unchanged stays on them.

## path

The document's path from the project root.

## old

The passage to change, exactly as it appears in the document — same words, punctuation, line breaks, and Markdown — with or without comment markup.

## new

What the passage becomes, in Markdown. Empty removes it. A link to another document is its path from this one, ending in .md, with %20 for each space.
