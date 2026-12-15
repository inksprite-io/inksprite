/**
 * @module utils/markdown
 * @description Markdown to HTML, for text nobody here wrote.
 *
 * What goes through this is a model's output and whatever the writer typed, and
 * it comes out into `v-html`. Neither is trusted: a model repeats what it was
 * shown, and what it was shown includes documents and tool results that came
 * from somewhere else. The app has no backend and keeps provider keys in
 * IndexedDB, so script running in this origin is script running with the keys.
 *
 * So no HTML gets through. Not sanitised — escaped, tags and all, which is both
 * safer and more honest: a writer who types `<oracle>` sees `<oracle>` rather
 * than watching their tags silently disappear into an element the browser does
 * not know. Nothing here needs to write HTML; it is a markdown app.
 *
 * URLs are the other way in, because markdown's own link syntax carries them
 * and `javascript:` is a URL. They are checked against a list of what a link in
 * a story could reasonably be, after being decoded — `java&#09;script:` is the
 * same URL once the browser has read the attribute.
 *
 * An image is a link to it. Shown, it would be fetched the moment it was on the
 * screen, with whatever the model put in its address. The page's
 * Content-Security-Policy (`index.html`) refuses images from elsewhere too.
 *
 * A lone newline is a line break, not CommonMark's soft wrap. What is rendered
 * here is shown where it was typed — a chat message, a model's reply, a
 * document — and a writer who ended a line meant it to end there.
 *
 * A fenced block whose language is `mermaid` is a diagram, drawn by
 * `utils/diagrams.js` once its fence is shut: one still being written has no
 * end to draw to. Until it is drawn, and where Mermaid can't read it, it
 * stays the code block it was written as. A code block carries a bar
 * (`utils/codeBlocks.js`), the one element here that markdown didn't ask for:
 * its buttons, which hold nothing of the block, Wrap lines saying only
 * whether blocks wrapped as it was drawn, and its language as an attribute,
 * escaped as everything else is.
 *
 * Math is TeX, as models write it: `$$…$$` or `\[…\]` for a formula set on
 * its own, `$…$` or `\(…\)` for one in a sentence, found as a document finds
 * them (`utils/tex.js`) and typeset by `utils/math.js`. Where a formula has
 * nothing to show, it stays as it was written.
 *
 * A quote whose first line starts with a kind, `> [!roll] d20+4`, is a
 * callout (`utils/callouts.js`): a box with the kind's icon, the rest of the
 * line as its title, and the rest of the quote in it, read as any quote's
 * words are. Obsidian's `-` after the kind folds it away until it is
 * opened, and `+` lets an open one be folded. A spoiler, `> [!spoiler] GM
 * Notes`, is a callout folded whatever its marker says: what a reply keeps
 * from the writer until they open it. Being a quote, it is folded from its
 * first line, so nothing in it shows while a reply is still being written.
 *
 * A dice tag, `<dice type="d6" results="5 3 6 4" />`, is the one tag drawn
 * rather than escaped (`utils/diceTags.js`), and only when it says dice that
 * could have come up: what goes into the page is its numbers, on dice drawn
 * here (`utils/diceDrawing.js`). On a line of its own it is a row of dice, as
 * a roll's box has; in a sentence, dice the height of its words.
 */

import { Marked, Renderer } from 'marked'
import he from 'he'
import { calloutMarker, calloutTitle } from './callouts.js'
import { codeButtons, languageLabel, languageOf } from './codeBlocks.js'
import { diagramHtml, diagramOf, isDiagram } from './diagrams.js'
import { diceHtml } from './diceDrawing.js'
import { DICE_TAG, readDiceTag } from './diceTags.js'
import { typesetMath } from './math.js'
import { MATH_BLOCK, foundIn, formulaAt } from './tex.js'

/** What a link in a story is allowed to be. Everything else is not a link. */
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto'])

/**
 * @param {string} text
 * @returns {string}
 */
const escapeHtml = text =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/**
 * Whether this is somewhere a link may point.
 *
 * Read the way the browser will read it: entities decoded, and whitespace and
 * control characters dropped, because they are ignored in a scheme and are only
 * ever there to hide one. A URL with no scheme at all is relative, and relative
 * is this app.
 *
 * @param {string} href
 * @returns {boolean}
 */
function isSafeUrl(href) {
  const url = he.decode(String(href || '')).replace(/[\s\p{Cc}]/gu, '')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)
  return !scheme || SAFE_SCHEMES.has(scheme[1].toLowerCase())
}

/**
 * A formula token, or nothing when there is no formula.
 *
 * @param {string} type
 * @param {import('./tex.js').Found|null} found
 */
const mathToken = (type, found) => (found ? { type, ...found } : undefined)

/**
 * The formulas, as marked extensions: one for those with lines of their own,
 * which stops a paragraph where it starts, and one for those in a sentence.
 *
 * @type {import('marked').TokenizerAndRendererExtension[]}
 */
const math = [
  {
    name: 'mathBlock',
    level: 'block',
    // Where a paragraph's text gives way to a formula. Marked hands over the
    // text from its second character, so a formula only starts after a
    // newline, and over the rest of the document, which is only looked into
    // as far as the paragraph could go.
    start(src) {
      const blank = src.search(/\n[ \t]*\n/)
      const paragraph = blank < 0 ? src : src.slice(0, blank)
      for (const line of paragraph.matchAll(/\n(?= {0,3}(?:\$\$|\\\[))/g)) {
        MATH_BLOCK.lastIndex = line.index + 1
        if (MATH_BLOCK.test(src)) return line.index + 1
      }
      return undefined
    },
    tokenizer(src) {
      MATH_BLOCK.lastIndex = 0
      return mathToken('mathBlock', foundIn(MATH_BLOCK.exec(src), true))
    },
    renderer: token =>
      `${typesetMath(token.tex, true) ?? `<p>${escapeHtml(token.raw.trim())}</p>`}\n`,
  },
  {
    name: 'math',
    level: 'inline',
    start: src => {
      const at = src.search(/\$|\\[[(]/)
      return at < 0 ? undefined : at
    },
    tokenizer: src => mathToken('math', formulaAt(src)),
    renderer: token => typesetMath(token.tex, token.display) ?? escapeHtml(token.raw),
  },
]

/** A line of nothing but dice tags, and the newline that ends it. */
const DICE_LINE = new RegExp(String.raw`^ {0,3}((?:${DICE_TAG.source}[ \t]*)+)(?:\n|$)`, 'i')

/** A dice tag where reading has got to. */
const DICE_TAG_AT = new RegExp(`^${DICE_TAG.source}`, 'i')

/**
 * The dice the lines of tags at the start of `src` say, a group for each tag:
 * as many lines as run on that are nothing but dice tags, every one of them
 * dice, which are one roll's groups, set side by side where they fit. Null
 * where the first line isn't.
 *
 * @param {string} src
 * @returns {{raw: string, rows: import('./diceTags.js').DiceRow[]}|null}
 */
function diceLinesAt(src) {
  let raw = ''
  /** @type {import('./diceTags.js').DiceRow[]} */
  const rows = []
  for (let line = DICE_LINE.exec(src); line; line = DICE_LINE.exec(src.slice(raw.length))) {
    const read = [...line[1].matchAll(DICE_TAG)].map(([tag]) => readDiceTag(tag))
    if (read.some(row => !row)) break
    rows.push(.../** @type {import('./diceTags.js').DiceRow[]} */ (read))
    raw += line[0]
    if (!line[0].endsWith('\n')) break
  }
  return rows.length ? { raw, rows } : null
}

/**
 * Lines already judged, by what they say: marked asks where a line of dice
 * starts from every paragraph before it, and a reply can have thousands.
 *
 * @type {Map<string, boolean>}
 */
const judged = new Map()

/**
 * Whether a line is nothing but dice tags, every one of them dice.
 *
 * @param {string} line
 * @returns {boolean}
 */
function isDiceLine(line) {
  let dice = judged.get(line)
  if (dice === undefined) {
    if (judged.size >= 1000) judged.clear()
    dice = Boolean(diceLinesAt(line))
    judged.set(line, dice)
  }
  return dice
}

/**
 * Dice tags, as marked extensions: lines of them a block of their own, which
 * stops a paragraph where it starts, as a formula's line does, and so stands
 * under a callout's title, a roll's groups of dice side by side where they
 * fit; and one in a sentence, in the sentence.
 * A tag that isn't dice is left to marked, which writes it out escaped.
 *
 * @type {import('marked').TokenizerAndRendererExtension[]}
 */
const dice = [
  {
    name: 'diceLine',
    level: 'block',
    // Where a paragraph's text gives way to a line of dice: only after a
    // newline, and only where the line is dice, or the paragraph would stop
    // at a line nothing then takes.
    start(src) {
      const blank = src.search(/\n[ \t]*\n/)
      const end = blank < 0 ? src.length : blank
      const lines = /\n( {0,3}<dice\b[^\n]*)/gi
      for (let line = lines.exec(src); line && line.index < end; line = lines.exec(src)) {
        if (isDiceLine(line[1])) return line.index + 1
      }
      return undefined
    },
    tokenizer(src) {
      const lines = diceLinesAt(src)
      return lines ? { type: 'diceLine', ...lines } : undefined
    },
    renderer: token =>
      `<div class="dice-rows" data-dice>${token.rows
        .map(
          (/** @type {import('./diceTags.js').DiceRow} */ row) =>
            `<div class="dice-row">${diceHtml(row)}</div>`
        )
        .join('')}</div>\n`,
  },
  {
    name: 'dice',
    level: 'inline',
    start: src => {
      const at = src.search(/<dice\b/i)
      return at < 0 ? undefined : at
    },
    tokenizer(src) {
      const tag = DICE_TAG_AT.exec(src)
      const row = tag && readDiceTag(tag[0])
      return row ? { type: 'dice', raw: /** @type {RegExpExecArray} */ (tag)[0], row } : undefined
    },
    renderer: token => `<span class="dice-inline" data-dice>${diceHtml(token.row)}</span>`,
  },
]

/**
 * A roll's total as a paragraph has it: a number and nothing else, bold or
 * not, and no longer than the most dice of the largest kind come to.
 */
const TOTAL = /^[-−]?\d[\d,]{0,29}$/

/**
 * Mark a roll's total among blocks: a paragraph that is only a number,
 * straight after a line of dice, drawn under the first die as a roll's box
 * draws its own. Into quotes and lists too, where a callout's dice are.
 *
 * @param {import('marked').Token[]} tokens
 * @returns {import('marked').Token[]}
 */
function markTotals(tokens) {
  let afterDice = false
  for (const token of tokens) {
    if (token.type === 'paragraph' && afterDice) {
      const paragraph = /** @type {import('marked').Tokens.Paragraph & {total?: boolean}} */ (token)
      paragraph.total = TOTAL.test(token.text.replace(/[*_]/g, '').trim())
    }
    if (token.type !== 'space') afterDice = token.type === 'diceLine'
    if (token.type === 'blockquote') markTotals(token.tokens ?? [])
    if (token.type === 'list') for (const item of token.items) markTotals(item.tokens)
  }
  return tokens
}

/**
 * Whether a fenced block has its closing fence: a line of the characters it
 * opened with, at least as many. One without is still being written.
 *
 * @param {string} raw - The block as it was written, fences and all
 * @returns {boolean}
 */
export function fenceShut(raw) {
  const opened = /^ {0,3}(`{3,}|~{3,})/.exec(raw)
  if (!opened) return false
  const [, fence] = opened
  const lines = raw.trimEnd().split('\n')
  if (lines.length < 2) return false
  const last = lines[lines.length - 1].trim()
  return last.length >= fence.length && [...last].every(char => char === fence[0])
}

/**
 * A quote as a callout, if its first line starts with a kind: the kind, the
 * title's words, what follows the title on the quote's first paragraph, and
 * the quote's other blocks. Made of the tokens the quote was read into, so
 * nothing in it is read again. Null for any other quote.
 *
 * @param {import('marked').Tokens.Blockquote} quote
 */
function calloutOf(quote) {
  const [first, ...blocks] = quote.tokens
  if (first?.type !== 'paragraph') return null
  const [lead, ...inline] = /** @type {import('marked').Tokens.Paragraph} */ (first).tokens
  if (lead?.type !== 'text' || 'tokens' in lead) return null
  const marker = calloutMarker(/** @type {import('marked').Tokens.Text} */ (lead).text)
  if (!marker) return null

  // The title is the rest of the first line, and the first line ends at the
  // first break: a lone newline is one.
  const broken = inline.findIndex(token => token.type === 'br')
  const ends = broken === -1 ? inline.length : broken
  const title = [
    ...(marker.rest ? [{ ...lead, raw: marker.rest, text: marker.rest }] : []),
    ...inline.slice(0, ends),
  ]
  return { ...marker, title, after: inline.slice(ends + 1), blocks }
}

/**
 * A callout's icon: one of PrimeIcons, or one of the app's own that the
 * stylesheet draws by its name. Nothing for a kind the app doesn't know.
 *
 * @param {import('./callouts.js').CalloutKind|null} known
 * @returns {string}
 */
function calloutIcon(known) {
  if (!known) return ''
  if (known.icon.startsWith('pi-')) {
    return `<i class="pi ${known.icon} callout-icon" aria-hidden="true"></i>`
  }
  return `<span class="callout-icon" data-icon="${known.icon}" aria-hidden="true"></span>`
}

/** marked's own renderer, for what is written out as marked writes it. */
const plain = new Renderer()

/** What marked opens a code block with. */
const OPEN = '<pre>'

/**
 * The one reader everything goes through.
 *
 * A renderer that returns `false` is saying it has nothing special to do, and
 * marked falls back to its own — so the safe cases render exactly as they
 * always did, and only the refused ones are written out here.
 */
const reader = new Marked({
  breaks: true,
  extensions: [...math, ...dice],

  // After a `<kbd>`, `<code>`, `<pre>` or `<script>` in a sentence, marked
  // takes itself to be inside the tag, and marks the text that follows as
  // HTML already, to be written out as it stands. Here that tag was
  // escaped like any other, so nothing is inside it; and a tag left
  // unclosed after one, which is no tag to marked but only text, would go
  // into the page live, the paragraph's own end closing it. No text a
  // message holds is HTML already.
  //
  // Said of the text as it was read, before anything is written. marked
  // marks text of its own the same way as it writes: an item of a list
  // whose items are parted by blank lines it makes into HTML and then hands
  // to itself as text. That is HTML already, and unmarking it there showed
  // the item's own tags as words.
  walkTokens(token) {
    if (token.type === 'text' && 'escaped' in token) token.escaped = false
  },

  hooks: { processAllTokens: markTotals },

  // Strikethrough is between two tildes only, as the editor has it. A single
  // tilde is "about" in a sentence, as in "Light (~25 min), Mage Hand (~25
  // min)", and marked would strike everything between two of them. `false`
  // hands a double tilde to marked's own; nothing returned leaves the tilde
  // as a character.
  tokenizer: {
    del: src => (src.startsWith('~~') ? false : undefined),
  },

  renderer: {
    html: ({ text }) => escapeHtml(text),

    // A diagram, once it is all there and has been drawn. Nothing of its
    // text goes into the page: only the picture's address and its size.
    // Any other block is marked's own, with its bar ahead of its text. Put
    // together by hand, since a language is text nobody here wrote, and may
    // spell what `replace` reads as a pattern.
    code(token) {
      if (isDiagram(token.lang) && fenceShut(token.raw)) {
        const drawn = diagramOf(token.text)
        if (drawn?.drawing) return `<p>${diagramHtml(drawn.drawing)}</p>\n`
      }
      const named = escapeHtml(languageLabel(languageOf(token.lang)))
      const bar = `<div class="code-bar" data-language="${named}">${codeButtons()}</div>`
      return OPEN + bar + plain.code(token).slice(OPEN.length)
    },

    // A callout, or marked's own quote for any other. Its kind is letters,
    // digits, `_` and `-` by its pattern, and escaped all the same. An
    // answer's icon stands in a gutter of its own, beside what was asked and
    // what came back; any other's on its title's line.
    // One that folds is a `<details>`, its title the summary a click opens it
    // by, an answer's icon in it too, since only the summary shows while it
    // is folded; and a spoiler is one, folded whatever its marker says.
    blockquote(token) {
      const callout = calloutOf(token)
      if (!callout) return false
      const title =
        this.parser.parseInline(callout.title).trim() || escapeHtml(calloutTitle(callout.kind))
      const words = this.parser.parseInline(callout.after).trim()
      const body = (words ? `<p>${words}</p>\n` : '') + this.parser.parse(callout.blocks)
      const fold = callout.known?.hidden ? '-' : callout.fold
      const answer = Boolean(callout.known?.answer)
      const icon = calloutIcon(callout.known)
      const [box, head] = fold ? ['details', 'summary'] : ['div', 'p']
      const [gutter, titled] = answer && !fold ? [icon, ''] : ['', icon]
      const chevron = fold
        ? '<i class="pi pi-chevron-down callout-fold" aria-hidden="true"></i>'
        : ''
      return (
        `<${box} class="callout" data-callout="${escapeHtml(callout.kind)}"` +
        `${answer ? ' data-answer' : ''}${fold === '+' ? ' open' : ''}>` +
        `${gutter}<${head} class="callout-title">${titled}` +
        `<span>${title}</span>${chevron}</${head}>` +
        `${body.trim() ? `<div class="callout-body">${body}</div>` : ''}</${box}>\n`
      )
    },

    // A roll's total under its dice (`markTotals`), on a die that isn't
    // drawn, as a roll's box sets its own.
    paragraph(token) {
      if (!(/** @type {{total?: boolean}} */ (token).total)) return false
      const number = this.parser.parseInline(token.tokens)
      return (
        `<p class="dice-total"><span class="die die-token die-total">` +
        `<span class="die-face">${number}</span></span></p>\n`
      )
    },

    link(token) {
      if (isSafeUrl(token.href)) return false
      // The words stay, since they are what was being said. Only the
      // destination goes.
      return this.parser.parseInline(token.tokens)
    },

    // Never shown, only linked to. An image loads as soon as it is on the
    // screen, and a model can be talked into putting the writer's words in its
    // address by a page it read. A link waits for a click, and says where it
    // goes.
    image(token) {
      if (!isSafeUrl(token.href)) return escapeHtml(token.text || '')
      const words = token.text
        ? token.tokens
        : [{ type: 'text', raw: token.href, text: token.href }]
      return this.link({ ...token, type: 'link', tokens: words })
    },
  },
})

/**
 * Render markdown to HTML
 * @param {string} markdown - Markdown text to render
 * @returns {string} Rendered HTML
 */
export function renderMarkdown(markdown) {
  if (!markdown) return ''

  try {
    // @ts-ignore - parse returns string in sync mode
    return reader.parse(markdown)
  } catch (error) {
    console.error('Failed to render markdown:', error)
    // Escaped, because this lands in the same v-html the parsed output does.
    // A fallback that reached for raw text would be a way past everything
    // above it, on the one path where something has already gone wrong.
    return escapeHtml(stripMarkdown(markdown))
  }
}

/**
 * Strip markdown formatting from text for immediate display
 * @param {string} text - Text with markdown formatting
 * @returns {string} Plain text with markdown symbols removed
 */
export function stripMarkdown(text) {
  // Handle bold/italic markers (order matters!)
  text = text.replace(/\*\*\*/g, '') // Bold+italic first
  text = text.replace(/___/g, '') // Alt bold+italic
  text = text.replace(/\*\*/g, '') // Bold
  text = text.replace(/__/g, '') // Alt bold
  text = text.replace(/\*/g, '') // Italic
  text = text.replace(/_/g, '') // Alt italic

  // Handle headers (but keep the text)
  text = text.replace(/^#{1,6}\s+/gm, '')

  // Handle code blocks and inline code
  text = text.replace(/```[^`]*```/g, match => {
    // Extract content from code blocks
    return match.replace(/```[^\n]*\n?/g, '').replace(/```$/g, '')
  })
  text = text.replace(/`([^`]+)`/g, '$1') // Inline code

  // Handle links [text](url) -> text
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

  // Handle blockquotes
  text = text.replace(/^>\s+/gm, '')

  // Handle list markers
  text = text.replace(/^[*\-+]\s+/gm, '')
  text = text.replace(/^\d+\.\s+/gm, '')

  return text
}
