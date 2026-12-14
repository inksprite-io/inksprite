/**
 * @module utils/diceDrawing
 * @description Dice drawn as dice: what each came up, on a die of its kind.
 *
 * The six dice a table has are drawn in the shapes a rulebook draws them in:
 * a d4 a triangle, a d6 with its pips, a d8 a diamond, a d10 a kite, a d12 a
 * pentagon and a d20 a hexagon. Any other die is a round token, which
 * stretches into a pill for a number too long for it, so a d7 or a d1000000
 * is drawn as surely as a d20. A d20 that came up 20 is gold and one that
 * came up 1 red, the natural 20 and the natural 1 a reader looks for; no
 * other die is, where a 6 among a fireball's d6s means nothing more than a
 * 5. One the roll dropped is faint, and struck (`<s>`) for whatever reads it
 * as text. A d100's 100 is 00, as the die has it; any other die's is 100.
 *
 * HTML rather than a component, so that a roll's box (`ChatSegment`) and
 * markdown made into HTML draw them alike. Only whole numbers go into it,
 * which have nothing in them to escape: a die whose face isn't one, as a
 * roll from a chat file made by hand may say, is left out. Drawn by `.die`
 * in `style.css`.
 */

/** @typedef {import('@/ai/tools/rpg/index.js').DiceRow} DiceRow */
/** @typedef {import('@/ai/tools/rpg/index.js').ShownDie} ShownDie */

/** @typedef {[number, number]} Point */

/**
 * How round a die's corners are, in its 100 square: less than a d6's, whose
 * square's are 18, since a point cut back as far would blunt a d4 into a
 * blob.
 */
const CORNER = 5

/**
 * A shape's outline with each corner rounded to a circle of `CORNER`, as an
 * SVG path: each side, then the arc that turns into the next. The points go
 * round clockwise.
 *
 * @param {Point[]} points
 * @returns {string}
 */
function rounded(points) {
  /** @type {(from: Point, to: Point) => Point} */
  const toward = ([fromX, fromY], [toX, toY]) => {
    const length = Math.hypot(toX - fromX, toY - fromY)
    return [(toX - fromX) / length, (toY - fromY) / length]
  }
  /** @type {(point: Point) => string} */
  const at = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`

  const turns = points.map((corner, index) => {
    const [inX, inY] = toward(corner, points.at(index - 1) ?? corner)
    const [outX, outY] = toward(corner, points[(index + 1) % points.length])
    const cut = CORNER / Math.tan(Math.acos(inX * outX + inY * outY) / 2)
    return {
      from: at([corner[0] + inX * cut, corner[1] + inY * cut]),
      to: at([corner[0] + outX * cut, corner[1] + outY * cut]),
    }
  })
  const sides = turns.map(({ from, to }) => `L${from}A${CORNER},${CORNER} 0 0 1 ${to}`)
  return `M${turns.at(-1)?.to}${sides.join('')}Z`
}

/**
 * A pentagon's corners round the middle of a 100 square, point up, a little
 * low, as a d12's face sits.
 *
 * @returns {Point[]}
 */
function pentagon() {
  return [0, 1, 2, 3, 4].map(at => {
    const angle = ((-90 + 72 * at) * Math.PI) / 180
    return [50 + 47 * Math.cos(angle), 54 + 47 * Math.sin(angle)]
  })
}

/** The outline of each die drawn in its own shape, in a 100 square. */
const SHAPES = Object.freeze({
  4: rounded([
    [50, 6],
    [95, 88],
    [5, 88],
  ]),
  8: rounded([
    [50, 3],
    [95, 50],
    [50, 97],
    [5, 50],
  ]),
  10: rounded([
    [50, 3],
    [96, 44],
    [50, 97],
    [4, 44],
  ]),
  12: rounded(pentagon()),
  20: rounded([
    [50, 3],
    [93, 27],
    [93, 73],
    [50, 97],
    [7, 73],
    [7, 27],
  ]),
})

/** Where a d6's pips go for each face, in a 100 square. */
const PIPS = Object.freeze({
  1: [[50, 50]],
  2: [
    [30, 30],
    [70, 70],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [30, 30],
    [70, 30],
    [30, 70],
    [70, 70],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [30, 26],
    [70, 26],
    [30, 50],
    [70, 50],
    [30, 74],
    [70, 74],
  ],
})

/**
 * One die: its shape, or its pips, or a token, with what it came up on it.
 * The number is there under a d6's pips too, out of sight, for whatever reads
 * the page as text.
 *
 * @param {number} sides
 * @param {ShownDie} die
 * @returns {string}
 */
function dieHtml(sides, { face, dropped }) {
  const tag = dropped ? 's' : 'span'
  const crit = sides === 20 && (face === 20 || face === 1)
  const mark = dropped
    ? ' data-dropped'
    : crit
      ? ` data-crit="${face === 20 ? 'high' : 'low'}"`
      : ''
  const number = `<span class="die-face">${sides === 100 && face === 100 ? '00' : face}</span>`

  const pips =
    sides === 6 && Object.hasOwn(PIPS, face) ? PIPS[/** @type {1|2|3|4|5|6} */ (face)] : undefined
  if (pips) {
    const dots = pips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8.5"/>`).join('')
    const drawn = `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="7" y="7" width="86" height="86" rx="18"/>${dots}</svg>`
    return `<${tag} class="die" data-die="d6"${mark}>${drawn}${number}</${tag}>`
  }

  const shape = Object.hasOwn(SHAPES, sides) ? SHAPES[/** @type {4} */ (sides)] : ''
  if (shape) {
    const drawn = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${shape}"/></svg>`
    return `<${tag} class="die" data-die="d${sides}"${mark}>${drawn}${number}</${tag}>`
  }

  return `<${tag} class="die die-token"${mark}>${number}</${tag}>`
}

/**
 * A row of dice of one kind, as one term of a roll threw them, in the order
 * given: the dice alone, for the caller to set in a row of its own.
 *
 * @param {DiceRow} row
 * @returns {string} HTML
 */
export function diceHtml({ sides, dice }) {
  if (!Number.isSafeInteger(sides)) return ''
  return dice
    .filter(die => Number.isSafeInteger(die.face))
    .map(die => dieHtml(sides, die))
    .join('')
}
