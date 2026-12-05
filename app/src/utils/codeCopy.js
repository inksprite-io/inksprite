/**
 * @module utils/codeCopy
 * @description A code block's Copy button: drawn in the block by whatever
 * draws the block, the editor's view of one (`editor/diagrams.js`) and the
 * Markdown the app renders (`utils/markdown.js`), and answered in one place,
 * for a click anywhere in the page (`composables/useCodeCopy.js`).
 *
 * The button comes after the block's text, inside its `pre`, and holds an
 * icon and no words: what reads a block's text, the chat's find among it,
 * reads the code alone. Its look is `style.css`'s.
 */

/* global Element */

/** The button's class, which its click is known by. */
const BUTTON = 'code-copy'

const COPY = 'pi pi-copy'
const COPIED = 'pi pi-check'

/** How long the button says it has copied. */
const SHOWN_MS = 1500

/** The button as HTML, for a renderer that writes a block out. */
export const COPY_BUTTON = `<button type="button" class="${BUTTON}" aria-label="Copy"><i class="${COPY}" aria-hidden="true"></i></button>`

/**
 * The button as an element, for a view that builds a block.
 *
 * @returns {HTMLButtonElement}
 */
export function copyButton() {
  const template = document.createElement('template')
  template.innerHTML = COPY_BUTTON
  return /** @type {HTMLButtonElement} */ (template.content.firstElementChild)
}

/**
 * The Copy button a click was on, if it was on one.
 *
 * @param {Event} event
 * @returns {HTMLButtonElement|null}
 */
export function copyButtonAt(event) {
  const target = event.target
  return target instanceof Element ? target.closest(`button.${BUTTON}`) : null
}

/**
 * The code a button copies: its block's text, without the newline a renderer
 * ends it with.
 *
 * @param {Element} button
 * @returns {string|null} Null where the button is in no block
 */
export function codeFor(button) {
  const code = button.closest('pre')?.querySelector(':scope > code')
  return code ? (code.textContent ?? '').replace(/\n$/, '') : null
}

/** @type {WeakMap<Element, ReturnType<typeof setTimeout>>} */
const showing = new WeakMap()

/**
 * Have a button say it has copied, for a moment.
 *
 * @param {Element} button
 */
export function showCopied(button) {
  const icon = button.querySelector('i')
  if (!icon) return
  clearTimeout(showing.get(button))
  icon.className = COPIED
  button.setAttribute('aria-label', 'Copied')
  showing.set(
    button,
    setTimeout(() => {
      icon.className = COPY
      button.setAttribute('aria-label', 'Copy')
    }, SHOWN_MS)
  )
}
