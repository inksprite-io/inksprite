/**
 * @module composables/useZoomKeys
 * @description The zoom keys, Command-plus, Command-minus and Command-0
 * (Control off a Mac), zoom a PDF's pages while the writer is in them, as a
 * browser's own viewer and Preview have it, and the whole app anywhere else.
 *
 * In a browser, the page takes the keys from the browser only while the
 * writer is in a view with a zoom of its own, and leaves them to it
 * everywhere else. In the desktop app they are the View menu's, which asks
 * the page (`useMenuCommands`): a view takes them, or the window is zoomed,
 * as the menu did by itself before (`platform/menu.js`).
 *
 * Which view the writer is in is decided as for the find key: the one with
 * the focus, or the one last clicked or touched while the focus is on nothing
 * (`writerIsIn`).
 */

import { onBeforeUnmount, onMounted } from 'vue'
import { hasMenuCommands } from '@/platform/menu.js'
import { watchPresses, writerIsIn } from './useFindKey.js'

/**
 * In or out a step, or to the size the thing zoomed is meant to be seen at:
 * a PDF's pages as large as the paper, the app at its own size.
 *
 * @typedef {'zoomIn'|'zoomOut'|'actualSize'} ZoomCommand
 */

/**
 * A view with a zoom of its own.
 *
 * @typedef {Object} ZoomingView
 * @property {() => Element|null|undefined} root
 * @property {(command: ZoomCommand) => void} zoom
 */

/** The views mounted that zoom. @type {Set<ZoomingView>} */
const views = new Set()

const isMac = /Mac|iP(hone|ad|od)/.test(
  (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || ''
)

/**
 * Whether a menu command is one of the zoom's.
 *
 * @param {string} command
 * @returns {command is ZoomCommand}
 */
export const isZoomCommand = command =>
  command === 'zoomIn' || command === 'zoomOut' || command === 'actualSize'

/**
 * What a key does to the zoom, as a browser has it: Command and plus, or
 * equals, which is plus without Shift, Command and minus, and Command and 0.
 * The keypad's plus and minus are the same keys.
 *
 * @param {KeyboardEvent} event
 * @returns {ZoomCommand|null}
 */
export function zoomKey(event) {
  if (event.altKey) return null
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!mod) return null
  if (event.key === '=' || event.key === '+') return 'zoomIn'
  if (event.key === '-') return 'zoomOut'
  if (event.key === '0') return 'actualSize'
  return null
}

/**
 * Zoom the view the writer is in, if it has a zoom of its own.
 *
 * @param {ZoomCommand} command
 * @returns {boolean} Whether a view took it
 */
export function zoomInView(command) {
  for (const view of views) {
    const root = view.root()
    if (!root?.isConnected || !writerIsIn(root)) continue
    view.zoom(command)
    return true
  }
  return false
}

/**
 * The keys in a browser: taken from it only where a view takes them.
 *
 * @param {KeyboardEvent} event
 */
const onKeyDown = event => {
  const command = zoomKey(event)
  if (command && !event.defaultPrevented && zoomInView(command)) event.preventDefault()
}

/**
 * Zoom a view on the zoom keys, while the writer is in it.
 *
 * @param {() => Element|null|undefined} root - The view
 * @param {(command: ZoomCommand) => void} zoom
 */
export function useZoomKeys(root, zoom) {
  /** @type {ZoomingView} */
  const view = { root, zoom }

  onMounted(() => {
    watchPresses()
    views.add(view)
    // In the desktop app the menu has the keys, and asks.
    if (views.size === 1 && !hasMenuCommands()) document.addEventListener('keydown', onKeyDown)
  })

  onBeforeUnmount(() => {
    views.delete(view)
    if (views.size === 0) document.removeEventListener('keydown', onKeyDown)
  })
}
