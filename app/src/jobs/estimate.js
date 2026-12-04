/**
 * @module jobs/estimate
 * @description About what a job comes to before it is asked for: the tokens
 * a conversion reads and writes, and what they cost on a model whose price is
 * known.
 *
 * A conversion's figures are measured, not reasoned out: 47 documents
 * converted through the harness (`harness/convert.js`), 7.3 million
 * characters in 410 requests, on one model thinking at the effort it thinks
 * at untold. A conversion reads its text in requests that each carry the
 * prompt and the headings written in, writes it back as Markdown a little
 * longer than it came, and thinks nearly as much again as it writes. A text
 * whose headings a model has to find, which is every text but a PDF with
 * bookmarks, is read once more before that, with its lines numbered.
 *
 * Document by document the tokens written ran from two thirds of the figure
 * here to half as much again, so what this gives is the size of the job, not
 * its bill. Nothing has measured another effort, or another model's
 * thinking, so a model that thinks is counted the same at every effort.
 */

import { STRUCTURE_CHARS } from './sections.js'

/** Characters to a token, as the texts converted came to. */
export const CHARS_PER_TOKEN = 4

/** What the requests send for each token of the text: the prompt, and the headings written in. */
const SENT = 1.1

/** What the request for the headings sends for each token of a text it reads whole: every line, numbered. */
const NUMBERED = 1.1

/** The same for a text past `STRUCTURE_CHARS`, which sends only the lines that could be headings. */
const NUMBERED_BRIEF = 0.15

/** What comes back for each token of the text: its Markdown. */
const WRITTEN = 1.05

/** What a model that thinks adds to that for each token of the text. */
const THOUGHT = 0.9

/**
 * About how many tokens a text comes to.
 *
 * @param {number} chars - Its length
 * @returns {number}
 */
export const tokensIn = chars => chars / CHARS_PER_TOKEN

/**
 * About how many tokens a conversion of a text reads and writes, what the
 * model thinks counted with what it writes, as it is billed. The headings
 * are counted as found by a model: a PDF with bookmarks is read once, not
 * twice.
 *
 * @param {number} chars - The text's length
 * @param {boolean} [thinks] - Whether the model thinks as it converts
 * @returns {{read: number, written: number}}
 */
export function conversionTokens(chars, thinks = false) {
  const text = tokensIn(chars)
  const numbered = chars > STRUCTURE_CHARS ? NUMBERED_BRIEF : NUMBERED
  return {
    read: Math.round(text * (SENT + numbered)),
    written: Math.round(text * (WRITTEN + (thinks ? THOUGHT : 0))),
  }
}

/**
 * What tokens cost on a model, in dollars.
 *
 * @param {{read: number, written: number}} tokens
 * @param {{prompt: number, completion: number}} pricing - A token read, and
 *   a token written, in dollars
 * @returns {number}
 */
export const costOf = (tokens, pricing) =>
  tokens.read * pricing.prompt + tokens.written * pricing.completion

/**
 * A count of tokens rounded as an estimate should be: `800`, `12k`, `1.5M`.
 *
 * @param {number} tokens
 * @returns {string}
 */
export function tokenCount(tokens) {
  if (tokens >= 999_500) return `${(tokens / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (tokens >= 950) return `${Math.round(tokens / 1000)}k`
  return String(Math.max(100, Math.round(tokens / 100) * 100))
}

/**
 * An estimated cost, to two figures at most: `$0.42`, `$4.30`, `$13`,
 * `$1,300`. `Free` for nothing, and `less than $0.01` for next to it.
 *
 * @param {number} dollars
 * @returns {string}
 */
export function formatCost(dollars) {
  if (dollars <= 0) return 'Free'
  if (dollars < 0.005) return 'less than $0.01'
  const rounded = Number(dollars.toPrecision(2))
  return rounded < 10 ? `~$${rounded.toFixed(2)}` : `~$${rounded.toLocaleString('en-US')}`
}
