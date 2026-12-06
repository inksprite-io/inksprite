/**
 * @module ai/tools/comments/list
 * @description `list_comments`: the open comments, and the suggestions waiting.
 */

import { defineTool } from '../defined.js'
import { plainPassage, threadState } from '@/editor/comments.js'
import { placedAsRead, postsOf, suggestionListed, suggestionsAsRead } from '../commentReads.js'
import { peopleOf } from '@/cloud/people.js'
import { substitute } from '@/cards/macros.js'
import {
  chatTitleFor,
  findByPath,
  namedElsewhere,
  noDocument,
  open,
  pathOf,
  visibleDocuments,
} from '../documents/project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */

/** @type {ToolDefinition} */
export const listCommentsDefinition = defineTool('tools/comments/list', 'list_comments', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
  },
})

/**
 * @param {{path?: string}} args
 * @param {ToolContext} context
 */
export async function executeListComments(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees, names } = await open(context.storyId, context.chatId)

  /** @type {Document[]} */
  let documents
  if (args?.path) {
    const document = findByPath(api, context.storyId, args.path, sees)
    if (!document) {
      return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
    }
    documents = [document]
  } else {
    documents = visibleDocuments(api, context.storyId, sees)
  }

  const comments = []
  /** @type {Array<Record<string, any>>} */
  const suggestions = []
  for (const document of documents) {
    if (document.type !== 'text') continue
    const threads = api.threadsOf(document.id)
    if (!threads) continue
    const { text, placed } = placedAsRead(
      { ...document, content: api.currentContent(document.id), comments: threads },
      names,
      context.chatId
    )
    const path = pathOf(api, document)
    for (const { id, thread, start, end } of placed) {
      const posts = postsOf(thread, names, peopleOf(context.storyId))
      comments.push({ id, path, passage: text.slice(start, end), posts })
    }
    const placedNow = new Set(placed.map(entry => entry.id))
    for (const [id, thread] of Object.entries(threads)) {
      if (placedNow.has(id) || thread.suggestion || threadState(thread, false) !== 'stale') continue
      comments.push({
        id,
        path,
        passage: substitute(plainPassage(thread.quote), names),
        stale: 'Its passage was deleted. resolve_comment takes it off.',
        posts: postsOf(thread, names, peopleOf(context.storyId)),
      })
    }
    // The changes suggested in it and not settled, whoever made them.
    const waiting = suggestionsAsRead(
      { ...document, content: api.currentContent(document.id), comments: threads },
      names,
      context.chatId
    )
    const reader = {
      names,
      chatId: context.chatId,
      people: peopleOf(context.storyId),
      chatTitle: chatTitleFor(context),
    }
    for (const each of waiting.placed) {
      const { id, ...rest } = suggestionListed(each, reader)
      suggestions.push({ id, path, ...rest })
    }
  }
  return { comments, ...(suggestions.length > 0 ? { suggestions } : {}) }
}
