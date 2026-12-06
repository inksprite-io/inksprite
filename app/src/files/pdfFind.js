/**
 * @module files/pdfFind
 * @description Finding in a PDF: a page's text as it is looked in, what a
 * query finds there, and where each match is among the runs of text the page
 * is drawn from.
 *
 * pdf.js gives a page's text as runs, each a piece of a line where the page
 * put it, and draws the page's text layer from the same runs, an element for
 * each. So a match found in the runs' text can be marked on the page: it
 * starts so far into one run's element and ends so far into another's.
 *
 * The text looked in is the runs joined, with a space where a line ended. A
 * word broken at a line's end, `crea-` then `ture`, is joined without its
 * hyphen, so that looking for the word finds it: a rulebook set in narrow
 * columns breaks a word on one line in fifteen. A space in a query matches
 * any run of space, a line's end among it.
 */

import { patternFor } from '@/editor/search.js'
import { PAGE_MARKER } from '@/ai/tools/slices.js'

/**
 * @typedef {import('@/editor/search.js').Match} Match
 * @typedef {import('@/editor/search.js').SearchOptions} SearchOptions
 *
 * A page's text as it is looked in, and the runs it was joined from. Only
 * the runs that have text are kept, in the page's order.
 *
 * @typedef {Object} PageText
 * @property {string} text
 * @property {number[]} runs - Each run's place among all the page's runs,
 *   which is its element's place in the text layer
 * @property {number[]} starts - Where each starts in `text`
 * @property {number[]} lengths - How much of `text` is its: all of the run,
 *   or all but the hyphen that broke a word
 * @property {number[]} downs - How far down the page each is, from 0 at the
 *   page's top to 1 at its foot
 *
 * A place in a run's text: the run, by its place among all the page's, and
 * how many characters into it.
 * @typedef {{ run: number, offset: number }} RunPoint
 *
 * Where a match is on its page.
 * @typedef {Object} MatchPlace
 * @property {RunPoint} from
 * @property {RunPoint} to
 * @property {number} down - How far down the page it starts, from 0 to 1
 */

/** A line that ends partway through a word, and the line that goes on with it. */
const BROKEN = /\p{Ll}-$/u
const GOES_ON = /^\p{Ll}/u

/**
 * A page's text as it is looked in, from the runs pdf.js found on it.
 *
 * @param {Array<{str?: string, hasEOL?: boolean}>} items - The page's text
 *   content. An item with no `str` is marked content, which has no element
 *   in the text layer, and is not counted
 * @param {(item: any) => number} [downOf] - How far down the page a run is
 * @returns {PageText}
 */
export function pageTextOf(items, downOf = () => 0) {
  /** @type {string[]} */
  const parts = []
  let length = 0
  /** @type {PageText} */
  const page = { text: '', runs: [], starts: [], lengths: [], downs: [] }
  let run = -1
  /** A line ended, and nothing has been written since. */
  let broke = false
  let last = ''
  for (const item of items) {
    if (typeof item.str !== 'string') continue
    run++
    const { str } = item
    if (str) {
      if (broke && length > 0) {
        if (BROKEN.test(last) && GOES_ON.test(str)) {
          parts[parts.length - 1] = last.slice(0, -1)
          page.lengths[page.lengths.length - 1]--
          length--
        } else {
          parts.push(' ')
          length++
        }
      }
      broke = false
      page.runs.push(run)
      page.starts.push(length)
      page.lengths.push(str.length)
      page.downs.push(downOf(item))
      parts.push(str)
      length += str.length
      last = str
    }
    if (item.hasEOL) broke = true
  }
  page.text = parts.join('')
  return page
}

/**
 * A query as a pattern over a page's text, or null for one with nothing but
 * space in it, which finds nothing.
 *
 * @param {string} query
 * @param {SearchOptions} [options]
 * @returns {RegExp|null}
 */
export function patternOf(query, options = {}) {
  if (!query.trim()) return null
  const { source, flags } = patternFor(query, options)
  // The query's own spaces are the only ones in the pattern. Space the query
  // starts with is one character of it, not a run: a pattern that began
  // with a run would be tried from every space of a long one.
  return new RegExp(source.replace(/^\s+/, '\\s').replace(/\s+/g, '\\s+'), flags)
}

/**
 * Every place a pattern is found in a page's text, in order.
 *
 * @param {PageText} page
 * @param {RegExp} pattern - From `patternOf`
 * @returns {Match[]}
 */
export function matchesIn(page, pattern) {
  /** @type {Match[]} */
  const matches = []
  for (const found of page.text.matchAll(pattern)) {
    const from = found.index ?? 0
    matches.push({ from, to: from + found[0].length })
  }
  return matches
}

/**
 * The last of a page's runs that starts at or before a place in its text.
 *
 * @param {PageText} page
 * @param {number} at
 * @returns {number} Its place among the runs kept
 */
function runBefore(page, at) {
  let low = 0
  let high = page.starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (page.starts[middle] <= at) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * Where a match is on its page: the runs it starts and ends in, and how far
 * down the page it starts. A match that starts or ends on the space between
 * two lines starts at the next run, or ends with the one before.
 *
 * @param {PageText} page
 * @param {Match} match
 * @returns {MatchPlace|null} Null on a page with no text
 */
export function placeOf(page, { from, to }) {
  if (page.runs.length === 0) return null
  let first = runBefore(page, from)
  let offset = from - page.starts[first]
  if (offset >= page.lengths[first] && first + 1 < page.runs.length) {
    first++
    offset = 0
  }
  const last = runBefore(page, Math.max(from, to - 1))
  return {
    from: { run: page.runs[first], offset: Math.min(offset, page.lengths[first]) },
    to: { run: page.runs[last], offset: Math.min(to - page.starts[last], page.lengths[last]) },
    down: page.downs[first],
  }
}

/**
 * Where a match in a PDF's text, as the document keeps it, is in the file:
 * its page, and which of that page's matches it is. The project's search
 * finds in that text, and the PDF's own find goes to the same match by this.
 *
 * @param {string} text - The document's text, each page under its marker
 * @param {string} query
 * @param {SearchOptions} options
 * @param {number} at - Where the match starts in the text
 * @returns {{ page: number, nth: number }} The page, counted from one, and
 *   how many of the page's matches come before
 */
export function pagedMatch(text, query, options, at) {
  let page = 1
  let start = 0
  for (const marker of text.matchAll(PAGE_MARKER)) {
    const index = marker.index ?? 0
    if (index > at) break
    page = Number(marker[1])
    start = index + marker[0].length
  }
  const pattern = patternOf(query, options)
  const nth = pattern ? [...text.slice(start, at).matchAll(pattern)].length : 0
  return { page, nth }
}
