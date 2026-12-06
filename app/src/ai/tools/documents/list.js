/**
 * @module ai/tools/documents/list
 * @description `list_documents`: what the project holds, by full path.
 */

import { defineTool } from '../defined.js'
import { describeRepository, isRepository, isSourceFile, repositoryOf } from '@/source/tree.js'
import { lineCount } from '@/source/text.js'
import { countOpen } from '@/editor/comments.js'
import { extensionFor, isData, isUnreadText, sizeLabel } from '@/files/inspect.js'
import { currentDigests } from '@/jobs/index.js'
import { counted } from './common.js'
import {
  entriesBelow,
  findByPath,
  goesByThatName,
  namedElsewhere,
  open,
  pathOf,
} from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */

// ============================================================================
// list_documents — what the project holds, by full path
// ============================================================================

/** How many entries a listing shows before it lists less deep. */
export const LISTING_LIMIT = 200

/** The longest a listing's line on what something is about runs, in characters. */
const ABOUT_MOST = 300

/**
 * What a listing says a document or folder is about: the first line of the
 * writer's summary, or else of explore's digest while it is current.
 *
 * @param {Document} document
 * @param {(id: string) => boolean} current - Which digests are current
 * @returns {string}
 */
function aboutLine(document, current) {
  const digest = document.digest && current(document.id) ? document.digest.line : ''
  const line = (document.summary?.trim().split('\n')[0] || digest).replace(/\s+/g, ' ').trim()
  if (line.length <= ABOUT_MOST) return line
  const cut = line.slice(0, ABOUT_MOST)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), ABOUT_MOST / 2))}…`
}

/** @type {ToolDefinition} */
export const listDocumentsDefinition = defineTool('tools/documents/list', 'list_documents', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    depth: {
      type: 'integer',
    },
  },
})

/**
 * What kind of file a file document is, for its listing: `file, pdf`. The
 * title lost its extension at import, and a link to the file needs it.
 *
 * @param {Document} document
 * @returns {string}
 */
function fileKind(document) {
  const extension = extensionFor(document.mime || '')
  return extension ? `file, ${extension}` : 'file'
}

/**
 * One entry of a listing, as a line: its path, and what can be said of it.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {number|null} hidden - For a folder, or a document that holds others,
 *   listed without what is in it, how many entries are under it
 * @returns {string}
 */
function listingLine(api, document, hidden) {
  const path = pathOf(api, document)
  if (document.type === 'folder') {
    if (hidden === null) return `${path}/`
    return `${path}/ — ${hidden === 0 ? 'empty' : `${counted(hidden)} inside, not listed`}`
  }
  const facts = isSourceFile(api.get, document)
    ? ['code', `${counted(lineCount(document.content || ''))} lines`]
    : [
        ...(document.type === 'file' ? [fileKind(document)] : []),
        ...(typeof document.pages === 'number' ? [`${counted(document.pages)} pages`] : []),
        ...(isUnreadText(document)
          ? [sizeLabel(document.size || 0), 'too large to read']
          : isData(document.mime || '')
            ? [sizeLabel(document.size || 0)]
            : [`${counted(document.wordCount || 0)} words`]),
      ]
  const comments = document.type === 'text' ? countOpen(document.comments) : 0
  if (comments > 0) facts.push(comments === 1 ? '1 comment' : `${counted(comments)} comments`)
  if (hidden) facts.push(`${counted(hidden)} inside, not listed`)
  return `${path} — ${facts.join(', ')}`
}

/**
 * List what is under a folder, by full path, as deep as fits in
 * LISTING_LIMIT entries or as deep as asked.
 *
 * Text rather than JSON: a listing is all names, and a line per name is a
 * fraction of the tokens. Full paths rather than indentation, so a small model
 * copies a path rather than assembling one. What an entry is about, where
 * something says, goes indented under it: the line is the address, and what
 * is under it is not.
 *
 * @param {{path?: string, depth?: number}} args
 * @param {ToolContext} context
 * @returns {Promise<string|{error: string}>}
 */
export async function executeListDocuments(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)
  const asked = typeof args?.path === 'string' && args.path.trim() ? args.path : '/'
  const folder = findByPath(api, context.storyId, asked, sees)
  if (!folder) {
    const named = namedElsewhere(
      api,
      context.storyId,
      asked,
      sees,
      doc => doc.type === 'folder' || api.childrenOf(doc.id).length > 0
    )
    return {
      error: `No folder at "${asked}". ${goesByThatName(named) || 'list_documents with no path lists the whole project.'}`,
    }
  }
  if (folder.type !== 'folder' && entriesBelow(api, folder.id, sees).length === 0) {
    return { error: `"${asked}" is a document, not a folder. read_document reads it.` }
  }

  // A repository listed from above is one line however deep the listing
  // goes: its files would otherwise fill the listing, and push the writer's
  // own folders up to their first level. Listing the repository lists it.
  /** @type {Map<string, number>} repository folder → how many files are in it */
  const folded = new Map()
  let entries = entriesBelow(api, folder.id, sees)
  if (!repositoryOf(api.get, folder)) {
    /** @type {{id: string, depth: number}|null} */
    let inside = null
    entries = entries.filter(entry => {
      if (inside && entry.depth > inside.depth) {
        if (entry.document.type !== 'folder') {
          folded.set(inside.id, (folded.get(inside.id) || 0) + 1)
        }
        return false
      }
      inside = null
      if (isRepository(entry.document)) {
        inside = { id: entry.document.id, depth: entry.depth }
        folded.set(entry.document.id, 0)
      }
      return true
    })
  }
  if (entries.length === 0) return `"${asked}" is empty.`
  const current = currentDigests(context.storyId)

  // As deep as asked, or the deepest level whose entries fit; at least the
  // folder's own children, however many there are.
  const deepest = Math.max(...entries.map(entry => entry.depth))
  let depth = Number.isInteger(args?.depth) && Number(args.depth) > 0 ? Number(args.depth) : deepest
  if (!(Number.isInteger(args?.depth) && Number(args.depth) > 0)) {
    while (depth > 1 && entries.filter(entry => entry.depth <= depth).length > LISTING_LIMIT) {
      depth--
    }
  }

  return entries
    .map((entry, at) => {
      if (entry.depth > depth) return null
      const files = folded.get(entry.document.id)
      if (files !== undefined) {
        return `${pathOf(api, entry.document)}/ — ${describeRepository(entry.document, files)}, not listed`
      }
      let hidden = null
      if (entry.depth === depth) {
        hidden = 0
        for (const below of entries.slice(at + 1)) {
          if (below.depth <= entry.depth) break
          hidden++
        }
      }
      const line = listingLine(api, entry.document, hidden)
      const about = aboutLine(entry.document, current)
      return about ? `${line}\n  ${about}` : line
    })
    .filter(Boolean)
    .join('\n')
}
