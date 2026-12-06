/**
 * @module ai/tools/documents/folder
 * @description `create_folder`: a new, empty folder.
 */

import { defineTool } from '../defined.js'
import { open, pathOf, record, resolveNewPath } from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */

// ============================================================================
// create_folder
// ============================================================================

/** @type {ToolDefinition} */
export const createFolderDefinition = defineTool('tools/documents/folder', 'create_folder', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
  },
  required: ['path'],
})

/**
 * @param {{path: string}} args
 * @param {ToolContext} context
 */
export async function executeCreateFolder(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const target = resolveNewPath(api, context.storyId, args.path, sees)
  if ('error' in target) return target

  const folder = api.createFolder(target.parentId, target.title)
  record(context, {
    documentId: folder.id,
    path: target.path,
    tool: 'create_folder',
    old: '',
    new: '',
  })
  return {
    success: true,
    document: {
      id: folder.id,
      title: folder.title,
      type: folder.type,
      path: pathOf(api, api.get(folder.id)),
    },
  }
}
