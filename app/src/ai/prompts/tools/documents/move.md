Rename a document or folder, move it into another folder, or both. Give the path it has and the full path it should have. The folder it goes into has to exist already: create_folder adds one. A folder moves with everything in it. Links to it and from it are updated to match; the result lists the documents that changed (`linksUpdated`). When the writer approves changes first, the call proposes the move instead, and nothing moves until they accept it in the chat; the result says which it was.

## path

Where it is now, from the project root.

## to

The full path it should have: its folder, then its name (e.g. "notes/Factions/The Ashen Court").
