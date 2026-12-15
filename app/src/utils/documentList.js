/**
 * @module utils/documentList
 * @description A project's documents as they are listed for opening one:
 * each by its path, found by words of it, and in an order.
 *
 * Every document that opens is listed, wherever it is in the tree: in
 * folders, and under a document that holds others. Folders open nothing and
 * are not listed, but their names are in the paths, so a folder's name finds
 * everything in it.
 *
 * Pure: the tree comes from `useDocuments`.
 */

import { compareNames } from './compareNames.js'
import { folded } from './projectList.js'
import { isTime } from './times.js'

/** A day, in ms: how far ahead of this device's clock a time is still taken as now. */
const DAY = 24 * 60 * 60 * 1000

/** @typedef {import('@/types/models.js').Document} Document */

/**
 * A document in the list.
 *
 * @typedef {Object} DocumentRow
 * @property {string} id
 * @property {string} name - Its title, or "Untitled"
 * @property {string[]} folders - The titles above it, the top first
 * @property {number} [edited] - When its text last changed, or, for one
 *   from before that was kept, when it last changed at all
 * @property {number} [created]
 * @property {Document} document
 */

/**
 * What a list is sorted by, and which way.
 *
 * @typedef {{by: 'name'|'edited'|'created', descending: boolean}} DocumentOrder
 */

/**
 * Every document in a project that opens, in the outline's order.
 *
 * @param {(parentId: string) => Document[]} childrenOf - In display order
 * @param {string} rootId - The project's root
 * @returns {DocumentRow[]}
 */
export function documentRows(childrenOf, rootId) {
  const now = Date.now()
  /**
   * A time as the list shows it. A row another device synced may hold
   * anything, so the list shows no time that isn't one, and none more than a
   * day ahead of now, which would hold a document at the top of the latest for good. A
   * clock a little ahead of this one's shows as now.
   *
   * @param {unknown} time
   * @returns {number|undefined}
   */
  const shown = time =>
    isTime(time) && time > 0 && time <= now + DAY ? Math.min(time, now) : undefined
  /** @type {DocumentRow[]} */
  const rows = []
  /**
   * @param {string} parentId
   * @param {string[]} folders
   */
  const walk = (parentId, folders) => {
    for (const document of childrenOf(parentId)) {
      const name = document.title || 'Untitled'
      if (document.type !== 'folder') {
        rows.push({
          id: document.id,
          name,
          folders,
          edited: shown(document.edited) ?? shown(document.updated),
          created: shown(document.created),
          document,
        })
      }
      walk(document.id, [...folders, name])
    }
  }
  walk(rootId, [])
  return rows
}

/**
 * By path, a folder at a time, numbers as numbers, with two of one path in a
 * fixed order.
 *
 * @param {DocumentRow} a
 * @param {DocumentRow} b
 * @returns {number}
 */
const byPath = (a, b) => {
  const left = [...a.folders, a.name]
  const right = [...b.folders, b.name]
  for (let at = 0; at < Math.min(left.length, right.length); at++) {
    const compared = compareNames(left[at], right[at])
    if (compared) return compared
  }
  return left.length - right.length || a.id.localeCompare(b.id)
}

/**
 * In the order asked for. Documents with the same time go by path, whichever
 * way the times run.
 *
 * @param {DocumentRow[]} rows
 * @param {DocumentOrder} order
 * @returns {DocumentRow[]}
 */
export function sortDocuments(rows, { by, descending }) {
  const sign = descending ? -1 : 1
  const compare =
    by === 'name'
      ? byPath
      : (/** @type {DocumentRow} */ a, /** @type {DocumentRow} */ b) => (a[by] || 0) - (b[by] || 0)
  return [...rows].sort((a, b) => sign * compare(a, b) || byPath(a, b))
}

/**
 * The documents with every word of the query somewhere in their paths, in
 * the order asked for: those with every word in their own names first, and
 * then those found by their folders'. "Chapter 3" is the document called
 * that before the chapters of Part 3.
 *
 * @param {DocumentRow[]} rows
 * @param {string} query
 * @param {DocumentOrder} order
 * @returns {DocumentRow[]}
 */
export function documentsFound(rows, query, order) {
  const words = folded(query).split(/\s+/).filter(Boolean)
  /** @param {string} text */
  const hasAll = text => words.every(word => text.includes(word))
  /** @type {DocumentRow[]} */
  const named = []
  /** @type {DocumentRow[]} */
  const inFolders = []
  for (const row of rows) {
    const name = folded(row.name)
    if (hasAll(name)) named.push(row)
    else if (hasAll(folded([...row.folders, name].join('/')))) inFolders.push(row)
  }
  return [...sortDocuments(named, order), ...sortDocuments(inFolders, order)]
}
