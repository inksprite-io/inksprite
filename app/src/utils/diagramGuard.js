/**
 * @module utils/diagramGuard
 * @description A diagram that stopped the app is not drawn again.
 *
 * Mermaid draws on the page's own thread, and nothing can stop it once it
 * has started: a few lines of text can keep it busy for minutes, or for
 * good, and the page with it. Such a diagram in a document that opens with
 * the project would stop the app every time it was opened, with no way in to
 * take the diagram out. Its text may be anyone's: a model's, or someone's a
 * project is shared with, or a file's.
 *
 * So a window writes down which diagram it is drawing before it starts, and
 * rubs that out when it has done. A window that died drawing leaves its note
 * behind, and the next to open reads it and draws that diagram no more: its
 * text shows, with why. Changing the text makes it another diagram, drawn as
 * any is.
 *
 * A note is only a dead window's if nobody holds the lock it names: each
 * window takes a lock of its own for as long as it lives, which the browser
 * lets go when the window does. A window still open, drawing or stuck, keeps
 * its note. One closed in the ordinary way while drawing rubs its note out
 * as it goes.
 */

/* global crypto, TextEncoder */

/** A window's note of what it is drawing, by the window's lock. */
const DRAWING = 'inksprite_diagram_drawing:'

/** The diagrams that are not drawn again, by their marks. */
const REFUSED = 'inksprite_diagrams_refused'

/** How many are kept: the oldest goes for the newest. */
const MOST = 50

/** What is said of a diagram that is not drawn again. */
export const STOPPED =
  'This diagram isn’t drawn, because drawing it stopped the app before. Change its text to try again.'

/** This window's lock, once it is held. @type {string|null} */
let mine = null

/** The notes dead windows left have been read, and this window's lock taken. @type {Promise<void>|null} */
let ready = null

/**
 * A diagram's mark: short, and the same for the same text.
 *
 * @param {string} source
 * @returns {Promise<string>}
 */
async function markOf(source) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return [...new Uint8Array(digest).slice(0, 12)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * The marks of the diagrams that are not drawn again. Storage that can't be
 * read refuses none.
 *
 * @returns {string[]}
 */
function refused() {
  try {
    const kept = JSON.parse(localStorage.getItem(REFUSED) ?? '[]')
    return Array.isArray(kept) ? kept.filter(mark => typeof mark === 'string') : []
  } catch {
    return []
  }
}

/** @param {string} mark */
function refuse(mark) {
  const kept = refused().filter(other => other !== mark)
  kept.push(mark)
  localStorage.setItem(REFUSED, JSON.stringify(kept.slice(-MOST)))
}

/**
 * Read what windows that died drawing left behind, and take this window's
 * own lock.
 */
async function begin() {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  // Without locks to ask, a note left behind is taken for a dead window's.
  const held = new Set(locks ? (await locks.query()).held?.map(lock => lock.name) : [])
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(DRAWING) || held.has(key.slice(DRAWING.length))) continue
    const mark = localStorage.getItem(key)
    if (mark) refuse(mark)
    localStorage.removeItem(key)
  }

  const name = `inksprite-diagram-${crypto.randomUUID()}`
  if (locks) {
    // Held until the window goes: what it is given never finishes.
    await new Promise(granted => {
      locks.request(name, () => {
        granted(undefined)
        return new Promise(() => {})
      })
    })
  }
  mine = name
  // Closed in the ordinary way while drawing: nothing went wrong.
  globalThis.addEventListener?.('pagehide', () => localStorage.removeItem(DRAWING + name))
}

/**
 * Draw a diagram with a note of it kept while it is drawn, unless it is one
 * that stopped the app before.
 *
 * @template T
 * @param {string} source - The diagram's text
 * @param {() => Promise<T>} draw
 * @returns {Promise<T|{error: string}>}
 */
export async function guarded(source, draw) {
  /** @type {string|null} */
  let note = null
  try {
    ready ??= begin()
    await ready
    const mark = await markOf(source)
    if (refused().includes(mark)) return { error: STOPPED }
    note = DRAWING + mine
    localStorage.setItem(note, mark)
  } catch (error) {
    // Storage that can't be written, or a browser without what this needs:
    // the diagram is drawn unguarded, as it would have been.
    console.error('Failed to guard a diagram:', error)
  }
  try {
    return await draw()
  } finally {
    try {
      if (note) localStorage.removeItem(note)
    } catch {
      // Nothing to rub out where nothing could be written.
    }
  }
}
