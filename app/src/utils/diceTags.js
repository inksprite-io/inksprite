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
 * rather than like a roll.
 *
 * Nothing of a tag goes into the page but its numbers.
 */

/** @typedef {import('@/ai/tools/rpg/index.js').DiceRow} DiceRow */

/**
 * A dice tag, wherever it is: the opening tag, closed by itself or by a
 * closing tag straight after. Its attributes are read by `readDiceTag`.
 */
export const DICE_TAG = /<dice\b[^<>]*>(?:<\/dice>)?/gi

/** A whole tag and nothing else, with what is between its name and its end. */
const WHOLE_TAG = /^<dice\b([^<>]*?)\/?>(?:<\/dice>)?$/i

/** One attribute: its name, and its value in either quote or none. */
const ATTRIBUTE = /([a-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`/]+))/gi

/**
 * A tag's attributes by name, in lower case; the first of a name stands.
 *
 * @param {string} written
 * @returns {Map<string, string>}
 */
function attributesOf(written) {
  /** @type {Map<string, string>} */
  const found = new Map()
  for (const [, name, double, single, bare] of written.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase()
    if (!found.has(key)) found.set(key, double ?? single ?? bare ?? '')
  }
  return found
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

  const kind = /^d?(\d+)$/i.exec((attributes.get('type') ?? '').trim())
  const sides = kind ? Number(kind[1]) : NaN
  if (!Number.isSafeInteger(sides) || sides < 2) return null

  const results = facesOf(attributes.get('results') ?? '', sides)
  const dropped = facesOf(attributes.get('dropped') ?? '', sides)
  if (!results?.length || !dropped) return null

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
