/**
 * @module composables/useLastFind
 * @description What the writer last looked for in a document, kept while the
 * app is open.
 *
 * Each document's view, and its find with it, is made again as its tab comes
 * forward: a text document's (`Editor`), a plain one's (`PlainText`), a file
 * of text's (`CodeView`) and a PDF's (`PdfView`). They share one search, as
 * a Mac's apps share what was last looked for, so that Command-F with nothing
 * selected opens on it in whichever document the writer has gone on to.
 * Looking for something else, in any of them, or picking a match in the
 * project's search, makes that the last.
 *
 * The chat's find is its own (`useChatFind`).
 */

import { ref } from 'vue'

const query = ref('')
const matchCase = ref(false)
const wholeWord = ref(false)
/** What the editor's find replaces with. */
const replacement = ref('')

/** The last search, shared by every document's find. */
export function useLastFind() {
  return { query, matchCase, wholeWord, replacement }
}

/** For tests: forget the last search. */
export function clearLastFind() {
  query.value = ''
  matchCase.value = false
  wholeWord.value = false
  replacement.value = ''
}
