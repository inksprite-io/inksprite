/**
 * @module ai/tools/documents/update
 * @description `update_document`: a document's whole body, rewritten.
 */

import { defineTool } from '../defined.js'
import { quoteWithoutComments, rewriteAroundComments } from '@/editor/comments.js'
import { withoutSuggestionMarkup } from '@/editor/suggestionText.js'
import { resolvedNote, resolving } from '../comments/common.js'
import {
  fileIsNotWritten,
  findByPath,
  namedElsewhere,
  noDocument,
  open,
  pathOf,
  propose,
  recording,
} from './project.js'
import { answerSeen, changeSeen, changesSeen, seenToChange } from './suggestions.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */

// ============================================================================
// update_document
// ============================================================================

/** @type {ToolDefinition} */
export const updateDocumentDefinition = defineTool('tools/documents/update', 'update_document', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    content: {
      type: 'string',
    },
  },
  required: ['path', 'content'],
})

/**
 * @param {{path: string, content?: string, updates?: {title?: string, content?: string}}} args
 *   `updates` is the shape the tool took before it lost renaming, which a
 *   model reading an old conversation may still use
 * @param {ToolContext} context
 */
export async function executeUpdateDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees, names } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }

  const content = typeof args.content === 'string' ? args.content : args.updates?.content
  if (typeof args.updates?.title === 'string' && typeof content !== 'string') {
    return { error: 'To rename or move a document, use move_document.' }
  }
  if (typeof content !== 'string') return { error: 'Give the whole new body as "content".' }
  if (document.type === 'folder') return { error: 'A folder has no content to update' }
  if (document.type === 'file') return { error: fileIsNotWritten(args.path) }

  if (changesSeen(context, api, document)) {
    const seen = seenToChange(api, document, context.chatId)
    const written = quoteWithoutComments(withoutSuggestionMarkup(content))
    const change = changeSeen(context, api, document, 'update_document', seen, written)
    return 'error' in change ? change : answerSeen(api, document, change, names, {})
  }

  // The comments come across where the new body keeps their words; the
  // rest are resolved. What the model writes never makes a suggestion.
  const { body, resolved } = rewriteAroundComments(
    api.currentContent(document.id),
    withoutSuggestionMarkup(content)
  )
  const comments = resolving(
    api,
    document.id,
    resolved.map(comment => comment.id),
    { gone: true }
  )
  const resolvedComments = resolvedNote(comments, names)

  if (context.propose) {
    return {
      ...propose(context, {
        documentId: document.id,
        path: pathOf(api, document),
        tool: 'update_document',
        old: api.currentContent(document.id),
        new: body,
        ...(comments.length ? { comments } : {}),
      }),
      ...resolvedComments,
    }
  }
  recording(
    context,
    api,
    document,
    'update_document',
    () => {
      api.setContent(document.id, body)
      if (comments.length) api.changeThreads(document.id, comments, false)
    },
    comments
  )

  return {
    success: true,
    document: { id: document.id, title: document.title, path: pathOf(api, document) },
    ...resolvedComments,
  }
}
