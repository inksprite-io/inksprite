/**
 * @module ai/tools/rpg/tarot
 * @description `draw_tarot`: cards drawn from a shuffled deck.
 */

import { defineTool } from '../defined.js'
import { MAJOR_ARCANA, TAROT_DECK } from '../data/tarot.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */

// ----------------------------------------------------------------------------
// tarot
// ----------------------------------------------------------------------------

/**
 * The decks a draw can come from, by the name the writer asks for them under.
 *
 * The Major Arcana is the default because its twenty-two cards are the ones
 * that carry an archetype each — The Tower, The Lovers, Death — and a draw
 * from all seventy-eight is mostly pips. The full deck is there for a reading
 * that wants them.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const TAROT_DECKS = Object.freeze({
  major: MAJOR_ARCANA,
  full: TAROT_DECK,
})

/** The deck a draw comes from when the writer does not say. */
export const DEFAULT_TAROT_DECK = 'major'

/** How many cards a draw turns over when the writer does not say: a past, present and future. */
export const TAROT_SPREAD = 3

/**
 * The most a draw can ask for. The Celtic Cross is ten, and nothing anyone
 * reads is bigger; a number past it is a typo.
 */
export const MAX_TAROT_CARDS = 10

/**
 * Cards off the top of a shuffled deck, in the order they came.
 *
 * Without replacement, because there is one of each: The Tower turning up
 * twice is not a stronger omen but a mistake. The cards are not interpreted
 * here: they mean nothing until somebody reads them against the scene in
 * front of them, the writer or the model that drew them.
 *
 * @param {number} [count] - How many to turn over
 * @param {readonly string[]} [cards] - The deck to draw from, one of TAROT_DECKS
 * @returns {string[]}
 */
export function drawTarot(count = TAROT_SPREAD, cards = TAROT_DECKS[DEFAULT_TAROT_DECK]) {
  const deck = [...cards]
  /** @type {string[]} */
  const drawn = []
  while (drawn.length < count && deck.length > 0) {
    const [card] = deck.splice(Math.floor(Math.random() * deck.length), 1)
    drawn.push(card)
  }
  return drawn
}

/** The decks a draw can come from, for the tool's enum and its errors. */
const TAROT_DECK_NAMES = Object.keys(TAROT_DECKS)

/** @type {ToolDefinition} */
export const drawTarotDefinition = defineTool(
  'tools/rpg/tarot',
  'draw_tarot',
  {
    type: 'object',
    properties: {
      count: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_TAROT_CARDS,
      },
      deck: {
        type: 'string',
        enum: TAROT_DECK_NAMES,
      },
      question: {
        type: 'string',
      },
    },
  },
  { MAX_TAROT_CARDS, TAROT_SPREAD }
)

/**
 * The cards, in the order they came, and nothing else.
 *
 * The question is not echoed: like the oracle's, the model already knows what
 * it asked, and the cards are the answer to it. Count and deck are checked
 * here rather than trusted to the schema, which a model does not always keep
 * to; a count sent as "3" is read as the number it says.
 *
 * @param {{ count?: number|string, deck?: string, question?: string }} [args]
 * @returns {Promise<string[]|{error: string}>}
 */
export async function executeDrawTarot(args) {
  const count = Number(args?.count ?? TAROT_SPREAD)
  const deck = args?.deck ?? DEFAULT_TAROT_DECK

  if (!Number.isInteger(count) || count < 1 || count > MAX_TAROT_CARDS) {
    return { error: `Draw between 1 and ${MAX_TAROT_CARDS} cards, not ${args?.count}.` }
  }
  if (!TAROT_DECK_NAMES.includes(deck)) {
    return { error: `Unknown deck "${deck}". Use one of: ${TAROT_DECK_NAMES.join(', ')}.` }
  }

  return drawTarot(count, TAROT_DECKS[deck])
}

/**
 * @typedef {Object} DrawnCard
 * @property {string} card - Its name, as TAROT_DECK has it
 * @property {boolean} reversed - Whether it came up upside down
 */

/**
 * One card from the whole deck, and which way up it came: what the
 * `interpret` skill reads against the story.
 *
 * The card means nothing on its own — that is the point of it. It is a nudge
 * out of whatever the writer of the scene would have reached for next, and it
 * only becomes anything once someone reads it against the fiction in front of
 * them. Which is why nothing here interprets it and no model is handed it raw.
 *
 * The whole deck rather than the Major Arcana a writer's spread starts from:
 * one card is asked to answer every question in a game, and twenty-two
 * archetypes come round again within an evening, where the minor cards bring
 * the everyday — a quarrel, a windfall, a rival — with a suit to say what
 * kind. Reversed half the time, as a reader lays them: the card's meaning
 * blocked or turned inward, and twice the answers from the same deck.
 *
 * @returns {DrawnCard}
 */
export function drawCard() {
  const [card] = drawTarot(1, TAROT_DECK)
  return { card, reversed: Math.random() < 0.5 }
}
