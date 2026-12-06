/**
 * @module ai/tools/documents
 * @description Tools for reading and writing the project's document tree.
 *
 * A lore entry and a chapter are the same kind of thing, so the model gets one
 * set of verbs for both — and can create a chapter, which it never could when
 * the only writable thing was a lore entry.
 *
 * These are the model's view of the project, with what the writer attaches to
 * a message (`attachedDocuments` below). The project block on every turn says
 * only its name, its overview and how much is in it (`projectOverview`); the
 * rest the model finds with `list_documents` and reads with `read_document`.
 * A turn's calls to these tools stay in the conversation, results and all,
 * until a summary stands in for them, and the block says which reads have
 * changed since (ai/context/reads.js). See .llm/project_context_design.md.
 *
 * A document is addressed by its path, and only by its path — the same string
 * `list_documents` gives for everything in the project. Nothing here takes a
 * title or an id.
 *
 * Content crosses this boundary as markdown, which is what a document holds.
 * The model reads back exactly what it wrote, and what the writer typed is
 * what the model sees — headings, emphasis, and all.
 *
 * A document the chat cannot see is not in the model's project: hidden
 * outright, or hidden in this chat. See utils/visibility.js. It is left out of
 * the listing, a folder read does not name it, search does not look in it,
 * and its path resolves to nothing — the model was never shown the path, so a
 * path it guesses right has to read the same as one it guesses wrong. The
 * whole tree is consulted only where a name is given — `resolveNewPath`, and a
 * title in `update_document` — so that a document is never created or renamed
 * on top of one the model cannot see.
 *
 * A chat that plays a card reads it with the names in. The documents say
 * `{{char}}` and `{{user}}`, and `open` hands such a chat a view of the tree in
 * which titles, summaries and text have them filled in, so every listing,
 * read, search and offset is of the text its model is shown. What it writes
 * goes in as written; see cards/macros.js.
 *
 * A chat can ask the writer before anything changes. Then a writing tool
 * checks what it would do, records it as proposed, and tells the model so;
 * `applyProposal` is what the writer's Accept runs. Title changes
 * still go straight in — they are the listing, not the prose.
 *
 * A chat that asks first suggests a change to
 * a document's text instead, in the text itself: `edit_document`,
 * `append_document` and `update_document` write the change as marks the
 * writer accepts or rejects there, each change on its own, with a thread for
 * each beside the comments' (see editor/suggestions.js). Its model reads the document with its own
 * pending suggestions made and everyone else's not, as Docs shows a writer
 * theirs, and a later change that touches one goes into it. Every other chat
 * reads the text as it stands. A suggestion is recorded with the turn as any
 * write is, so rewinding past the turn takes it back, or puts back the one it
 * went into as it was.
 */

export { PROPOSED_NOTE, documentForChat, documentsForChat, projectOverview } from './project.js'
export { LISTING_LIMIT, listDocumentsDefinition, executeListDocuments } from './list.js'
export { nearestContext } from './common.js'
export {
  readDocumentDefinition,
  attachedDocuments,
  attachedById,
  executeReadDocument,
} from './read.js'
export {
  describeDocumentDefinition,
  executeDescribeDocument,
  digestAbout,
  sectionLines,
  withSectionLines,
  readNotes,
  documentLocator,
} from './describe.js'
export { listCommentsDefinition, executeListComments } from '../comments/list.js'
export { addCommentDefinition, executeAddComment } from '../comments/add.js'
export { replyCommentDefinition, executeReplyComment } from '../comments/reply.js'
export { resolveCommentDefinition, executeResolveComment } from '../comments/resolve.js'
export { searchDocumentsDefinition, executeSearchDocuments } from './search.js'
export { createDocumentDefinition, executeCreateDocument } from './create.js'
export { createFolderDefinition, executeCreateFolder } from './folder.js'
export { folderToKeepIn, keptFrom, pathInProject, newDocumentAt } from './kept.js'
export { SUGGESTED_NOTE, settledSuggestions } from './suggestions.js'
export { updateDocumentDefinition, executeUpdateDocument } from './update.js'
export { moveDocumentDefinition, executeMoveDocument } from './move.js'
export { DELETE_PROPOSED_NOTE, deleteDocumentDefinition, executeDeleteDocument } from './delete.js'
export { editDocumentDefinition, executeEditDocument } from './edit.js'
export {
  appendDocumentDefinition,
  executeAppendDocument,
  appendTarget,
  appendedText,
} from './append.js'
export { applyProposal } from './proposals.js'

/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */
/** @typedef {import('./project.js').ProjectOverview} ProjectOverview */
/** @typedef {import('./suggestions.js').SeenText} SeenText */
/** @typedef {import('./suggestions.js').SeenChange} SeenChange */
/** @typedef {import('./edit.js').MissWording} MissWording */
/** @typedef {import('./edit.js').PassageEdit} PassageEdit */
/** @typedef {import('./edit.js').TextChange} TextChange */
