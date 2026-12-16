/* global Blob, CSS, HTMLCanvasElement, HTMLElement, KeyboardEvent, Range */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import PdfView from '@/components/writer/editor/PdfView.vue'

/**
 * What pdf.js is asked for, so a test can see the pages were drawn, and
 * which pages' text was read for the find, by their numbers.
 */
const calls = { rendered: [], textLayers: [], cleaned: 0, closed: 0, cancelled: 0, read: [] }

/** Whether the pages' text is held back as the find reads it, for a test to let go a page at a time. */
let holding = false
/** The reads held back, in the order they were asked for. @type {Array<() => void>} */
let held = []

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
      return new FakeRenderTask()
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
    await pressFind(second)
    expect(second.find('[data-find-query]').element.value).toBe('ferry')
    expect(second.find('[data-action="match-case"]').attributes('aria-pressed')).toBe('true')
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
