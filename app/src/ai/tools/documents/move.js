/**
 * @module ai/tools/documents/move
 * @description `move_document`: a document or a folder renamed, moved, or both.
 */

import { defineTool } from '../defined.js'
import { moveTo, placeToMoveTo } from './common.js'
import { findByPath, namedElsewhere, noDocument, open, pathOf, propose, record } from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */

// ============================================================================
// move_document
// ============================================================================

/** @type {ToolDefinition} */
export const moveDocumentDefinition = defineTool('tools/documents/move', 'move_document', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    to: {
      type: 'string',
    },
  },
  required: ['path', 'to'],
})

/**
 * @param {{path: string, to: string}} args
 * @param {ToolContext} context
 */
export async function executeMoveDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }
  const from = pathOf(api, document)
  const target = placeToMoveTo(api, context.storyId, document, args.to, sees)
  if ('error' in target) return target

  if (context.propose) {
    return {
      ...propose(context, {
        documentId: document.id,
        path: from,
        tool: 'move_document',
        old: from,
        new: target.path,
      }),
      to: target.path,
      note: moveProposedNote(from),
    }
  }

  const { relinked } = moveTo(api, document, target)
  const moved = api.get(document.id)
  const path = pathOf(api, moved)
  record(context, { documentId: document.id, path, tool: 'move_document', old: from, new: path })
  const linksUpdated = relinked
    .map(id => api.get(id))
    .filter(linking => linking && sees(linking))
    .map(linking => pathOf(api, linking))
  return {
    success: true,
    document: { id: moved.id, title: moved.title, type: moved.type, path },
    from,
    ...(linksUpdated.length > 0 ? { linksUpdated } : {}),
  }
}

/**
 * What the model is told when a move waits on the writer: where the document
 * still is, since the next call in the turn has to name it there.
 * @param {string} from
 */
const moveProposedNote = from =>
  `Not moved yet. The writer is asked in the chat, and it moves only if they accept. Until then it is still at "${from}". Tell them what you asked to move and why.`
