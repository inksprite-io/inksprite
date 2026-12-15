/**
 * @module editor/markdown
 * @description Markdown as the document's file format: what the store holds,
 * what the model reads and writes, and what a file on disk will be.
 *
 * Built on `prosemirror-markdown`, the reference implementation, with the
 * parser and serializer configured against our schema rather than inherited.
 * The parser is markdown-it's `default` preset — CommonMark plus GFM
 * strikethrough and tables — with raw HTML off, so a tag in a document is
 * text. A picture's alt text is its words as plain text, marks and all
 * dropped, as markdown-it writes it in HTML.
 *
 * A table is written the plainest way GFM reads: a pipe at each end of every
 * row, one space inside each, and no padding to line the columns up, so that
 * an edit to one cell is an edit to one line. A pipe in a cell is escaped,
 * inside code as well, since the row is cut at its pipes before anything else
 * is read. markdown-it keeps as many cells in a row as the header has and
 * drops the rest, so a table with a row longer than its header is read as the
 * text it was written as, whole: words are not lost to a save.
 *
 * A lone newline is a hard break, in both directions. A writer who ended a line
 * meant it to end there, and CommonMark's soft wrap is not a reading anyone
 * here expects. The serializer writes a hard break as a bare newline; when
 * several run together, the ones after the first are written backslash-newline,
 * which markdown-it reads as a hard break wherever it stands, so a run of
 * breaks comes back as the same run rather than as a blank line that would
 * split the paragraph.
 *
 * Text is escaped where the reference would leave it to come back as
 * something else: an entity as its character, an address in angle brackets as
 * a link, `1)` at the start of a line as a list, a `#` ending a heading as
 * its closing. A tilde is escaped only where it could be read as
 * strikethrough, here or elsewhere: beside another, or after a word, so
 * "(~25 min)" is written as it is. A space between words is bold, italic or struck only where
 * the words on both sides of it are: one left in bold after bold italic
 * would sit between the delimiters, and markdown would read them as text.
 *
 * A formula is read before markdown's escapes, by the delimiters the chat
 * reads (`utils/tex.js`), and its TeX written as it is: `$…$` in a sentence,
 * or `\(…\)` where dollars can't hold it, and `$$`, its TeX and `$$` on lines
 * of their own. `\[…\]` is no formula here, since a bracket in the text is
 * written `\[`. A dollar in the
 * text is written `\$` only where it would otherwise open a formula, so a
 * price stays as it is: each is written as a mark first, and once the whole
 * is written, each mark, the last first, is a dollar or an escaped one by
 * what is written after it.
 *
 * Two properties are pinned by tests: `parse(serialize(doc))` is `doc` for
 * every node and mark, and `serialize(parse(md))` is a fixed point after one
 * pass, which is what matters once files are edited outside the app.
 */

import MarkdownIt from 'markdown-it'
import { Fragment, Mark } from 'prosemirror-model'
import {
  MarkdownParser,
  MarkdownSerializer,
  MarkdownSerializerState,
  defaultMarkdownParser,
  defaultMarkdownSerializer,
} from 'prosemirror-markdown'
import { formulaAt, trimTex } from '@/utils/tex.js'
import { schema } from './schema.js'
import {
  OPEN_MARKUP,
  closeMarkup,
  commentMarkupPlugin,
  parseMarkup,
  renderMarkup,
  settleComments,
} from './comments.js'
import {
  SUGGESTION_MARKUP,
  closeSuggestion,
  halvesInCode,
  suggestionMarkupPlugin,
} from './suggestions.js'

/**
 * @typedef {import('prosemirror-model').Node} Node
 * @typedef {import('markdown-it').StateBlock} StateBlock
 * @typedef {import('markdown-it').StateInline} StateInline
 * @typedef {import('markdown-it').Token} Token
 */

/**
 * A formula in a sentence, read where markdown would otherwise read its
 * dollar or its backslash as text. Within what a link's words or a cell may
 * hold, as every inline rule is.
 *
 * @param {StateInline} state
 * @param {boolean} silent
 * @returns {boolean}
 */
function formulaInline(state, silent) {
  const { src, pos, posMax } = state
  if (src[pos] !== '$' && !(src[pos] === '\\' && src[pos + 1] === '(')) return false
  const found = formulaAt(src.slice(pos, posMax), false)
  if (!found) return false
  if (!silent) state.push('formula', 'span', 0).content = trimTex(found.tex)
  state.pos += found.raw.length
  return true
}

/**
 * Where a formula's closing `$$` is on the line it ends: the first with
 * nothing but spaces after it, or -1.
 *
 * @param {string} line
 * @returns {number}
 */
function closeOn(line) {
  for (let at = line.indexOf('$$'); at >= 0; at = line.indexOf('$$', at + 1)) {
    if (/^[ \t]*$/.test(line.slice(at + 2))) return at
  }
  return -1
}

/**
 * A formula with lines of its own: `$$` starting a line, and `$$` ending the
 * same line or a later one, with no blank line between. It ends a paragraph
 * where it starts, as a fence does.
 *
 * @param {StateBlock} state
 * @param {number} startLine
 * @param {number} endLine
 * @param {boolean} silent
 * @returns {boolean}
 */
function formulaBlock(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const start = state.bMarks[startLine] + state.tShift[startLine]
  if (!state.src.startsWith('$$', start)) return false
  /** @type {string[]} */
  const lines = []
  let line = startLine
  let from = start + 2
  for (;;) {
    const text = state.src.slice(from, state.eMarks[line])
    const end = closeOn(text)
    if (end >= 0) {
      lines.push(text.slice(0, end))
      break
    }
    lines.push(text)
    line++
    if (line >= endLine || state.isEmpty(line) || state.sCount[line] < state.blkIndent) {
      return false
    }
    from = state.bMarks[line] + state.tShift[line]
  }
  const tex = trimTex(lines.join('\n'))
  if (!tex) return false
  if (silent) return true
  const token = state.push('formula_block', 'div', 0)
  token.content = tex
  token.map = [startLine, line + 1]
  state.line = line + 1
  return true
}

/**
 * How many cells markdown-it finds in a row: the line cut at every pipe not
 * escaped, less the empty ends a leading and a trailing pipe leave.
 *
 * @param {string} line
 * @returns {number}
 */
function cellsIn(line) {
  const cells = line.trim().split(/(?<!\\)\|/)
  if (cells[0] === '') cells.shift()
  if (cells.length && cells[cells.length - 1] === '') cells.pop()
  return cells.length
}

/**
 * markdown-it with GFM's table rule made to refuse a table it would lose words
 * from. The rule is run in full and its tokens taken back when a row has more
 * cells than the header — and when only asked whether a table starts here,
 * which must be answered the same way without leaving anything behind.
 *
 * @returns {import('markdown-it').MarkdownIt}
 */
function tokenizerOf() {
  const md = new MarkdownIt('default', { html: false })
    .use(commentMarkupPlugin)
    .use(suggestionMarkupPlugin)
  const ruler = /** @type {{__rules__: {name: string, fn: Function, alt: string[]}[]}} */ (
    /** @type {unknown} */ (md.block.ruler)
  )
  // Its `alt` goes with it: it is what lets a table end a paragraph.
  const { fn: gfm, alt } = ruler.__rules__.find(rule => rule.name === 'table')

  md.block.ruler.at(
    'table',
    /**
     * @param {StateBlock} state
     * @param {number} startLine
     * @param {number} endLine
     * @param {boolean} silent
     */
    (state, startLine, endLine, silent) => {
      const tokens = state.tokens.length
      const line = state.line
      if (!gfm(state, startLine, endLine, false)) return false

      const added = state.tokens.slice(tokens)
      const columns = added.filter(token => token.type === 'th_open').length
      let whole = true
      for (let row = startLine + 2; row < state.line && whole; row++) {
        const text = state.src.slice(state.bMarks[row] + state.tShift[row], state.eMarks[row])
        whole = cellsIn(text) <= columns
      }

      if (whole && !silent) return true
      state.tokens.length = tokens
      state.line = line
      return whole
    },
    { alt }
  )
  md.block.ruler.before('fence', 'formula_block', formulaBlock, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  })
  md.inline.ruler.before('escape', 'formula', formulaInline)
  return md
}

/**
 * A cell's alignment, from the style markdown-it gives it.
 *
 * @param {Token} token
 * @returns {{align: string|null}}
 */
const alignmentOf = token => ({
  align: /text-align:(\w+)/.exec(String(token.attrGet('style') ?? ''))?.[1] || null,
})

// The reference token map is written for the same node names; it only lacks
// strikethrough and tables, reads a soft break as a space, and takes a
// picture's alt text from the first of its words' tokens alone. The header and
// the body are not kept apart: the header is the first row.
const parser = new MarkdownParser(schema, tokenizerOf(), {
  ...defaultMarkdownParser.tokens,
  image: {
    node: 'image',
    getAttrs: token => ({
      src: token.attrGet('src'),
      title: token.attrGet('title') || null,
      alt: (token.children || []).map(child => child.content).join('') || null,
    }),
  },
  softbreak: { node: 'hard_break' },
  formula: { node: 'formula', getAttrs: token => ({ tex: token.content }) },
  formula_block: { node: 'formula_block', getAttrs: token => ({ tex: token.content }) },
  s: { mark: 'strikethrough' },
  table: { block: 'table' },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: 'table_row' },
  th: { block: 'table_cell', getAttrs: alignmentOf },
  td: { block: 'table_cell', getAttrs: alignmentOf },
  comment: {
    mark: 'comment',
    getAttrs: token => ({ id: token.attrGet('id') }),
  },
  insertion: {
    mark: 'insertion',
    getAttrs: token => ({ id: token.attrGet('id') }),
  },
  deletion: {
    mark: 'deletion',
    getAttrs: token => ({ id: token.attrGet('id') }),
  },
})

// A comment's close ends that comment only. The reference closes every mark
// of the type, which would end a comment the closing one sits inside as well.
const { tokenHandlers } =
  /** @type {{tokenHandlers: Record<string, (state: any, token: Token) => void>}} */ (
    /** @type {unknown} */ (parser)
  )
tokenHandlers.comment_close = (state, token) => {
  const id = token.attrGet('id')
  const marks = /** @type {readonly import('prosemirror-model').Mark[]} */ (state.top().marks)
  const mark = marks.find(m => m.type === schema.marks.comment && m.attrs.id === id)
  if (mark) state.closeMark(mark)
}

/** As deep as markdown-it reads comments nested in a paragraph (its `maxNesting`). */
const DEEPEST = 100

/**
 * The most runs over any one place.
 *
 * @param {Array<{start: number, end: number}>} runs
 * @returns {number}
 */
function deepest(runs) {
  const ends = runs.map(run => run.end).sort((a, b) => a - b)
  let most = 0
  let closed = 0
  // The runs come in the order they start.
  runs.forEach((run, opened) => {
    while (closed < ends.length && ends[closed] <= run.start) closed++
    most = Math.max(most, opened + 1 - closed)
  })
  return most
}

/**
 * The most markers a document's comments on code are written as. Each is
 * written a line at a time, so a few comments over a long block come to many
 * markers: a hundred over two thousand lines, eight kilobytes as given, are
 * two hundred thousand of them, and megabytes.
 */
const MOST_IN_CODE = 10000

/**
 * How many markers a block's comments are written as: one for each line
 * each of them is on.
 *
 * @param {string} text - The block's, without the markup
 * @param {Array<{start: number, end: number}>} runs
 * @returns {number}
 */
function markersFor(text, runs) {
  /** @type {number[]} */
  const ends = []
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) ends.push(at)
  /** How many line ends come before a place. @param {number} place */
  const before = place => {
    let low = 0
    let high = ends.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (ends[mid] < place) low = mid + 1
      else high = mid
    }
    return low
  }
  return runs.reduce((sum, run) => sum + 1 + before(run.end) - before(run.start), 0)
}

/**
 * A code block read with the comments on its text and the suggestions in it.
 * Nothing else in a code block is markup, and a comment's has to be, or a
 * passage of code could not be commented on, and a suggestion's, or code
 * could not be changed a line at a time. A comment's is read here as
 * `parseMarkup` reads it everywhere the text is read without the editor, so
 * the two agree on which words a comment inside a fence is on. Not on one
 * whose marker runs across the fence's edge, which is text here and a
 * comment to them, nor on one over several lines of a block in a quote or a
 * list, whose words hold the line starts to them until it is written again
 * a line at a time. A suggestion's is read in what that leaves
 * (`halvesInCode`).
 *
 * @param {(token: Token) => Record<string, unknown>|null} attrsOf
 * @returns {(state: any, token: Token) => void}
 */
const codeHandler = attrsOf => (state, token) => {
  state.openNode(schema.nodes.code_block, attrsOf(token))
  const source = token.content.replace(/\n$/, '')
  const unmarked = parseMarkup(source)
  const { text, halves, at } = halvesInCode(unmarked.text)
  const runs = unmarked.runs.map(run => ({ ...run, start: at(run.start), end: at(run.end) }))
  // What the document's code comments come to so far, this block's with
  // them. A suggestion's half is written once, wherever it runs, so it is
  // not counted.
  const markers = (state.inCode ?? 0) + (runs.length === 0 ? 0 : markersFor(text, runs))
  if (runs.length === 0 && halves.length === 0) state.addText(text)
  // Deeper than a paragraph's comments can nest, or more than a document's
  // code is commented in, the block is the text it was written as: nobody's
  // comments, and the work grows with the depth and with the markers.
  else if (deepest(runs) > DEEPEST || markers > MOST_IN_CODE) state.addText(source)
  else {
    state.inCode = markers
    // The runs come in the order they start, the longer first, which is the
    // order a passage's marks are in, and the halves in the order they are
    // in, none over another. Between two places where one starts or ends,
    // the text is under those that have started and not ended.
    const edges = [
      ...new Set([
        0,
        text.length,
        ...runs.flatMap(run => [run.start, run.end]),
        ...halves.flatMap(half => [half.start, half.end]),
      ]),
    ]
    edges.sort((a, b) => a - b)
    /** @type {typeof runs} */
    let over = []
    let next = 0
    let half = 0
    for (let i = 0; i + 1 < edges.length; i++) {
      const from = edges[i]
      over = over.filter(run => run.end > from)
      for (; next < runs.length && runs[next].start <= from; next++) {
        if (runs[next].end > from) over.push(runs[next])
      }
      while (half < halves.length && halves[half].end <= from) half++
      const within = halves[half]?.start <= from ? halves[half] : null
      // The stretch's marks set at once: opened one at a time, each is
      // copied into a new set, and the work grows with their square.
      const ids = [...new Set(over.map(run => run.id))]
      const marks = ids.map(id => schema.marks.comment.create({ id }))
      if (within) marks.push(schema.marks[within.kind].create({ id: within.id }))
      const top = state.top()
      const outside = top.marks
      top.marks = Mark.setFrom(marks)
      state.addText(text.slice(from, edges[i + 1]))
      top.marks = outside
    }
  }
  state.closeNode()
}
tokenHandlers.fence = codeHandler(token => ({ params: token.info || '' }))
tokenHandlers.code_block = codeHandler(() => null)

/**
 * How much of the output the state keeps to look back on. Two characters would
 * do: whether a line has ended, and whether a `!` before a link is escaped.
 */
const TAIL = 16

/** How long the state's output grows before all but its tail is moved out. */
const ROOM = 256

/** Marks written as delimiters around their text, which a space can strand. */
const DELIMITED = new Set(['em', 'strong', 'strikethrough'])

/**
 * A block's inline content with each run of spaces bold, italic or struck
 * only where the text on both sides of it is too. Docs bolds a word's space
 * with the word when it is double-clicked, and a space in bold between bold
 * italic and plain text is written after the italic has closed and before
 * the bold has: `***bold italic. ***plain`, which markdown reads as text,
 * asterisks and all.
 *
 * @param {Node} parent
 * @returns {Node}
 */
function spacesAsNeighbours(parent) {
  let changed = false
  /** @type {Node[]} */
  const children = []
  parent.forEach((child, _offset, index) => {
    if (child.isText && child.marks.length > 0 && !/\S/.test(child.text ?? '')) {
      const before = index > 0 ? parent.child(index - 1).marks : []
      const after = index + 1 < parent.childCount ? parent.child(index + 1).marks : []
      const kept = child.marks.filter(
        mark => !DELIMITED.has(mark.type.name) || (mark.isInSet(before) && mark.isInSet(after))
      )
      if (kept.length < child.marks.length) {
        changed = true
        children.push(child.mark(kept))
        return
      }
    }
    children.push(child)
  })
  return changed ? parent.copy(Fragment.fromArray(children)) : parent
}

/**
 * The reference serializer, writing in time linear in the document's length.
 *
 * Its state asks whether its output ends a line before nearly every block, and
 * a string grown a piece at a time is copied whole to be read. In a long
 * document that copy is the whole document, made again for every block: 20
 * seconds for a 1.5 MB rulebook in Chromium, 40 in WebKit, every time it was
 * saved, and as long for a list of 20,000 items. Here the state holds only the
 * end of its output, and what comes before is moved out as it is written, so
 * it answers the same, at once, at any depth.
 */
class LinearSerializer extends MarkdownSerializer {
  /**
   * The document written, its text's dollars each a mark until what is
   * written after them says whether they are escaped. A mark is a character
   * the document has none of: should the first be in it already, the next is
   * tried, and with none left every dollar is escaped.
   *
   * @param {Node} content
   * @param {{tightLists?: boolean}} [options]
   * @returns {string}
   */
  serialize(content, options = {}) {
    for (const mark of [...DOLLAR_MARKS, null]) {
      /** @type {Dollars} */
      const dollars = { mark, count: 0 }
      const written = this.write(content, options, dollars)
      if (!mark || !dollars.count) return written
      const pieces = written.split(mark)
      if (pieces.length - 1 === dollars.count) return dollarsResolved(pieces)
    }
    return ''
  }

  /**
   * @param {Node} content
   * @param {{tightLists?: boolean}} options
   * @param {Dollars} dollars
   * @returns {string}
   */
  write(content, options, dollars) {
    // The reference leaves the state's constructor out of its types.
    const State = /** @type {new (...args: unknown[]) => MarkdownSerializerState} */ (
      MarkdownSerializerState
    )
    const state = Object.assign(
      new State(this.nodes, this.marks, { ...this.options, ...options }),
      { dollars }
    )
    const written = []
    let tail = ''
    // The reference only adds to its output or changes its last character,
    // and reads no further back than two.
    Object.defineProperty(state, 'out', {
      get: () => tail,
      set: value => {
        tail = value
        if (tail.length > ROOM) {
          written.push(tail.slice(0, -TAIL))
          tail = tail.slice(-TAIL)
        }
      },
    })
    const renderInline = state.renderInline.bind(state)
    state.renderInline = (parent, fromBlockStart) =>
      renderInline(spacesAsNeighbours(parent), fromBlockStart)
    state.renderContent(content)
    written.push(tail)
    return written.join('')
  }
}

/**
 * How a serialization writes the text's dollars: each as `mark`, counted, to
 * be settled once all is written; or, with no mark, each escaped.
 *
 * @typedef {{mark: string|null, count: number}} Dollars
 */

/** Characters a dollar is written as until it is settled: the private use area's. */
export const DOLLAR_MARKS = ['\uE000', '\uF8FF']

/**
 * The text's dollars, written as marks, made dollars again: each escaped
 * where it would open a formula as written, and left as it is otherwise. The
 * last is settled first, since whether one opens a formula hangs on what is
 * written after it, and a dollar escaped is no formula's close.
 *
 * @param {string[]} pieces - What was written, cut at the marks
 * @returns {string}
 */
function dollarsResolved(pieces) {
  /** @type {string[]} */
  const dollars = new Array(pieces.length - 1)
  for (let i = dollars.length - 1; i >= 0; i--) {
    dollars[i] = opensFormula(pieces, dollars, i) ? '\\$' : '$'
  }
  let out = pieces[0]
  dollars.forEach((dollar, i) => (out += dollar + pieces[i + 1]))
  return out
}

/**
 * Whether the `i`th dollar would open a formula, read with what is written
 * after it as far as a blank line, beyond which no formula reaches.
 *
 * @param {string[]} pieces
 * @param {string[]} dollars - Those after it, settled
 * @param {number} i
 * @returns {boolean}
 */
function opensFormula(pieces, dollars, i) {
  const next = pieces[i + 1][0] ?? (i + 1 < dollars.length ? '$' : '')
  if (!next || /\s/.test(next)) return false
  let after = ''
  for (let j = i + 1; j < pieces.length; j++) {
    const blank = pieces[j].search(/\n[ \t]*\n/)
    if (blank >= 0) {
      after += pieces[j].slice(0, blank)
      break
    }
    after += pieces[j] + (dollars[j] ?? '')
  }
  return formulaAt(`$${after}`) !== null
}

/**
 * A text's dollars as the serialization writes them (`Dollars`).
 *
 * @param {MarkdownSerializerState} state
 * @param {string} text
 * @returns {string}
 */
function dollarsIn(state, text) {
  const { dollars } = /** @type {{dollars?: Dollars}} */ (/** @type {unknown} */ (state))
  if (!dollars || !text.includes('$')) return text
  if (!dollars.mark) return text.replace(/\$/g, '\\$')
  const { mark } = dollars
  return text.replace(/\$/g, () => {
    dollars.count++
    return mark
  })
}

/** A formula's TeX that `$…$` holds: Pandoc's rule, as it is read (`utils/tex.js`). */
const BETWEEN_DOLLARS = /^(?![\s$])(?:\\[^\n]|[^\\$\n])+(?<!\s)$/

/**
 * A formula in a sentence as it is written: between dollars, or between `\(`
 * and `\)` where dollars can't hold it, its TeX starting or ending with a
 * space, running over lines, or a digit following it.
 *
 * @param {string} tex
 * @param {boolean} [digitAfter] - Whether a digit follows it
 * @returns {string}
 */
export function writtenFormula(tex, digitAfter = false) {
  if (!digitAfter && BETWEEN_DOLLARS.test(tex)) return `$${tex}$`
  return `\\(${tex}\\)`
}

/**
 * A formula with lines of its own as it is written: its TeX on the lines
 * between, a blank line among them closed up, since none can be in it.
 *
 * @param {string} tex
 * @returns {string}
 */
export const writtenFormulaBlock = tex => `$$\n${tex.replace(/\n(?:[ \t]*\n)+/g, '\n')}\n$$`

const { nodes } = defaultMarkdownSerializer

/** An entity markdown would read as the character it names: `&amp;`, `&#42;`. */
const ENTITY = /&(?=#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[A-Za-z][A-Za-z0-9]{1,31};)/g

/** An address in angle brackets, which markdown would read as a link. */
const AUTOLINK = /<(?=[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>|[^\s<>@]+@[^\s<>@]+>)/g

/**
 * Escapes the reference leaves out, after its own: text that would come back
 * as something else. An entity would come back as its character, and an
 * address in angle brackets as a link. At the start of a line, `1)`, a bare
 * `1.` or `+` would open a list, and a line of `=` under another would make it
 * a heading. At the end of a heading, a `#` would be read as its closing.
 *
 * @param {string} text - Already escaped by the reference
 * @param {boolean} startOfLine
 * @param {boolean} endsHeading
 * @returns {string}
 */
function escapeMore(text, startOfLine, endsHeading) {
  let out = text.replace(ENTITY, '\\&').replace(AUTOLINK, '\\<')
  if (startOfLine) {
    out = out
      .replace(/^(\s*\d+)\)(?=\s|$)/, '$1\\)')
      .replace(/^(\s*\d+)\.$/, '$1\\.')
      .replace(/^\+$/, '\\+')
      .replace(/^=(?==*[ \t]*$)/, '\\=')
  }
  if (endsHeading) out = out.replace(/(^|[ \t])(#+[ \t]*)$/, '$1\\$2')
  return out
}

/** What escaped text is written as, a character at a time: escaped or not. */
const WRITTEN = /\\[\s\S]|[\s\S]/gu

/** Whitespace and punctuation as CommonMark has them, to tell a delimiter's flanks. */
const SPACE = /\s/u
const PUNCTUATION = /[\p{P}\p{S}]/u

/**
 * The text's tildes, which the reference escapes every one of, left bare
 * where nothing reads them as strikethrough: "Light (~25 min)" stays as it
 * is. markdown-it, and so the editor, strikes through only between runs of
 * two, so a tilde beside another stays escaped. GitHub and others strike
 * through between single tildes too, so one that could close a run stays
 * escaped as well: one after a word, as in `10~20 and 30~40`. At either end
 * of the text, what is written beside it is the line's start or end, a
 * mark's delimiter, or another text that may end or start with a tilde, so
 * `before` and `after` stand in for it where it is known, and a tilde there
 * stays escaped where it isn't.
 *
 * @param {string} text - Escaped
 * @param {string|null} before - What is written before the text, or null if not known
 * @param {string|null} after - What is written after it, or null if not known
 * @returns {string}
 */
function withBareTildes(text, before, after) {
  if (!text.includes('\\~')) return text
  const written = text.match(WRITTEN) ?? []
  const chars = written.map(piece => (piece[0] === '\\' ? piece.slice(1) : piece))
  return written
    .map((piece, i) => {
      if (piece !== '\\~') return piece
      const left = i > 0 ? chars[i - 1] : before
      const right = i + 1 < chars.length ? chars[i + 1] : after
      if (left === null || right === null || left === '~' || right === '~') return piece
      const closes =
        !SPACE.test(left) &&
        (!PUNCTUATION.test(left) || SPACE.test(right) || PUNCTUATION.test(right))
      return closes ? piece : '~'
    })
    .join('')
}

/**
 * A callout's marker as it was written, at the start of a block: `[!roll]`,
 * which the reference escapes as it does any bracket. Followed by a space or
 * the line's end, it can't be read back as a link, and escaped it is no
 * callout to anything else that reads the document (`utils/callouts.js`).
 *
 * @param {string} text - The block's first text, escaped
 * @returns {string}
 */
function withCalloutMarker(text) {
  return text.replace(/^\\\[!([A-Za-z][\w-]*)\\\]([+-]?)(?=[ \t]|$)/, '[!$1]$2')
}

/**
 * Whether nothing but breaks follows a block's child, which ends its line:
 * the serializer drops trailing breaks.
 *
 * @param {Node} parent
 * @param {number} index
 * @returns {boolean}
 */
function endsLine(parent, index) {
  for (let i = index + 1; i < parent.childCount; i++) {
    if (parent.child(i).type.name !== 'hard_break') return false
  }
  return true
}

/**
 * A stretch of a code block's text, and what is on it: the comments, and the
 * half of a suggestion it is in.
 *
 * @typedef {{text: string, ids: string[], half: import('prosemirror-model').Mark|undefined}} CodeStretch
 */

/**
 * A code block as it is written: its text, with the markup of the comments
 * on it and the suggestions in it. A comment's is written on one line at a
 * time, as it is on one paragraph at a time elsewhere, so that a line's
 * start in a quote or a list, which is written before each line, is never
 * inside it where the text is read without the editor (`parseMarkup`). A
 * suggestion's half runs over the breaks it holds, as it does in a
 * paragraph, and is written inside the comments, so it is parted wherever
 * one starts or ends in it. The block itself where nothing in it is marked.
 *
 * @param {Node} node
 * @returns {Node}
 */
function withCodeMarkup(node) {
  let marked = false
  node.forEach(child => {
    marked ||= child.marks.length > 0
  })
  if (!marked) return node
  /** @type {CodeStretch[]} */
  const stretches = []
  node.forEach(child => {
    const ids = child.marks
      .filter(mark => mark.type === schema.marks.comment)
      .map(mark => String(mark.attrs.id))
      .sort()
    const half = child.marks.find(
      mark => mark.type === schema.marks.insertion || mark.type === schema.marks.deletion
    )
    ;(child.text ?? '').split('\n').forEach((text, i) => {
      // A break is on no comment.
      if (i > 0) stretches.push({ text: '\n', ids: [], half })
      if (text) stretches.push({ text, ids, half })
    })
  })
  /** @param {CodeStretch|undefined} a @param {CodeStretch|undefined} b */
  const oneHalf = (a, b) =>
    !!a?.half && !!b?.half && a.half.eq(b.half) && a.ids.join() === b.ids.join()
  let text = ''
  /** @type {import('./comments.js').Span[]} */
  const spans = []
  stretches.forEach((stretch, i) => {
    const { half } = stretch
    const kind = /** @type {'insertion'|'deletion'} */ (half?.type.name)
    const start = text.length
    if (half && !oneHalf(stretches[i - 1], stretch)) text += SUGGESTION_MARKUP[kind].open
    text += stretch.text
    if (half && !oneHalf(stretch, stretches[i + 1])) text += closeSuggestion(kind, half.attrs.id)
    for (const id of stretch.ids) spans.push({ id, start, end: text.length })
  })
  const written = renderMarkup(text, spans)
  return node.type.create(node.attrs, written ? schema.text(written) : null)
}

/** @typedef {(state: MarkdownSerializerState, node: Node, parent: Node, index: number) => void} BlockWriter */

/**
 * Block serializers with a whole block's suggestion written around the
 * block, each half on a line of its own: the open, the block, then the close
 * and the id.
 *
 * @param {Record<string, BlockWriter>} writers
 * @returns {Record<string, BlockWriter>}
 */
function withBlockSuggestions(writers) {
  return Object.fromEntries(
    Object.entries(writers).map(([name, write]) => [
      name,
      (state, node, parent, index) => {
        const mark = node.isBlock
          ? node.marks.find(
              each => each.type === schema.marks.insertion || each.type === schema.marks.deletion
            )
          : undefined
        if (!mark) {
          write(state, node, parent, index)
          return
        }
        const kind = /** @type {'insertion'|'deletion'} */ (mark.type.name)
        state.write(SUGGESTION_MARKUP[kind].open)
        state.ensureNewLine()
        write(state, node, parent, index)
        // The close on the line after the block, not a blank line after.
        const closing = /** @type {{flushClose: (size: number) => void}} */ (
          /** @type {unknown} */ (state)
        )
        closing.flushClose(1)
        state.write(closeSuggestion(kind, mark.attrs.id))
        state.closeBlock(node)
      },
    ])
  )
}

/**
 * The serializer `serializeMarkdown` writes with. Exported for tests, which
 * hold it to what the reference's own `serialize` writes.
 */
export const serializer = new LinearSerializer(
  withBlockSuggestions({
    ...nodes,

    bullet_list(state, node) {
      state.renderList(node, '  ', () => '- ')
    },

    code_block(state, node, parent, index) {
      nodes.code_block(state, withCodeMarkup(node), parent, index)
    },

    text(state, node, parent, index) {
      // Whether the link mark opened as `<url>`, which is not escaped, and
      // whether nothing is written in the block yet. The reference keeps
      // both on the state without declaring them.
      const { inAutolink, atBlockStart } =
        /** @type {{inAutolink?: boolean, atBlockStart?: boolean}} */ (
          /** @type {unknown} */ (state)
        )
      if (inAutolink) {
        nodes.text(state, node, parent, index)
        return
      }
      // The reference escapes block syntax only at the start of a block. Our
      // hard break starts a line too, and `# ` or `- ` there would open a
      // heading or a list on the way back in.
      const afterBreak = index > 0 && parent.child(index - 1).type.name === 'hard_break'
      const startOfLine = Boolean(atBlockStart) || afterBreak
      const endsHeading = parent.type.name === 'heading' && endsLine(parent, index)
      // Beside the text, the line's start or end, or a mark's delimiter; a
      // strikethrough's is tildes.
      const struck = node.marks.some(mark => mark.type === schema.marks.strikethrough)
      const outside = node.marks.length > 0 ? '*' : ' '
      const before = (startOfLine || index === 0) && !struck ? outside : null
      const after = endsLine(parent, index) && !struck ? outside : null
      const escaped = withBareTildes(
        escapeMore(state.esc(node.text || '', startOfLine), startOfLine, endsHeading),
        before,
        after
      )
      const text = atBlockStart && index === 0 ? withCalloutMarker(escaped) : escaped
      state.text(dollarsIn(state, text), false)
    },

    // An empty one is only ever the one being written, and has no form.
    formula(state, node, parent, index) {
      if (!node.attrs.tex) return
      const next = index + 1 < parent.childCount ? parent.child(index + 1) : null
      state.text(writtenFormula(node.attrs.tex, /^\d/.test(next?.text ?? '')), false)
    },

    formula_block(state, node) {
      if (!node.attrs.tex) return
      state.text(writtenFormulaBlock(node.attrs.tex), false)
      state.closeBlock(node)
    },

    // A dollar in a picture's words is never a formula's: they are words alone.
    image(state, node) {
      const { src, alt, title } = node.attrs
      state.write(
        `![${state.esc(alt || '').replace(/\$/g, '\\$')}](${src.replace(/[()]/g, '\\$&')}${
          title ? ` "${title.replace(/"/g, '\\"')}"` : ''
        })`
      )
    },

    table(state, node) {
      const header = node.firstChild
      const rows = []
      node.forEach(row => rows.push(rowOf(row)))
      const rule = []
      header.forEach(cell => rule.push(ruleOf(cell.attrs.align)))
      rows.splice(1, 0, `| ${rule.join(' | ')} |`)
      rows.forEach((row, i) => {
        if (i) state.write('\n')
        state.write(row)
      })
      state.closeBlock(node)
    },

    hard_break(state, node, parent, index) {
      // Trailing breaks have no form and are dropped, as the reference does.
      let followed = false
      for (let i = index + 1; i < parent.childCount; i++) {
        if (parent.child(i).type !== node.type) {
          followed = true
          break
        }
      }
      if (!followed) return
      const inRun = index > 0 && parent.child(index - 1).type === node.type
      state.write(inRun ? '\\\n' : '\n')
    },
  }),
  {
    ...defaultMarkdownSerializer.marks,
    strikethrough: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    // The passage between the delimiters, then the id its thread is kept by,
    // in the form the parser reads and the plain view shows.
    comment: {
      open: OPEN_MARKUP,
      close: (_state, mark) => closeMarkup(mark.attrs.id),
      // Kept in place, outermost, so the passage's own marks open and close
      // inside the comment rather than the comment reopening around each.
      // Its spaces stay in it: a comment written in pieces around another
      // often starts one at a space, and moved out, the space would part it.
      mixable: false,
    },
    // A suggestion's halves the same way, just inside any comment: what it
    // would put in and take out, then the id its thread is kept by.
    insertion: {
      open: SUGGESTION_MARKUP.insertion.open,
      close: (_state, mark) => closeSuggestion('insertion', mark.attrs.id),
      mixable: false,
    },
    deletion: {
      open: SUGGESTION_MARKUP.deletion.open,
      close: (_state, mark) => closeSuggestion('deletion', mark.attrs.id),
      mixable: false,
    },
  }
)

/**
 * The cells' own serializer: a cell's text and marks, written as a paragraph's
 * would be, but without the escapes for what starts a line, since a cell
 * starts after a pipe. A dash in a cell stays a dash.
 */
const cells = new LinearSerializer(
  {
    ...serializer.nodes,
    table_cell(state, node) {
      state.renderInline(node, false)
    },
  },
  serializer.marks
)

/**
 * One row of a table, as a line.
 *
 * @param {Node} row
 * @returns {string}
 */
function rowOf(row) {
  const out = []
  row.forEach(cell => {
    // Serialized as the only child of a row, which is what a cell may be.
    const text = cells.serialize(row.type.create(null, cell))
    out.push(text.replace(/\n/g, ' ').replace(/\|/g, '\\|'))
  })
  return `| ${out.join(' | ')} |`
}

/**
 * A column's cell in the line under the header.
 *
 * @param {string|null} align
 * @returns {string}
 */
function ruleOf(align) {
  if (align === 'left') return ':---'
  if (align === 'center') return ':---:'
  if (align === 'right') return '---:'
  return '---'
}

/**
 * Read markdown into a document. Never throws on content: what the schema
 * cannot hold is read as the text it was written as.
 *
 * @param {string|null|undefined} markdown
 * @returns {Node} A document in the editor's schema
 */
export function parseMarkdown(markdown) {
  return parser.parse(markdown || '')
}

/**
 * Write a document as markdown.
 *
 * @param {Node} doc
 * @returns {string}
 */
export function serializeMarkdown(doc) {
  // Tight: items on consecutive lines. The editor has no loose list to keep.
  const written = serializer.serialize(doc, { tightLists: true })
  // Overlapping comments nest in the order their marks are on the text,
  // which is the order they were made in; written again as the tools write
  // them, so the same comments are always the same markdown.
  return settleComments(written)
}

/**
 * Markdown in the file format's own form: what the editor would serialize
 * from it. The same words, with the serializer's choices of bullet, escape,
 * and line ending, so that text written from outside and text the editor
 * wrote never differ in surface form — a recorded edit still matches after
 * the document has been opened, and a document opened and closed untouched
 * is byte-identical.
 *
 * @param {string|null|undefined} markdown
 * @returns {string}
 */
export function settleMarkdown(markdown) {
  return serializeMarkdown(parseMarkdown(markdown))
}

/**
 * Markdown after markdown: a blank line between, so the new text starts a
 * block of its own rather than running on from the last one.
 *
 * @param {string|null|undefined} content
 * @param {string} text
 * @returns {string}
 */
export function appendBlocks(content, text) {
  const before = (content || '').replace(/\s+$/, '')
  const after = text.replace(/^\n+/, '')
  return before ? `${before}\n\n${after}` : after
}
