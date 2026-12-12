/**
 * @module utils/callouts
 * @description Callouts: a quote whose first line names its kind, drawn as a
 * box, as GitHub draws its alerts and Obsidian its callouts.
 *
 *     > [!roll] The goblin's attack: d20+4
 *     > 13
 *
 * The kind gives the box its icon and colour, what follows it on the line is
 * its title, and the rest of the quote is what is in it. A model shows a roll
 * it made in the open that way, and the writer's own rolls are drawn in the
 * same box (`ChatSegment`). GitHub's five kinds are drawn as GitHub has them,
 * and a kind nobody here knows as a plain box under its name. Where nothing
 * draws them, a callout is the quote it was written as.
 *
 * The chat draws them (`utils/markdown.js`). The editor keeps the marker as it
 * was written (`editor/markdown.js`), and reading aloud leaves it out
 * (`tts/script.js`).
 */

/**
 * The marker at the start of a callout's first line: `[!roll]`, and the `+`
 * or `-` Obsidian puts after it for one that folds. A space or the line's end after it, so that nothing
 * else could be meant by it: `[!roll](…)` would be a link.
 */
export const CALLOUT_MARKER = /^\[!([A-Za-z][\w-]*)\]([+-]?)(?=\s|$)/

/**
 * The app's own icons, by the name a kind gives them: the SVG under
 * `public/static/icons/` that `style.css` draws each from, and that the
 * service worker keeps for the app offline (`vite.config.js`).
 */
export const CALLOUT_ICONS = Object.freeze({
  d20: 'noun_D20_6524196.svg',
  'crystal-ball': 'noun_CrystalBall_8502246.svg',
  tarot: 'noun_tarot_4050981.svg',
  names: 'noun_name_2856497.svg',
})

/**
 * A kind of callout this app knows.
 *
 * @typedef {Object} CalloutKind
 * @property {string} title - What it is called where it has no title of its own
 * @property {string} icon - A PrimeIcon (`pi-…`), or one of the app's own
 *   (`CALLOUT_ICONS`)
 * @property {boolean} [answer] - Whether what is in it is an answer, set as
 *   the answer in the writer's own box is
 * @property {boolean} [hidden] - Whether what is in it is kept from the
 *   writer until they open it: folded whatever its marker says, and not read
 *   aloud
 */

/** @type {Readonly<Record<string, CalloutKind>>} */
export const CALLOUTS = Object.freeze({
  roll: { title: 'Roll', icon: 'd20', answer: true },
  'roll-table': { title: 'Table', icon: 'd20', answer: true },
  oracle: { title: 'Oracle', icon: 'crystal-ball', answer: true },
  tarot: { title: 'Tarot', icon: 'tarot', answer: true },
  names: { title: 'Names', icon: 'names', answer: true },
  note: { title: 'Note', icon: 'pi-info-circle' },
  tip: { title: 'Tip', icon: 'pi-lightbulb' },
  important: { title: 'Important', icon: 'pi-comment' },
  warning: { title: 'Warning', icon: 'pi-exclamation-triangle' },
  caution: { title: 'Caution', icon: 'pi-exclamation-circle' },
  spoiler: { title: 'Spoiler', icon: 'pi-eye-slash', hidden: true },
})

/**
 * What a callout's marker says: its kind, as it is compared, the kind as
 * this app knows it, if it does, and whether it folds: Obsidian's `-` after
 * the kind for one folded away until it is opened, `+` for one open that
 * can be folded.
 *
 * @param {string} line - The callout's first line
 * @returns {{kind: string, known: CalloutKind|null, fold: ''|'+'|'-', rest: string}|null}
 *   Null for a line with no marker; `rest` is what follows it on the line
 */
export function calloutMarker(line) {
  const found = CALLOUT_MARKER.exec(line)
  if (!found) return null
  const kind = found[1].toLowerCase()
  return {
    kind,
    known: Object.hasOwn(CALLOUTS, kind) ? CALLOUTS[kind] : null,
    fold: /** @type {''|'+'|'-'} */ (found[2]),
    rest: line.slice(found[0].length).trimStart(),
  }
}

/**
 * A kind as its title, where nothing else names the callout: the app's own
 * word for one it knows, and the word written, capitalised, for one it
 * doesn't.
 *
 * @param {string} kind
 * @returns {string}
 */
export function calloutTitle(kind) {
  const known = Object.hasOwn(CALLOUTS, kind) ? CALLOUTS[kind] : null
  if (known) return known.title
  const words = kind.replace(/[-_]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
