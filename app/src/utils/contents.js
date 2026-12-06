/**
 * @module utils/contents
 * @description A document's contents as a list: its headings, or a PDF's
 * bookmarks, each set in under the one that holds it, the rows of it that
 * show while some are folded or the list is searched, and which of them the
 * writer is in, followed as a view of the document scrolls.
 */

/* global cancelAnimationFrame */

/**
 * A place in a document the writer can go to: a heading, or a PDF's bookmark.
 * It is the nth of its document's, and is gone to by that.
 *
 * @typedef {Object} ContentsEntry
 * @property {string} title
 * @property {number} depth - How far in it is drawn: 0 at the top
 */

/**
 * The most entries a list is made of, the most of a title that is kept, and
 * the deepest an entry is set in. A PDF is somebody else's file, and can say
 * it has a million bookmarks, each a page long and each inside the last: the
 * list is drawn whole, so it is only ever this much.
 */
export const MOST_ENTRIES = 5000
export const MOST_TITLE = 200
export const DEEPEST = 8

/**
 * A list of headings, or of bookmarks, as the contents draw it.
 *
 * An entry is set in by what holds it rather than by its own level, so a
 * document whose first heading is a second-level one starts at the edge, and
 * a third-level heading straight under a first-level one is one step in, not
 * two.
 *
 * The list is the first of them, up to `MOST_ENTRIES`, so an entry keeps its
 * place in it: the nth entry is the nth item.
 *
 * @param {Array<{title: string, level: number}>} items - In the document's order
 * @returns {ContentsEntry[]}
 */
export function contentsOf(items) {
  /** The levels of the entries the next one could be under, outermost first. @type {number[]} */
  const holding = []
  return items.slice(0, MOST_ENTRIES).map(({ title, level }) => {
    while (holding.length > 0 && holding[holding.length - 1] >= level) holding.pop()
    const depth = Math.min(holding.length, DEEPEST)
    holding.push(level)
    return { title: shortened(title), depth }
  })
}

/**
 * A title no longer than the list keeps, cut between characters and not
 * through one, with a mark that it goes on.
 *
 * @param {string} title
 * @returns {string}
 */
function shortened(title) {
  if (title.length <= MOST_TITLE) return title
  const last = title.charCodeAt(MOST_TITLE - 1)
  const whole = last >= 0xd800 && last <= 0xdbff ? MOST_TITLE - 1 : MOST_TITLE
  return `${title.slice(0, whole)}…`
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
 * A row of the list as it is drawn: an entry that shows.
 *
 * @typedef {Object} ContentsRow
 * @property {number} index - Which of the document's entries it is
 * @property {string} title
 * @property {number} depth
 * @property {boolean} holds - Whether entries are set in under it, to fold
 * @property {boolean} open - Whether those show
 * @property {string} key - What it is folded by; empty for one that holds none
 * @property {boolean} [aside] - In a search: not found itself, and showing
 *   for what was found under it
 */

/**
 * What an entry that holds others is folded by: what it is called, under
 * what its holders are called. Not its place in the list, which every
 * heading written above it changes. Two of one name under one holder fold
 * together.
 *
 * @param {string[]} path - The titles of its holders, outermost first, and its own
 * @returns {string}
 */
const keyOf = path => path.join('\n')

/**
 * The rows of a list that show: every entry but those under a folded one.
 *
 * @param {ContentsEntry[]} entries - As `contentsOf` made them
 * @param {{ has: (key: string) => boolean }} [folded] - The entries folded, by their keys
 * @returns {ContentsRow[]}
 */
export function rowsOf(entries, folded = new Set()) {
  /** @type {ContentsRow[]} */
  const rows = []
  /** @type {string[]} */
  const path = []
  /** How far in the folded entry is that what follows is under. */
  let under = Infinity
  entries.forEach(({ title, depth }, index) => {
    path.length = depth
    path.push(title)
    if (depth > under) return
    under = Infinity
    const holds = (entries[index + 1]?.depth ?? 0) > depth
    const key = holds ? keyOf(path) : ''
    const open = !holds || !folded.has(key)
    if (!open) under = depth
    rows.push({ index, title, depth, holds, open, key })
  })
  return rows
}

/**
 * What an entry and everything set in under it are folded by: for folding
 * and unfolding the whole of it at once.
 *
 * @param {ContentsEntry[]} entries
 * @param {number} index - The entry's place in the list
 * @returns {string[]} The keys of those that hold others
 */
export function keysUnder(entries, index) {
  /** @type {string[]} */
  const keys = []
  /** @type {string[]} */
  const path = []
  const top = entries[index]?.depth ?? 0
  for (let at = 0; at < entries.length; at++) {
    const { title, depth } = entries[at]
    if (at > index && depth <= top) break
    path.length = depth
    path.push(title)
    if (at >= index && (entries[at + 1]?.depth ?? 0) > depth) keys.push(keyOf(path))
  }
  return keys
}

/**
 * What a search of the list looks for, as a pattern: the words as they are
 * typed, in either case. Null for nothing but space.
 *
 * @param {string} query
 * @returns {RegExp|null}
 */
export function lookingFor(query) {
  const words = query.trim()
  return words ? new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : null
}

/**
 * The rows of a list that a search shows: the entries found, each under the
 * entries that hold it, which show for it though they were not found.
 * Nothing is folded in a search.
 *
 * @param {ContentsEntry[]} entries - As `contentsOf` made them
 * @param {RegExp} pattern - From `lookingFor`
 * @returns {ContentsRow[]}
 */
export function rowsFound(entries, pattern) {
  /** @type {ContentsRow[]} */
  const rows = []
  /**
   * The entries the one in hand is under, outermost first: each waits to
   * show until something is found under it, and is null once it shows.
   *
   * @type {Array<ContentsRow|null>}
   */
  const over = []
  entries.forEach(({ title, depth }, index) => {
    over.length = Math.min(over.length, depth)
    const row = { index, title, depth, holds: false, open: true, key: '' }
    pattern.lastIndex = 0
    if (!pattern.test(title)) return void over.push({ ...row, aside: true })
    over.forEach((holder, at) => {
      if (!holder) return
      rows.push(holder)
      over[at] = null
    })
    rows.push(row)
    over.push(null)
  })
  return rows
}

/**
 * A title in pieces, those a search found apart from the rest, for the
 * found ones to be marked.
 *
 * @param {string} title
 * @param {RegExp|null} pattern - From `lookingFor`; none, and the title is one piece
 * @returns {Array<{ text: string, found: boolean }>}
 */
export function piecesOf(title, pattern) {
  if (!pattern) return [{ text: title, found: false }]
  /** @type {Array<{ text: string, found: boolean }>} */
  const pieces = []
  let from = 0
  pattern.lastIndex = 0
  for (const hit of title.matchAll(pattern)) {
    const at = hit.index ?? 0
    if (!hit[0]) continue
    if (at > from) pieces.push({ text: title.slice(from, at), found: false })
    pieces.push({ text: hit[0], found: true })
    from = at + hit[0].length
  }
  if (from < title.length) pieces.push({ text: title.slice(from), found: false })
  return pieces
}

/**
 * The entry whose row stands for an entry in a list where not every entry
 * shows: itself, or the nearest entry holding it that shows.
 *
 * @param {ContentsEntry[]} entries
 * @param {{ has: (index: number) => boolean }} shown - The entries that show, by their places in the list
 * @param {number} index - The entry's place in the list
 * @returns {number} That entry's place in the list, or -1 for none
 */
export function rowFor(entries, shown, index) {
  if (index < 0 || index >= entries.length) return -1
  let at = index
  while (at >= 0 && !shown.has(at)) {
    const { depth } = entries[at]
    do at--
    while (at >= 0 && entries[at].depth >= depth)
  }
  return at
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

/** How far under the top of what shows an entry gone to comes to rest, in pixels. */
export const REST = 16

/**
 * How far under the top of what shows an entry has come to be the one the
 * reader is under, in pixels: a little past where one gone to rests.
 */
const PLACE_LINE = 24

/**
 * Follows a view of a document as it scrolls, for the contents: says which
 * entry the reader is under, at most once a frame, however often the view
 * says it moved.
 *
 * An entry gone to is the one the reader is in until they scroll away,
 * whatever the scrolling alone would say: one near the end can't come up to
 * the top, and the one before it would be named.
 *
 * @param {object} view
 * @param {() => HTMLElement|null|undefined} view.scroller - What scrolls, if it is there
 * @param {(line: number) => number|null} view.under - The entry at or above
 *   a line across the window, by its index, -1 above the first; null while
 *   the view has nothing to go by
 * @param {(index: number) => void} view.tell - Told which entry it is
 * @returns {{ moved: () => void, restAt: (index: number) => void, stop: () => void }}
 *   `moved`: the view scrolled or changed. `restAt`: an entry was gone to,
 *   and the view is where that left it. `stop`: the view is going.
 */
export function placeFollower({ scroller, under, tell }) {
  /** The entry gone to, and where that left the view. @type {{ scrollTop: number }|null} */
  let rested = null
  /** The frame the reader's place is next said in, or 0. */
  let frame = 0

  const say = () => {
    frame = 0
    const element = scroller()
    if (!element) return
    if (rested && Math.abs(element.scrollTop - rested.scrollTop) < 2) return
    const index = under(element.getBoundingClientRect().top + readingLine(element, PLACE_LINE))
    if (index === null) return
    rested = null
    tell(index)
  }

  return {
    moved() {
      if (!frame) frame = requestAnimationFrame(say)
    },
    restAt(index) {
      const element = scroller()
      if (element) rested = { scrollTop: element.scrollTop }
      tell(index)
    },
    stop() {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    },
  }
}
