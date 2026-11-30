/**
 * @module utils/diagramTheme
 * @description How a diagram looks: its colours and the shape of its boxes.
 *
 * Every colour is worked out from two, the page's ground and its words, as
 * a share of one in the other: a box is the ground with a little of the
 * words' colour in it, its edge has more, a line more again. So a diagram
 * sits on the page as the text around it does, in the light theme and the
 * dark, and nothing in it is a colour the page hasn't got. The colours that
 * tell a chart's parts apart, a pie's slices or a mind map's branches, are a
 * few hues laid into the ground the same way.
 *
 * Mermaid's own themes are not used: its older ones are greys with shadows,
 * and its newer ones bring a page of their own, black boxes and yellow
 * notes on the dark one. Its plain theme is the one it means to be changed,
 * and these are laid over that.
 *
 * A diagram is shown as an image, so none of this can be a style of the
 * page's: it is written into the drawing as it is made.
 */

/* global DOMParser, XMLSerializer */

/**
 * The two colours a diagram is drawn from, in each theme: the editor's page
 * and its text (`style.css`, and the surface the editor is on).
 */
const PAGES = {
  light: { ground: '#ffffff', words: '#374151' },
  dark: { ground: '#172033', words: '#d1d5db' },
}

/**
 * The hues that tell a chart's parts apart, the app's own accent first. A
 * part is filled with one laid into the ground, pale on the light page and
 * deep on the dark, so the words on it are the page's words in both.
 */
const HUES = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
  '#8b5cf6',
  '#14b8a6',
  '#f97316',
  '#84cc16',
  '#ec4899',
  '#06b6d4',
  '#64748b',
]

/**
 * One colour laid into another.
 *
 * @param {string} colour - As `#rrggbb`
 * @param {string} ground - As `#rrggbb`
 * @param {number} share - How much of the colour, from 0 to 1
 * @returns {string} As `#rrggbb`
 */
export function mix(colour, ground, share) {
  const parts = /** @param {string} hex */ hex =>
    [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
  const over = parts(colour)
  const under = parts(ground)
  return `#${over
    .map((part, i) =>
      Math.round(part * share + under[i] * (1 - share))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/**
 * A theme's colours, by what each is for.
 *
 * @param {boolean} inDark
 */
function palette(inDark) {
  const { ground, words } = inDark ? PAGES.dark : PAGES.light
  /** The words' colour laid into the ground: more of it stands out more. */
  const tone = /** @param {number} share */ share => mix(words, ground, share)
  return {
    ground,
    words,
    // The dark page needs more of the words' colour for a box to lift off it.
    box: tone(inDark ? 0.09 : 0.04),
    boxEdge: tone(inDark ? 0.26 : 0.22),
    group: tone(inDark ? 0.035 : 0.02),
    groupEdge: tone(inDark ? 0.16 : 0.13),
    faint: tone(0.14),
    soft: tone(0.2),
    line: tone(0.45),
    quiet: tone(0.72),
    /** A hue as a fill, as an edge to that fill, and as a line of its own. */
    fills: HUES.map(hue => mix(hue, ground, inDark ? 0.42 : 0.3)),
    edges: HUES.map(hue => mix(hue, ground, 0.6)),
    strong: HUES.map(hue => mix(hue, ground, 0.85)),
  }
}

/**
 * The colours as Mermaid's plain theme takes them. It works most out from a
 * few, as greys of its own, so each kind of diagram's are named.
 *
 * @param {ReturnType<typeof palette>} of
 * @param {boolean} inDark
 * @returns {Record<string, string|number|boolean>}
 */
function variables(of, inDark) {
  const { ground, words, box, boxEdge, group, groupEdge, faint, line, quiet } = of
  const [accent, , , , alarm] = of.fills
  /** @type {Record<string, string|number|boolean>} */
  const named = {
    darkMode: inDark,
    useGradient: false,
    dropShadow: 'none',
    strokeWidth: 1,
    radius: 8,
    fontSize: '14px',
    background: ground,
    // What Mermaid works the rest out from.
    primaryColor: box,
    primaryTextColor: words,
    primaryBorderColor: boxEdge,
    secondaryColor: group,
    secondaryTextColor: quiet,
    secondaryBorderColor: groupEdge,
    tertiaryColor: group,
    tertiaryTextColor: quiet,
    tertiaryBorderColor: groupEdge,
    // A flowchart: boxes, the groups they are in, and the lines between.
    mainBkg: box,
    nodeBorder: boxEdge,
    nodeTextColor: words,
    clusterBkg: group,
    clusterBorder: groupEdge,
    titleColor: quiet,
    lineColor: line,
    arrowheadColor: line,
    textColor: quiet,
    edgeLabelBackground: ground,
    // A sequence diagram: its notes are yellow paper otherwise.
    actorBkg: box,
    actorBorder: boxEdge,
    actorTextColor: words,
    actorLineColor: of.soft,
    signalColor: line,
    signalTextColor: quiet,
    labelBoxBkgColor: box,
    labelBoxBorderColor: boxEdge,
    labelTextColor: words,
    loopTextColor: quiet,
    noteBkgColor: group,
    noteBorderColor: groupEdge,
    noteTextColor: quiet,
    activationBkgColor: faint,
    activationBorderColor: boxEdge,
    // A state that holds others is a group.
    compositeBackground: group,
    // A table's rows, in an entity diagram.
    rowOdd: box,
    rowEven: group,
    // A Gantt chart: tasks in the accent, what is done in grey, what is critical in red.
    sectionBkgColor: group,
    sectionBkgColor2: group,
    altSectionBkgColor: ground,
    excludeBkgColor: faint,
    gridColor: faint,
    taskBkgColor: accent,
    taskBorderColor: of.edges[0],
    taskTextColor: words,
    taskTextLightColor: words,
    taskTextDarkColor: words,
    taskTextOutsideColor: quiet,
    activeTaskBkgColor: of.edges[0],
    activeTaskBorderColor: of.strong[0],
    doneTaskBkgColor: faint,
    doneTaskBorderColor: boxEdge,
    critBkgColor: alarm,
    critBorderColor: of.strong[4],
    todayLineColor: of.strong[4],
    // A pie: slices parted by the page showing between them.
    pieStrokeColor: ground,
    pieStrokeWidth: '2px',
    pieOuterStrokeColor: ground,
    pieOuterStrokeWidth: '0px',
    pieOpacity: '1',
    pieTitleTextColor: words,
    pieSectionTextColor: words,
    pieLegendTextColor: quiet,
  }
  of.fills.forEach((fill, i) => {
    named[`pie${i + 1}`] = fill
    // A mind map's branches, a timeline's, and whatever else counts its parts.
    named[`cScale${i}`] = fill
    named[`cScaleLabel${i}`] = words
    named[`cScalePeer${i}`] = of.edges[i]
    named[`cScaleInv${i}`] = of.strong[i]
  })
  // A git graph's branches are lines, which want the hue itself.
  of.strong.slice(0, 8).forEach((hue, i) => {
    named[`git${i}`] = hue
    named[`gitBranchLabel${i}`] = ground
    named[`gitInv${i}`] = words
  })
  return named
}

/**
 * What the theme's colours can't say, as styles written into the drawing:
 * no shadow under anything, which Mermaid's newer look puts under a sequence
 * diagram's boxes whatever the theme says; and corners rounded, on the boxes
 * Mermaid draws square.
 */
const STYLES = [
  '[filter], .actor, .node rect, .node path, .cluster rect { filter: none; }',
  '.node rect.basic, rect.note, .labelBox { rx: 8px; ry: 8px; }',
  '.cluster rect { rx: 10px; ry: 10px; }',
].join(' ')

/**
 * How Mermaid is asked to make a diagram look, in one theme.
 *
 * @param {boolean} inDark
 * @returns {Pick<import('mermaid').MermaidConfig, 'theme'|'look'|'themeVariables'|'themeCSS'>}
 */
export function diagramTheme(inDark) {
  const of = palette(inDark)
  return {
    theme: 'base',
    // Its newer look: rounder, with more room in a box.
    look: 'neo',
    themeVariables: variables(of, inDark),
    themeCSS: STYLES,
  }
}

/** How far past its words, on each side, a line is parted. */
const ROOM = 4

const SVG = 'http://www.w3.org/2000/svg'

/**
 * Where something is within what holds it: how far it has been moved, and
 * what it is in up to there, each by a `translate`, added up. Mermaid
 * places a line's words this way and no other.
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
 * A drawing as Mermaid made it, with its lines parted under their words.
 *
 * Where a line would run through the words on it, Mermaid paints a patch
 * over the line, half seen through, so the line shows through it as a box.
 * A patch that is whole, and the colour of what it lies on, still shows:
 * its rim does, faintly, once the drawing is scaled to the page. So nothing
 * is painted. The lines are cut where the words are, by a mask, and whatever
 * the words lie on, a group or the page, is simply there.
 *
 * Each part of a drawing has its lines and their words side by side, placed
 * alike, so each has a mask of its own.
 *
 * @param {string} svg
 * @returns {string}
 */
export function finished(svg) {
  const drawing = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (drawing.querySelector('parsererror')) return svg
  const number = /** @param {Element} of @param {string} name */ (of, name) =>
    Number(of.getAttribute(name) ?? 0)
  const made = /** @param {string} name @param {Record<string, string|number>} given */ (
    name,
    given
  ) => {
    const element = drawing.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(given)) element.setAttribute(key, String(value))
    return element
  }

  let masks = 0
  for (const words of drawing.querySelectorAll('.edgeLabels')) {
    const lines = [...(words.parentElement?.children ?? [])].find(beside =>
      (beside.getAttribute('class') ?? '').split(/\s+/).includes('edgePaths')
    )
    if (!lines) continue
    // A line with no words has a patch of no size.
    const patches = [...words.querySelectorAll('.edgeLabel rect')].filter(
      patch => number(patch, 'width') > 0 && number(patch, 'height') > 0
    )
    if (patches.length === 0) continue

    // Everything shows through a mask where it is white, and nothing where it is black.
    const everywhere = { x: -100000, y: -100000, width: 200000, height: 200000 }
    const id = `${drawing.documentElement.getAttribute('id') || 'diagram'}-words-${++masks}`
    const mask = made('mask', { id, maskUnits: 'userSpaceOnUse', ...everywhere })
    mask.append(made('rect', { ...everywhere, fill: '#fff' }))
    for (const patch of patches) {
      const at = placeIn(patch.parentElement, words)
      mask.append(
        made('rect', {
          x: at.x + number(patch, 'x') - ROOM,
          y: at.y + number(patch, 'y'),
          width: number(patch, 'width') + ROOM * 2,
          height: number(patch, 'height'),
          rx: 4,
          fill: '#000',
        })
      )
      patch.setAttribute('style', 'fill: none')
    }
    lines.before(mask)
    lines.setAttribute('mask', `url(#${id})`)
  }
  return masks > 0 ? new XMLSerializer().serializeToString(drawing) : svg
}
