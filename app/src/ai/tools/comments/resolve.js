/**
 * @module ai/tools/comments/resolve
 * @description `resolve_comment`: a comment taken off, its passage left as it is.
 */

import { defineTool } from '../defined.js'
import { asResolved, wordsBack, placedIds, threadIn } from '@/editor/comments.js'
import { commentable, noComment, resolving } from './common.js'
import { keyNow, noteWrite, open, pathOf, record } from '../documents/project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */

/** @type {ToolDefinition} */
export const resolveCommentDefinition = defineTool('tools/comments/resolve', 'resolve_comment', {
  type: 'object',
  properties: {
    path: { type: 'string' },
    id: { type: 'string' },
  },
  required: ['path', 'id'],
})

/**
 * @param {{path: string, id: string}} args
 * @param {ToolContext} context
 */
export async function executeResolveComment(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)
  const target = commentable(api, context.storyId, args.path, sees, context)
  if ('error' in target) return target
  const { document } = target

  const thread = threadIn(api.threadsOf(document.id), args.id)
  if (!thread) return noComment(args)
  if (thread.suggestion) {
    return {
      error: `"${args.id}" is a suggested change, which the writer accepts or rejects. To take it back, change its words back with edit_document.`,
    }
  }
  // One resolved with its words, which are back, reads as open though its
  // row has yet to say so: this resolves it where it stands. The text is
  // read only for such a row: an open document's is serialized to be read.
  const back = wordsBack(thread, true) && placedIds(api.currentContent(document.id)).has(args.id)
  const comments = back
    ? [{ id: args.id, before: thread, after: asResolved(thread) }]
    : resolving(api, document.id, [args.id])
  const done = {
    success: true,
    document: { id: document.id, title: document.title, path: pathOf(api, document) },
    resolved: args.id,
  }

  // Resolved already, by an edit of its words or a call before: done.
  if (comments.length === 0) return { ...done, already: true }

  // Only the thread changes: its marker stays on its passage, undrawn, so
  // that the writer opening it again finds it where it was. So there is no
  // change to the text to propose, in a chat that asks first either.
  const from = keyNow(document.id)
  api.changeThreads(document.id, comments, false)
  noteWrite(context, api, document, from)
  record(context, {
    documentId: document.id,
    path: pathOf(api, document),
    tool: 'resolve_comment',
    old: '',
    new: '',
    comments,
  })
  return done
}
