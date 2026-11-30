/**
 * @module utils/diagramSvg
 * @description What is done to a drawing as Mermaid makes it, before it is
 * shown: its lines parted under the words that lie on them, and its size
 * written on it. One pass, over the drawing read once.
 *
 * Where a line would run through the words on it, Mermaid paints a patch
 * over the line, half seen through, so the line shows through it as a box.
 * A patch that is whole, and the colour of what it lies on, still shows:
 * its rim does, faintly, once the drawing is scaled to the page. So nothing
 * is painted. The lines are cut where the words are, by a mask, and whatever
 * the words lie on, a group or the page, is simply there. A line that comes
 * into a group from above runs through the group's title, which Mermaid does
 * nothing about, and is cut there the same way.
 *
 * Mermaid's drawing is as wide as it is given, which suits a page it is part
 * of. Here it is an image, and one drawn onto a canvas is given nothing, so
 * the size it was drawn at is written on it.
 */

/* global DOMParser, XMLSerializer */

/** How far past words, on each side, a line is parted. */
const ROOM = 4

const SVG = 'http://www.w3.org/2000/svg'

/** @typedef {{x: number, y: number, width: number, height: number}} Box */

/** @param {Element} of @param {string} name */
const number = (of, name) => Number(of.getAttribute(name) ?? 0)

/** @param {Element} of @param {string} name */
const classed = (of, name) => (of.getAttribute('class') ?? '').split(/\s+/).includes(name)

/**
 * Where something is within what holds it: how far it has been moved, and
 * what it is in up to there, each by a `translate`, added up. Mermaid
 * places a line's words and a group's title this way and no other.
 *
 * @param {Element|null} element
 * @param {Element} within - Where to stop: its own move is not counted
 * @returns {{x: number, y: number}}
 */
function placeIn(element, within) {
  let x = 0
  let y = 0
  for (let at = element; at && at !== within; at = at.parentElement) {
    const moved = /translate\(\s*(-?[\d.e+-]+)(?:[\s,]+(-?[\d.e+-]+))?\s*\)/.exec(
      at.getAttribute('transform') ?? ''
    )
    if (!moved) continue
    x += Number(moved[1])
    y += Number(moved[2] ?? 0)
  }
  return { x, y }
}

/**
 * Where the words on lines are: the patch Mermaid put behind each, which is
 * emptied, since the line is cut there instead. A line with no words has a
 * patch of no size.
 *
 * @param {Element} words - The words on a part's lines
 * @returns {Box[]}
 */
function wordsOn(words) {
  return [...words.querySelectorAll('.edgeLabel rect')]
    .filter(patch => number(patch, 'width') > 0 && number(patch, 'height') > 0)
    .map(patch => {
      const at = placeIn(patch.parentElement, words)
      patch.setAttribute('style', 'fill: none')
      return {
        x: at.x + number(patch, 'x'),
        y: at.y + number(patch, 'y'),
        width: number(patch, 'width'),
        height: number(patch, 'height'),
      }
    })
}

/**
 * Where the titles of groups are. A title has no size written on it, but it
 * is set in the middle of its group's box, so it is as wide as twice what
 * lies between where it starts and that middle, and as tall as its lines of
 * text.
 *
 * @param {Element} groups - A part's groups
 * @param {number} textSize - The drawing's, in pixels
 * @returns {Box[]}
 */
function titlesIn(groups, textSize) {
  return [...groups.children].flatMap(group => {
    const box = [...group.children].find(child => child.localName === 'rect')
    const title = [...group.children].find(child => classed(child, 'cluster-label'))
    if (!box || !title || !title.textContent?.trim()) return []
    const at = placeIn(title, groups)
    const width = 2 * (number(box, 'x') + number(box, 'width') / 2 - at.x)
    if (!(width > 0)) return []
    const rows = Math.max(1, title.querySelectorAll('tspan.row').length)
    return [{ x: at.x, y: at.y, width, height: rows * textSize * 1.15 + 2 }]
  })
}

/**
 * Cut a drawing's lines where words lie on them. Each part of a drawing has
 * its lines, their words and its groups side by side, placed alike, so each
 * has a mask of its own.
 *
 * @param {Document} drawing
 */
function partLines(drawing) {
  const style = drawing.querySelector('style')?.textContent ?? ''
  const textSize = Number(/font-size:\s*([\d.]+)px/.exec(style)?.[1] ?? 16)
  const made = /** @param {string} name @param {Record<string, string|number>} given */ (
    name,
    given
  ) => {
    const element = drawing.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(given)) {
      const written = typeof value === 'number' ? Math.round(value * 100) / 100 : value
      element.setAttribute(key, String(written))
    }
    return element
  }

  let masks = 0
  for (const lines of drawing.querySelectorAll('.edgePaths')) {
    const beside = /** @param {string} name */ name =>
      [...(lines.parentElement?.children ?? [])].find(other => classed(other, name))
    const words = beside('edgeLabels')
    const groups = beside('clusters')
    const cuts = [...(words ? wordsOn(words) : []), ...(groups ? titlesIn(groups, textSize) : [])]
    if (cuts.length === 0) continue

    // Everything shows through a mask where it is white, and nothing where it is black.
    const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 }
    const id = `${drawing.documentElement.getAttribute('id') || 'diagram'}-words-${++masks}`
    const mask = made('mask', { id, maskUnits: 'userSpaceOnUse', ...everywhere })
    mask.append(made('rect', { ...everywhere, fill: '#fff' }))
    for (const { x, y, width, height } of cuts) {
      mask.append(
        made('rect', { x: x - ROOM, y, width: width + ROOM * 2, height, rx: 4, fill: '#000' })
      )
    }
    lines.before(mask)
    lines.setAttribute('mask', `url(#${id})`)
  }
}

/**
 * A drawing's size as drawn, from its view box, or from its own width and
 * height where it has no box.
 *
 * @param {Element} root
 * @returns {{width: number, height: number}|null}
 */
function sizeOf(root) {
  const box = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  let [, , width, height] = box
  if (!(width > 0 && height > 0)) {
    width = parseFloat(root.getAttribute('width') ?? '')
    height = parseFloat(root.getAttribute('height') ?? '')
  }
  if (!(width > 0 && height > 0)) return null
  return { width: Math.ceil(width), height: Math.ceil(height) }
}

/**
 * A drawing as XML reads it. Mermaid writes one for a page, which takes what
 * XML doesn't: a link's address under a name it never says where to find
 * (`xlink:href`, on a node made to be clicked), and a space by HTML's name
 * for it. Read as it stands, a drawing with either is no drawing at all.
 *
 * @param {string} svg
 * @returns {string}
 */
function asXml(svg) {
  const spaced = svg.replaceAll('&nbsp;', '&#160;')
  if (!spaced.includes('xlink:') || /<svg\b[^>]*\sxmlns:xlink=/.test(spaced)) return spaced
  return spaced.replace(/<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
}

/**
 * A drawing as Mermaid made it, finished to be shown as an image: its lines
 * parted under words, and its size written on it.
 *
 * @param {string} svg
 * @returns {{svg: string, width: number, height: number}|null} Null for
 *   what is no drawing, or has no size to be shown at
 */
export function finishedDrawing(svg) {
  const drawing = new DOMParser().parseFromString(asXml(svg), 'image/svg+xml')
  const root = drawing.documentElement
  if (root.localName !== 'svg' || drawing.querySelector('parsererror')) return null
  const size = sizeOf(root)
  if (!size) return null
  partLines(drawing)
  root.setAttribute('width', String(size.width))
  root.setAttribute('height', String(size.height))
  return { svg: new XMLSerializer().serializeToString(drawing), ...size }
}
