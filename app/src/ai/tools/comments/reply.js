/**
 * @module ai/tools/comments/reply
 * @description `reply_comment`: an answer on a comment, where it is.
 */

import { defineTool } from '../defined.js'
import { threadIn } from '@/editor/comments.js'
import { postsOf } from '../commentReads.js'
import { peopleOf } from '@/cloud/people.js'
import { commentable, noComment, postBy } from './common.js'
import { keyNow, noteWrite, open, pathOf, record } from '../documents/project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').CommentChange} CommentChange */

/** @type {ToolDefinition} */
export const replyCommentDefinition = defineTool('tools/comments/reply', 'reply_comment', {
  type: 'object',
  properties: {
    path: { type: 'string' },
    id: { type: 'string' },
    text: { type: 'string' },
  },
  required: ['path', 'id', 'text'],
})

/**
 * Replies go straight in, in a chat that asks first too: they are said, not
 * written into the document. Rewinding past the turn takes them back. A
 * resolved comment takes one too, and stays resolved: an edit resolves the
 * comment on the words it changes, and the reply is where the model says
 * what it changed.
 *
 * @param {{path: string, id: string, text: string}} args
 * @param {ToolContext} context
 */
export async function executeReplyComment(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees, names } = await open(context.storyId, context.chatId)
  const target = commentable(api, context.storyId, args.path, sees, context)
  if ('error' in target) return target
  const { document } = target

  const said = typeof args.text === 'string' ? args.text.trim() : ''
  if (!said) return { error: 'Give what you say as "text".' }
  const thread = threadIn(api.threadsOf(document.id), args.id)
  if (!thread) return noComment(args)

  const after = { ...thread, posts: [...thread.posts, postBy(context, said)] }
  /** @type {CommentChange[]} */
  const comments = [{ id: args.id, before: thread, after }]
  const from = keyNow(document.id)
  api.changeThreads(document.id, comments, false)
  noteWrite(context, api, document, from)
  record(context, {
    documentId: document.id,
    path: pathOf(api, document),
    tool: 'reply_comment',
    old: '',
    new: '',
    comments,
  })

  return {
    success: true,
    document: { id: document.id, title: document.title, path: pathOf(api, document) },
    comment: {
      id: args.id,
      ...(after.status === 'resolved' ? { resolved: true } : {}),
      posts: postsOf(after, names, peopleOf(context.storyId)),
    },
  }
}
