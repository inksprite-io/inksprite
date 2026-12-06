/**
 * @module ai/tools/documents/delete
 * @description `delete_document`: a document or a folder, to the trash.
 */

import { defineTool } from '../defined.js'
import { rootIdFor } from '@/stores/migrations/projectTree.js'
import { inRepository } from '@/source/tree.js'
import { findByPath, namedElsewhere, noDocument, open, pathOf, propose, record } from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */

// ============================================================================
// delete_document
// ============================================================================

/**
 * What the model is told when a delete waits on the writer. The note every
 * proposal gets was not enough: told the delete was proposed, and having read
 * that it goes to the trash, the model told the writer it was in the trash.
 * This one was not enough either until the description said a delete can wait
 * on the writer too.
 */
export const DELETE_PROPOSED_NOTE =
  'Not deleted yet, and not in the trash. The writer is asked in the chat, and it goes to the trash only if they accept. Tell them what you asked to delete and why.'

/** @type {ToolDefinition} */
export const deleteDocumentDefinition = defineTool('tools/documents/delete', 'delete_document', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
  },
  required: ['path'],
})

/**
 * Move a document or folder to the project's trash. A folder holding
 * something this chat doesn't see is refused: the model can't know what it
 * would take with it. Recorded with the turn's other changes, so rewinding
 * past the turn brings it back from the trash.
 *
 * @param {{path: string}} args
 * @param {ToolContext} context
 */
export async function executeDeleteDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }
  if (document.id === rootIdFor(context.storyId)) {
    return { error: 'The project itself is not deleted from here.' }
  }
  const path = pathOf(api, document)
  if (inRepository(api.get, document) && document.kind !== 'repository') {
    return { error: `"${path}" is part of a repository, which is read-only.` }
  }
  /** @type {Document[]} */
  const inside = []
  const walk = (/** @type {string} */ id) => {
    for (const child of api.childrenOf(id)) {
      inside.push(child)
      walk(child.id)
    }
  }
  walk(document.id)
  if (sees && inside.some(child => !sees(child))) {
    return { error: `"${path}" holds documents kept from this chat. Ask the writer to delete it.` }
  }

  const going = {
    path,
    type: document.type,
    ...(inside.length > 0 ? { inside: inside.length } : {}),
  }
  const edit = { documentId: document.id, path, tool: 'delete_document', old: '', new: '' }
  if (context.propose) {
    return { ...propose(context, edit), document: going, note: DELETE_PROPOSED_NOTE }
  }

  api.trash(document.id)
  record(context, edit)
  return {
    success: true,
    deleted: going,
    note: "In the project's trash, where the writer can restore it.",
  }
}
