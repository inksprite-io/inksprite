/**
 * @module utils/diagrams
 * @description Diagrams drawn from text, with Mermaid.
 *
 * A diagram is a fenced code block whose language is `mermaid`. Its text is
 * what is kept, synced and read by a model; this turns it into a picture for
 * the writer. Mermaid is megabytes with the layouts it brings, and most
 * documents have no diagram, so it is loaded the first time one is asked for.
 * Until a diagram is drawn it has nothing to show, and whoever asked leaves
 * it as it was written.
 *
 * A diagram's text is nobody's here: a model wrote it, or someone a project
 * is shared with, or it came in a file. So Mermaid runs at its strict level,
 * with labels as SVG text rather than HTML, and what it draws is shown as an
 * image: an SVG in an `<img>` runs no script, loads nothing from anywhere and
 * follows no link, whatever is in it. An image has no fonts but the
 * system's, so the diagram is measured and drawn in those.
 *
 * Drawing is one at a time, since Mermaid keeps what it is doing in one
 * place. What was drawn is remembered by its text and theme: a chat renders
 * again on every word of a reply, and a document's diagrams are drawn again
 * each time it is opened.
 */

/* global Image, MutationObserver */
import { shallowRef } from 'vue'
import { guarded } from './diagramGuard.js'
import { stylesKept } from './diagramStyles.js'
import { finishedDrawing } from './diagramSvg.js'
import { diagramTheme } from './diagramTheme.js'

/** @typedef {typeof import('mermaid').default} Mermaid */

/**
 * A diagram as a picture: where an `<img>` is shown from, and its size as
 * drawn, in CSS pixels.
 *
 * @typedef {{src: string, width: number, height: number}} Drawing
 */

/**
 * What became of a diagram's text: a drawing, or why there is none.
 *
 * @typedef {{drawing: Drawing, error?: undefined}|{error: string, drawing?: undefined}} Drawn
 */

/** The fonts a diagram is measured and drawn in: the system's, as an image has no others. */
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

/**
 * What a diagram's own text may not set for itself, in a directive: what
 * Mermaid keeps from one by default; what an image couldn't show, labels as
 * HTML and fonts it hasn't got; what its labels may hold; and the styles
 * written into every drawing, which a diagram's own would take the place of.
 *
 * And its colours, which are the page's (`diagramTheme`). Mermaid writes a
 * drawing's theme into a stylesheet it puts in the page while it draws, so
 * a theme a diagram set for itself would be in the page's styles, and not
 * only in its own.
 */
const SECURE = [
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'suppressErrorRendering',
  'maxEdges',
  'htmlLabels',
  'fontFamily',
  'dompurifyConfig',
  'themeCSS',
  'themeVariables',
]

/**
 * What a label may not hold. A label with a formula in it (`$$…$$`) Mermaid
 * makes as HTML whatever it is told, and puts into the page to measure and
 * to draw: a moment in which a sound or a picture in it is fetched, from
 * wherever its address says, with whatever the address carries. Mermaid's
 * own cleaning lets those through. The page's policy refuses them too
 * (`index.html`); this is so that they are never made.
 */
const LABELS = {
  FORBID_TAGS: [
    'style',
    'audio',
    'video',
    'source',
    'track',
    'img',
    'picture',
    'image',
    'a',
    'area',
    'map',
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'details',
    'dialog',
  ],
  FORBID_ATTR: ['src', 'srcset', 'href', 'xlink:href', 'poster', 'background', 'action', 'ping'],
}

/** What a drawing's address starts with, ahead of its SVG. */
const SVG_ADDRESS = 'data:image/svg+xml;charset=utf-8,'

/**
 * The most pixels a picture copied out may have: what a canvas takes in
 * every browser.
 */
const MOST_PIXELS = 16_000_000

/** How many drawings to keep before the ones nobody has asked for lately go. */
const REMEMBER = 100

/** The longest a diagram's text may be: Mermaid's own limit. */
const LONGEST = 50_000

/** How long after Mermaid couldn't be loaded it is asked for again. */
const TRY_AGAIN_MS = 30_000

/** @type {Promise<Mermaid|null>|null} */
let loading = null

/** Whether Mermaid couldn't be loaded, and isn't being asked for until later. */
let unreachable = false

/**
 * What has been drawn, by theme and text, each with the count of drawings
 * when it was last asked for.
 *
 * @type {Map<string, {drawn: Drawn, read: number}>}
 */
const remembered = new Map()

/** What is being drawn, by theme and text. @type {Map<string, Promise<Drawn>>} */
const underway = new Map()

/** The drawing before the one asked for next: one at a time. @type {Promise<unknown>} */
let last = Promise.resolve()

/** How many have been drawn, for the ids Mermaid wants. */
let count = 0

/**
 * How many diagrams have been settled and kept, drawn or not. Reactive: a
 * computed that asked for one that wasn't drawn yet is run again when it is.
 */
const settled = shallowRef(0)

/** How many times Mermaid has been let be asked for again. Reactive. */
const back = shallowRef(0)

/** Whether the page is in its dark theme. Reactive; kept up once anything asks. */
const dark = shallowRef(false)

/** Whether the theme is being watched yet. */
let watching = false

/**
 * Whether a code block's language says it is a diagram: its first word is
 * `mermaid`, in any case.
 *
 * @param {string|null|undefined} language - A fence's info string
 * @returns {boolean}
 */
export const isDiagram = language => /^mermaid(?:\s|$)/i.test(String(language ?? '').trim())

/**
 * Whether the page is in its dark theme, kept up as the theme changes.
 * Reactive.
 *
 * @returns {boolean}
 */
export function darkTheme() {
  if (!watching && typeof document !== 'undefined') {
    watching = true
    const root = document.documentElement
    const read = () => {
      dark.value = root.classList.contains('dark')
    }
    read()
    new MutationObserver(read).observe(root, { attributes: true, attributeFilter: ['class'] })
  }
  return dark.value
}

/**
 * Changes each time diagrams that couldn't be loaded may be asked for again.
 * Reactive: whoever shows one that wasn't drawn for that reads it, and asks
 * again when it changes.
 *
 * @returns {number}
 */
export const diagramsBack = () => back.value

/**
 * Load Mermaid. Once is enough; every later call has the same promise.
 *
 * Where it can't be loaded, offline before any diagram was drawn or over a
 * new build, it is not asked for again at once: every diagram on the screen
 * would ask, each time one was answered. It is asked for again when the
 * network is back, or after a while.
 *
 * @returns {Promise<Mermaid|null>} Null where it could not be loaded
 */
function load() {
  if (unreachable) return Promise.resolve(null)
  loading ??= import('mermaid')
    .then(module => module.default)
    .catch(error => {
      console.error('Failed to load Mermaid:', error)
      loading = null
      unreachable = true
      const again = () => {
        if (!unreachable) return
        unreachable = false
        clearTimeout(timer)
        globalThis.removeEventListener?.('online', again)
        back.value++
        settled.value++
      }
      const timer = setTimeout(again, TRY_AGAIN_MS)
      globalThis.addEventListener?.('online', again)
      return null
    })
  return loading
}

/**
 * How Mermaid is asked to draw, in one theme. Set before every drawing, since
 * the theme is the page's at that moment.
 *
 * @param {boolean} inDark
 * @returns {import('mermaid').MermaidConfig}
 */
const settings = inDark => ({
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  suppressErrorRendering: true,
  ...diagramTheme(inDark),
  fontFamily: FONT,
  maxTextSize: LONGEST,
  dompurifyConfig: LABELS,
  secure: SECURE,
})

/**
 * What is wrong with a diagram Mermaid can't draw, in a line for the writer:
 * which line it stopped at, where it says, and never its own words, which
 * quote the text back and name its grammar's tokens. Text that stops short
 * it counts a line past the end of, which is the last line's doing.
 *
 * @param {unknown} error
 * @param {string} source - The text it was drawing
 * @returns {string}
 */
function reasonOf(error, source) {
  const said = error instanceof Error ? error.message : String(error ?? '')
  const line = /error on line (\d+)/i.exec(said)
  if (line) {
    const lines = source.trimEnd().split('\n').length
    return `Line ${Math.min(Number(line[1]), lines)} can’t be read as a diagram.`
  }
  if (/no diagram type detected/i.test(said)) {
    return 'The first line doesn’t say what kind of diagram this is.'
  }
  // Not the text's doing as far as can be told: the error itself is for whoever looks into it.
  console.error('Failed to draw a diagram:', error)
  return 'This diagram can’t be drawn.'
}

/**
 * Draw one diagram, with Mermaid here.
 *
 * @param {Mermaid} mermaid
 * @param {string} source
 * @param {boolean} inDark
 * @returns {Promise<Drawn>}
 */
async function drawWith(mermaid, source, inDark) {
  const id = `diagram-${++count}`
  // Mermaid measures and draws in the page, and takes away what it put there.
  const there = new Set(document.body.children)
  // Its styles are the page's too while it does: kept to the drawing.
  const release = stylesKept(id)
  try {
    mermaid.initialize(settings(inDark))
    const made = finishedDrawing((await mermaid.render(id, source)).svg)
    if (!made) return { error: 'This diagram can’t be drawn.' }
    const { svg, width, height } = made
    return { drawing: { src: SVG_ADDRESS + encodeURIComponent(svg), width, height } }
  } catch (error) {
    return { error: reasonOf(error, source) }
  } finally {
    release()
    // Unless it stopped halfway: then what it was drawing in, and what it
    // was measuring with, are still there.
    for (const left of [...document.body.children]) {
      if (there.has(left)) continue
      if (left.localName === 'svg' || [id, `d${id}`, 'katex-temp'].includes(left.id)) left.remove()
    }
  }
}

/**
 * Keep what became of a diagram's text. Past so many, the ones nobody has
 * asked for since the last was kept go, oldest first; never one that has
 * been, which is on the screen somewhere, and would only be asked for again
 * and drawn again, pushing out another.
 *
 * @param {string} key
 * @param {Drawn} drawn
 */
function keep(key, drawn) {
  const now = settled.value
  for (const [other, { read }] of remembered) {
    if (remembered.size < REMEMBER) break
    if (read < now) remembered.delete(other)
  }
  // Read by whoever is told of it, as the count goes up.
  remembered.set(key, { drawn, read: now + 1 })
}

/**
 * What was kept of a diagram's text, if anything, marked as asked for.
 *
 * @param {string} key
 * @returns {Drawn|undefined}
 */
function kept(key) {
  const had = remembered.get(key)
  if (had) had.read = settled.value
  return had?.drawn
}

/**
 * A diagram's text, drawn. Asked for twice, it is drawn once.
 *
 * @param {string} source - The diagram as written, without its fence
 * @param {{dark?: boolean}} [how] - The theme to draw it in; the page's by default
 * @returns {Promise<Drawn>}
 */
export function drawDiagram(source, { dark: inDark = darkTheme() } = {}) {
  const key = `${inDark ? 'D' : 'L'}${source}`
  const had = kept(key)
  if (had) return Promise.resolve(had)
  const going = underway.get(key)
  if (going) return going

  const turn = last.then(async () => {
    /** @type {Drawn} */
    let drawn
    if (!source.trim()) drawn = { error: '' }
    else if (source.length > LONGEST) drawn = { error: 'This diagram is too long to draw.' }
    else {
      const mermaid = await load()
      // Not kept: it is tried again once Mermaid can be reached.
      if (!mermaid) return { kept: false, drawn: { error: 'Diagrams couldn’t be loaded.' } }
      drawn = await guarded(source, () => drawWith(mermaid, source, inDark))
    }
    keep(key, drawn)
    return { kept: true, drawn }
  })
  last = turn.catch(() => {})
  const asked = turn
    .then(result => {
      // Only what was kept is news: told of one that wasn't, whoever asked
      // would ask again, and be told again, without end.
      if (result.kept) settled.value++
      return result.drawn
    })
    .finally(() => underway.delete(key))
  underway.set(key, asked)
  return asked
}

/**
 * A diagram's text as drawn, if it has been: null while it hasn't, which
 * sets the drawing going. Reactive, so a computed that asked hears when it
 * is drawn, and when the theme changes.
 *
 * @param {string} source
 * @returns {Drawn|null}
 */
export function diagramOf(source) {
  // Read for whoever is watching, whatever is found.
  void settled.value
  const inDark = darkTheme()
  const had = kept(`${inDark ? 'D' : 'L'}${source}`)
  if (had) return had
  drawDiagram(source, { dark: inDark })
  return null
}

/**
 * A diagram as a PNG, to go where its text would mean nothing: another app,
 * by the clipboard. In the light theme's colours on white, whatever the
 * page's theme, since nobody knows what it will be pasted onto; and at twice
 * its size, so that it is sharp there.
 *
 * @param {string} source - The diagram as written, without its fence
 * @returns {Promise<Blob>} Rejected where the diagram can't be drawn
 */
export async function diagramPng(source) {
  const { drawing } = await drawDiagram(source, { dark: false })
  if (!drawing) throw new Error('The diagram could not be drawn')
  const image = new Image()
  await new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = () => reject(new Error('The drawing could not be loaded'))
    image.src = drawing.src
  })
  const scale = Math.min(2, Math.sqrt(MOST_PIXELS / (drawing.width * drawing.height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(drawing.width * scale)
  canvas.height = Math.round(drawing.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No canvas to draw on')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('The canvas gave no picture'))),
      'image/png'
    )
  })
}

/**
 * A drawing as an `<img>`'s HTML. Its address is percent-encoded and its
 * size is numbers, so nothing of the diagram's text is in the markup as it
 * was written.
 *
 * @param {Drawing} drawing
 * @returns {string}
 */
export const diagramHtml = ({ src, width, height }) =>
  `<img class="diagram" src="${src}" width="${width}" height="${height}" alt="Diagram">`
