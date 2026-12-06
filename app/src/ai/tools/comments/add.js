/**
 * @module ai/tools/comments/add
 * @description `add_comment`: a comment on a passage.
 */

import { defineTool } from '../defined.js'
import { diffEdit } from '@/utils/edits.js'
import {
  commentOn,
  commentsInDoc,
  newCommentId,
  newThread,
  plainPassage,
  quoteWithoutComments,
  withoutComments,
} from '@/editor/comments.js'
import { parseMarkdown } from '@/editor/markdown.js'
import { storedPassage, substitute } from '@/cards/macros.js'
import { commentable, postBy } from './common.js'
import { nearestContext, squash } from '../documents/common.js'
import { open, pathOf, propose, recording } from '../documents/project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').CommentChange} CommentChange */

/** @type {ToolDefinition} */
export const addCommentDefinition = defineTool('tools/comments/add', 'add_comment', {
  type: 'object',
  properties: {
    path: { type: 'string' },
    passage: { type: 'string' },
    text: { type: 'string' },
  },
  required: ['path', 'passage', 'text'],
})

/**
 * @param {{path: string, passage: string, text: string}} args
 * @param {ToolContext} context
 */
export async function executeAddComment(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees, names } = await open(context.storyId, context.chatId)
  const target = commentable(api, context.storyId, args.path, sees, context)
  if ('error' in target) return target
  const { document } = target

  const said = typeof args.text === 'string' ? args.text.trim() : ''
  if (!said) return { error: 'Give what the comment says as "text".' }
  const quoted = quoteWithoutComments(typeof args.passage === 'string' ? args.passage : '')
  if (!quoted.trim()) return { error: 'Give the words the comment is on as "passage".' }
  if (quoted.includes('\n')) {
    return { error: 'A comment is on words within one paragraph; quote fewer of them.' }
  }

  const stored = api.currentContent(document.id)
  const plain = withoutComments(stored)
  const found = names ? storedPassage(plain, names, quoted, quoted) : null
  const passage = found?.old ?? quoted
  const count = found ? found.count : plain.split(passage).length - 1
  if (count !== 1) {
    const content = substitute(withoutComments(api.currentContent(document.id)), names)
    return count > 1
      ? {
          error: `"passage" appears ${count} times in "${args.path}". Include more of the words around it so it is there once.`,
        }
      : {
          error: `"passage" was not found in "${args.path}". Quote it exactly as read_document gave it; the nearest lines are in "nearest".`,
          nearest: nearestContext(content, quoted),
        }
  }

  // On words other comments are on or not: comments may overlap.
  const at = plain.indexOf(passage)
  const id = newCommentId()
  const next = commentOn(stored, at, at + passage.length, id)
  if (!next) return { error: 'Give the words the comment is on as "passage".' }
  const edit = diffEdit(stored, next) || { old: '', new: '' }

  // The markup has to come through as a comment on those words: a passage
  // running into a link's address, or half out of a code span, would not.
  if (!document.plain) {
    const entry = commentsInDoc(parseMarkdown(next)).find(placed => placed.id === id)
    if (!entry || squash(entry.passage) !== squash(plainPassage(passage))) {
      return {
        error:
          'Those words cannot take a comment as quoted: they run into a link or other markup. Quote the words alone.',
      }
    }
  }

  const thread = newThread(postBy(context, said), passage)
  /** @type {CommentChange[]} */
  const comments = [{ id, before: null, after: thread }]
  if (context.propose) {
    return {
      ...propose(context, {
        documentId: document.id,
        path: pathOf(api, document),
        tool: 'edit_document',
        old: edit.old,
        new: edit.new,
        comments,
      }),
      comment: id,
    }
  }

  recording(
    context,
    api,
    document,
    'edit_document',
    () => {
      // The thread first, so the text's save finds a thread it places.
      api.changeThreads(document.id, comments, false)
      api.replaceText(document.id, edit.old, edit.new)
    },
    comments
  )

  return {
    success: true,
    document: { id: document.id, title: document.title, path: pathOf(api, document) },
    comment: id,
  }
}
