import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useCodeCopy } from '@/composables/useCodeCopy.js'
import { COPY_BUTTON } from '@/utils/codeCopy.js'

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/composables/useToast.js', () => ({ useToast: () => toast }))

/** The app, as far as this goes: something mounted that uses it. */
const App = defineComponent({
  setup() {
    useCodeCopy()
    return () => h('div')
  },
})

/** A block somewhere in the page, as a chat or the editor draws one. */
const blockOf = text => {
  const pre = document.createElement('pre')
  pre.appendChild(document.createElement('code')).textContent = text
  pre.insertAdjacentHTML('beforeend', COPY_BUTTON)
  document.body.append(pre)
  return /** @type {HTMLButtonElement} */ (pre.querySelector('button'))
}

describe('useCodeCopy', () => {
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
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('copies a block’s code when its button is pressed, and says so on the button alone', async () => {
    const button = blockOf('const a = 1\n')

    button.click()
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('const a = 1')
    expect(button.getAttribute('aria-label')).toBe('Copied')
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('copies nothing for a click anywhere else', async () => {
    const code = /** @type {HTMLElement} */ (blockOf('const a = 1').previousElementSibling)

    code.click()
    document.body.click()
    await flushPromises()

    expect(writeText).not.toHaveBeenCalled()
  })

  it('says a copy couldn’t be made, and leaves the button as it was', async () => {
    writeText.mockRejectedValue(new Error('NotAllowedError'))
    const button = blockOf('const a = 1')

    button.click()
    await flushPromises()

    expect(toast.error).toHaveBeenCalledWith(
      'Could not copy the code. The browser did not allow it here.'
    )
    expect(button.getAttribute('aria-label')).toBe('Copy')
  })

  it('stops answering once what uses it is gone', async () => {
    const button = blockOf('const a = 1')
    app?.unmount()
    app = null

    button.click()
    await flushPromises()

    expect(writeText).not.toHaveBeenCalled()
  })
})
