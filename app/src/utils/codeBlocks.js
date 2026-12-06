/**
 * @module utils/codeBlocks
 * @description What a code block has beside its code, wherever one is drawn:
 * the languages one can be in, and the bar across its top, with its language
 * on the left and its buttons on the right, Wrap lines and Copy.
 *
 * The bar is drawn in the block's `pre`, ahead of its text, by whatever draws
 * the block: the editor's view of one (`editor/codeBlocks.js`), which makes
 * its language a menu, and the Markdown the app renders (`utils/markdown.js`),
 * which names it. Its buttons are answered in one place, for a click anywhere
 * in the page (`composables/useCodeBlocks.js`). Its look is `style.css`'s.
 *
 * The bar holds no words of its own in the page's text: the buttons are
 * icons, and a rendered block's language is an attribute the styles draw. So
 * what reads a block's text, the chat's find among it, reads the code alone.
 *
 * Every block wraps its lines, or none does: Wrap lines in any one switches
 * them all, and the app keeps the choice (`wrapCode` in its state). The page
 * has it as a class on its root, which the styles read, so a block drawn
 * after it was switched is drawn the same; a print wraps whatever it says.
 */

/* global Element, getComputedStyle */

/**
 * @typedef {Object} CodeLanguage
 * @property {string} tag - What is written after the fence for it
 * @property {string} label - Its name, as the menu lists it
 * @property {readonly string[]} [aliases] - What else is written for it
 */

/**
 * The languages the editor's menu offers, by name. A block in any other
 * keeps what was written for it, and the menu lists that too.
 *
 * @type {readonly CodeLanguage[]}
 */
export const LANGUAGES = Object.freeze([
  { tag: 'bash', label: 'Bash', aliases: ['sh', 'shell', 'zsh'] },
  { tag: 'c', label: 'C', aliases: ['h'] },
  { tag: 'csharp', label: 'C#', aliases: ['c#', 'cs'] },
  { tag: 'cpp', label: 'C++', aliases: ['c++', 'cc', 'cxx', 'hpp'] },
  { tag: 'css', label: 'CSS' },
  { tag: 'diff', label: 'Diff', aliases: ['patch'] },
  { tag: 'go', label: 'Go', aliases: ['golang'] },
  { tag: 'html', label: 'HTML', aliases: ['htm', 'xhtml'] },
  { tag: 'java', label: 'Java' },
  { tag: 'javascript', label: 'JavaScript', aliases: ['js', 'jsx', 'mjs', 'cjs', 'node'] },
  { tag: 'json', label: 'JSON', aliases: ['json5', 'jsonc'] },
  { tag: 'kotlin', label: 'Kotlin', aliases: ['kt'] },
  { tag: 'latex', label: 'LaTeX', aliases: ['tex'] },
  { tag: 'lua', label: 'Lua' },
  { tag: 'markdown', label: 'Markdown', aliases: ['md'] },
  { tag: 'php', label: 'PHP' },
  { tag: 'powershell', label: 'PowerShell', aliases: ['ps1', 'pwsh'] },
  { tag: 'python', label: 'Python', aliases: ['py', 'python3'] },
  { tag: 'r', label: 'R' },
  { tag: 'ruby', label: 'Ruby', aliases: ['rb'] },
  { tag: 'rust', label: 'Rust', aliases: ['rs'] },
  { tag: 'sql', label: 'SQL' },
  { tag: 'swift', label: 'Swift' },
  { tag: 'toml', label: 'TOML' },
  { tag: 'typescript', label: 'TypeScript', aliases: ['ts', 'tsx'] },
  { tag: 'xml', label: 'XML', aliases: ['svg'] },
  { tag: 'yaml', label: 'YAML', aliases: ['yml'] },
])

/** Each language by every name it is written under, in lower case. */
const BY_NAME = new Map(
  LANGUAGES.flatMap(language =>
    [language.tag, ...(language.aliases ?? [])].map(name => [name, language])
  )
)

/**
 * A block's language as it is written: the first word of what follows its
 * fence.
 *
 * @param {string|null|undefined} params - What follows the fence
 * @returns {string} Empty where nothing does
 */
export const languageOf = params => (params ?? '').trim().split(/\s+/)[0]

/**
 * The language a name is written for, if it is one the menu offers.
 *
 * @param {string} name
 * @returns {CodeLanguage|null}
 */
export const languageNamed = name => BY_NAME.get(name.toLowerCase()) ?? null

/** What a block in no language is called. */
const NO_LANGUAGE = 'Text'

/** What is written for a block in no language, by those who write it. */
const PLAIN = new Set(['text', 'txt', 'plaintext', 'plain'])

/**
 * The language a block is in, as the menu has it: the tag of one it offers,
 * what was written for one it doesn't, and nothing for text, however that
 * was written.
 *
 * @param {string} written - Its language as written; empty for none
 * @returns {string} Empty for no language
 */
export const languageValue = written =>
  PLAIN.has(written.toLowerCase()) ? '' : (languageNamed(written)?.tag ?? written)

/**
 * What a block's language is called: its name, what was written where that
 * is no language known here, or Text where nothing was, or text was.
 *
 * @param {string} name - Empty for no language
 * @returns {string}
 */
export const languageLabel = name => {
  const value = languageValue(name)
  return value ? (languageNamed(value)?.label ?? value) : NO_LANGUAGE
}

/**
 * What follows a block's fence, in another language: the rest of it is kept,
 * unless the language is taken away, when the rest's first word would be
 * read as one.
 *
 * @param {string|null|undefined} params
 * @param {string} tag - Empty for no language
 * @returns {string}
 */
export function withLanguage(params, tag) {
  if (!tag) return ''
  const rest = (params ?? '').trim().split(/\s+/).slice(1)
  return [tag, ...rest].join(' ')
}

/** The class of every button in a bar, which a click on one is known by. */
const BUTTON = 'code-button'
const WRAP = 'code-wrap'

/** The class of the page while code blocks keep their lines as written. */
const UNWRAPPED = 'code-nowrap'

/** Whether blocks wrap their lines, for the buttons of a block drawn now. */
let wrapping = true

const COPY = 'pi pi-copy'
const COPIED = 'pi pi-check'

/** How long the Copy button says it has copied. */
const SHOWN_MS = 1500

/** Lines, the second turning back under itself: PrimeIcons has none for wrapping. */
const WRAP_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5h12M2 8h9.75a2.25 2.25 0 0 1 0 4.5H8.5M2 12.5h3.5M10 11l-1.5 1.5L10 14"/></svg>'

/**
 * A bar's buttons as HTML, for whatever draws a block: Wrap lines, saying
 * whether blocks wrap now, and Copy. Nothing of the block is in them.
 *
 * @returns {string}
 */
export const codeButtons = () =>
  `<button type="button" class="${BUTTON} ${WRAP}" aria-label="Wrap lines" aria-pressed="${wrapping}">${WRAP_ICON}</button>` +
  `<button type="button" class="${BUTTON} code-copy" aria-label="Copy"><i class="${COPY}" aria-hidden="true"></i></button>`

/**
 * The bar button a click was on, if it was on one.
 *
 * @param {Event} event
 * @returns {HTMLButtonElement|null}
 */
export function codeButtonAt(event) {
  const target = event.target
  return target instanceof Element ? target.closest(`button.${BUTTON}`) : null
}

/**
 * Whether a bar's button is its Wrap lines button, and not its Copy.
 *
 * @param {Element} button
 * @returns {boolean}
 */
export const isWrapButton = button => button.classList.contains(WRAP)

/**
 * The nearest of an element's ancestors that scrolls up and down: the
 * document's own where none does.
 *
 * @param {Element} element
 * @returns {Element|null}
 */
function scrollerOf(element) {
  for (let at = element.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if (/auto|scroll/.test(overflowY) && at.scrollHeight > at.clientHeight) return at
  }
  return document.scrollingElement
}

/**
 * Scroll an element back to where it was on the screen, once what is above
 * it has changed height: a Wrap lines button stays under the pointer that
 * pressed it, though every block above it wraps or stops wrapping.
 *
 * @param {Element} element
 * @param {number} top - Where its top was, from the top of the window
 */
export function keepWhereItWas(element, top) {
  const moved = element.getBoundingClientRect().top - top
  if (!moved) return
  const scroller = scrollerOf(element)
  if (scroller) scroller.scrollTop += moved
}

/**
 * Scroll a block's code sideways to what is at a place in it, where its
 * lines run past its edge: a find's match, in a block that doesn't wrap.
 * Nothing to do for a place in no block, or one in view.
 *
 * @param {Node} node - What is at the place
 * @param {{left: number, right: number}} at - Where it is on the screen
 */
export function showSideways(node, at) {
  const element = node instanceof Element ? node : node.parentElement
  const code = element?.closest('pre > code')
  if (!code || code.scrollWidth <= code.clientWidth) return
  const box = code.getBoundingClientRect()
  if (at.left >= box.left && at.right <= box.right) return
  code.scrollLeft += at.left - box.left - box.width / 3
}

/**
 * Have every code block wrap its lines, or keep them as written: those in
 * the page, their Wrap lines buttons saying so, and those drawn after.
 *
 * @param {boolean} on
 */
export function showWrapping(on) {
  wrapping = on
  document.documentElement.classList.toggle(UNWRAPPED, !on)
  for (const button of document.querySelectorAll(`button.${WRAP}`)) {
    button.setAttribute('aria-pressed', String(on))
  }
}

/**
 * The code a button copies: its block's text as it stands, without what a
 * suggestion waiting in it would put in, and without the newline a renderer
 * ends it with.
 *
 * @param {Element} button
 * @returns {string|null} Null where the button is in no block
 */
export function codeFor(button) {
  const code = button.closest('pre')?.querySelector(':scope > code')
  if (!code) return null
  const standing = /** @type {Element} */ (code.cloneNode(true))
  for (const put of standing.querySelectorAll('ins')) put.remove()
  return (standing.textContent ?? '').replace(/\n$/, '')
}

/** @type {WeakMap<Element, ReturnType<typeof setTimeout>>} */
const showing = new WeakMap()

/**
 * Have a Copy button say it has copied, for a moment.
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
