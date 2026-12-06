/* global MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  LANGUAGES,
  codeButtonAt,
  codeButtons,
  codeFor,
  isWrapButton,
  keepWhereItWas,
  languageLabel,
  languageNamed,
  languageOf,
  languageValue,
  showCopied,
  showSideways,
  showWrapping,
  withLanguage,
} from '../../src/utils/codeBlocks.js'

/** A block as it is drawn: its bar, then its text. */
const blockOf = text => {
  const pre = document.createElement('pre')
  pre.innerHTML = `<div class="code-bar">${codeButtons()}</div>`
  pre.appendChild(document.createElement('code')).textContent = text
  document.body.append(pre)
  return pre
}

const wrapOf = pre => pre.querySelector('.code-wrap')
const copyOf = pre => pre.querySelector('.code-copy')

/** The event a click on `target` is. */
const clickOn = target => {
  let seen = null
  const listen = event => (seen = event)
  document.addEventListener('click', listen, { once: true })
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  document.removeEventListener('click', listen)
  return seen
}

describe('a code block’s language', () => {
  it('is the first word after its fence', () => {
    expect(languageOf('js')).toBe('js')
    expect(languageOf('  js title="a.js"  ')).toBe('js')
    expect(languageOf('')).toBe('')
    expect(languageOf(null)).toBe('')
    expect(languageOf(undefined)).toBe('')
  })

  it('is known by its tag and by what else is written for it, in any case', () => {
    expect(languageNamed('javascript')?.label).toBe('JavaScript')
    expect(languageNamed('js')?.tag).toBe('javascript')
    expect(languageNamed('PY')?.tag).toBe('python')
    expect(languageNamed('c++')?.tag).toBe('cpp')
    expect(languageNamed('brainfuck')).toBeNull()
    expect(languageNamed('')).toBeNull()
  })

  it('is called by its name, by what was written where that is no language known here, or Text', () => {
    expect(languageLabel('ts')).toBe('TypeScript')
    expect(languageLabel('brainfuck')).toBe('brainfuck')
    expect(languageLabel('')).toBe('Text')
  })

  it('is none where text was written for it, however it was written', () => {
    for (const written of ['text', 'TXT', 'plaintext', 'Plain']) {
      expect(languageValue(written)).toBe('')
      expect(languageLabel(written)).toBe('Text')
    }
    expect(languageValue('js')).toBe('javascript')
    expect(languageValue('brainfuck')).toBe('brainfuck')
  })

  it('is written under one name each, and none twice', () => {
    const names = LANGUAGES.flatMap(({ tag, aliases = [] }) => [tag, ...aliases])

    expect(new Set(names).size).toBe(names.length)
    expect(names.every(name => name === name.toLowerCase() && !/\s/.test(name))).toBe(true)
    expect(LANGUAGES.map(({ label }) => label)).toEqual(
      [...LANGUAGES.map(({ label }) => label)].sort((a, b) => a.localeCompare(b))
    )
  })

  it('takes another’s place after the fence, and keeps the rest', () => {
    expect(withLanguage('js', 'python')).toBe('python')
    expect(withLanguage('', 'python')).toBe('python')
    expect(withLanguage(null, 'python')).toBe('python')
    expect(withLanguage('js title="a.js" {1,3}', 'python')).toBe('python title="a.js" {1,3}')
  })

  it('is taken away with the rest, whose first word would be read as one', () => {
    expect(withLanguage('js', '')).toBe('')
    expect(withLanguage('js title="a.js"', '')).toBe('')
  })
})

describe('a code block’s buttons', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    showWrapping(true)
    document.body.replaceChildren()
  })

  it('are Wrap lines, on, and Copy, with no words in them', () => {
    const pre = blockOf('const a = 1')
    const buttons = [...pre.querySelectorAll('button')]

    expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(['Wrap lines', 'Copy'])
    expect(buttons.map(button => button.type)).toEqual(['button', 'button'])
    expect(wrapOf(pre).getAttribute('aria-pressed')).toBe('true')
    expect(pre.querySelector('.code-bar').textContent).toBe('')
  })

  it('are found from a click on one, or on its icon, and nowhere else', () => {
    const pre = blockOf('const a = 1')

    expect(codeButtonAt(clickOn(copyOf(pre)))).toBe(copyOf(pre))
    expect(codeButtonAt(clickOn(copyOf(pre).querySelector('i')))).toBe(copyOf(pre))
    expect(codeButtonAt(clickOn(wrapOf(pre).querySelector('path')))).toBe(wrapOf(pre))
    expect(codeButtonAt(clickOn(pre.querySelector('code')))).toBeNull()
    expect(codeButtonAt(clickOn(pre.querySelector('.code-bar')))).toBeNull()
    expect(codeButtonAt(clickOn(document.body))).toBeNull()
  })

  it('are told apart', () => {
    const pre = blockOf('const a = 1')

    expect(isWrapButton(wrapOf(pre))).toBe(true)
    expect(isWrapButton(copyOf(pre))).toBe(false)
  })

  it('keep every block’s lines as written, and wrap them again', () => {
    const page = document.documentElement
    const pre = blockOf('const a = 1')
    const other = blockOf('const b = 2')

    showWrapping(false)
    expect(page.classList.contains('code-nowrap')).toBe(true)
    expect(wrapOf(pre).getAttribute('aria-pressed')).toBe('false')
    expect(wrapOf(other).getAttribute('aria-pressed')).toBe('false')
    // A block drawn after says so too.
    expect(wrapOf(blockOf('const c = 3')).getAttribute('aria-pressed')).toBe('false')

    showWrapping(true)
    expect(page.classList.contains('code-nowrap')).toBe(false)
    expect(wrapOf(pre).getAttribute('aria-pressed')).toBe('true')
    expect(wrapOf(blockOf('const d = 4')).getAttribute('aria-pressed')).toBe('true')
  })

  it('copy their block’s code, without the newline a renderer ends it with', () => {
    expect(codeFor(copyOf(blockOf('const a = 1\n')))).toBe('const a = 1')
    expect(codeFor(copyOf(blockOf('one\n\ntwo')))).toBe('one\n\ntwo')
    expect(codeFor(copyOf(blockOf('')))).toBe('')
  })

  it('copy the code as it stands, without what a waiting suggestion would put in', () => {
    const pre = blockOf('')
    pre.querySelector('code').innerHTML =
      'keep\n<del class="suggestion">old line\n</del><ins class="suggestion">new line\n</ins>end'
    expect(codeFor(copyOf(pre))).toBe('keep\nold line\nend')
    // The block itself is left as it was.
    expect(pre.querySelector('ins')).not.toBeNull()
  })

  it('copy nothing where they are in no block', () => {
    const bar = document.createElement('div')
    bar.innerHTML = codeButtons()

    expect(codeFor(bar.querySelector('.code-copy'))).toBeNull()
  })

  it('say a copy was made for a moment, then are themselves again', () => {
    const button = copyOf(blockOf('const a = 1'))
    const shown = () => [button.querySelector('i').className, button.getAttribute('aria-label')]

    showCopied(button)
    expect(shown()).toEqual(['pi pi-check', 'Copied'])

    vi.advanceTimersByTime(1499)
    expect(shown()).toEqual(['pi pi-check', 'Copied'])

    vi.advanceTimersByTime(1)
    expect(shown()).toEqual(['pi pi-copy', 'Copy'])
  })

  it('start that moment again when Copy is pressed again', () => {
    const button = copyOf(blockOf('const a = 1'))

    showCopied(button)
    vi.advanceTimersByTime(1000)
    showCopied(button)
    vi.advanceTimersByTime(1000)
    expect(button.getAttribute('aria-label')).toBe('Copied')

    vi.advanceTimersByTime(500)
    expect(button.getAttribute('aria-label')).toBe('Copy')
  })
})

/**
 * An element laid out where a test says: jsdom lays nothing out.
 *
 * @param {Element} element
 * @param {Partial<DOMRect>} box
 * @param {Record<string, number>} [sizes] - scrollWidth, clientWidth and the like
 */
const placed = (element, box, sizes = {}) => {
  const { left = 0, right = 0, top = 0 } = box
  element.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({ left, right, top, width: right - left })
  for (const [name, value] of Object.entries(sizes)) {
    Object.defineProperty(element, name, { value, configurable: true })
  }
  return element
}

describe('a code block’s place on the screen', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('scrolls a block sideways to a place past its edge, a third of the way in', () => {
    const pre = blockOf('const far = "a word a long way along the line"')
    document.body.append(pre)
    const code = placed(
      /** @type {Element} */ (pre.querySelector('code')),
      { left: 100, right: 600 },
      {
        scrollWidth: 2000,
        clientWidth: 500,
      }
    )
    const text = /** @type {Node} */ (code.firstChild)

    showSideways(text, { left: 1700, right: 1750 })
    expect(code.scrollLeft).toBe(1700 - 100 - 500 / 3)
  })

  it('leaves a block alone where the place is in view, or the block fits', () => {
    const pre = blockOf('short')
    document.body.append(pre)
    const code = placed(
      /** @type {Element} */ (pre.querySelector('code')),
      { left: 100, right: 600 },
      {
        scrollWidth: 2000,
        clientWidth: 500,
      }
    )
    showSideways(code, { left: 200, right: 250 })
    expect(code.scrollLeft).toBe(0)

    Object.defineProperty(code, 'scrollWidth', { value: 500 })
    showSideways(code, { left: 1700, right: 1750 })
    expect(code.scrollLeft).toBe(0)

    const paragraph = document.createElement('p')
    document.body.append(paragraph)
    expect(() => showSideways(paragraph, { left: 1700, right: 1750 })).not.toThrow()
  })

  it('scrolls what holds an element by as far as it moved, so it stays where it was', () => {
    const scroller = document.createElement('div')
    scroller.style.overflowY = 'auto'
    placed(scroller, {}, { scrollHeight: 5000, clientHeight: 800 })
    scroller.scrollTop = 1000
    const button = document.createElement('button')
    scroller.append(button)
    document.body.append(scroller)

    placed(button, { top: 205 })
    keepWhereItWas(button, 404)
    expect(scroller.scrollTop).toBe(1000 - 199)
  })
})
