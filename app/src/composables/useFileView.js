/**
 * @module composables/useFileView
 * @description Whether a file is showing as the file, or as its text.
 *
 * A file's tab opens on the file: the picture, the PDF's pages as the app
 * draws them (`PdfView`), or a line saying there is no preview of this kind. Its text — what
 * was read out of it at import, and what the model reads — is a switch away,
 * in the same field a plain document is edited in, and editable there: the
 * extraction is the writer's to correct or cut down. The switch is remembered
 * for the session, per document, the way the outline's summaries are.
 *
 * Where a file's view was left is kept here too, while the app is open: a
 * view is made each time its tab comes forward, and starts where the last
 * one over the file was. A PDF's says at what size too; an epub's, a Word
 * file's and a web page's reader by the block of its text it was at, and a
 * file of text as the code view keeps its own place.
 */

import { reactive } from 'vue'
import { sessionStorage } from '../utils/sessionStorage.js'
import { useDocuments } from './useDocuments.js'
import { isSourceFile } from '@/source/tree.js'

/** Which documents are showing as text, shared by every panel and menu. */
const asText = reactive(new Set())

/** The session key a document's choice is kept under. */
const keyFor = (/** @type {string} */ documentId) => `file-view:${documentId}:text`

/**
 * Where a PDF's view is scrolled to: the page at the top of its panel, and
 * how far down that page the panel's top is, as a part of the page's height.
 * In the space over a page that is under 0, and in the space under it, over 1.
 * With it, how large the pages were.
 *
 * @typedef {Object} PagePlace
 * @property {number} page - Counted from one
 * @property {number} down
 * @property {number} [zoom] - A part of the size the file gives its pages
 */

/**
 * Where a reader (an epub's chapters, a Word file, a web page's article) is
 * scrolled to: the block of its text at the top of its panel, a paragraph or
 * a heading counted from the first, and how far down that block the panel's
 * top is, as a part of its height. Its words reflow as the panel is resized,
 * and they stay at the top.
 *
 * @typedef {Object} ReadingPlace
 * @property {number} block - Counted from zero
 * @property {number} down
 */

/**
 * Where a file of text is scrolled to: its offset, and CodeMirror's own
 * anchor, which says it by the line at the top (`scrollSnapshot`).
 *
 * @typedef {Object} TextPlace
 * @property {number} top
 * @property {unknown} anchor
 */

/**
 * Where a file's view was left, by the view it was in.
 *
 * @typedef {PagePlace|ReadingPlace|TextPlace} FilePlace
 */

/** Where each file's view was left, by its document. @type {Map<string, FilePlace>} */
const left = new Map()

/**
 * Keep where a file's view was left, for the next view over it to start at.
 *
 * @param {string} documentId
 * @param {FilePlace} place
 */
export const rememberPlace = (documentId, place) => {
  left.set(documentId, place)
}

/**
 * Where a file's view was left, if one has been.
 *
 * @param {string} documentId
 * @returns {FilePlace|null}
 */
export const placeLeft = documentId => left.get(documentId) ?? null

/**
 * @param {string} storyId
 */
export function useFileView(storyId) {
  const api = useDocuments(storyId)

  /**
   * Whether this document's tab shows its text rather than the file.
   * @param {string} documentId
   * @returns {boolean}
   */
  const showsText = documentId => {
    if (asText.has(documentId)) return true
    if (!sessionStorage.get(keyFor(documentId), false)) return false
    asText.add(documentId)
    return true
  }

  /**
   * Show the file's text, or the file again.
   * @param {string} documentId
   * @param {boolean} text
   */
  const setShowsText = (documentId, text) => {
    if (text) asText.add(documentId)
    else asText.delete(documentId)
    sessionStorage.set(keyFor(documentId), text)
  }

  /**
   * The menu entry for the switch, worded for the way it would go. Only a
   * file has a file to show; anything else gets none.
   * @param {string} documentId
   * @returns {import('primevue/menuitem').MenuItem|null}
   */
  const fileViewItem = documentId => {
    const document = api.get(documentId)
    if (document?.type !== 'file') return null
    // A source file is shown as its text already, and is not for editing.
    if (isSourceFile(api.get, document)) return null
    const text = showsText(documentId)
    return {
      label: text ? 'Show the file' : 'Show as text',
      icon: text ? 'pi pi-file' : 'pi pi-align-left',
      command: () => setShowsText(documentId, !text),
    }
  }

  return { showsText, setShowsText, fileViewItem }
}

/** For tests: forget every choice, and where every view was left. */
export function clearFileViews() {
  asText.clear()
  left.clear()
}
