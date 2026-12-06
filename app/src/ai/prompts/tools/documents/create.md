Create a document in the project. Use this for a new note, page or chapter. The path says both what it is called and where it goes, so check list_documents for the folder that exists rather than assuming one — the folder has to be there already, and create_folder is how to add one.

## path

The full path of the new document: the folder it belongs in, then its title (e.g. "manuscript/Chapter 4", "notes/Characters/Elara"). A bare title puts it at the top level of the project.

## content

The body text, in Markdown. To link to another document, use its path from this one, ending in .md (or a file's own extension, such as .pdf), with %20 for each space: from "Drafts/Chapter 1", [the cast](../Notes/Cast%20list.md). A title ending in .txt or a language's extension, such as .py or .csv, keeps the text exactly as written instead.
