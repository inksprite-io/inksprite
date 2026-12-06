/**
 * @module ai/tools/comments/common
 * @description What the comment tools share: comments on passages, the writer's and the model's.
 */

import { asResolved, newPost, threadIn } from '@/editor/comments.js'
import { substitute } from '@/cards/macros.js'
import { fileIsNotWritten, findByPath, namedElsewhere, noDocument } from '../documents/project.js'

/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('../documents/project.js').DocumentsApi} DocumentsApi */

// ============================================================================
// Comments — the writer's and the model's, on passages
// ============================================================================

/** @typedef {import('@/types/models.js').CommentThread} CommentThread */
/** @typedef {import('@/types/models.js').CommentSuggestion} CommentSuggestion */
/** @typedef {import('@/types/models.js').CommentChange} CommentChange */

/**
 * A document's threads marked resolved, as the changes to record: those it
 * has of these ids that are not resolved already.
 *
 * @param {DocumentsApi} api
 * @param {string} documentId
 * @param {string[]} ids
 * @param {{gone?: boolean}} [how] - `gone` where a change to the text took
 *   their words out, so that taking the change back opens them again
 * @returns {CommentChange[]}
 */
export function resolving(api, documentId, ids, how) {
  const threads = api.threadsOf(documentId) || {}
  return [...new Set(ids)].flatMap(id => {
    const before = threadIn(threads, id)
    if (!before || before.status === 'resolved') return []
    return [{ id, before, after: asResolved(before, how) }]
  })
}

/**
 * The comments an edit resolved, for the model to see what went with the old
 * words: each by its id, with what its first post said.
 *
 * @param {CommentChange[]} changes
 * @param {import('@/cards/macros.js').Names|null} names
 */
export const resolvedNote = (changes, names) =>
  changes.length
    ? {
        resolvedComments: changes.map(change => ({
          id: change.id,
          comment: substitute(change.before?.posts[0]?.text || '', names),
        })),
      }
    : {}

/**
 * A text document a comment tool can work on, or what to tell the model.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {string} path
 * @param {(document: Document) => boolean} sees
 * @param {ToolContext} context - Whose call it is
 * @returns {{document: Document}|{error: string}}
 */
export function commentable(api, storyId, path, sees, context) {
  const document = findByPath(api, storyId, path, sees)
  if (!document) return noDocument(path, namedElsewhere(api, storyId, path, sees), context)
  if (document.type === 'folder') return { error: 'A folder has no comments' }
  if (document.type === 'file') return { error: fileIsNotWritten(path) }
  return { document }
}

/**
 * A post as a tool's caller makes one: the model's, under the name of who is
 * asking where that isn't the chat's own model (a connected app, by its
 * connection's name).
 *
 * @param {ToolContext} context
 * @param {string} said
 * @returns {import('@/types/models.js').CommentPost}
 */
export const postBy = (context, said) => ({
  ...newPost('model', said),
  ...(context.postsAs ? { name: context.postsAs } : {}),
})

/**
 * What the model is told when it names a comment that is not there.
 * @param {{path: string, id: string}} args
 */
export const noComment = args => ({
  error: `No comment "${args.id}" in "${args.path}". list_comments gives the ids that are there.`,
})
