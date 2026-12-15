/**
 * @module composables/useTreeSelection
 * @description The rows selected in a project's outline, to act on together.
 *
 * As in Finder and VS Code: Command-click (Control-click off a Mac) adds a
 * row to the selection or takes it out, Shift-click adds the rows from the
 * one clicked last to this one, and Shift with an arrow does the same from
 * the keys. What was selected before stays selected: a run is added to it,
 * and the next Shift-click from the same row changes the run alone, longer
 * or shorter. A plain click is the outline's as it always was, opening a
 * document or twisting a folder, and leaves the selection to the document
 * open, which is the selection whenever nothing else is.
 *
 * What is selected is deleted, dragged, shared and hidden together, from the
 * menu of any of its rows. The project's own row is never in it.
 *
 * One selection per project, for as long as the page is open.
 */

import { computed, shallowRef } from 'vue'
import { useDocuments } from '@/composables/useDocuments.js'
import { ancestorsOf } from '@/utils/ancestors.js'

const isMac = /Mac|iP(hone|ad|od)/.test(
  (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || ''
)

/**
 * What a click does to the selection: Command (Control off a Mac) adds or
 * takes away the row, and Shift, with Command or without, adds a run of rows.
 *
 * @param {MouseEvent|KeyboardEvent} event
 * @returns {'toggle'|'range'|null} Null for a plain click
 */
export function selectKeyOf(event) {
  if (event.altKey) return null
  if (event.shiftKey) return 'range'
  return (isMac ? event.metaKey : event.ctrlKey) ? 'toggle' : null
}

/**
 * Whether a key deletes what is selected: Command-Backspace on a Mac, as in
 * Finder, and Delete elsewhere.
 *
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
export function isDeleteKey(event) {
  if (event.altKey || event.shiftKey) return false
  if (isMac) return event.metaKey && !event.ctrlKey && event.key === 'Backspace'
  return !event.metaKey && !event.ctrlKey && event.key === 'Delete'
}

/**
 * Each project's selection, kept with its documents' instance and gone with it.
 * @type {WeakMap<object, ReturnType<typeof makeSelection>>}
 */
const selections = new WeakMap()

/**
 * @param {ReturnType<typeof useDocuments>} api - The project's documents
 */
const makeSelection = api => {
  /**
   * The rows picked out, in the order they were; null while the selection is
   * the document open. @type {import('vue').ShallowRef<string[]|null>}
   */
  const picked = shallowRef(null)

  /** The rows being carried along by a drag of another selected row. @type {import('vue').ShallowRef<string[]>} */
  const carried = shallowRef([])

  /** Where a run of rows is selected from: the row last added or taken away. @type {string|null} */
  let anchor = null

  /** What was selected before the run from the anchor, which the run is added to. @type {string[]} */
  let base = []

  /**
   * The document a plain click in the outline is opening, until it is open:
   * a large one can take a moment, and the rows picked meanwhile are kept
   * when it arrives. @type {string|null}
   */
  let opening = null

  const pickedSet = computed(() => new Set(picked.value ?? []))
  const carriedSet = computed(() => new Set(carried.value))

  /** Whether more than one row is selected, which is when the rows act together. */
  const many = computed(() => (picked.value?.length ?? 0) > 1)

  const rootId = () => api.root.value?.id

  /**
   * Whether a row is selected.
   * @param {string} documentId
   * @param {string|null} activeId - The document open, which is the selection when nothing is picked
   */
  const isSelected = (documentId, activeId) =>
    picked.value ? pickedSet.value.has(documentId) : documentId === activeId

  /** @param {string} documentId */
  const isCarried = documentId => carriedSet.value.has(documentId)

  /** Back to the document open being the selection. */
  const clear = () => {
    picked.value = null
    anchor = null
    base = []
    opening = null
  }

  /**
   * A plain click is opening a document: the selection goes back to it.
   * @param {string} documentId
   */
  const open = documentId => {
    clear()
    opening = documentId
  }

  /**
   * Another document is open. The selection goes back to it, unless it is
   * the one the outline was opening, which the selection already went back
   * to when it was clicked.
   * @param {string|null} documentId
   */
  const opened = documentId => {
    const awaited = opening
    opening = null
    if (!documentId || documentId !== awaited) clear()
  }

  /**
   * The document open, or the one the outline is opening.
   * @param {string|null} activeId
   */
  const openOf = activeId => opening ?? activeId

  /**
   * The focus moved to a row with a plain arrow: the row alone is selected,
   * so that what a key acts on is the row with the focus, and the next run
   * starts afresh from it. The project's own row selects nothing.
   * @param {string} documentId
   */
  const moveTo = documentId => {
    picked.value = documentId === rootId() ? [] : [documentId]
    anchor = null
    base = picked.value
  }

  /**
   * What is selected now, as a list to change: the rows picked, or the
   * document open when its row is on screen.
   * @param {string|null} seedId - The document open, if its row is on screen
   */
  const current = seedId => picked.value ?? (seedId && seedId !== rootId() ? [seedId] : [])

  /**
   * Add a row to the selection, or take it out.
   * @param {string} documentId
   * @param {string|null} seedId - The document open, if its row is on screen
   */
  const toggle = (documentId, seedId) => {
    if (documentId === rootId()) return
    const now = current(seedId)
    picked.value = now.includes(documentId)
      ? now.filter(id => id !== documentId)
      : [...now, documentId]
    anchor = documentId
    base = picked.value
  }

  /**
   * Add the rows from the anchor to this one to what was selected before the
   * run, in place of the run from the anchor last time. Without an anchor on
   * screen a run starts afresh, added to everything selected, from the row
   * given to start at, or else from this one.
   * @param {string[]} rowIds - The rows on screen, in reading order
   * @param {string} documentId
   * @param {string|null} seedId - The document open, if its row is on screen
   * @param {string|null} [startId] - Where a fresh run starts: the document open, unless said
   */
  const extend = (rowIds, documentId, seedId, startId = seedId) => {
    const to = rowIds.indexOf(documentId)
    if (to < 0) return
    if (!anchor || !rowIds.includes(anchor)) {
      anchor = [startId, documentId].find(id => id && rowIds.includes(id)) ?? documentId
      base = current(seedId)
    }
    const at = rowIds.indexOf(anchor)
    const run = rowIds.slice(Math.min(at, to), Math.max(at, to) + 1).filter(id => id !== rootId())
    picked.value = [...base.filter(id => !run.includes(id)), ...run]
  }

  /**
   * Let go of what is under a folder: shut, its rows are not there to see
   * what would be done to them.
   * @param {string} folderId
   */
  const forgetUnder = folderId => {
    const now = picked.value
    if (!now) return
    const kept = now.filter(id => !isUnder(id, folderId))
    if (kept.length !== now.length) picked.value = kept
  }

  /**
   * @param {string} documentId
   * @param {string} folderId
   */
  const isUnder = (documentId, folderId) => {
    for (const at of ancestorsOf(api.get, api.get(documentId))) if (at.id === folderId) return true
    return false
  }

  /**
   * The documents to act on: those selected that are still there, less any
   * under another selected, which goes with it, and less the project's own
   * row. In the order given, where one is; in the order picked otherwise.
   * @param {string[]} [order] - The rows on screen, in reading order
   * @returns {string[]}
   */
  const chosen = order => {
    const ids = (picked.value ?? []).filter(id => id !== rootId() && api.get(id))
    const top = ids.filter(id => !ids.some(other => other !== id && isUnder(id, other)))
    if (!order) return top
    const place = (/** @type {string} */ id) => {
      const at = order.indexOf(id)
      return at < 0 ? order.length : at
    }
    return top.sort((a, b) => place(a) - place(b))
  }

  /**
   * Move documents dragged along with another to just after it, where it was
   * dropped, in the order given. Any that cannot go there stay where they
   * are, as a drag of one alone would be refused there.
   * @param {string} leaderId - The document dragged
   * @param {string[]} followerIds
   */
  const follow = (leaderId, followerIds) => {
    const parentId = api.get(leaderId)?.parentId
    const parent = parentId ? api.get(parentId) : null
    if (!parentId || !parent) return
    const going = followerIds.filter(id => {
      const document = api.get(id)
      if (!document || id === leaderId) return false
      if (!api.takesDocuments(parent) && document.parentId !== parentId) return false
      return document.parentId === parentId || api.canDropInto(parentId, id)
    })
    if (going.length === 0) return
    const order = api
      .childrenOf(parentId)
      .map(child => child.id)
      .filter(id => !going.includes(id))
    order.splice(order.indexOf(leaderId) + 1, 0, ...going)
    api.reorder(parentId, order)
  }

  return {
    picked,
    carried,
    many,
    isSelected,
    isCarried,
    clear,
    open,
    opened,
    openOf,
    moveTo,
    toggle,
    extend,
    forgetUnder,
    chosen,
    follow,
  }
}

/**
 * The outline's selection for a project.
 * @param {string} storyId
 */
export function useTreeSelection(storyId) {
  const api = useDocuments(storyId)
  let selection = selections.get(api)
  if (!selection) {
    selection = makeSelection(api)
    selections.set(api, selection)
  }
  return selection
}
