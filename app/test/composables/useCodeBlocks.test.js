import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useCodeBlocks } from '@/composables/useCodeBlocks.js'
import { useApplicationState } from '@/composables/useApplicationState.js'
import { codeButtons, showWrapping } from '@/utils/codeBlocks.js'

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/composables/useToast.js', () => ({ useToast: () => toast }))

/** The app, as far as this goes: something mounted that uses it. */
const App = defineComponent({
  setup() {
    useCodeBlocks()
    return () => h('div')
  },
})

/** A block somewhere in the page, as a chat or the editor draws one. */
const blockOf = text => {
  const pre = document.createElement('pre')
  pre.innerHTML = `<div class="code-bar">${codeButtons()}</div>`
  pre.appendChild(document.createElement('code')).textContent = text
  document.body.append(pre)
  return pre
}

const wrapOf = pre => /** @type {HTMLButtonElement} */ (pre.querySelector('.code-wrap'))
const copyOf = pre => /** @type {HTMLButtonElement} */ (pre.querySelector('.code-copy'))

/** Whether the page has every block keep its lines as written. */
const unwrapped = () => document.documentElement.classList.contains('code-nowrap')

describe('useCodeBlocks', () => {
  const writeText = vi.fn()
  /** @type {import('@vue/test-utils').VueWrapper|null} */
  let app = null

  beforeEach(() => {
    vi.clearAllMocks()
    writeText.mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    app = mount(App, { attachTo: document.body })
  })
  afterEach(() => {
    app?.unmount()
    useApplicationState().setWrapCode(true)
    showWrapping(true)
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('keeps a pressed Wrap lines where it was, though the blocks above it change height', async () => {
    const scroller = document.createElement('div')
    scroller.style.overflowY = 'auto'
    Object.defineProperty(scroller, 'scrollHeight', { value: 5000 })
    Object.defineProperty(scroller, 'clientHeight', { value: 800 })
    document.body.append(scroller)
    const pre = blockOf('const a = 1')
    scroller.append(pre)
    scroller.scrollTop = 1000
    // Higher up the window once every block above it stops wrapping.
    wrapOf(pre).getBoundingClientRect = () =>
      /** @type {DOMRect} */ ({ top: unwrapped() ? 205 : 404 })

    wrapOf(pre).click()
    await flushPromises()

    expect(scroller.scrollTop).toBe(1000 - 199)
  })

  it('copies a block’s code when its Copy is pressed, and says so on the button alone', async () => {
    const pre = blockOf('const a = 1\n')

    copyOf(pre).click()
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('const a = 1')
    expect(copyOf(pre).getAttribute('aria-label')).toBe('Copied')
    expect(unwrapped()).toBe(false)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('keeps every block’s lines as written when any Wrap lines is pressed, and keeps the choice', async () => {
    const pre = blockOf('const a = 1')
    const other = blockOf('const b = 2')

    wrapOf(pre).click()
    await flushPromises()

    expect(useApplicationState().wrapCode.value).toBe(false)
    expect(unwrapped()).toBe(true)
    expect(wrapOf(pre).getAttribute('aria-pressed')).toBe('false')
    expect(wrapOf(other).getAttribute('aria-pressed')).toBe('false')
    expect(writeText).not.toHaveBeenCalled()

    wrapOf(other).click()
    await flushPromises()

    expect(useApplicationState().wrapCode.value).toBe(true)
    expect(unwrapped()).toBe(false)
    expect(wrapOf(pre).getAttribute('aria-pressed')).toBe('true')
  })

  it('draws the page as the kept choice has it, from the start', async () => {
    app?.unmount()
    useApplicationState().setWrapCode(false)
    app = mount(App, { attachTo: document.body })

    expect(unwrapped()).toBe(true)
    expect(wrapOf(blockOf('const a = 1')).getAttribute('aria-pressed')).toBe('false')
  })

  it('does nothing for a click anywhere else', async () => {
    const pre = blockOf('const a = 1')
    const code = /** @type {HTMLElement} */ (pre.querySelector('code'))

    code.click()
    document.body.click()
    await flushPromises()

    expect(writeText).not.toHaveBeenCalled()
    expect(unwrapped()).toBe(false)
  })

  it('says a copy couldn’t be made, and leaves the button as it was', async () => {
    writeText.mockRejectedValue(new Error('NotAllowedError'))
    const pre = blockOf('const a = 1')

    copyOf(pre).click()
    await flushPromises()

    expect(toast.error).toHaveBeenCalledWith(
      'Could not copy the code. The browser did not allow it here.'
    )
    expect(copyOf(pre).getAttribute('aria-label')).toBe('Copy')
  })

  it('stops answering once what uses it is gone', async () => {
    const pre = blockOf('const a = 1')
    app?.unmount()
    app = null

    copyOf(pre).click()
    wrapOf(pre).click()
    await flushPromises()

    expect(writeText).not.toHaveBeenCalled()
    expect(useApplicationState().wrapCode.value).toBe(true)
    expect(unwrapped()).toBe(false)
  })
})
