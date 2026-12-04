/**
 * @module composables/useContents
 * @description The contents of the document showing in the editor, listed
 * under the outline: a text document's headings, or a PDF's bookmarks, with
 * the one the writer is in, and going to one.
 *
 * A text document's are read from the document itself, as the editor has it
 * or as it was saved. A PDF's are in the file, which only its view opens, so
 * the view hands them over here once it has read them, and they are kept
 * while the app is open.
 *
 * Where the writer is comes from the view too, as it scrolls. Going to an
 * entry is asked here and taken up by the view that shows its document, as
 * a search's match is (`useProjectSearch`): on a phone the list and the
 * document are different views, and the document's is made by the going.
 *
 * Which entries the writer has folded is kept here too, for each document,
 * while the app is open: the list is made again each time it shows.
 */

import { reactive, readonly, ref, shallowReactive } from 'vue'
import { useDocuments } from './useDocuments.js'
import { useEditor } from './useEditor.js'
import { useFileView } from './useFileView.js'
import { headingsIn } from '@/editor/headings.js'
import { parseMarkdown } from '@/editor/markdown.js'
import { contentsOf, sameContents } from '@/utils/contents.js'

/**
 * @typedef {import('@/utils/contents.js').ContentsEntry} ContentsEntry
 *
 * An entry gone to: the nth of its document's. `seq` counts the goings, so
 * going to the same one again is asked again: the writer has scrolled since.
 * @typedef {{ documentId: string, index: number, seq: number }} EntryAsked
 */

/** The bookmarks of each PDF a view has opened. @type {Map<string, ContentsEntry[]>} */
const bookmarks = shallowReactive(new Map())

/** The entry each document's view is in, by its index; -1 above the first. @type {Map<string, number>} */
const places = reactive(new Map())

/**
 * The entries folded in each document, by what each is folded by
 * (`utils/contents.js`, `rowsOf`).
 *
 * @type {Map<string, Set<string>>}
 */
const folds = reactive(new Map())

/** No entries: what is folded in a document nothing was ever folded in. @type {Set<string>} */
const NONE = new Set()

/** @type {import('vue').Ref<EntryAsked|null>} */
const asked = ref(null)
let asks = 0
/** The going a view has taken up: each is taken once. */
let taken = 0

/** The entry gone to last, for the views to watch. */
export const entryAsked = readonly(asked)

/**
 * Keep a PDF's bookmarks, as its view read them from the file.
 *
 * @param {string} documentId
 * @param {Array<{title: string, level: number}>} found - In the outline's order
 */
export const keepBookmarks = (documentId, found) => {
  bookmarks.set(documentId, contentsOf(found))
}

/**
 * Keep which entry a document's view is in, as it scrolls.
 *
 * @param {string} documentId
 * @param {number} index - The entry's, or -1 above the first
 */
export const keepPlace = (documentId, index) => {
  if (places.get(documentId) !== index) places.set(documentId, index)
}

/**
 * Go to an entry: the view that shows its document takes it up. The list
 * shows the writer there at once, since the view may not be made yet.
 *
 * @param {string} documentId
 * @param {number} index
 */
export const goToEntry = (documentId, index) => {
  asked.value = { documentId, index, seq: ++asks }
  keepPlace(documentId, index)
}

/**
 * The entry gone to, if it was in this document and no view has taken it up
 * yet. Asked by a view when the going changes and when it is made.
 *
 * @param {string} documentId
 * @returns {number|null} Its index
 */
export const takeEntry = documentId => {
  const now = asked.value
  if (!now || now.documentId !== documentId || now.seq === taken) return null
  taken = now.seq
  return now.index
}

/**
 * The entries folded in a document, by their keys.
 *
 * @param {string} documentId
 * @returns {Set<string>}
 */
export const foldedIn = documentId => folds.get(documentId) ?? NONE

/**
 * Fold entries of a document, or unfold them.
 *
 * @param {string} documentId
 * @param {string[]} keys - What each is folded by
 * @param {boolean} to - Folded, or not
 */
export const setFolded = (documentId, keys, to) => {
  if (!folds.has(documentId)) {
    if (!to) return
    folds.set(documentId, new Set())
  }
  const folded = /** @type {Set<string>} */ (folds.get(documentId))
  for (const key of keys) {
    if (to) folded.add(key)
    else folded.delete(key)
  }
}

/** Forget every document's contents, what was folded and where the writer was. For tests. */
export const clearContents = () => {
  bookmarks.clear()
  places.clear()
  folds.clear()
  asked.value = null
}

/**
 * The contents of a project's documents.
 *
 * @param {string} storyId
 * @returns {{
 *   entriesOf: (documentId: string) => ContentsEntry[],
 *   placeOf: (documentId: string) => number,
 * }}
 */
export function useContents(storyId) {
  const api = useDocuments(storyId)
  const editor = useEditor()
  const fileView = useFileView(storyId)

  /**
   * The saved text last read, and the list last made, which is handed out
   * again while a document reads the same. One of each, by what they say
   * and not whose they are: a whole document read for every one opened would
   * be kept for as long as the outline was.
   */
  /** @type {{ content: string, doc: import('prosemirror-model').Node }|null} */
  let parsed = null
  /** @type {ContentsEntry[]} */
  let listed = []

  /**
   * A text document's headings: as the editor has it, if it is open, or as
   * it was last saved.
   *
   * @param {string} documentId
   * @returns {ContentsEntry[]}
   */
  const headingsOf = documentId => {
    let doc = editor.stateOf(documentId)?.doc
    if (doc) {
      // The editor has the document: there is no reading of ours to keep.
      parsed = null
    } else {
      const content = api.currentContent(documentId)
      if (parsed?.content !== content) parsed = { content, doc: parseMarkdown(content) }
      doc = parsed.doc
    }
    const entries = contentsOf(headingsIn(doc))
    if (!sameContents(listed, entries)) listed = entries
    return listed
  }

  /**
   * A document's contents: a laid out text's headings, a PDF's bookmarks
   * once its view has read them, and nothing for anything else. Nor for a
   * PDF showing as its text: there are no pages there to go to, and an entry
   * gone to would wait for them, and be gone to whenever they next showed.
   *
   * @param {string} documentId
   * @returns {ContentsEntry[]}
   */
  const entriesOf = documentId => {
    const document = api.get(documentId)
    if (!document) return []
    if (document.type === 'file') {
      return fileView.showsText(documentId) ? [] : (bookmarks.get(documentId) ?? [])
    }
    if (document.type !== 'text' || api.isPlain(documentId)) return []
    return headingsOf(documentId)
  }

  /**
   * Which of a document's entries its view is in.
   *
   * @param {string} documentId
   * @returns {number} Its index, or -1 for none
   */
  const placeOf = documentId => places.get(documentId) ?? -1

  return { entriesOf, placeOf }
}
