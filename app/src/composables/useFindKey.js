/**
 * @module composables/useFindKey
 * @description Command-F, or Control-F off a Mac, finds in the panel the
 * writer is in.
 *
 * The browser's own find sees only what is in the page, and most of a long
 * chat is not: see useNearTurns, nor most of a long plain document. A
 * document is found in by its view, which can replace as well. So the key is
 * taken from the browser by the panel that has the focus, or with nothing in
 * it focused the one last clicked or touched, and only when the panel has a
 * find of its own to open. Anywhere else, in a dialog, the key is still the
 * browser's.
 *
 * Which panel the writer is in, decided that way, the zoom keys go by too
 * (`writerIsIn`, `useZoomKeys`).
 */

import { onBeforeUnmount, onMounted } from 'vue'

const isMac = /Mac|iP(hone|ad|od)/.test(
  (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || ''
)

/**
 * What was last clicked or touched, and everything it was in, for when
 * nothing has the focus: the whole path, since what was clicked may be gone
 * from the page by the time a key is pressed, as a line of code is when its
 * view scrolls far from it.
 *
 * @type {EventTarget[]}
 */
let pressed = []
let listening = false

/** @param {PointerEvent} event */
const remember = event => {
  pressed = event.composedPath()
}

/** Note what is clicked or touched from now on, for `writerIsIn`. */
export const watchPresses = () => {
  if (listening) return
  document.addEventListener('pointerdown', remember, true)
  listening = true
}

/**
 * Whether the writer is in a panel: the focus is in it, or the focus is on
 * nothing, or on something around the panel that a click inside it focused,
 * such as the split the panel is in, and the panel was last clicked or
 * touched.
 *
 * @param {Element} panel
 * @returns {boolean}
 */
export function writerIsIn(panel) {
  const focused = document.activeElement
  return focused && focused !== document.body && !focused.contains(panel)
    ? panel.contains(focused)
    : pressed.includes(panel)
}

/**
 * Whether a key is the find key: the browser's own, so that it is the one the
 * writer already reaches for.
 *
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
export function isFindKey(event) {
  if (event.altKey || event.shiftKey || event.key?.toLowerCase() !== 'f') return false
  return isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

/**
 * Open a panel's find on the find key, while the writer is in the panel.
 *
 * @param {() => Element|null|undefined} root - The panel
 * @param {() => boolean} open - Opens the find, or says there is none to open
 */
export function useFindKey(root, open) {
  /** @param {KeyboardEvent} event */
  const onKeyDown = event => {
    if (event.defaultPrevented || !isFindKey(event)) return
    const panel = root()
    if (!panel?.isConnected) return
    if (writerIsIn(panel) && open()) event.preventDefault()
  }

  onMounted(() => {
    watchPresses()
    document.addEventListener('keydown', onKeyDown)
  })

  onBeforeUnmount(() => document.removeEventListener('keydown', onKeyDown))
}
