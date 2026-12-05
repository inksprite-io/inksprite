/* global MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  COPY_BUTTON,
  codeFor,
  copyButton,
  copyButtonAt,
  showCopied,
} from '../../src/utils/codeCopy.js'

/** A block as it is drawn: its text, then its button. */
const blockOf = text => {
  const pre = document.createElement('pre')
  pre.appendChild(document.createElement('code')).textContent = text
  pre.insertAdjacentHTML('beforeend', COPY_BUTTON)
  document.body.append(pre)
  return pre
}

/** The event a click on `target` is. */
const clickOn = target => {
  let seen = null
  const listen = event => (seen = event)
  document.addEventListener('click', listen, { once: true })
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  document.removeEventListener('click', listen)
  return seen
}

describe('a code block’s Copy button', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it('is the same button as an element as it is as HTML, with no words in it', () => {
    const button = copyButton()

    expect(button.outerHTML).toBe(COPY_BUTTON)
    expect(button.type).toBe('button')
    expect(button.getAttribute('aria-label')).toBe('Copy')
    expect(button.textContent).toBe('')
  })

  it('is found from a click on it, or on its icon, and nowhere else', () => {
    const pre = blockOf('const a = 1')
    const button = pre.querySelector('button')

    expect(copyButtonAt(clickOn(button))).toBe(button)
    expect(copyButtonAt(clickOn(button.querySelector('i')))).toBe(button)
    expect(copyButtonAt(clickOn(pre.querySelector('code')))).toBeNull()
    expect(copyButtonAt(clickOn(document.body))).toBeNull()
  })

  it('copies its block’s code, without the newline a renderer ends it with', () => {
    expect(codeFor(blockOf('const a = 1\n').querySelector('button'))).toBe('const a = 1')
    expect(codeFor(blockOf('one\n\ntwo').querySelector('button'))).toBe('one\n\ntwo')
    expect(codeFor(blockOf('').querySelector('button'))).toBe('')
  })

  it('copies nothing where it is in no block', () => {
    expect(codeFor(copyButton())).toBeNull()
  })

  it('says it has copied for a moment, then is itself again', () => {
    const button = blockOf('const a = 1').querySelector('button')
    const shown = () => [button.querySelector('i').className, button.getAttribute('aria-label')]

    showCopied(button)
    expect(shown()).toEqual(['pi pi-check', 'Copied'])

    vi.advanceTimersByTime(1499)
    expect(shown()).toEqual(['pi pi-check', 'Copied'])

    vi.advanceTimersByTime(1)
    expect(shown()).toEqual(['pi pi-copy', 'Copy'])
  })

  it('starts its moment again when it is pressed again', () => {
    const button = blockOf('const a = 1').querySelector('button')

    showCopied(button)
    vi.advanceTimersByTime(1000)
    showCopied(button)
    vi.advanceTimersByTime(1000)
    expect(button.getAttribute('aria-label')).toBe('Copied')

    vi.advanceTimersByTime(500)
    expect(button.getAttribute('aria-label')).toBe('Copy')
  })
})
