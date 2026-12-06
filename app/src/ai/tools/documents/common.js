/**
 * @module ai/tools/documents/common
 * @description What several of the document tools share.
 */

import { rootIdFor } from '@/stores/migrations/projectTree.js'
import { inRepository } from '@/source/tree.js'
import { pathOf, resolveNewPath } from './project.js'

/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */

/** @param {number} n */
export const counted = n => n.toLocaleString('en-US')

// ============================================================================
// create_document
// ============================================================================

/**
 * What a new document is made with when it is to be kept as written.
 *
 * @param {boolean} plain
 * @returns {Partial<Document>}
 */
export const plainIf = plain => (plain ? { plain: true } : {})

/**
 * Where a document would go, and under what name, or why it can't.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {Document} document
 * @param {string|undefined} to - The full path it should have
 * @param {(document: Document) => boolean} sees
 * @returns {{parentId: string, title: string, path: string}|{error: string}}
 */
export function placeToMoveTo(api, storyId, document, to, sees) {
  if (document.id === rootIdFor(storyId)) return { error: 'The project itself stays where it is.' }
  const from = pathOf(api, document)
  if (document.type !== 'text' && inRepository(api.get, document)) {
    return { error: `"${from}" is part of a repository, which is read-only.` }
  }

  const wanted = (to || '')
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean)
    .join('/')
  if (wanted === from) return { error: `"${from}" is already there.` }
  const target = resolveNewPath(api, storyId, wanted, sees, { stayingIn: document.parentId })
  if ('error' in target) {
    return {
      error: target.error.replace('Use update_document to change it.', 'Choose another name.'),
    }
  }
  if (target.parentId !== document.parentId && !api.canDropInto(target.parentId, document.id)) {
    return { error: `"${from}" cannot go into a folder inside itself.` }
  }
  return target
}

/**
 * Move a document to a place `placeToMoveTo` gave. The links to it, and from
 * it, still go where they went: those that would not are written again, and
 * which documents changed comes back.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {{parentId: string, title: string}} target
 * @returns {{relinked: string[]}}
 */
export function moveTo(api, document, target) {
  return api.keepingLinks(() => {
    if (target.parentId !== document.parentId) api.moveInto(target.parentId, document.id)
    if (api.get(document.id)?.title !== target.title) api.rename(document.id, target.title)
  })
}

/**
 * Whitespace as one space, for telling a wrong quote from a wrongly spaced one.
 * @param {string} text
 */
export const squash = text => text.replace(/\s+/g, ' ').trim()

/**
 * The lines of a document most like the passage that was not found, for a
 * model to see what it misquoted. Likeness is shared word bigrams against the
 * passage's first line; the window is that line with one either side.
 *
 * @param {string} content
 * @param {string} passage
 * @returns {string} A few lines of the document, or its opening when nothing is alike
 */
export function nearestContext(content, passage) {
  const lines = content.split('\n')
  const probe = passage.split('\n').find(line => line.trim()) || ''
  const bigrams = (/** @type {string} */ text) => {
    const words = squash(text).toLowerCase().split(' ')
    return new Set(words.slice(1).map((word, i) => `${words[i]} ${word}`))
  }
  const target = bigrams(probe)

  let best = -1
  let score = 0
  lines.forEach((line, i) => {
    const own = bigrams(line)
    let shared = 0
    for (const gram of own) if (target.has(gram)) shared++
    const likeness = shared / Math.max(1, Math.max(own.size, target.size))
    if (likeness > score) {
      score = likeness
      best = i
    }
  })

  if (best === -1) return lines.slice(0, 3).join('\n')
  return lines.slice(Math.max(0, best - 1), best + 2).join('\n')
}
