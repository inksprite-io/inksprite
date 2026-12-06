/**
 * @module ai/tools/documents/create
 * @description `create_document`: a new document at a path whose folder is there.
 */

import { defineTool } from '../defined.js'
import { keepsAsWritten } from '@/source/language.js'
import { withoutComments } from '@/editor/comments.js'
import { plainIf } from './common.js'
import { noteWrite, open, pathOf, propose, record, resolveNewPath } from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */

/** @type {ToolDefinition} */
export const createDocumentDefinition = defineTool('tools/documents/create', 'create_document', {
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
 * @param {{path: string, content?: string}} args
 * @param {ToolContext} context
 */
export async function executeCreateDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const target = resolveNewPath(api, context.storyId, args.path, sees)
  if ('error' in target) return target

  // What the model writes never makes a comment: add_comment does. A script,
  // a table or plain text is kept as written, which a plain document holds
  // none in.
  const plain = keepsAsWritten(target.title)
  const body = plain ? args.content || '' : withoutComments(args.content || '')
  if (context.propose) {
    return propose(context, {
      documentId: '',
      path: target.path,
      tool: 'create_document',
      old: '',
      new: body,
    })
  }

  const document = api.createTextDocument(target.parentId, target.title, body, plainIf(plain))
  noteWrite(context, api, api.get(document.id), '')
  record(context, {
    documentId: document.id,
    path: target.path,
    tool: 'create_document',
    old: '',
    new: document.content || '',
  })

  return {
    success: true,
    // Type and path both come back from what was stored: a model that asked
    // for the wrong thing can see that it did.
    document: {
      id: document.id,
      title: document.title,
      type: document.type,
      path: pathOf(api, api.get(document.id)),
    },
  }
}
