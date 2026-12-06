/**
 * @module ai/tools/documents/kept
 * @description A place for what is kept from the web, for `save_web_page`.
 */

import { rootIdFor } from '@/stores/migrations/projectTree.js'
import { repositoryOf } from '@/source/tree.js'
import { findByPath, open, pathOf, resolveNewPath, visibleDocuments } from './project.js'

/** @typedef {import('../registry.js').ToolContext} ToolContext */

// ============================================================================
// A place for what is kept from the web (save_web_page, in ../web/save.js)
// ============================================================================

/**
 * The folder something kept from the web goes in: one the chat can see, by
 * its path as list_documents gives it, outside any repository. The top of the
 * project when no path is given. Never made: the folder has to exist, as it
 * does for create_document.
 *
 * @param {ToolContext} context
 * @param {string|undefined} path
 * @returns {Promise<{id: string, path: string}|{error: string}>}
 */
export async function folderToKeepIn(context, path) {
  const { api, sees } = await open(context.storyId, context.chatId)
  const asked = typeof path === 'string' ? path.trim().replace(/^\/+|\/+$/g, '') : ''
  if (!asked) return { id: rootIdFor(context.storyId), path: '' }
  const folder = findByPath(api, context.storyId, asked, sees)
  if (!folder) {
    return {
      error: `No folder at "${asked}". list_documents shows the folders that exist; create_folder adds one.`,
    }
  }
  if (!api.takesDocuments(folder)) return { error: `"${asked}" is a document, not a folder.` }
  if (repositoryOf(api.get, folder)) {
    return { error: `"${asked}" is in a repository, which is read-only. Put it elsewhere.` }
  }
  return { id: folder.id, path: pathOf(api, folder) }
}

/**
 * Where what is at an address is in the project already, by the address it
 * was kept from, when the chat can see it there.
 *
 * @param {ToolContext} context
 * @param {string} url
 * @returns {Promise<string|null>} Its path
 */
export async function keptFrom(context, url) {
  const { api, sees } = await open(context.storyId, context.chatId)
  const found = visibleDocuments(api, context.storyId, sees).find(document => document.url === url)
  return found ? pathOf(api, found) : null
}

/**
 * A document's path, as every tool gives it: of a document in the call's
 * project that the caller sees, and of no other. An id is known across
 * projects, and stays known after its document is hidden, so one of another
 * project, or of a document hidden since, is answered as one that is
 * nobody's: its path would say where it is and what it is called.
 *
 * @param {ToolContext} context
 * @param {string} id
 * @returns {Promise<string>} '' when it is not there
 */
export async function pathInProject(context, id) {
  const { api, sees } = await open(context.storyId, context.chatId)
  const document = api.get(id)
  if (!document || document.storyId !== context.storyId || !sees(document)) return ''
  return pathOf(api, document)
}

/**
 * Where a new document would go, by the path a tool was given, as
 * create_document finds it: a folder that is there, outside a repository,
 * and a name nothing there has. For a tool kept in a module of its own.
 *
 * @param {ToolContext} context
 * @param {string} path
 * @returns {Promise<{parentId: string, title: string, path: string}|{error: string}>}
 */
export async function newDocumentAt(context, path) {
  const { api, sees } = await open(context.storyId, context.chatId)
  return resolveNewPath(api, context.storyId, path, sees)
}
