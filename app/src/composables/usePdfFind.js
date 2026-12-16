/**
 * @module composables/usePdfFind
 * @description A PDF's find, for `PdfView`.
 *
 * Only the pages near the screen are in the page, so the browser's own find
 * sees little of the file, and the view has one of its own: every page's
 * text is read the first time the find is opened, from the page the reader
 * is on round to the one before it, and what the query finds is counted page
 * by page as they come (`files/pdfFind.js` is the logic). What is found is
 * marked over the pages drawn, as highlights on their text layers, and a
 * match is gone to by where its line is on its page, which may not be drawn
 * yet. What was looked for is every document's find's (`useLastFind`).
 */

/* global CSS, Highlight, performance */
import { nextTick, ref } from 'vue'
import { useLastFind } from '@/composables/useLastFind.js'
import { matchesIn, pageTextOf, patternOf, placeOf } from '@/files/pdfFind.js'
import { placeAmong } from '@/utils/contents.js'

/**
 * What the find needs of a page on the view's stack.
 *
 * @typedef {Object} FindSheet
 * @property {HTMLElement|null} el
 * @property {number} height - CSS pixels, at the current zoom
 * @property {HTMLElement[]|null} runs - The text layer's elements once it is
 *   drawn, one for each run of the page's text, in the page's order
 */

/**
 * The find over a PDF view's pages.
 *
 * @param {Object} view
 * @param {import('vue').ShallowRef<import('@/files/pdf.js').OpenedPdf|null>} view.opened - The file, once open
 * @param {import('vue').Ref<FindSheet[]>} view.pages
 * @param {import('vue').Ref<HTMLElement|null>} view.scroller - The panel the pages scroll in
 * @param {(number: number) => void} view.showPage - Shows a page, counted from one
 * @param {AbortSignal} view.signal - Aborted as the view goes
 */
export function usePdfFind({ opened, pages, scroller, showPage, signal }) {
  /** The find's bar is showing. */
  const finding = ref(false)
  const { query, matchCase, wholeWord } = useLastFind()
  /** How many matches there are, in the pages read so far. */
  const count = ref(0)
  /** Which of them the reader is on, counted through the file, or -1 for none. */
  const current = ref(-1)
  /** Whether the pages' text is still being read. */
  const reading = ref(false)
  /** @type {import('vue').Ref<{ focus: () => void }|null>} */
  const findBar = ref(null)

  /**
   * Each page's text as the find looks in it, by the page's place in the file;
   * null until it is read.
   *
   * @type {Array<import('@/files/pdfFind.js').PageText|null>}
   */
  let texts = []
  /** What the query finds on each page read. @type {import('@/editor/search.js').Match[][]} */
  let found = []
  /** The query as a pattern, while the find is looking for one. @type {RegExp|null} */
  let pattern = null
  /**
   * The match the reader is on: its page, by its place in the file, and which
   * of the page's matches it is.
   *
   * @type {{ page: number, index: number }|null}
   */
  let on = null
  /**
   * Where a search starts: a page, and how far into its text, or which of its
   * matches; or, going back, the pages before it.
   *
   * @type {{ page: number, from?: number, nth?: number, back?: boolean }}
   */
  let start = { page: 0, from: 0 }
  /**
   * Whether a match is to be chosen as the pages are read: not while the find
   * has opened on what was looked for last, which it only marks until the
   * reader types or asks for the next match.
   */
  let choosing = true
  /** When a match was last gone to, in the page's own time. */
  let wentAt = 0
  /**
   * How long after going to a match it is still brought into sight, in ms: its
   * page is drawn a moment after it is gone to, and may be another height than
   * it was laid out at.
   */
  const SETTLE_MS = 1000

  /** What the highlights over the pages are called (see `PdfView`'s styles). */
  const FOUND = 'pdf-find-match'
  const ON = 'pdf-find-match-current'

  /** The page's highlight registry, where there is one. */
  const registry = () =>
    typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined'
      ? CSS.highlights
      : null

  /** A page with nothing on it to find: one that couldn't be read. */
  const NO_TEXT = pageTextOf([])

  /**
   * Where a page's top is in the window.
   *
   * @param {number} at - The page's place in the file
   */
  const topOf = at => pages.value[at]?.el?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY

  /** The page at the top of the panel, by its place in the file. */
  const pageShowing = () => {
    const panel = scroller.value
    if (!panel) return 0
    return Math.max(0, placeAmong(pages.value.length, topOf, panel.getBoundingClientRect().top + 1))
  }

  /**
   * Read every page's text, from one page round to the one before it, once.
   * What the query finds is counted page by page as they are read.
   *
   * @param {number} from - The page to start with, by its place in the file
   */
  const readTexts = async from => {
    const pdf = opened.value
    if (!pdf || reading.value || texts.every(Boolean)) return
    reading.value = true
    const total = texts.length
    for (let step = 0; step < total; step++) {
      const at = (from + step) % total
      if (texts[at]) continue
      let text = NO_TEXT
      try {
        const source = await pdf.document.getPage(at + 1)
        const viewport = source.getViewport({ scale: 1 })
        const content = await source.getTextContent()
        text = pageTextOf(/** @type {any[]} */ (content.items), item => {
          // Where the run's line is, as the page is drawn: turned, if it is turned.
          const [, down] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
          return viewport.height > 0 ? Math.min(1, Math.max(0, down / viewport.height)) : 0
        })
      } catch (failure) {
        if (!signal.aborted) console.error(failure)
      }
      if (signal.aborted) return
      texts[at] = text
      if (!pattern) continue
      found[at] = matchesIn(text, pattern)
      pick()
      tally()
      if (found[at].length > 0 && pages.value[at].runs) repaint()
    }
    reading.value = false
  }

  /** Count the matches, and which of them the reader is on. */
  const tally = () => {
    let total = 0
    let number = -1
    found.forEach((list, at) => {
      if (on?.page === at) number = total + on.index
      total += list.length
    })
    count.value = total
    current.value = number
  }

  /**
   * Choose the match the reader is on, if none is: the first from where the
   * search starts, round the file's end to where it started. Not while a page
   * on the way is still to be read, since what it holds would come first.
   */
  const pick = () => {
    const total = texts.length
    if (on || !pattern || total === 0 || !choosing) return
    if (start.back) {
      for (let step = 1; step <= total; step++) {
        const at = (start.page - step + total) % total
        if (!texts[at]) return
        if (found[at].length === 0) continue
        on = { page: at, index: found[at].length - 1 }
        show()
        repaint()
        return
      }
      return
    }
    for (let step = 0; step <= total; step++) {
      const at = (start.page + step) % total
      if (!texts[at]) return
      const list = found[at]
      let index = 0
      if (step === 0) {
        const { from = 0, nth } = start
        index =
          nth === undefined
            ? list.findIndex(match => match.from >= from)
            : Math.min(nth, list.length - 1)
      }
      if (index < 0 || index >= list.length) continue
      on = { page: at, index }
      show()
      repaint()
      return
    }
  }

  /** Find the query in the pages read, and go to the first match from where the search starts. */
  const search = () => {
    pattern = finding.value
      ? patternOf(query.value, { matchCase: matchCase.value, wholeWord: wholeWord.value })
      : null
    const looked = pattern
    found = texts.map(text => (text && looked ? matchesIn(text, looked) : []))
    on = null
    pick()
    tally()
    repaint()
  }

  /**
   * Look for something, from the match the reader is on: as the query grows
   * letter by letter the match stays theirs for as long as it still matches.
   * With no match, from the page they are on.
   *
   * @param {string} text
   */
  const lookFor = text => {
    query.value = text
    choosing = true
    const match = on && found[on.page]?.[on.index]
    start = on && match ? { page: on.page, from: match.from } : { page: pageShowing(), from: 0 }
    search()
  }

  /**
   * Look for the same thing another way.
   * @param {{matchCase?: boolean, wholeWord?: boolean}} change
   */
  const refine = change => {
    if ('matchCase' in change) matchCase.value = !!change.matchCase
    if ('wholeWord' in change) wholeWord.value = !!change.wholeWord
    lookFor(query.value)
  }

  /**
   * Go to the next match, or the one before, round the file's ends; with none
   * chosen, to the first from the page showing, or the last on the pages
   * before it.
   *
   * @param {1|-1} by
   */
  const step = by => {
    if (!on) {
      choosing = true
      start = { page: pageShowing(), from: 0, back: by < 0 }
      pick()
      tally()
      repaint()
      return
    }
    const total = found.length
    let { page, index } = on
    index += by
    // Off its page's end: on to the nearest page that way with a match.
    for (let turns = 0; (index < 0 || index >= found[page].length) && turns < total; turns++) {
      page = (page + by + total) % total
      index = by > 0 ? 0 : found[page].length - 1
    }
    if (index < 0 || index >= found[page].length) return
    on = { page, index }
    tally()
    repaint()
    show()
  }

  /**
   * Bring the match the reader is on into sight, from where its line is on
   * its page: the page itself may not be drawn yet.
   */
  const show = () => {
    const panel = scroller.value
    const page = on && pages.value[on.page]
    const text = on && texts[on.page]
    if (!on || !panel || !page?.el || !text) return
    const place = placeOf(text, found[on.page][on.index])
    wentAt = performance.now()
    const box = panel.getBoundingClientRect()
    const at = page.el.getBoundingClientRect().top - box.top + (place?.down ?? 0) * page.height
    const margin = Math.min(48, box.height / 4)
    if (at >= margin && at <= box.height - margin) return
    panel.scrollTop += at - box.height / 3
  }

  /**
   * Bring a match drawn into sight, if it isn't.
   *
   * @param {Range} range
   */
  const reveal = range => {
    const panel = scroller.value
    if (!panel) return
    const rect = range.getBoundingClientRect()
    const box = panel.getBoundingClientRect()
    const margin = Math.min(48, box.height / 4)
    if (rect.top >= box.top + margin && rect.bottom <= box.bottom - margin) return
    panel.scrollTop += rect.top - box.top - box.height / 3
  }

  /**
   * A match on a page that is drawn, as a range over the page's text layer.
   *
   * @param {number} at - The page's place in the file
   * @param {number} index - Which of the page's matches
   * @returns {Range|null} Null where the page isn't drawn
   */
  const rangeOf = (at, index) => {
    const runs = pages.value[at]?.runs
    const text = texts[at]
    const place = text && found[at]?.[index] ? placeOf(text, found[at][index]) : null
    const first = place && runs?.[place.from.run]?.firstChild
    const last = place && runs?.[place.to.run]?.firstChild
    if (!place || !first || !last) return null
    const range = document.createRange()
    range.setStart(first, Math.min(place.from.offset, first.nodeValue?.length ?? 0))
    range.setEnd(last, Math.min(place.to.offset, last.nodeValue?.length ?? 0))
    return range
  }

  /**
   * The most matches marked on a page, and the longest run of text a match is
   * marked in. A file made to can set a million characters in one run too small
   * to see, and a browser marking thousands of matches in it does not survive.
   * Past these a match is still counted and gone to; it is only not marked.
   */
  const MOST_MARKS = 2000
  const LONGEST_RUN = 2000

  /** @param {Range} range */
  const markable = range =>
    (range.startContainer.nodeValue?.length ?? 0) <= LONGEST_RUN &&
    (range.endContainer.nodeValue?.length ?? 0) <= LONGEST_RUN

  /** Mark every match on the pages drawn, and the one the reader is on apart. */
  const paint = () => {
    const highlights = registry()
    if (!finding.value || !pattern) {
      highlights?.delete(FOUND)
      highlights?.delete(ON)
      return
    }
    const now = on ? rangeOf(on.page, on.index) : null
    if (now && performance.now() - wentAt < SETTLE_MS) reveal(now)
    if (!highlights) return
    const all = new Highlight()
    pages.value.forEach((page, at) => {
      if (!page.runs) return
      let marked = 0
      for (let index = 0; index < found[at].length && marked < MOST_MARKS; index++) {
        const range = rangeOf(at, index)
        if (!range || !markable(range)) continue
        all.add(range)
        marked++
      }
    })
    highlights.set(FOUND, all)
    if (now && markable(now)) highlights.set(ON, new Highlight(now))
    else highlights.delete(ON)
  }

  /** A painting is on its way. */
  let painting = false

  /** Paint once what has changed is in the page, however much of it changed. */
  const repaint = () => {
    if (painting) return
    painting = true
    nextTick(() => {
      painting = false
      if (!signal.aborted) paint()
    })
  }

  /**
   * What is selected among the pages, if it is a few words on one line.
   *
   * @returns {string}
   */
  const selectedWords = () => {
    const selection = window.getSelection?.()
    const anchor = selection?.anchorNode
    if (!selection || !anchor || !scroller.value?.contains(anchor)) return ''
    const selected = selection.toString()
    return selected && !selected.includes('\n') && selected.length <= 200 ? selected : ''
  }

  /**
   * Open the find, or go back to it, looking for what is selected if that is a
   * few words on one line, and otherwise for what was looked for last, in this
   * file or another document. What is selected is gone to; what was looked
   * for last is only marked, and the reader stays where they are until Enter
   * or typing takes them to a match. Asked for again while it is open, it
   * goes back to the bar as it is.
   *
   * @returns {boolean} False before the file is open
   */
  const openFind = () => {
    if (!opened.value) return false
    const selected = selectedWords()
    const had = on
    // A match the reader has scrolled away from is theirs no longer.
    const box = scroller.value?.getBoundingClientRect()
    const sheet = on && pages.value[on.page]?.el?.getBoundingClientRect()
    if (!box || !sheet || sheet.bottom < box.top || sheet.top > box.bottom) on = null
    // Asked for again while open: back to the bar as it is, but with nothing
    // chosen where the reader has read on past the match.
    if (finding.value && !selected) {
      if (had && !on) {
        choosing = false
        tally()
        repaint()
      }
      nextTick(() => findBar.value?.focus())
      return true
    }
    finding.value = true
    readTexts(pageShowing())
    if (selected) lookFor(selected)
    else {
      choosing = false
      start = { page: pageShowing(), from: 0 }
      search()
    }
    nextTick(() => findBar.value?.focus())
    return true
  }

  /**
   * Put the find away, leaving the match the reader was on selected, and the
   * keys with the pages.
   */
  const closeFind = () => {
    if (!finding.value) return
    const range = on ? rangeOf(on.page, on.index) : null
    finding.value = false
    pattern = null
    paint()
    if (range) {
      const selection = window.getSelection?.()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    scroller.value?.focus({ preventScroll: true })
  }

  /**
   * A match picked elsewhere, waiting for the file to be open.
   *
   * @type {{ text: string, options: import('@/editor/search.js').SearchOptions, page: number, nth: number }|null}
   */
  let asked = null

  /** Open the find on the match asked for, once the file is open. */
  const showAsked = () => {
    const total = pages.value.length
    if (!asked || !opened.value || total === 0) return
    const { text, options, page, nth } = asked
    asked = null
    query.value = text
    matchCase.value = !!options.matchCase
    wholeWord.value = !!options.wholeWord
    finding.value = true
    choosing = true
    start = { page: Math.min(Math.max(page, 0), total - 1), nth }
    readTexts(start.page)
    search()
  }

  /**
   * Open the find on a match picked elsewhere, the project's search: on its
   * page, which shows at once, and on the match once the page's text is read.
   * The focus stays where it is.
   *
   * @param {string} text
   * @param {import('@/editor/search.js').SearchOptions} options
   * @param {number} number - The match's page, counted from one
   * @param {number} nth - How many of the page's matches come before it
   */
  const showMatch = (text, options, number, nth) => {
    showPage(number)
    asked = { text, options, page: number - 1, nth }
    showAsked()
  }

  /**
   * Make room for a file's pages, none of them read yet.
   *
   * @param {number} total
   */
  const prepare = total => {
    texts = Array.from({ length: total }, () => null)
    found = Array.from({ length: total }, () => [])
  }

  /** Let go of what the find read and marked, as the view goes: whatever outlives it holds none of it. */
  const letGo = () => {
    registry()?.delete(FOUND)
    registry()?.delete(ON)
    texts = []
    found = []
    pattern = null
    on = null
  }

  return {
    finding,
    query,
    matchCase,
    wholeWord,
    count,
    current,
    reading,
    findBar,
    lookFor,
    refine,
    step,
    openFind,
    closeFind,
    showMatch,
    showAsked,
    repaint,
    prepare,
    letGo,
  }
}
