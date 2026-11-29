/**
 * @module utils/contents
 * @description A document's contents as a list: its headings, or a PDF's
 * bookmarks, each set in under the one that holds it, and which of them the
 * writer is in.
 */

/**
 * A place in a document the writer can go to: a heading, or a PDF's bookmark.
 * It is the nth of its document's, and is gone to by that.
 *
 * @typedef {Object} ContentsEntry
 * @property {string} title
 * @property {number} depth - How far in it is drawn: 0 at the top
 */

/** How few entries are no contents: a title alone is nowhere to go. */
export const FEWEST = 2

/**
 * A list of headings, or of bookmarks, as the contents draw it.
 *
 * An entry is set in by what holds it rather than by its own level, so a
 * document whose first heading is a second-level one starts at the edge, and
 * a third-level heading straight under a first-level one is one step in, not
 * two.
 *
 * @param {Array<{title: string, level: number}>} items - In the document's order
 * @returns {ContentsEntry[]}
 */
export function contentsOf(items) {
  /** The levels of the entries the next one could be under, outermost first. @type {number[]} */
  const holding = []
  return items.map(({ title, level }) => {
    while (holding.length > 0 && holding[holding.length - 1] >= level) holding.pop()
    const depth = holding.length
    holding.push(level)
    return { title, depth }
  })
}

/**
 * Whether two lists of contents read the same, so a list made again from a
 * document that changed elsewhere need not be drawn again.
 *
 * @param {ContentsEntry[]} a
 * @param {ContentsEntry[]} b
 * @returns {boolean}
 */
export function sameContents(a, b) {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((entry, at) => entry.title === b[at].title && entry.depth === b[at].depth)
}

/**
 * Which of a document's places the reader is in: the last one at or above
 * where they are. Places are given as numbers that grow down the document,
 * and need not be in order, since a PDF's bookmarks need not be.
 *
 * @param {number[]} places - Where each entry is
 * @param {number} at - Where the reader is
 * @returns {number} The entry's index, or -1 above the first of them
 */
export function placeIn(places, at) {
  let found = -1
  for (let index = 0; index < places.length; index++) {
    if (places[index] <= at && (found < 0 || places[index] >= places[found])) found = index
  }
  return found
}

/**
 * How far down what shows of a document the line is that an entry comes up
 * to for the reader to be under it, in pixels.
 *
 * Near the top, until the document's end comes near. Over its last screen
 * the line goes down to the foot of what shows: the last entries can't come
 * up to the top, and each gets its turn as the end comes. A document that
 * doesn't scroll keeps the line at the top.
 *
 * @param {{ scrollTop: number, clientHeight: number, scrollHeight: number }} scroller
 * @param {number} rest - How far under the top the line is, away from the end
 * @returns {number}
 */
export function readingLine({ scrollTop, clientHeight, scrollHeight }, rest) {
  const most = Math.max(0, scrollHeight - clientHeight)
  const span = Math.min(most, clientHeight)
  if (span <= 0) return rest
  const over = Math.max(0, scrollTop - (most - span))
  return rest + clientHeight * Math.min(1, over / span)
}

/**
 * Which place the reader is in, as `placeIn` says it, over places that are
 * in order and costly to ask for, such as where a heading is on the screen:
 * a few are asked, not all.
 *
 * @param {number} count - How many entries there are
 * @param {(index: number) => number} placeOf - Where an entry is
 * @param {number} at - Where the reader is
 * @returns {number} The entry's index, or -1 above the first of them
 */
export function placeAmong(count, placeOf, at) {
  let low = 0
  let high = count - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (placeOf(middle) <= at) {
      found = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found
}
