/**
 * @module ai/tools/rpg
 * @description Lightweight oracle tools, of the kind a solo game keeps beside
 * its dice.
 *
 * - `oracle(question, likelihood)` answers yes/no questions about the fiction
 *   by rolling d100 against a target derived from the likelihood bucket, and
 *   answers in the four words the fiction can use: "yes", "no", or either of
 *   those made exceptional. The roll, the target and the bucket are how it got
 *   there, not part of the answer, and a model handed them starts narrating
 *   the arithmetic. Random events belong to the `interpret` skill, which the
 *   Game Master calls when it wants one — the oracle firing one off the back
 *   of a doubles roll made a yes/no question answer something else.
 *
 * - `drawCard()` turns over one card from the whole tarot deck, upright or
 *   reversed. It is not a tool: the card is a prompt to be read, and a model
 *   that reads it in the same breath as it narrates spends the turn arguing
 *   with it. The `interpret` skill draws it out of sight and hands back only
 *   what it made of it. See harness/skills/interpret, the harness's while it is tuned.
 *
 * - `roll_table(options)` picks one entry from a table the model supplies, for
 *   the ad-hoc tables a GM improvises at the table.
 *
 * - `rollDice(notation)` rolls dice notation — `3d6+2` — and says what each
 *   die came up as well as the total. The one roll behind both `/roll` and the
 *   model's `roll_dice` (see ./dice.js), so the writer and the model read their
 *   dice the same way.
 *
 * - `draw_tarot(count, deck)` turns over cards from a shuffled deck — three
 *   from the Major Arcana unless asked otherwise. The same draw the writer
 *   makes with `/tarot`. Unlike `drawCard`, the model is handed the cards
 *   themselves: a spread is something it asked for, to read as it chooses,
 *   where the `interpret` card answers a question it put to someone else.
 */

export {
  LIKELIHOOD_TARGETS,
  parseDice,
  rollFrom,
  rollDice,
  workingOf,
  workingText,
  diceOf,
  totalIsOneDie,
  throwsOneDie,
  sameThrow,
  interpretRoll,
} from './dice.js'
export { oracleDefinition, executeOracle } from './oracle.js'
export { MAX_TABLE_OPTIONS, rollTableDefinition, executeRollTable } from './table.js'
export {
  TAROT_DECKS,
  DEFAULT_TAROT_DECK,
  TAROT_SPREAD,
  MAX_TAROT_CARDS,
  drawTarot,
  drawTarotDefinition,
  executeDrawTarot,
  drawCard,
} from './tarot.js'

/** @typedef {import('./dice.js').DiceTerm} DiceTerm */
/** @typedef {import('./dice.js').DiceNotation} DiceNotation */
/** @typedef {import('./dice.js').DiceRoll} DiceRoll */
/** @typedef {import('./dice.js').WorkingPart} WorkingPart */
/** @typedef {import('./dice.js').ShownDie} ShownDie */
/** @typedef {import('./dice.js').DiceRow} DiceRow */
/** @typedef {import('./tarot.js').DrawnCard} DrawnCard */
