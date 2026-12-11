/**
 * @module tts/script
 * @description A document as something to be read aloud: its blocks, and
 * who speaks each.
 *
 * A block is a paragraph: any node that holds text, with the markdown taken
 * off. It is the smallest thing that can have a speaker of its own, and one
 * request to the speech server. Speech is not stood apart from the narration
 * around it within a paragraph. That was tried, so that a character could
 * have the line and the narrator the tag, and it reads badly: a sentence cut
 * at its quotation marks is said as two or three, each ending where it was
 * cut, with a pause in the middle of it. A character's line is given a voice
 * by giving them the paragraph.
 *
 * The document is the writer's, and nothing here is written into it. The
 * speakers are an overlay. Each assignment remembers the block it was made
 * on — its text, and where it was — and is found again by the text, at the
 * nearest place to where it was, when the document has changed since. A
 * block that has moved keeps its speaker; two that read the same keep theirs
 * apart; one that has been rewritten finds nothing, and reads in the default
 * voice again. Nobody can say who speaks a line that no longer exists.
 */

import { parseMarkdown } from '@/editor/markdown.js'
import { CALLOUT_MARKER } from '@/utils/callouts.js'
import { DICE_TAG, spokenDice } from '@/utils/diceTags.js'

/** @typedef {import('@/types/models.js').SpeakerAssignment} SpeakerAssignment */

/**
 * One paragraph, as it is spoken.
 *
 * @typedef {Object} Block
 * @property {string} text - Its words
 * @property {number} from - Where they start in the document, as the editor counts
 * @property {number} to - Where they end
 */

/**
 * Whether a node is what a suggestion waiting on the writer would put in: it
 * has changed nothing yet, so it is not read.
 *
 * @param {import('prosemirror-model').Node} node
 * @returns {boolean}
 */
const putIn = node => node.marks.some(mark => mark.type.name === 'insertion')

/**
 * Dice tags a model wrote (`utils/diceTags.js`) as they are said: the dice
 * that count, a list, and spaces after it to the tag's length, so that an
 * offset into the text is still one into the node. Any other text as it is.
 *
 * @param {string} text
 * @returns {string}
 */
const diceSaid = text =>
  text.replace(DICE_TAG, tag => {
    const said = spokenDice(tag)
    return said === null ? tag : said.padEnd(tag.length)
  })

/**
 * One node's text as it should be spoken: its words with the marks taken
 * off, dice tags as their dice, and a line break where the writer ended a
 * line. One character to a document position, so an offset into it is an
 * offset into the node. Words a suggestion would put in are spaces, the text
 * as it stands.
 *
 * @param {import('prosemirror-model').Node} node
 * @returns {string}
 */
function spoken(node) {
  let text = ''
  node.forEach(child => {
    if (child.isText && !putIn(child)) text += diceSaid(child.text)
    else text += child.type.name === 'hard_break' ? '\n' : ' '.repeat(child.nodeSize)
  })
  return text
}

/**
 * A block's text with what a spoiler hides (`<spoiler …>…</spoiler>`, which
 * the chat folds away) blanked out, its tags with it, so that none of it is
 * read: spaces, which keep every offset where it was. Whether a spoiler is
 * still open is carried from block to block, since one runs over several,
 * and one that never closes hides the rest, as the chat hides it.
 *
 * @param {string} text
 * @param {{open: boolean}} spoiler - Whether a spoiler is open at its start, and after it
 * @returns {string}
 */
function unspoiled(text, spoiler) {
  let said = ''
  let rest = text
  while (rest) {
    const tag = spoiler.open ? /<\/spoiler\s*>/i.exec(rest) : /<spoiler\b[^<>]*>/i.exec(rest)
    if (!tag) {
      said += spoiler.open ? ' '.repeat(rest.length) : rest
      break
    }
    const end = tag.index + tag[0].length
    said += spoiler.open ? ' '.repeat(end) : rest.slice(0, tag.index) + ' '.repeat(tag[0].length)
    rest = rest.slice(end)
    spoiler.open = !spoiler.open
  }
  return said
}

/**
 * Where a quote's first line is to be read from: after its marker, where it
 * is a callout's (`> [!roll] d20+4`), which is not something said.
 *
 * @param {string} line - The quote's first paragraph, as it is spoken
 * @returns {number}
 */
function afterMarker(line) {
  const lead = line.length - line.trimStart().length
  const found = CALLOUT_MARKER.exec(line.slice(lead))
  return found ? lead + found[0].length : 0
}

/**
 * A document's blocks, in reading order, as they are to be spoken.
 *
 * Every node that holds text is one — a paragraph proper, a heading, a list
 * item, a quoted line — with the markdown taken off. Code is not read aloud,
 * nor a table, which is a grid to look along rather than something said; and
 * a rule has nothing to say, nor a callout's marker, nor what a spoiler
 * hides. Nothing empty is kept.
 * It is read as it stands: what a suggestion would take out is read, and what
 * it would put in is not.
 *
 * @param {import('prosemirror-model').Node} doc
 * @returns {Block[]}
 */
export function blocksOfDoc(doc) {
  /** @type {Block[]} */
  const blocks = []
  const spoiler = { open: false }

  doc.descendants((node, pos, parent, index) => {
    if (node.type.name === 'table' || putIn(node)) return false
    if (!node.isTextblock) return true
    if (node.type.name === 'code_block') return false

    const whole = unspoiled(spoken(node), spoiler)
    const start = parent?.type.name === 'blockquote' && index === 0 ? afterMarker(whole) : 0
    const said = whole.slice(start)
    const text = said.trim()
    if (text) {
      // The node's content starts one position in, and its words after
      // whatever space leads them.
      const from = pos + 1 + start + said.indexOf(text)
      blocks.push({ text, from, to: from + text.length })
    }
    return false
  })

  return blocks
}

/**
 * @param {string|null|undefined} markdown
 * @returns {Block[]}
 */
export function blocksOf(markdown) {
  return blocksOfDoc(parseMarkdown(markdown))
}

/**
 * A block as an assignment remembers it: its words, one space apart.
 *
 * @param {string} text
 * @returns {string}
 */
export function keyOf(text) {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Who speaks each block, given assignments made on some version of the
 * document. Each assignment claims the unclaimed block with its text nearest
 * to where it was, in the order the assignments were made.
 *
 * @param {string[]} texts - The blocks' texts
 * @param {SpeakerAssignment[]|null|undefined} assignments
 * @returns {(string|null)[]} A voice id per block; null is the default voice's
 */
export function resolveSpeakers(texts, assignments) {
  /** @type {(string|null)[]} */
  const speakers = texts.map(() => null)
  if (!assignments?.length) return speakers

  /** @type {Map<string, number[]>} */
  const positions = new Map()
  texts.forEach((text, index) => {
    const key = keyOf(text)
    const list = positions.get(key)
    if (list) list.push(index)
    else positions.set(key, [index])
  })

  const claimed = new Set()
  for (const assignment of assignments) {
    const candidates = (positions.get(keyOf(assignment.text)) || []).filter(i => !claimed.has(i))
    if (candidates.length === 0) continue
    const nearest = candidates.reduce((best, i) =>
      Math.abs(i - assignment.index) < Math.abs(best - assignment.index) ? i : best
    )
    claimed.add(nearest)
    speakers[nearest] = assignment.voiceId
  }
  return speakers
}

/**
 * The assignments to keep after some blocks are given a speaker, or given
 * back to the default voice. Written from the blocks as they stand, so an
 * assignment whose block is gone goes with it rather than piling up.
 *
 * @param {string[]} texts - The blocks' texts
 * @param {(string|null)[]} speakers - As resolved for these blocks
 * @param {number[]} indices - The blocks changing hands
 * @param {string|null} voiceId - Their speaker, or null for the default voice
 * @returns {SpeakerAssignment[]}
 */
export function assignSpeaker(texts, speakers, indices, voiceId) {
  const given = new Set(indices)
  /** @type {SpeakerAssignment[]} */
  const kept = []
  texts.forEach((text, i) => {
    const voice = given.has(i) ? voiceId : speakers[i]
    if (voice) kept.push({ text: keyOf(text), index: i, voiceId: voice })
  })
  return kept
}
