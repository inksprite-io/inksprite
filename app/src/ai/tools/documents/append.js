/**
 * @module ai/tools/documents/append
 * @description `append_document`: text added to the end of a document.
 */

import { defineTool } from '../defined.js'
import { withoutComments } from '@/editor/comments.js'
import { appendBlocks } from '@/editor/markdown.js'
import { withoutSuggestionMarkup } from '@/editor/suggestionText.js'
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
// append_document
// ============================================================================

/** @type {ToolDefinition} */
export const appendDocumentDefinition = defineTool('tools/documents/append', 'append_document', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    text: {
      type: 'string',
    },
  },
  required: ['path', 'text'],
})

/**
 * @param {{path: string, text: string}} args
 * @param {ToolContext} context
 */
export async function executeAppendDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }
  if (document.type === 'folder') return { error: 'A folder has no content to append to' }
  if (document.type === 'file') return { error: fileIsNotWritten(args.path) }

  const text = appendedText(args.text)
  if (!text.trim()) return { error: 'No text provided' }

  if (changesSeen(context, api, document)) {
    const seen = seenToChange(api, document, context.chatId)
    const written = appendBlocks(seen.text, text)
    const change = changeSeen(context, api, document, 'append_document', seen, written)
    if ('error' in change) return change
    return answerSeen(api, document, change, null, { charactersWritten: text.length })
  }

  if (context.propose) {
    return propose(context, {
      documentId: document.id,
      path: pathOf(api, document),
      tool: 'append_document',
      old: '',
      new: text,
    })
  }

  recording(context, api, document, 'append_document', () => api.appendContent(document.id, text))

  return {
    success: true,
    document: { id: document.id, title: document.title, path: pathOf(api, document) },
    charactersWritten: text.length,
  }
}

/**
 * The document an append_document call still being written adds to, for the
 * editor to show its text arriving there: one the call will write to, with
 * whether the text goes in as a suggestion. Null for a path the call will be
 * refused, and for a plain document, which is shown as text and has no room
 * for a preview.
 *
 * @param {string} storyId
 * @param {string|undefined} chatId
 * @param {string} path - Whole, as the call has it
 * @param {boolean} [propose] - The chat asks before changing documents
 * @returns {Promise<{documentId: string, suggested: boolean}|null>}
 */
export async function appendTarget(storyId, chatId, path, propose = false) {
  const { api, sees } = await open(storyId, chatId)
  const document = findByPath(api, storyId, path, sees)
  if (!document || document.type !== 'text' || document.plain) return null
  // A chat that asks first suggests its change to a document that is not
  // plain, which this is (`suggests`).
  return { documentId: document.id, suggested: propose }
}

/**
 * What an append_document call writes of the text it was given: never a
 * comment or a suggestion's markup, which add_comment and the edits of a
 * chat that asks first make.
 *
 * @param {unknown} text
 * @returns {string}
 */
export const appendedText = text =>
  withoutComments(withoutSuggestionMarkup(typeof text === 'string' ? text : ''))
