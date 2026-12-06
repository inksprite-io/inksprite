Find every document that contains a word or phrase, with the passages around the hits. Case-insensitive, across titles and text. In a long document with sections, `titled` lists the sections named with the words — a section named exactly that comes first — and each passage says the `section` it is in and where that sits (`in`), so the next step is read_document(path, section) on the one you need, not a read of the document around it; `inSections` says how many sections the words appear in when more than are shown. In a long document without sections a passage gives its offset and page to read from. One call finds where something is said — a number, a name, a term — where opening documents one by one would cost a read each. In a source file a hit gives the lines that say it (`hits`), each with its number, to read around with read_document(path, line).

## path

Search only under this folder (or only this document, and what it holds), by its path from the project root. Default: the whole project.

## query

The words to look for. A phrase is matched as written, or with other punctuation between its words; when nothing has the phrase, documents that have every one of its words are returned instead, and failing that those with all but one, each saying which it lacks. The result says which it is. A few distinctive words find more than a whole question.
