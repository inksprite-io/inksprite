/* global Blob, HTMLCanvasElement, HTMLElement */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PdfView from '@/components/writer/editor/PdfView.vue'

/** What pdf.js is asked for, so a test can see the pages were drawn. */
const calls = { rendered: [], textLayers: [], cleaned: 0, closed: 0, cancelled: 0 }

/**
 * A render task with a private field, as pdf.js's has: a reactive proxy over
 * it cannot reach `#done`, so cancelling through one throws.
 */
class FakeRenderTask {
  #done = false
  promise = slow ? new Promise(() => {}) : Promise.resolve()
  cancel() {
    if (this.#done) return
    this.#done = true
    calls.cancelled++
  }
}

/** A page of a given size: its box, a viewport by scale, a render task, a text stream. */
const fakePage = (width, height) => ({
  view: [0, 0, width, height],
  rotate: 0,
  getViewport: ({ scale }) => ({ width: width * scale, height: height * scale, scale }),
  render: options => {
    calls.rendered.push(options)
    return new FakeRenderTask()
  },
  streamTextContent: () => ({ stream: true }),
  cleanup: () => calls.cleaned++,
})

let pages = [fakePage(600, 800), fakePage(600, 800), fakePage(800, 600)]
let openFails = false
/** Drawings and text layers that never finish, for a view taken down mid-draw. */
let slow = false

/** The file's bookmarks, and a hold on reading them for a test to let go of. */
let outline = []
let reading = Promise.resolve()

/** What the bookmarks were read from, and the signal the reading was given. */
const asked = {
  bytes: /** @type {ArrayBuffer|null} */ (null),
  signal: /** @type {AbortSignal|null} */ (null),
}

vi.mock('@/files/pdf.js', () => ({
  bookmarksOf: async (bytes, { signal }) => {
    asked.bytes = bytes
    asked.signal = signal
    await reading
    return outline
  },
  openPdf: async () => {
    if (openFails) throw new Error('not a PDF')
    return {
      document: { numPages: pages.length, getPage: async number => pages[number - 1] },
      lib: {
        TextLayer: class {
          #cancelled = false
          constructor(options) {
            calls.textLayers.push(options)
          }
          render() {
            return slow ? new Promise(() => {}) : Promise.resolve()
          }
          cancel() {
            if (this.#cancelled) return
            this.#cancelled = true
            calls.cancelled++
          }
        },
      },
      close: async () => calls.closed++,
    }
  },
}))

/** A 2D context, which happy-dom's canvas does not have. */
const context = { drawImage: () => {} }

const mountView = () =>
  mount(PdfView, {
    props: { blob: new Blob(['%PDF'], { type: 'application/pdf' }) },
    attachTo: document.body,
  })

/** Let the mount, the open, and the frame the sheets are watched on go by. */
const settle = async () => {
  await flushPromises()
  await new Promise(resolve => setTimeout(resolve, 30))
  await flushPromises()
}

describe('PdfView', () => {
  beforeEach(() => {
    calls.rendered = []
    calls.textLayers = []
    calls.cleaned = 0
    calls.closed = 0
    calls.cancelled = 0
    openFails = false
    slow = false
    outline = []
    reading = Promise.resolve()
    pages = [fakePage(600, 800), fakePage(600, 800), fakePage(800, 600)]
    HTMLCanvasElement.prototype.getContext = vi.fn(() => context)
    // happy-dom's observers never fire; without them every page is drawn.
    window.IntersectionObserver = undefined
    window.ResizeObserver = undefined
    window.requestAnimationFrame = callback => setTimeout(callback, 0)
    // A panel 632px wide: 600 for the page after the gutters.
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return 632
      },
    })
  })

  it('lays out one sheet per page, fit to the panel, sized from the first page', async () => {
    const wrapper = mountView()
    await settle()

    const sheets = wrapper.findAll('[data-pdf-page]')
    expect(sheets).toHaveLength(3)
    expect(sheets[0].attributes('style')).toContain('width: 600px')
    expect(sheets[0].attributes('style')).toContain('height: 800px')
    expect(sheets[0].attributes('aria-label')).toBe('Page 1')
    wrapper.unmount()
  })

  it('draws every page with a text layer over it when there is nothing to watch from', async () => {
    const wrapper = mountView()
    await settle()

    expect(calls.rendered).toHaveLength(3)
    expect(calls.rendered[0].viewport.scale).toBe(1)
    expect(calls.rendered[0].canvasContext).toBe(context)
    expect(calls.textLayers).toHaveLength(3)
    expect(calls.textLayers[0].container.className).toBe('textLayer')
    expect(calls.textLayers[0].container.style.getPropertyValue('--scale-factor')).toBe('1')
    wrapper.unmount()
  })

  it('takes a page of another shape at its own height', async () => {
    const wrapper = mountView()
    await settle()

    // The third page is landscape: 800 wide by 600, so 450 tall at 600 wide.
    expect(wrapper.findAll('[data-pdf-page]')[2].attributes('style')).toContain('height: 450px')
    wrapper.unmount()
  })

  it('cancels a draw still in flight when the view goes', async () => {
    slow = true
    const wrapper = mountView()
    await settle()

    wrapper.unmount()
    // Three pages were mid-draw, a render task and a text layer each, and
    // every one is told to stop through its own methods, not through a
    // proxy that cannot reach them.
    expect(calls.cancelled).toBe(6)
    expect(calls.closed).toBe(1)
  })

  it('lets the document go when the view does', async () => {
    const wrapper = mountView()
    await settle()

    wrapper.unmount()
    expect(calls.closed).toBe(1)
  })

  it('takes the focus as it starts, so that the keys are its own', async () => {
    const wrapper = mountView()
    await settle()

    const panel = wrapper.find('[data-pdf-view]')
    expect(document.activeElement).toBe(panel.element)
    // From nowhere, so with no ring, until the focus has left and come back.
    expect(panel.classes()).toContain('outline-none')
    await panel.trigger('blur')
    expect(panel.classes()).not.toContain('outline-none')
    expect(panel.classes()).toContain('focus-visible:outline-2')
    wrapper.unmount()
  })

  it('leaves the focus in a field the writer is typing in, and takes none for a file that came forward unasked', async () => {
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    const wrapper = mountView()
    await settle()
    expect(document.activeElement).toBe(field)
    wrapper.unmount()
    field.remove()

    const unasked = mount(PdfView, {
      props: { blob: new Blob(['%PDF'], { type: 'application/pdf' }), caret: false },
      attachTo: document.body,
    })
    await settle()
    expect(document.activeElement).not.toBe(unasked.find('[data-pdf-view]').element)
    unasked.unmount()
  })

  it('says so when the file cannot be opened', async () => {
    openFails = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = mountView()
    await settle()

    expect(wrapper.find('[data-pdf-error]').text()).toBe('This PDF could not be opened.')
    expect(wrapper.findAll('[data-pdf-page]')).toHaveLength(0)
    wrapper.unmount()
  })
})

describe('PdfView, the file’s bookmarks', () => {
  /** A bookmark on each page, the second halfway down its page. */
  const BOOKMARKS = [
    { title: 'Opening', level: 1, page: 1, top: null },
    { title: 'The middle', level: 2, page: 2, top: 400 },
    { title: 'Appendix', level: 1, page: 3, top: null },
  ]

  /** Where each sheet and the panel are in the window, which happy-dom has no say on. */
  const place = (wrapper, tops, panelTop = 0) => {
    wrapper.find('[data-pdf-view]').element.getBoundingClientRect = () => ({ top: panelTop })
    wrapper.findAll('[data-pdf-page]').forEach((sheet, at) => {
      sheet.element.getBoundingClientRect = () => ({ top: tops[at] })
    })
  }

  /** The pages scrolled, and the frame the view answers in gone by. */
  const scrolled = async wrapper => {
    await wrapper.find('[data-pdf-view]').trigger('scroll')
    await new Promise(resolve => setTimeout(resolve, 10))
  }

  beforeEach(() => {
    calls.rendered = []
    calls.textLayers = []
    openFails = false
    slow = false
    outline = BOOKMARKS
    reading = Promise.resolve()
    pages = [fakePage(600, 800), fakePage(600, 800), fakePage(800, 600)]
    HTMLCanvasElement.prototype.getContext = vi.fn(() => context)
    window.IntersectionObserver = undefined
    window.ResizeObserver = undefined
    window.requestAnimationFrame = callback => setTimeout(callback, 0)
    window.cancelAnimationFrame = id => clearTimeout(id)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return 632
      },
    })
  })

  it('hands up the bookmarks once they are read, as the file has them', async () => {
    const wrapper = mountView()
    await settle()

    expect(wrapper.emitted('outline')).toEqual([[BOOKMARKS]])
    wrapper.unmount()
  })

  it('has them read from the file’s own bytes, apart from the pages, and stopped as it goes', async () => {
    let finish
    reading = new Promise(resolve => (finish = resolve))
    const wrapper = mountView()
    await settle()

    // Read apart: whatever a file says of its bookmarks holds up no page.
    expect(new TextDecoder().decode(asked.bytes)).toBe('%PDF')
    expect(asked.signal.aborted).toBe(false)

    wrapper.unmount()
    expect(asked.signal.aborted).toBe(true)
    finish()
  })

  it('shows the pages without waiting for the bookmarks', async () => {
    let finish
    reading = new Promise(resolve => (finish = resolve))
    const wrapper = mountView()
    await settle()

    expect(wrapper.findAll('[data-pdf-page]')).toHaveLength(3)
    expect(wrapper.emitted('outline')).toBeUndefined()
    finish()
    await settle()
    expect(wrapper.emitted('outline')).toHaveLength(1)
    wrapper.unmount()
  })

  it('goes to a bookmark: its page, as far down it as the bookmark is, and says the reader is there', async () => {
    const wrapper = mountView()
    await settle()
    place(wrapper, [0, 816, 1632])
    const panel = wrapper.find('[data-pdf-view]').element

    wrapper.vm.showBookmark(1)
    // The second page's top, half a page more, less the rest above it.
    expect(panel.scrollTop).toBe(816 + 400 - 16)
    expect(wrapper.emitted('place').at(-1)).toEqual([1])

    // The reader is under it until they scroll away, though by what is on
    // screen alone it would be the next one.
    place(wrapper, [-1700, -884, -68])
    await scrolled(wrapper)
    expect(wrapper.emitted('place').at(-1)).toEqual([1])

    panel.scrollTop = 1500
    await scrolled(wrapper)
    expect(wrapper.emitted('place').at(-1)).toEqual([2])
    wrapper.unmount()
  })

  it('takes the focus when a bookmark is gone to', async () => {
    const wrapper = mountView()
    await settle()
    place(wrapper, [0, 816, 1632])
    const panel = wrapper.find('[data-pdf-view]').element
    const row = document.createElement('button')
    document.body.append(row)
    row.focus()
    expect(document.activeElement).toBe(row)

    wrapper.vm.showBookmark(1)
    await flushPromises()
    expect(document.activeElement).toBe(panel)
    // From the entry clicked, so the browser decides on the ring.
    expect(panel.classList.contains('outline-none')).toBe(false)
    wrapper.unmount()
    row.remove()
  })

  it('goes to a bookmark asked for before the file was read, once it is', async () => {
    let finish
    reading = new Promise(resolve => (finish = resolve))
    const wrapper = mountView()
    await settle()
    place(wrapper, [0, 816, 1632])

    wrapper.vm.showBookmark(2)
    expect(wrapper.emitted('place')).toBeUndefined()
    finish()
    await settle()

    expect(wrapper.find('[data-pdf-view]').element.scrollTop).toBe(1632 - 16)
    expect(wrapper.emitted('place').at(-1)).toEqual([2])
    wrapper.unmount()
  })

  it('says which bookmark the reader is under as the pages scroll', async () => {
    const wrapper = mountView()
    await settle()
    const said = () => wrapper.emitted('place').at(-1)

    // The first page at the top: under its bookmark.
    place(wrapper, [0, 816, 1632])
    await scrolled(wrapper)
    expect(said()).toEqual([0])

    // Into the second page, above its bookmark halfway down: still the first.
    place(wrapper, [-1016, -200, 616])
    await scrolled(wrapper)
    expect(said()).toEqual([0])

    // Past the middle of the second page.
    place(wrapper, [-1316, -500, 316])
    await scrolled(wrapper)
    expect(said()).toEqual([1])

    place(wrapper, [-1642, -826, -10])
    await scrolled(wrapper)
    expect(said()).toEqual([2])

    // Above the first page, there is none.
    place(wrapper, [100, 916, 1732])
    await scrolled(wrapper)
    expect(said()).toEqual([-1])
    wrapper.unmount()
  })

  it('puts a bookmark at the top of a page turned on its side, whose heights run across', async () => {
    pages = [{ ...fakePage(600, 800), rotate: 90 }, fakePage(600, 800)]
    outline = [{ title: 'Sideways', level: 1, page: 2, top: 400 }]
    const wrapper = mountView()
    await settle()
    place(wrapper, [0, 816])

    wrapper.vm.showBookmark(0)
    expect(wrapper.find('[data-pdf-view]').element.scrollTop).toBe(816 - 16)
    wrapper.unmount()
  })

  it('keeps a bookmark that says it is off its page on the page', async () => {
    outline = [
      { title: 'Above', level: 1, page: 1, top: 5000 },
      { title: 'Below', level: 1, page: 1, top: -5000 },
    ]
    const wrapper = mountView()
    await settle()
    place(wrapper, [100])
    const panel = wrapper.find('[data-pdf-view]').element

    wrapper.vm.showBookmark(0)
    expect(panel.scrollTop).toBe(100 - 16)
    panel.scrollTop = 0
    wrapper.vm.showBookmark(1)
    expect(panel.scrollTop).toBe(100 + 800 - 16)
    wrapper.unmount()
  })

  it('puts a bookmark at the top of its page in a file whose numbers are no numbers', async () => {
    outline = [
      { title: 'Halfway down', level: 1, page: 2, top: 400 },
      { title: 'At no height', level: 1, page: 2, top: Number.NaN },
    ]
    /** Where going to a bookmark leaves the panel, in a file with this first page. */
    const goneTo = async (index, firstPage) => {
      pages = [firstPage, fakePage(600, 800)]
      const wrapper = mountView()
      await settle()
      place(wrapper, [0, 816])
      wrapper.vm.showBookmark(index)
      const left = wrapper.find('[data-pdf-view]').element.scrollTop
      expect(wrapper.emitted('place').at(-1)).toEqual([index])
      wrapper.unmount()
      return left
    }

    // In a file as it should be, the first is halfway down its page.
    expect(await goneTo(0, fakePage(600, 800))).toBe(816 + 400 - 16)
    // A height that is no number.
    expect(await goneTo(1, fakePage(600, 800))).toBe(816 - 16)
    // A first page that says it starts infinitely far down: no height on any page is a number.
    const bottomless = { ...fakePage(600, 800), view: [0, Number.NEGATIVE_INFINITY, 600, 800] }
    expect(await goneTo(0, bottomless)).toBe(816 - 16)
  })

  it('says nothing of the reader’s place in a file with no bookmarks', async () => {
    outline = []
    const wrapper = mountView()
    await settle()
    place(wrapper, [0, 816, 1632])
    await scrolled(wrapper)
    expect(wrapper.emitted('place')).toBeUndefined()
    // One asked for that the file doesn't have goes nowhere.
    wrapper.vm.showBookmark(4)
    expect(wrapper.find('[data-pdf-view]').element.scrollTop).toBe(0)
    wrapper.unmount()
  })

  it('stops following the pages once the view has gone', async () => {
    // Heard by a listener of the test's own, which outlasts the view.
    const said = vi.fn()
    const added = vi.spyOn(HTMLElement.prototype, 'addEventListener')
    const wrapper = mount(PdfView, {
      props: { blob: new Blob(['%PDF'], { type: 'application/pdf' }), onPlace: said },
      attachTo: document.body,
    })
    await settle()
    // The view's own listener: the one that never holds the scrolling up.
    const following = added.mock.calls.find(
      ([type, , options]) => type === 'scroll' && options?.passive
    )?.[1]
    added.mockRestore()
    expect(following).toBeTypeOf('function')
    place(wrapper, [0, 816, 1632])
    await scrolled(wrapper)
    expect(said).toHaveBeenLastCalledWith(0)
    const before = said.mock.calls.length
    const panel = wrapper.find('[data-pdf-view]').element
    const dropped = vi.spyOn(panel, 'removeEventListener')

    wrapper.unmount()
    expect(dropped).toHaveBeenCalledWith('scroll', following)
    panel.dispatchEvent(new window.Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(said).toHaveBeenCalledTimes(before)
  })
})
