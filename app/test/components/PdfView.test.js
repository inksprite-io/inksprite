/* global Blob, CSS, HTMLCanvasElement, HTMLElement, KeyboardEvent, Range, Touch, TouchEvent, WheelEvent, performance */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import PdfView from '@/components/writer/editor/PdfView.vue'
import { useLastFind } from '@/composables/useLastFind.js'

/**
 * What pdf.js is asked for, so a test can see the pages were drawn, and
 * which pages' text was read for the find, by their numbers.
 */
const calls = {
  rendered: [],
  /** @type {FakeRenderTask[]} */
  tasks: [],
  textLayers: [],
  /** What each text layer was measured again at, as a page was drawn at another size. */
  textUpdates: [],
  cleaned: 0,
  closed: 0,
  cancelled: 0,
  read: [],
}

/** Whether the pages' text is held back as the find reads it, for a test to let go a page at a time. */
let holding = false
/** The reads held back, in the order they were asked for. @type {Array<() => void>} */
let held = []

/** Whether drawings are held until a test finishes them (`finish`). */
let holdingDraws = false

/**
 * A render task with a private field, as pdf.js's has: a reactive proxy over
 * it cannot reach `#done`, so cancelling through one throws.
 */
class FakeRenderTask {
  #done = false
  cancelled = false
  /** Finishes a drawing held back. */
  finish = () => {}
  /** @type {(failure: Error) => void} */
  #fail = () => {}
  constructor(options) {
    this.options = options
    this.promise = slow
      ? new Promise(() => {})
      : holdingDraws
        ? new Promise((resolve, reject) => {
            this.finish = resolve
            this.#fail = reject
          })
        : Promise.resolve()
    calls.tasks.push(this)
  }
  cancel() {
    if (this.#done) return
    this.#done = true
    this.cancelled = true
    calls.cancelled++
    // As pdf.js's does, a drawing cancelled before it is done fails.
    this.#fail(
      Object.assign(new Error('Rendering cancelled'), { name: 'RenderingCancelledException' })
    )
  }
}

/**
 * A page of a given size, and the runs of text on it: its box, a viewport by
 * scale, a render task, and its text, for its text layer and for the find.
 */
const fakePage = (width, height, items = []) => {
  const page = {
    view: [0, 0, width, height],
    rotate: 0,
    getViewport: ({ scale }) => ({
      width: width * scale,
      height: height * scale,
      scale,
      // From the file's units, up from the page's foot, to the viewport's, down from its top.
      convertToViewportPoint: (x, y) => [x * scale, (height - y) * scale],
    }),
    render: options => {
      calls.rendered.push(options)
      return new FakeRenderTask(options)
    },
    streamTextContent: () => ({ items }),
    getTextContent: async () => {
      calls.read.push(pages.indexOf(page) + 1)
      if (holding) await new Promise(resolve => held.push(resolve))
      return { items }
    },
    cleanup: () => calls.cleaned++,
  }
  return page
}

/**
 * A page of made-up text, a run to a line, each line further down the page:
 * where it is (`down`) for the fake layout, and in the file's own units for
 * the find.
 *
 * @param {...string} lines
 */
const pageOf = (...lines) =>
  fakePage(
    600,
    800,
    lines.map((str, at) => {
      const down = 0.1 + 0.05 * at
      return { str, hasEOL: true, down, transform: [1, 0, 0, 1, 72, 800 * (1 - down)] }
    })
  )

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
        // A span for each run of text, as pdf.js lays them over a page.
        TextLayer: class {
          #cancelled = false
          textDivs = []
          constructor(options) {
            calls.textLayers.push(options)
            this.options = options
          }
          render() {
            if (slow) return new Promise(() => {})
            for (const item of this.options.textContentSource.items) {
              if (typeof item.str !== 'string') continue
              const span = document.createElement('span')
              span.textContent = item.str
              span.dataset.down = String(item.down ?? 0)
              this.options.container.append(span)
              this.textDivs.push(span)
            }
            return Promise.resolve()
          }
          update(options) {
            calls.textUpdates.push(options)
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

/**
 * Settle, and let a page of another size than the first be drawn too, which
 * waits for the pages to be laid out at their own sizes.
 */
const settleDrawn = async () => {
  await settle()
  await new Promise(resolve => setTimeout(resolve, 160))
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

  it('draws as sharp as the screen, until the pages near it would together pass 2^26 pixels', async () => {
    const ratio = window.devicePixelRatio
    window.devicePixelRatio = 2
    try {
      const few = mountView()
      await settle()
      expect(calls.rendered.map(options => options.transform?.[0])).toEqual([2, 2, 2])
      few.unmount()

      // Forty pages of 600 by 800, every one of them near the screen under
      // test: 19.2 million CSS pixels, so a little under 2 to each.
      calls.rendered = []
      pages = Array.from({ length: 40 }, () => fakePage(600, 800))
      const many = mountView()
      await settle()
      const sharp = Math.sqrt(2 ** 26 / (40 * 600 * 800))
      expect(calls.rendered).toHaveLength(40)
      for (const options of calls.rendered) expect(options.transform[0]).toBeCloseTo(sharp, 6)
      many.unmount()
    } finally {
      window.devicePixelRatio = ratio
    }
  })

  it('draws a page of another size than the first once the pages are laid out at their own sizes, so a strip first page can’t pass the budget', async () => {
    const ratio = window.devicePixelRatio
    window.devicePixelRatio = 2
    try {
      // A strip, then forty pages of 600 by 800: laid out as strips at first,
      // every one near the screen and sharing little.
      pages = [fakePage(600, 1), ...Array.from({ length: 40 }, () => fakePage(600, 800))]
      const wrapper = mountView()
      await settle()
      expect(calls.rendered).toHaveLength(1)

      await settleDrawn()
      expect(calls.rendered).toHaveLength(41)
      const together = 600 * 1 + 40 * 600 * 800
      const sharp = Math.sqrt(2 ** 26 / together)
      for (const options of calls.rendered.slice(1)) {
        expect(options.transform[0]).toBeCloseTo(sharp, 6)
      }
      wrapper.unmount()
    } finally {
      window.devicePixelRatio = ratio
    }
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
    // With no ring, whatever the focus came from.
    expect(panel.classes()).toContain('outline-none')
    await panel.trigger('blur')
    expect(panel.classes()).toContain('outline-none')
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

/** How tall the panel is in the fake layout below; 0 while it is hidden. */
let panelHeight = 600

/** The space above each page, in pixels. */
const GAP = 16

/** A box in the window, as `getBoundingClientRect` gives one. */
const box = (top, height) => ({
  top,
  bottom: top + height,
  height,
  left: 0,
  right: 600,
  width: 600,
  x: 0,
  y: top,
})

/**
 * Where an element of the view is in the window, laid out as a browser lays
 * it out, which happy-dom does not: the panel at the top, the pages stacked
 * down it, each under a gap, and moved up as the panel scrolls, and a run of
 * text on its line of its page.
 *
 * @this {HTMLElement}
 */
function laidOut() {
  if (this.matches('[data-pdf-view]')) return box(0, panelHeight)
  const sheet = this.closest('[data-pdf-page]')
  const panel = this.closest('[data-pdf-view]')
  if (!sheet || !panel) return box(0, 0)
  let top = GAP - panel.scrollTop
  for (const other of panel.querySelectorAll('[data-pdf-page]')) {
    if (other === sheet) break
    top += parseFloat(other.style.height) + GAP
  }
  const height = parseFloat(sheet.style.height)
  if (this === sheet) return box(top, height)
  return box(top + Number(this.dataset.down ?? 0) * height, 12)
}

/** A range over a run of text is where the run is. @this {Range} */
function rangeLaidOut() {
  return laidOut.call(this.startContainer.parentElement)
}

const clientHeightWas = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')

/** The CSS Custom Highlight API, which happy-dom has not got: a highlight is a set of ranges. */
class FakeHighlight extends Set {
  constructor(...ranges) {
    super(ranges)
  }
}

/** An IntersectionObserver a test says which pages are near the screen through. */
class NearPages {
  /** @type {NearPages|null} */
  static last = null
  constructor(callback) {
    this.callback = callback
    this.watched = new Set()
    NearPages.last = this
  }
  observe(el) {
    this.watched.add(el)
  }
  unobserve(el) {
    this.watched.delete(el)
  }
  disconnect() {
    this.watched.clear()
  }
  /** @param {...number} numbers - The pages near the screen now, and no others */
  near(...numbers) {
    this.callback(
      [...this.watched].map(target => ({
        target,
        isIntersecting: numbers.includes(Number(target.dataset.pdfPage)),
      }))
    )
  }
}

/**
 * A file of four pages of made-up text: "ferry" twice on the first, once
 * with a capital, not on the second, once on the third and twice on the
 * fourth.
 */
const ferries = () => [
  pageOf('The Ferry leaves at six.', 'Tickets are sold on the ferry.'),
  pageOf('Nothing but gulls here.'),
  pageOf('The last ferry of the day.'),
  pageOf('A ferry at dawn.', 'Another ferry at dusk.'),
]

/** A view with everything it needs to find in, laid out as a browser would lay it out. */
const freshView = () => {
  calls.rendered = []
  calls.textLayers = []
  calls.read = []
  openFails = false
  slow = false
  holding = false
  held = []
  outline = []
  reading = Promise.resolve()
  pages = ferries()
  panelHeight = 600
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
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return panelHeight
    },
  })
  HTMLElement.prototype.getBoundingClientRect = laidOut
  Range.prototype.getBoundingClientRect = rangeLaidOut
  vi.stubGlobal('CSS', { highlights: new Map() })
  vi.stubGlobal('Highlight', FakeHighlight)
  window.getSelection()?.removeAllRanges()
}

const putLayoutBack = () => {
  delete HTMLElement.prototype.getBoundingClientRect
  delete Range.prototype.getBoundingClientRect
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', clientHeightWas)
  vi.unstubAllGlobals()
}

/** @param {Record<string, any>} [props] */
const mountReader = props =>
  mount(PdfView, {
    props: { blob: new Blob(['%PDF'], { type: 'application/pdf' }), ...props },
    attachTo: document.body,
    global: { plugins: [PrimeVue], directives: { tooltip: {} } },
  })

const pagesOf = wrapper => wrapper.find('[data-pdf-view]').element
const sheetOf = (wrapper, number) => wrapper.find(`[data-pdf-page="${number}"]`).element

/** Scroll a page's top to the panel's top. */
const scrollToPage = (wrapper, number) => {
  pagesOf(wrapper).scrollTop += sheetOf(wrapper, number).getBoundingClientRect().top
}

/** Command-F, or Control-F as it is under test, among the pages. */
const pressFind = async wrapper => {
  pagesOf(wrapper).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true })
  )
  await flushPromises()
}

const lookFor = async (wrapper, text) => {
  await wrapper.find('[data-find-query]').setValue(text)
  await flushPromises()
}

const status = wrapper => wrapper.find('[data-find-status]').text()

/** Let the first page's text held back go, and what it sets off. */
const letOne = async () => {
  held.shift()()
  await flushPromises()
}

/** The ranges marked under a highlight's name. */
const marked = name => [...(CSS.highlights.get(name) ?? [])]

/** @param {Range} range */
const pageOfRange = range =>
  Number(range.startContainer.parentElement.closest('[data-pdf-page]').dataset.pdfPage)

/** The match marked as the one the reader is on: its page, its words, and whether it is in sight. */
const onMatch = () => {
  const [range] = marked('pdf-find-match-current')
  if (!range) return null
  const { top, bottom } = range.getBoundingClientRect()
  return {
    page: pageOfRange(range),
    text: range.toString(),
    inSight: top >= 0 && bottom <= panelHeight,
  }
}

describe('PdfView, its find', () => {
  beforeEach(freshView)
  afterEach(putLayoutBack)

  it('reads every page’s text from the one showing round to the one before, counting what it finds as each comes', async () => {
    holding = true
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)

    await pressFind(wrapper)
    expect(document.activeElement).toBe(wrapper.find('[data-find-query]').element)
    await lookFor(wrapper, 'ferry')
    // Nothing read yet, which is not nothing found.
    expect(calls.read).toEqual([3])
    expect(status(wrapper)).toBe('')

    await letOne()
    expect(status(wrapper)).toBe('1 of 1')
    expect(onMatch()).toEqual({ page: 3, text: 'ferry', inSight: true })
    await letOne()
    expect(status(wrapper)).toBe('1 of 3')
    // The pages before it count ahead of the reader's match.
    await letOne()
    expect(status(wrapper)).toBe('3 of 5')
    await letOne()
    expect(status(wrapper)).toBe('3 of 5')

    expect(calls.read).toEqual([3, 4, 1, 2])
    expect(onMatch().page).toBe(3)
  })

  it('says there are no results only once every page has been read', async () => {
    holding = true
    const wrapper = mountReader()
    await settle()
    await pressFind(wrapper)
    await lookFor(wrapper, 'lighthouse keeper')

    for (let left = 3; left > 0; left--) {
      await letOne()
      expect(status(wrapper)).toBe('')
    }
    await letOne()
    expect(status(wrapper)).toBe('No results')
  })

  it('goes to the next match and the one before, round the file’s ends, and brings each into sight', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    expect(status(wrapper)).toBe('3 of 5')

    const next = async () => {
      await wrapper.find('[data-action="next"]').trigger('click')
      await flushPromises()
    }
    await next()
    expect(status(wrapper)).toBe('4 of 5')
    await next()
    expect(status(wrapper)).toBe('5 of 5')
    expect(onMatch()).toEqual({ page: 4, text: 'ferry', inSight: true })

    await next()
    expect(status(wrapper)).toBe('1 of 5')
    expect(onMatch()).toEqual({ page: 1, text: 'Ferry', inSight: true })

    await wrapper.find('[data-action="previous"]').trigger('click')
    await flushPromises()
    expect(status(wrapper)).toBe('5 of 5')
    expect(onMatch()).toEqual({ page: 4, text: 'ferry', inSight: true })

    // Enter and Shift-Enter in the field, as in a document.
    const field = wrapper.find('[data-find-query]')
    await field.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(status(wrapper)).toBe('1 of 5')
    await field.trigger('keydown', { key: 'Enter', shiftKey: true })
    await flushPromises()
    expect(status(wrapper)).toBe('5 of 5')
  })

  it('marks every match on the pages drawn, and the one the reader is on apart', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')

    const all = marked('pdf-find-match')
    expect(all.map(range => range.toString())).toEqual([
      'Ferry',
      'ferry',
      'ferry',
      'ferry',
      'ferry',
    ])
    expect(all.map(pageOfRange)).toEqual([1, 1, 3, 4, 4])
    expect(marked('pdf-find-match-current')).toHaveLength(1)
    expect(onMatch().page).toBe(3)

    // Looked for another way, the marks follow.
    await wrapper.find('[data-action="match-case"]').trigger('click')
    await flushPromises()
    expect(marked('pdf-find-match').map(pageOfRange)).toEqual([1, 3, 4, 4])
    expect(status(wrapper)).toBe('2 of 4')
  })

  it('marks a page’s matches as it is drawn, and counts those on pages that are not', async () => {
    window.IntersectionObserver = NearPages
    const wrapper = mountReader()
    await settle()
    NearPages.last.near(1)
    await flushPromises()

    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    expect(status(wrapper)).toBe('1 of 5')
    expect(marked('pdf-find-match').map(pageOfRange)).toEqual([1, 1])

    // The first page scrolled away and the third into view.
    NearPages.last.near(3)
    await flushPromises()
    expect(marked('pdf-find-match').map(pageOfRange)).toEqual([3])
    expect(status(wrapper)).toBe('1 of 5')
  })

  it('counts every match, but marks no more than 2,000 on a page, nor any in a run of over 2,000 characters', async () => {
    // 2,250 on the first page, in runs of 1,800 characters, and 600 on the
    // second, in one run of 2,400.
    pages = [
      pageOf(...Array.from({ length: 5 }, () => 'cat '.repeat(450))),
      pageOf('cat '.repeat(600)),
    ]
    const wrapper = mountReader()
    await settle()
    await pressFind(wrapper)
    await lookFor(wrapper, 'cat')

    expect(status(wrapper)).toBe('1 of 2850')
    const all = marked('pdf-find-match')
    expect(all).toHaveLength(2000)
    expect(new Set(all.map(pageOfRange))).toEqual(new Set([1]))

    // One in the long run is gone to, only not coloured.
    await wrapper.find('[data-action="previous"]').trigger('click')
    await flushPromises()
    expect(status(wrapper)).toBe('2850 of 2850')
    expect(marked('pdf-find-match-current')).toEqual([])
    const second = sheetOf(wrapper, 2).getBoundingClientRect()
    expect(second.top).toBeLessThan(panelHeight)
    expect(second.bottom).toBeGreaterThan(0)
  })

  it('looks for the words selected on a page', async () => {
    const wrapper = mountReader()
    await settle()
    const line = sheetOf(wrapper, 3).querySelector('.textLayer span').firstChild
    const range = document.createRange()
    range.setStart(line, 4)
    range.setEnd(line, 14)
    window.getSelection().addRange(range)

    await pressFind(wrapper)
    expect(wrapper.find('[data-find-query]').element.value).toBe('last ferry')
    expect(status(wrapper)).toBe('1 of 1')
  })

  it('opens on what was last looked for, in a view made after the one it was looked for in', async () => {
    const first = mountReader()
    await settle()
    await pressFind(first)
    await lookFor(first, 'ferry')
    await first.find('[data-action="match-case"]').trigger('click')
    first.unmount()

    const second = mountReader()
    await settle()
    scrollToPage(second, 3)
    const at = pagesOf(second).scrollTop
    await pressFind(second)
    expect(second.find('[data-find-query]').element.value).toBe('ferry')
    expect(second.find('[data-action="match-case"]').attributes('aria-pressed')).toBe('true')
    // Marked, and none gone to: the reader stays on the page they were on.
    await flushPromises()
    expect(status(second)).toMatch(/^\d+ found$/)
    expect(onMatch()).toBeNull()
    expect(marked('pdf-find-match').length).toBeGreaterThan(0)
    expect(pagesOf(second).scrollTop).toBe(at)

    // Enter goes to the first from the page showing.
    await second.find('[data-find-query]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(status(second)).toMatch(/^\d+ of \d+$/)
    expect(onMatch().page).toBeGreaterThanOrEqual(3)
  })

  it('opens marked, not on the match the reader was on, once they have read on and clicked the pages', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    expect(status(wrapper)).toBe('3 of 5')
    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Escape' })
    await flushPromises()

    // Read on down the page, and click it, which lets the match go.
    pagesOf(wrapper).scrollTop += 100
    window.getSelection().removeAllRanges()
    const at = pagesOf(wrapper).scrollTop
    await pressFind(wrapper)
    expect(status(wrapper)).toBe('5 found')
    expect(onMatch()).toBeNull()
    expect(pagesOf(wrapper).scrollTop).toBe(at)
  })

  it('goes back from the page showing on Shift-Enter, with none chosen, to the last match before it', async () => {
    useLastFind().query.value = 'ferry'
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    expect(status(wrapper)).toBe('5 found')

    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Enter', shiftKey: true })
    await flushPromises()
    expect(status(wrapper)).toBe('2 of 5')
    expect(onMatch().page).toBeLessThan(3)
  })

  it('goes back on Shift-Enter with none chosen while the pages before are still being read, and marks the match it comes to', async () => {
    useLastFind().query.value = 'ferry'
    holding = true
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Enter', shiftKey: true })
    await flushPromises()
    while (held.length > 0) await letOne()
    await flushPromises()

    expect(status(wrapper)).toBe('2 of 5')
    expect(onMatch().page).toBeLessThan(3)
  })

  it('goes back to the bar as it is when asked for again while open, and the match the reader is on with it', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    expect(status(wrapper)).toBe('3 of 5')

    await pressFind(wrapper)
    expect(status(wrapper)).toBe('3 of 5')
    expect(document.activeElement).toBe(wrapper.find('[data-find-query]').element)
  })

  it('lets go of a match the reader has read on past when asked for again while open, and goes on from where they are', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 1)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    expect(status(wrapper)).toBe('1 of 5')

    scrollToPage(wrapper, 3)
    const at = pagesOf(wrapper).scrollTop
    await pressFind(wrapper)
    expect(status(wrapper)).toBe('5 found')
    expect(pagesOf(wrapper).scrollTop).toBe(at)

    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(status(wrapper)).toBe('3 of 5')
  })

  it('chooses none as the pages are read after it opens marked, and leaves the reader where they are on Escape', async () => {
    useLastFind().query.value = 'ferry'
    holding = true
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    const at = pagesOf(wrapper).scrollTop
    await pressFind(wrapper)
    while (held.length > 0) await letOne()
    expect(status(wrapper)).toBe('5 found')
    expect(onMatch()).toBeNull()
    expect(marked('pdf-find-match').length).toBeGreaterThan(0)

    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(window.getSelection().toString()).toBe('')
    expect(pagesOf(wrapper).scrollTop).toBe(at)
    expect(document.activeElement).toBe(pagesOf(wrapper))
  })

  it('opens on a match asked for before the file is open, on its page, and leaves the focus where it is', async () => {
    const wrapper = mountReader()
    // The second "ferry" on the fourth page, in the case it was typed in.
    wrapper.vm.showMatch('ferry', { matchCase: true }, 4, 1)
    await settle()

    expect(wrapper.find('[data-find-query]').element.value).toBe('ferry')
    expect(wrapper.find('[data-action="match-case"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-action="whole-word"]').attributes('aria-pressed')).toBe('false')
    expect(status(wrapper)).toBe('4 of 4')
    expect(onMatch()).toEqual({ page: 4, text: 'ferry', inSight: true })
    expect(document.activeElement).toBe(pagesOf(wrapper))
  })

  it('closes leaving the match the reader was on selected, and the keys with the pages', async () => {
    const wrapper = mountReader()
    await settle()
    scrollToPage(wrapper, 3)
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')

    await wrapper.find('[data-action="close"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-find-bar]').exists()).toBe(false)
    const selection = window.getSelection()
    expect(selection.toString()).toBe('ferry')
    expect(pageOfRange(selection.getRangeAt(0))).toBe(3)
    expect(document.activeElement).toBe(pagesOf(wrapper))
    expect(CSS.highlights.size).toBe(0)
  })

  it('closes on Escape among the pages, which goes no further while the find is open', async () => {
    const wrapper = mountReader()
    await settle()
    await pressFind(wrapper)
    await lookFor(wrapper, 'ferry')
    pagesOf(wrapper).focus()
    const beyond = vi.fn()
    document.addEventListener('keydown', beyond)

    await wrapper.find('[data-pdf-view]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[data-find-bar]').exists()).toBe(false)
    expect(beyond).not.toHaveBeenCalled()

    // With the find closed, Escape is for whatever else hears it, as focus mode does.
    await wrapper.find('[data-pdf-view]').trigger('keydown', { key: 'Escape' })
    expect(beyond).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', beyond)
  })
})

describe('PdfView, where it starts', () => {
  beforeEach(freshView)
  afterEach(putLayoutBack)

  /** How far down a page the panel's top is, from 0 at the page's top to 1 at its foot. */
  const partDown = (wrapper, number) => {
    const { top, height } = sheetOf(wrapper, number).getBoundingClientRect()
    return -top / height
  }

  it('starts where the last view over the file was left, exactly, and says it is there', async () => {
    const wrapper = mountReader({ startAt: { page: 2, down: 0.25 } })
    await settle()

    expect(partDown(wrapper, 2)).toBeCloseTo(0.25)
    expect(wrapper.vm.scroll()).toMatchObject({ page: 2, down: expect.closeTo(0.25) })
  })

  it('starts at the same part of its page whatever the panel’s width', async () => {
    for (const width of [332, 1032]) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get() {
          return width
        },
      })
      const wrapper = mountReader({ startAt: { page: 3, down: 0.6 } })
      await settle()
      expect(partDown(wrapper, 3)).toBeCloseTo(0.6)
      wrapper.unmount()
    }
  })

  it('goes to a bookmark whose file’s bookmarks are read before the view has started', async () => {
    outline = [{ title: 'The middle', level: 1, page: 2, top: 400 }]
    const wrapper = mountReader({ startAt: { page: 4, down: 0.5 } })
    wrapper.vm.showBookmark(0)
    await settle()

    const { top, height } = sheetOf(wrapper, 2).getBoundingClientRect()
    expect(top + height / 2).toBe(16)
  })

  it('goes to a bookmark asked for, not where the last view was left', async () => {
    let finish
    reading = new Promise(resolve => (finish = resolve))
    outline = [{ title: 'The middle', level: 1, page: 2, top: 400 }]
    const wrapper = mountReader({ startAt: { page: 4, down: 0.5 } })
    wrapper.vm.showBookmark(0)
    await settle()
    // The bookmarks are read apart, after the view has started.
    finish()
    await settle()

    // Halfway down the second page, resting a little under the panel's top.
    const { top, height } = sheetOf(wrapper, 2).getBoundingClientRect()
    expect(top + height / 2).toBe(16)
  })

  it('goes to a page asked for, or a match, not where the last view was left', async () => {
    const paged = mountReader({ startAt: { page: 2, down: 0.5 } })
    paged.vm.showPage(3)
    await settle()
    expect(sheetOf(paged, 3).getBoundingClientRect().top).toBe(16)
    paged.unmount()

    const matched = mountReader({ startAt: { page: 2, down: 0.5 } })
    matched.vm.showMatch('ferry', {}, 4, 0)
    await settle()
    expect(sheetOf(matched, 4).getBoundingClientRect().top).toBe(16)
    expect(onMatch()).toEqual({ page: 4, text: 'ferry', inSight: true })
  })

  it('starts at the top for a place on a page the file has not got', async () => {
    const wrapper = mountReader({ startAt: { page: 9, down: 0.5 } })
    await settle()

    expect(pagesOf(wrapper).scrollTop).toBe(0)
    expect(wrapper.vm.scroll()).toMatchObject({ page: 1 })
  })

  it('says nothing of where it is before it has started, or while it is hidden', async () => {
    const wrapper = mountReader({ startAt: { page: 2, down: 0.25 } })
    expect(wrapper.vm.scroll()).toBeNull()
    await settle()
    expect(wrapper.vm.scroll()).toMatchObject({ page: 2 })

    panelHeight = 0
    expect(wrapper.vm.scroll()).toBeNull()
  })

  it('says where it is as it is scrolled: the page at the panel’s top, and how far down it', async () => {
    const wrapper = mountReader()
    await settle()
    const panel = pagesOf(wrapper)

    const third = sheetOf(wrapper, 3).getBoundingClientRect()
    panel.scrollTop += third.top + 0.4 * third.height
    expect(wrapper.vm.scroll()).toMatchObject({ page: 3, down: expect.closeTo(0.4) })

    // In the gap over a page, the page above, past its foot.
    panel.scrollTop += sheetOf(wrapper, 2).getBoundingClientRect().top - GAP / 2
    const { page, down } = wrapper.vm.scroll()
    expect(page).toBe(1)
    expect(down).toBeGreaterThan(1)
  })
})

/** Where the panel is in the window in the zoom's tests: its left edge, its width and its height. */
const panelAt = { left: 0, width: 632, height: 600 }

/** The clock a drag is timed by, in ms. */
let clock = 0

/** A ResizeObserver the view is told of the panel's changes through, once a test has made them. */
class PanelSizes {
  /** @type {PanelSizes|null} */
  static last = null
  constructor(callback) {
    this.callback = callback
    PanelSizes.last = this
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** The stack of pages in a panel, once there are pages. */
const stackOf = panel => panel.querySelector('[data-pdf-page]')?.parentElement ?? null

/** Whether the stack is in the middle of the panel, rather than held to one side. */
const centred = stack => stack.classList.contains('items-center')

/**
 * How wide the stack is, as a browser lays it out: the panel's width, or the
 * pages and the room either side of them where that is wider.
 */
const stackWidth = panel => {
  const stack = stackOf(panel)
  if (!stack) return panelAt.width
  const page = parseFloat(stack.firstElementChild.style.width)
  const either = centred(stack)
    ? 2 * GAP
    : parseFloat(stack.style.paddingLeft) + parseFloat(stack.style.paddingRight)
  return Math.max(panelAt.width, page + either)
}

/** How tall the stack is: the pages, a gap over each, and one under the last. */
const stackHeight = panel =>
  [...(stackOf(panel)?.children ?? [])].reduce(
    (sum, sheet) => sum + parseFloat(sheet.style.height) + GAP,
    GAP
  )

/** A box in the window, as `getBoundingClientRect` gives one. */
const boxAt = (left, top, width, height) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
})

/**
 * Where an element of the view is in the window, laid out as a browser lays
 * it out across as well as down: the panel where the test has put it, the
 * pages in its middle or held to one side, and moved as it scrolls.
 *
 * @this {HTMLElement}
 */
function laidOutAcross() {
  if (this.matches('[data-pdf-view]')) {
    return boxAt(panelAt.left, 0, panelAt.width, panelAt.height)
  }
  const sheet = this.closest('[data-pdf-page]')
  const panel = this.closest('[data-pdf-view]')
  if (!sheet || !panel) return boxAt(0, 0, 0, 0)
  const stack = sheet.parentElement
  const width = parseFloat(sheet.style.width)
  const lead = centred(stack)
    ? (stackWidth(panel) - width) / 2
    : parseFloat(stack.style.paddingLeft)
  let top = GAP - panel.scrollTop
  for (const other of stack.children) {
    if (other === sheet) break
    top += parseFloat(other.style.height) + GAP
  }
  return boxAt(panelAt.left + lead - panel.scrollLeft, top, width, parseFloat(sheet.style.height))
}

/**
 * Have the panel scroll as a browser's does: no further either way than
 * there is to scroll, however far it was before the pages changed size.
 */
const scrollsLikeABrowser = panel => {
  const furthest = {
    scrollLeft: () => stackWidth(panel) - panelAt.width,
    scrollTop: () => stackHeight(panel) - panelAt.height,
  }
  for (const [name, most] of Object.entries(furthest)) {
    let at = 0
    const within = value => Math.max(0, Math.min(value, most()))
    Object.defineProperty(panel, name, {
      configurable: true,
      get: () => (at = within(at)),
      set: value => {
        at = within(value)
      },
    })
  }
}

/** Everything a view needs to zoom, laid out as a browser would lay it out. */
const zoomingView = () => {
  calls.rendered = []
  calls.tasks = []
  calls.textLayers = []
  calls.textUpdates = []
  calls.cancelled = 0
  openFails = false
  slow = false
  holdingDraws = false
  outline = []
  reading = Promise.resolve()
  // A page 600 points wide is 800 pixels at actual size: 0.75 in 600 pixels of room.
  pages = [fakePage(600, 800), fakePage(600, 800), fakePage(600, 800)]
  Object.assign(panelAt, { left: 0, width: 632, height: 600 })
  clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  HTMLCanvasElement.prototype.getContext = vi.fn(() => context)
  window.IntersectionObserver = undefined
  window.ResizeObserver = PanelSizes
  PanelSizes.last = null
  window.requestAnimationFrame = callback => setTimeout(callback, 0)
  window.cancelAnimationFrame = id => clearTimeout(id)
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => panelAt.width,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => panelAt.height,
  })
  HTMLElement.prototype.getBoundingClientRect = laidOutAcross
  document.activeElement?.blur?.()
}

const putZoomBack = () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete HTMLElement.prototype.getBoundingClientRect
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', clientHeightWas)
  window.ResizeObserver = undefined
  for (const edge of document.querySelectorAll('[data-p-resizing]')) edge.remove()
}

/** @param {Record<string, any>} [props] */
const mountZoomed = props => {
  const wrapper = mountReader(props)
  scrollsLikeABrowser(pagesOf(wrapper))
  return wrapper
}

/** How wide the pages are laid out, in CSS pixels. */
const widthOf = wrapper => parseFloat(sheetOf(wrapper, 1).style.width)
/** Where the first page's left edge is in the window. */
const leftOf = wrapper => sheetOf(wrapper, 1).getBoundingClientRect().left
/** The zoom, as the view says it with its place. */
const zoomOf = wrapper => wrapper.vm.scroll().zoom

/** The page under a point in the window, and how far across and down it the point is. */
const placeUnder = (wrapper, x, y) => {
  for (const sheet of wrapper.findAll('[data-pdf-page]')) {
    const { left, top, width, height } = sheet.element.getBoundingClientRect()
    if (y >= top && y < top + height) {
      return {
        number: Number(sheet.attributes('data-pdf-page')),
        across: (x - left) / width,
        down: (y - top) / height,
      }
    }
  }
  return null
}

/** Where a place on a page is in the window now. */
const pointOf = (wrapper, { number, across, down }) => {
  const { left, top, width, height } = sheetOf(wrapper, number).getBoundingClientRect()
  return { x: left + across * width, y: top + down * height }
}

/** Expect a place on a page to be at a point in the window. */
const expectAt = (wrapper, place, x, y) =>
  expect(pointOf(wrapper, place)).toEqual({ x: expect.closeTo(x, 6), y: expect.closeTo(y, 6) })

const zoomIn = async wrapper => {
  await wrapper.find('[data-pdf-zoom-in]').trigger('click')
  await flushPromises()
}
const zoomOut = async wrapper => {
  await wrapper.find('[data-pdf-zoom-out]').trigger('click')
  await flushPromises()
}
const fit = async wrapper => {
  await wrapper.find('[data-pdf-fit]').trigger('click')
  await flushPromises()
}

/** An event with what happy-dom's own leaves off it. */
const withFields = (event, fields) => {
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(event, name, { configurable: true, value })
  }
  return event
}

/** The wheel turned over the pages, with Control down or not. */
const wheel = (wrapper, { deltaY, deltaMode = 0, ctrlKey = true, x = 316, y = 300 }) => {
  const event = withFields(
    new WheelEvent('wheel', { deltaY, deltaMode, bubbles: true, cancelable: true }),
    { ctrlKey, clientX: x, clientY: y }
  )
  pagesOf(wrapper).dispatchEvent(event)
  return event
}

/** One of Safari's gesture events over the pages. */
const gesture = (wrapper, type, { scale = 1, x = 316, y = 300 } = {}) => {
  const event = withFields(new window.Event(type, { bubbles: true, cancelable: true }), {
    scale,
    clientX: x,
    clientY: y,
  })
  pagesOf(wrapper).dispatchEvent(event)
  return event
}

/** Fingers on the pages, each at a point in the window. */
const fingers = (wrapper, type, points, { cancelable = true } = {}) => {
  const panel = pagesOf(wrapper)
  const touches = points.map(
    ([clientX, clientY], identifier) => new Touch({ identifier, target: panel, clientX, clientY })
  )
  const event = new TouchEvent(type, { touches, bubbles: true, cancelable })
  panel.dispatchEvent(event)
  return event
}

/** Control and a key, or Command on a Mac, pressed where the focus is. */
const zoomKey = async key => {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  await flushPromises()
  return event
}

/**
 * The panel moved or resized, and the view told of it, as a browser tells it
 * once the panel is laid out.
 *
 * @param {Partial<typeof panelAt>} change
 */
const panelBecomes = async change => {
  Object.assign(panelAt, change)
  PanelSizes.last.callback([])
  await flushPromises()
}

/** A panel's edge taken hold of: PrimeVue's splitter marks it while it is dragged. */
const takeEdge = () => {
  const edge = document.createElement('div')
  edge.setAttribute('data-p-resizing', 'true')
  document.body.append(edge)
  return edge
}

/** The edge let go of: the release heard by the window first, then the splitter's mark gone. */
const letGo = edge => {
  document.body.dispatchEvent(new window.Event('pointerup', { bubbles: true }))
  edge.remove()
}

describe('PdfView, its zoom', () => {
  beforeEach(zoomingView)
  afterEach(putZoomBack)

  it('opens at the panel’s width, and no larger than the page’s own size', async () => {
    const narrow = mountZoomed()
    await settle()
    expect(widthOf(narrow)).toBe(600)
    expect(zoomOf(narrow)).toBe(0.75)
    narrow.unmount()

    // 1,200 pixels of room, for a page 800 at actual size.
    panelAt.width = 1232
    const wide = mountZoomed()
    await settle()
    expect(widthOf(wide)).toBe(800)
    expect(zoomOf(wide)).toBe(1)
  })

  it('opens at the zoom it was left at, where it was left, and says both', async () => {
    const wrapper = mountZoomed({ startAt: { page: 2, down: 0.25, zoom: 2 } })
    await settle()

    expect(widthOf(wrapper)).toBe(1600)
    expect(wrapper.vm.scroll()).toEqual({ page: 2, down: expect.closeTo(0.25), zoom: 2 })
  })

  it('fits a panel that had no width when it opened, once it has one, and keeps that size after', async () => {
    panelAt.width = 0
    const wrapper = mountZoomed()
    await settle()

    await panelBecomes({ width: 632 })
    expect(widthOf(wrapper)).toBe(600)
    // From then on the panel is resized around the pages.
    await panelBecomes({ width: 1032 })
    expect(widthOf(wrapper)).toBe(600)
    await panelBecomes({ width: 432 })
    expect(widthOf(wrapper)).toBe(600)
    wrapper.unmount()

    // One that opens at a zoom of its own keeps it.
    panelAt.width = 0
    const kept = mountZoomed({ startAt: { page: 1, down: 0, zoom: 2 } })
    await settle()
    await panelBecomes({ width: 632 })
    expect(widthOf(kept)).toBe(1600)
  })

  it('steps through a browser’s zooms with the minus and the plus', async () => {
    const wrapper = mountZoomed()
    await settle()

    const zooms = []
    for (let step = 0; step < 3; step++) {
      await zoomIn(wrapper)
      zooms.push(zoomOf(wrapper))
    }
    for (let step = 0; step < 4; step++) {
      await zoomOut(wrapper)
      zooms.push(zoomOf(wrapper))
    }
    expect(zooms).toEqual([0.8, 0.9, 1, 0.9, 0.8, 0.75, 0.67])
    expect(widthOf(wrapper)).toBe(536)
  })

  it('steps from a zoom between two steps to the next one either way', async () => {
    // 700 pixels of room for a page 800 wide: 0.875, between 0.8 and 0.9.
    panelAt.width = 732
    const up = mountZoomed()
    await settle()
    expect(zoomOf(up)).toBe(0.875)
    await zoomIn(up)
    expect(zoomOf(up)).toBe(0.9)
    up.unmount()

    const down = mountZoomed()
    await settle()
    await zoomOut(down)
    expect(zoomOf(down)).toBe(0.8)
  })

  it('goes no smaller than 25% and no larger than 400%', async () => {
    const small = mountZoomed({ startAt: { page: 1, down: 0, zoom: 0.33 } })
    await settle()
    await zoomOut(small)
    expect(zoomOf(small)).toBe(0.25)
    expect(small.find('[data-pdf-zoom-out]').attributes('disabled')).toBeDefined()
    expect(small.find('[data-pdf-zoom-in]').attributes('disabled')).toBeUndefined()
    pagesOf(small).focus()
    await zoomKey('-')
    wheel(small, { deltaY: 30 })
    await flushPromises()
    expect(zoomOf(small)).toBe(0.25)
    small.unmount()

    // A zoom kept from past the most is held at it.
    const large = mountZoomed({ startAt: { page: 1, down: 0, zoom: 10 } })
    await settle()
    expect(zoomOf(large)).toBe(4)
    expect(widthOf(large)).toBe(3200)
    expect(large.find('[data-pdf-zoom-in]').attributes('disabled')).toBeDefined()
    expect(large.find('[data-pdf-zoom-out]').attributes('disabled')).toBeUndefined()
  })

  it('keeps what is in the middle of the panel where it is as the minus and the plus zoom', async () => {
    const wrapper = mountZoomed()
    await settle()
    pagesOf(wrapper).scrollTop = 1000
    const middle = placeUnder(wrapper, 316, 300)
    expect(middle.number).toBe(2)

    await zoomIn(wrapper)
    expectAt(wrapper, middle, 316, 300)
    await zoomIn(wrapper)
    expectAt(wrapper, middle, 316, 300)
    await zoomOut(wrapper)
    await zoomOut(wrapper)
    await zoomOut(wrapper)
    expect(zoomOf(wrapper)).toBe(0.67)
    expectAt(wrapper, middle, 316, 300)
  })

  it('zooms on Control and plus, minus and 0 while the writer is in the pages, and takes the keys from the browser', async () => {
    const wrapper = mountZoomed()
    await settle()
    pagesOf(wrapper).focus()

    expect((await zoomKey('=')).defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBe(0.8)
    expect((await zoomKey('+')).defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBe(0.9)
    expect((await zoomKey('-')).defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBe(0.8)
    // Actual size: as large as the paper.
    expect((await zoomKey('0')).defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBe(1)
    expect(widthOf(wrapper)).toBe(800)
  })

  it('leaves the zoom keys to the browser while the writer is elsewhere', async () => {
    const wrapper = mountZoomed()
    await settle()
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()

    expect((await zoomKey('=')).defaultPrevented).toBe(false)
    expect(zoomOf(wrapper)).toBe(0.75)
    field.remove()
  })

  it('draws a page that would take more than 2^24 pixels coarser, and stretches it to its size', async () => {
    const ratio = window.devicePixelRatio
    window.devicePixelRatio = 2
    try {
      // One page, so the cap on the pages near the screen together, four
      // times this, is not what holds it back.
      pages = [fakePage(600, 800)]
      const wrapper = mountZoomed({ startAt: { page: 1, down: 0, zoom: 4 } })
      await settle()

      // 3,200 by 4,267 CSS pixels, which at 2 to each would be 55 million.
      const [options] = calls.rendered
      const area = options.viewport.width * options.viewport.height
      expect(options.transform[0]).toBeCloseTo(Math.sqrt(2 ** 24 / area), 6)
      const canvas = sheetOf(wrapper, 1).querySelector('canvas')
      expect(canvas.width * canvas.height).toBeLessThanOrEqual(2 ** 24)
      expect(canvas.width * canvas.height).toBeGreaterThan(0.99 * 2 ** 24)
      expect(sheetOf(wrapper, 1).style.width).toBe('3200px')
    } finally {
      window.devicePixelRatio = ratio
    }
  })
})

describe('PdfView, its pinches', () => {
  beforeEach(zoomingView)
  afterEach(putZoomBack)

  it('zooms by as little as a trackpad pinches, on Control and the wheel, about the pointer', async () => {
    const wrapper = mountZoomed()
    await settle()
    const under = placeUnder(wrapper, 100, 450)

    const event = wheel(wrapper, { deltaY: -10, x: 100, y: 450 })
    await flushPromises()
    // The browser's own zoom kept off.
    expect(event.defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBeCloseTo(0.75 * Math.exp(0.1), 6)
    expectAt(wrapper, under, 100, 450)

    wheel(wrapper, { deltaY: 4, x: 100, y: 450 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(0.75 * Math.exp(0.06), 6)
    expectAt(wrapper, under, 100, 450)
  })

  it('steps a zoom at a time for a wheel’s notch', async () => {
    const wrapper = mountZoomed()
    await settle()

    wheel(wrapper, { deltaY: -100 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBe(0.8)
    // In lines, as a mouse's wheel may count.
    wheel(wrapper, { deltaY: -3, deltaMode: 1 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBe(0.9)
    wheel(wrapper, { deltaY: 100 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBe(0.8)
  })

  it('leaves the wheel without Control to scroll the pages', async () => {
    const wrapper = mountZoomed()
    await settle()

    const event = wheel(wrapper, { deltaY: 100, ctrlKey: false })
    await flushPromises()
    expect(event.defaultPrevented).toBe(false)
    expect(zoomOf(wrapper)).toBe(0.75)
  })

  it('zooms with Safari’s pinch, from the zoom it started at, about the point pinched', async () => {
    const wrapper = mountZoomed()
    await settle()
    const under = placeUnder(wrapper, 100, 450)
    const at = { x: 100, y: 450 }

    expect(gesture(wrapper, 'gesturestart', at).defaultPrevented).toBe(true)
    expect(gesture(wrapper, 'gesturechange', { ...at, scale: 1.5 }).defaultPrevented).toBe(true)
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(1.125, 6)
    expectAt(wrapper, under, 100, 450)
    gesture(wrapper, 'gesturechange', { ...at, scale: 2 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)
    expectAt(wrapper, under, 100, 450)

    // Control and the wheel heard meanwhile are kept from the browser, and
    // zoom no further.
    expect(wheel(wrapper, { deltaY: -10, ...at }).defaultPrevented).toBe(true)
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)

    expect(gesture(wrapper, 'gestureend', at).defaultPrevented).toBe(true)
    gesture(wrapper, 'gesturechange', { ...at, scale: 3 })
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)
  })

  it('zooms with two fingers about their middle, and the pages follow it as it moves', async () => {
    const wrapper = mountZoomed()
    await settle()
    // The browser pans the pages under one finger, and leaves pinching to the view.
    expect(pagesOf(wrapper).classList).toContain('touch-pan-x')
    expect(pagesOf(wrapper).classList).toContain('touch-pan-y')
    const under = placeUnder(wrapper, 250, 300)

    fingers(wrapper, 'touchstart', [
      [200, 300],
      [300, 300],
    ])
    // Twice as far apart.
    const apart = fingers(wrapper, 'touchmove', [
      [150, 300],
      [350, 300],
    ])
    await flushPromises()
    expect(apart.defaultPrevented).toBe(true)
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)
    expectAt(wrapper, under, 250, 300)

    // Their middle moves, and the pages with it.
    fingers(wrapper, 'touchmove', [
      [200, 350],
      [400, 350],
    ])
    await flushPromises()
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)
    expectAt(wrapper, under, 300, 350)

    // A finger lifted ends the pinch.
    fingers(wrapper, 'touchend', [[200, 350]])
    const after = fingers(wrapper, 'touchmove', [
      [100, 350],
      [500, 350],
    ])
    await flushPromises()
    expect(after.defaultPrevented).toBe(false)
    expect(zoomOf(wrapper)).toBeCloseTo(1.5, 6)

    // One finger scrolls as it always does.
    fingers(wrapper, 'touchstart', [[200, 300]])
    expect(fingers(wrapper, 'touchmove', [[200, 200]]).defaultPrevented).toBe(false)
  })
})

describe('PdfView, drawing a zoom', () => {
  /** What was copied onto which canvas, and from which. */
  let copies = []

  beforeEach(() => {
    zoomingView()
    copies = []
    // A context of its own for each canvas, to tell which one is drawn on.
    HTMLCanvasElement.prototype.getContext = function () {
      const canvas = this
      canvas.context ??= { canvas, drawImage: from => copies.push({ onto: canvas, from }) }
      return canvas.context
    }
  })
  afterEach(putZoomBack)

  /** The widths the pages were asked to be drawn at, since the test last looked. */
  const drawnAt = () => calls.tasks.map(task => task.options.viewport.width)

  /** The view drawn at its size, and the clock in the test's hands from then. */
  const drawnView = async (fileOf = () => pages) => {
    pages = fileOf()
    const wrapper = mountZoomed()
    await settle()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    calls.tasks = []
    copies = []
    return wrapper
  }

  it('keeps a page’s drawing, stretched to its new size, until the drawing at that size is in', async () => {
    const wrapper = await drawnView()
    const canvas = sheetOf(wrapper, 1).querySelector('canvas')
    expect([canvas.width, canvas.height]).toEqual([600, 800])
    holdingDraws = true

    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    // The page is its new size at once, and what was drawn on it stays.
    expect(sheetOf(wrapper, 1).style.width).toBe('640px')
    expect(drawnAt()).toEqual([640, 640, 640])
    expect([canvas.width, canvas.height]).toEqual([600, 800])
    // Drawn on a canvas apart.
    const apart = calls.tasks.map(task => task.options.canvasContext.canvas)
    expect(apart).not.toContain(canvas)
    expect(copies).toEqual([])

    for (const task of calls.tasks) task.finish()
    await flushPromises()
    expect([canvas.width, canvas.height]).toEqual([640, 853])
    // And copied onto the page once done.
    const onto = copies.filter(copy => copy.onto === canvas)
    expect(onto).toHaveLength(1)
    expect(apart).toContain(onto[0].from)
  })

  it('draws the pages again only once the zoom has stopped changing for 150 ms', async () => {
    const wrapper = await drawnView()

    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(100)
    expect(drawnAt()).toEqual([])
    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(149)
    await flushPromises()
    expect(drawnAt()).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    // At the size it stopped at, and none in between.
    expect(drawnAt()).toEqual([720, 720, 720])
  })

  it('lets a drawing at another size go when the zoom changes again before it is in', async () => {
    const wrapper = await drawnView()
    const canvas = sheetOf(wrapper, 1).querySelector('canvas')
    holdingDraws = true

    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    const first = [...calls.tasks]
    expect(first.map(task => task.options.viewport.width)).toEqual([640, 640, 640])

    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    const second = calls.tasks.slice(first.length)
    expect(second.map(task => task.options.viewport.width)).toEqual([720, 720, 720])
    expect(first.every(task => task.cancelled)).toBe(true)
    expect(second.some(task => task.cancelled)).toBe(false)

    for (const task of second) task.finish()
    await flushPromises()
    expect(canvas.width).toBe(720)
  })

  it('lets a drawing at another size go when the zoom comes back to the size the page is drawn at', async () => {
    const wrapper = await drawnView()
    const canvas = sheetOf(wrapper, 1).querySelector('canvas')
    holdingDraws = true

    await zoomOut(wrapper)
    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    const away = [...calls.tasks]
    expect(away.map(task => task.options.viewport.width)).toEqual([536, 536, 536])

    // Back before they are in: what is drawn is the page's size again.
    await zoomIn(wrapper)
    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    expect(away.every(task => task.cancelled)).toBe(true)
    expect(calls.tasks).toHaveLength(away.length)

    for (const task of away) task.finish()
    await flushPromises()
    expect([canvas.width, canvas.height]).toEqual([600, 800])
  })

  it('keeps the text laid over a page as it is, and fits it to the new size at once', async () => {
    const wrapper = await drawnView(() => [
      pageOf('The ferry leaves at six.'),
      pageOf('Nothing but gulls here.'),
    ])
    const layer = sheetOf(wrapper, 1).querySelector('.textLayer')
    const line = layer.querySelector('span')
    expect(line.textContent).toBe('The ferry leaves at six.')
    expect(layer.style.getPropertyValue('--scale-factor')).toBe('1')

    await zoomIn(wrapper)
    // Before the page is drawn again.
    expect(drawnAt()).toEqual([])
    expect(layer.style.getPropertyValue('--scale-factor')).toBe(String(640 / 600))

    await vi.advanceTimersByTimeAsync(150)
    await flushPromises()
    expect(drawnAt()).toEqual([640, 640])
    // The same text, measured again at the size drawn, not laid out anew.
    expect(calls.textLayers).toHaveLength(2)
    expect(layer.querySelector('span')).toBe(line)
    expect(calls.textUpdates.map(({ viewport }) => viewport.width)).toEqual([640, 640])
    expect(layer.style.getPropertyValue('--scale-factor')).toBe(String(640 / 600))
  })
})

describe('PdfView, Fit', () => {
  beforeEach(zoomingView)
  afterEach(putZoomBack)

  it('makes the pages the panel’s width, however wide, past actual size too', async () => {
    panelAt.width = 1232
    const wrapper = mountZoomed()
    await settle()
    expect(widthOf(wrapper)).toBe(800)

    await fit(wrapper)
    expect(widthOf(wrapper)).toBe(1200)
    expect(zoomOf(wrapper)).toBe(1.5)
    expect(leftOf(wrapper)).toBe(16)

    await panelBecomes({ width: 432 })
    await fit(wrapper)
    expect(widthOf(wrapper)).toBe(400)
    expect(leftOf(wrapper)).toBe(16)
  })

  it('puts the pages back in the middle of the panel, across from where they were scrolled to', async () => {
    const wrapper = mountZoomed({ startAt: { page: 1, down: 0, zoom: 2 } })
    await settle()
    pagesOf(wrapper).scrollLeft = 700

    await fit(wrapper)
    expect(widthOf(wrapper)).toBe(600)
    expect(pagesOf(wrapper).scrollLeft).toBe(0)
    expect(leftOf(wrapper)).toBe(16)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(true)
  })

  it('puts the pages back in the middle when they are the panel’s width already, but held off it', async () => {
    panelAt.left = 200
    const wrapper = mountZoomed()
    await settle()
    expect(leftOf(wrapper)).toBe(216)

    // The outline's edge dragged away from the pages, then the chat's over
    // them: the panel as wide as it was, the pages held where they were.
    const edge = takeEdge()
    await panelBecomes({ left: 100, width: 732 })
    await panelBecomes({ width: 632 })
    letGo(edge)
    expect(leftOf(wrapper)).toBe(216)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(false)

    await fit(wrapper)
    expect(widthOf(wrapper)).toBe(600)
    expect(leftOf(wrapper)).toBe(116)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(true)
    expect(pagesOf(wrapper).scrollLeft).toBe(0)
  })
})

describe('PdfView, the pages held as the panel moves', () => {
  beforeEach(zoomingView)
  afterEach(putZoomBack)

  it('leaves the pages where they were as the outline’s edge is dragged over them, scrolled across under it, and back', async () => {
    // 1,000 pixels of room: the page at actual size, 800 wide, in the middle.
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    expect(leftOf(wrapper)).toBe(116)

    const edge = takeEdge()
    // The panel's right side stays where it is, and its left edge goes 34
    // pixels over the page, then 184, then back.
    const scrolled = []
    for (const left of [150, 300, 150, 0]) {
      await panelBecomes({ left, width: 1032 - left })
      expect(leftOf(wrapper)).toBe(116)
      scrolled.push(pagesOf(wrapper).scrollLeft)
    }
    expect(scrolled).toEqual([50, 200, 50, 0])
    letGo(edge)
    expect(widthOf(wrapper)).toBe(800)
  })

  it('slides the chat’s edge over the pages rather than pushing them across', async () => {
    // 1,000 pixels of room: the page at actual size, 800 wide, in the middle.
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    expect(leftOf(wrapper)).toBe(116)

    const edge = takeEdge()
    await panelBecomes({ width: 832 })
    expect(leftOf(wrapper)).toBe(116)
    expect(pagesOf(wrapper).scrollLeft).toBe(0)
    // What went under the edge is there to scroll to, gutter and all.
    pagesOf(wrapper).scrollLeft = 1000
    expect(leftOf(wrapper) + 800).toBe(832 - 16)
    pagesOf(wrapper).scrollLeft = 0

    await panelBecomes({ width: 1032 })
    expect(leftOf(wrapper)).toBe(116)
    letGo(edge)
  })

  it('keeps the pages where the writer scrolls them across to', async () => {
    panelAt.left = 200
    const wrapper = mountZoomed()
    await settle()
    const edge = takeEdge()
    await panelBecomes({ left: 300, width: 532 })
    expect(leftOf(wrapper)).toBe(216)

    const panel = pagesOf(wrapper)
    panel.scrollLeft = 40
    panel.dispatchEvent(new window.Event('scroll'))
    expect(leftOf(wrapper)).toBe(276)

    await panelBecomes({ left: 200, width: 632 })
    expect(leftOf(wrapper)).toBe(276)
    letGo(edge)
  })

  it('has the pages in the middle again once a panel that showed nothing in between shows them', async () => {
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    const edge = takeEdge()
    await panelBecomes({ left: 200, width: 832 })
    letGo(edge)
    expect(leftOf(wrapper)).toBe(116)

    await panelBecomes({ width: 0 })
    await panelBecomes({ width: 1032 })
    expect(leftOf(wrapper)).toBe(200 + 116)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(true)
  })

  it('brings a page that fits the panel whole into view when the panel changes without a drag', async () => {
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    expect(leftOf(wrapper)).toBe(116)

    // The window made narrower: the page moved as little as shows it whole.
    await panelBecomes({ width: 832 })
    expect(leftOf(wrapper)).toBe(16)
    expect(pagesOf(wrapper).scrollLeft).toBe(0)

    // With less room than the page and both its gutters, the gutters narrowed.
    await panelBecomes({ width: 812 })
    expect(leftOf(wrapper)).toBe(6)
    expect(stackWidth(pagesOf(wrapper))).toBe(812)

    // A page wider than the panel is left where it is.
    await panelBecomes({ width: 700 })
    expect(leftOf(wrapper)).toBe(6)
  })

  it('puts the pages back in the middle as they zoom', async () => {
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    const edge = takeEdge()
    await panelBecomes({ width: 832 })
    letGo(edge)
    expect(leftOf(wrapper)).toBe(116)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(false)

    await zoomOut(wrapper)
    expect(widthOf(wrapper)).toBe(720)
    expect(centred(stackOf(pagesOf(wrapper)))).toBe(true)
    expect(leftOf(wrapper)).toBe((832 - 720) / 2)
  })

  it('takes a resize within 250 ms of an edge let go as the drag’s, and one after it as not', async () => {
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    const edge = takeEdge()
    await panelBecomes({ width: 852 })
    expect(leftOf(wrapper)).toBe(116)

    clock = 1000
    letGo(edge)
    // A last small move, seen after the splitter has said the drag is over.
    clock = 1200
    await panelBecomes({ width: 842 })
    expect(leftOf(wrapper)).toBe(116)

    clock = 1500
    await panelBecomes({ width: 832 })
    expect(leftOf(wrapper)).toBe(16)
  })

  it('moves nothing when only the panel’s height changes', async () => {
    panelAt.width = 1032
    const wrapper = mountZoomed()
    await settle()
    const edge = takeEdge()
    await panelBecomes({ left: 200, width: 832 })
    letGo(edge)
    expect(leftOf(wrapper)).toBe(116)
    expect(pagesOf(wrapper).scrollLeft).toBe(100)

    // Long after the drag: the find opened, say.
    clock = 1000
    await panelBecomes({ height: 500 })
    expect(leftOf(wrapper)).toBe(116)
    expect(pagesOf(wrapper).scrollLeft).toBe(100)
  })
})
