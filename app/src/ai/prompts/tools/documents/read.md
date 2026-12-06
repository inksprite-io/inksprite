Read a document. What you read stays in the conversation: if the document changes afterwards, the project block lists it under `changed`, and reading it again gets the new text; reading something unchanged that is still above says so rather than sending it again. A document up to about 7,000 words comes whole; a longer one comes one slice at a time, with `next` for the offset to go on from and its top sections with their links. For a long document, look at its sections with describe_document first and read the ones you need with `section`, rather than paging through it. A source file in a repository comes with its line numbers, and is read by line with `line` and `until`.

## path

The document's path from the project root, exactly as list_documents gives it (e.g. "notes/Characters/Elara").

## section

Read one section: its link, as describe_document gives it (or its title). A section that fits in one read comes whole, its subsections with it; a longer one comes a slice at a time, with its subsections' links on the first, and goes on with `from: next` and the same section.

## from

For a long document: the character offset to read from, as `next` or a search hit gave it. Default 0, the top.

## page

For a file with pages that has not been converted: the page to read from, counted from 1. Takes precedence over `from`.

## line

For a source file: the first line to read, counted from 1, as a search hit or `next` gave it. Default 1.

## until

For a source file: the last line to read. Default: as far as one read goes, with `next` for the line to go on from.
