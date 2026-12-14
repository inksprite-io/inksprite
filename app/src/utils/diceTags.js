/**
 * @module utils/diceTags
 * @description Dice as a model writes them in a reply: a tag for each term
 * of a roll, which the chat draws as the dice (`utils/diceDrawing.js`).
 *
 *     <dice type="d6" results="5 3 6 4" dropped="1 2 1 3" />
 *
 * `type` is the kind of die, `results` the dice that count, as they fell, and
 * `dropped` those the roll dropped, if it dropped any. `roll_dice` hands the
 * model the tag for each term of its roll, to put where the roll goes in what
 * it writes (`ai/tools/rpg/roll.js`), so that it copies no numbers by hand.
 *
 * Read forgivingly in its form and strictly in what it says. Commas or spaces
 * between the numbers, either quote or none, and `<dice … />` or
 * `<dice …></dice>` all read alike; but every number has to be a whole one
 * from 1 to the die's sides, or the tag is not dice and stays the text it was
 * written as. A d6 that came up 9 is a mistake, and should look like one
 * rather than like a roll. So does a tag with anything in it but its three
 * attributes, one across lines, or one of more dice than `roll_dice` throws
 * for a term: what a tag holds is hidden behind its dice, and words hidden
 * there would still reach the model on every later turn.
 *
 * Nothing of a tag goes into the page but its numbers.
 */

/** @typedef {import('@/ai/tools/rpg/index.js').DiceRow} DiceRow */

/**
 * A dice tag, wherever it is: the opening tag, on one line and no longer
 * than the most dice make one, closed by itself or by a closing tag straight
 * after. What it says is read by `readDiceTag`.
 */
export const DICE_TAG = /<dice\b[^<>\n]{0,4000}>(?:<\/dice>)?/gi

/** A whole tag and nothing else, with what is between its name and its end. */
const WHOLE_TAG = /^<dice\b([^<>\n]{0,4000})>(?:<\/dice>)?$/i

/** The most dice a tag says, as many as `roll_dice` throws for a term. */
const MOST_DICE = 100

/**
 * One of a tag's attributes where reading has got to: its name, and its value
 * in either quote or none. Only the three a tag has.
 */
const ATTRIBUTE = /\s+(type|results|dropped)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`/]+))/iy

/**
 * A tag's attributes by name, in lower case, if it has nothing else in it:
 * no other attribute, no words, and none of the three twice.
 *
 * @param {string} written - What is between the tag's name and its end
 * @returns {Map<string, string>|null}
 */
function attributesOf(written) {
  /** @type {Map<string, string>} */
  const found = new Map()
  let at = 0
  for (;;) {
    ATTRIBUTE.lastIndex = at
    const one = ATTRIBUTE.exec(written)
    if (!one) break
    const [, name, double, single, bare] = one
    const key = name.toLowerCase()
    if (found.has(key)) return null
    found.set(key, double ?? single ?? bare ?? '')
    at = ATTRIBUTE.lastIndex
  }
  return /^\s*\/?$/.test(written.slice(at)) ? found : null
}

/**
 * The numbers a list of faces gives, if every one is a face of the die: a
 * whole number from 1 to its sides.
 *
 * @param {string} list - Numbers, between spaces or commas
 * @param {number} sides
 * @returns {number[]|null}
 */
function facesOf(list, sides) {
  const words = list.split(/[\s,]+/).filter(Boolean)
  const faces = words.map(word => (/^\d+$/.test(word) ? Number(word) : NaN))
  return faces.every(face => Number.isSafeInteger(face) && face >= 1 && face <= sides)
    ? faces
    : null
}

/**
 * The dice a tag says were rolled, as they are drawn: those it dropped first,
 * lowest first, then those that count in the order written, as a roll's box
 * draws its own. Null for anything that isn't a whole dice tag saying dice
 * that could have come up.
 *
 * @param {string} tag
 * @returns {DiceRow|null}
 */
export function readDiceTag(tag) {
  const whole = WHOLE_TAG.exec(tag.trim())
  if (!whole) return null
  const attributes = attributesOf(whole[1])
  if (!attributes) return null

  const kind = /^d?(\d+)$/i.exec((attributes.get('type') ?? '').trim())
  const sides = kind ? Number(kind[1]) : NaN
  if (!Number.isSafeInteger(sides) || sides < 2) return null

  const results = facesOf(attributes.get('results') ?? '', sides)
  const dropped = facesOf(attributes.get('dropped') ?? '', sides)
  if (!results?.length || !dropped) return null
  if (results.length + dropped.length > MOST_DICE) return null

  return {
    sides,
    dice: [
      ...dropped
        .sort((a, b) => a - b)
        .map(face => ({ face, dropped: /** @type {const} */ (true) })),
      ...results.map(face => ({ face })),
    ],
  }
}

/**
 * The tag for a term's dice, as `roll_dice` hands it to the model.
 *
 * @param {DiceRow} row
 * @returns {string}
 */
export function writeDiceTag({ sides, dice }) {
  const results = dice.filter(die => !die.dropped).map(die => die.face)
  const dropped = dice.filter(die => die.dropped).map(die => die.face)
  const lost = dropped.length ? ` dropped="${dropped.join(' ')}"` : ''
  return `<dice type="d${sides}" results="${results.join(' ')}"${lost} />`
}

/**
 * A tag as it is read aloud: the dice that count, as a list. Anything that
 * isn't dice is left as it is.
 *
 * @param {string} tag
 * @returns {string|null} Null where the tag isn't dice
 */
export function spokenDice(tag) {
  const row = readDiceTag(tag)
  if (!row) return null
  return row.dice
    .filter(die => !die.dropped)
    .map(die => die.face)
    .join(', ')
}
