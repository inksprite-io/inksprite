/* global Blob, Element, HTMLElement */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import FileView from '@/components/writer/editor/FileView.vue'
import { clearContents, goToEntry, useContents } from '@/composables/useContents.js'
import { goToMatch } from '@/composables/useProjectSearch.js'
import { clearFileViews, placeLeft, rememberPlace } from '@/composables/useFileView.js'
import { minimalDocx, minimalEpub } from '../files/helpers.js'

const documents = new Map()
vi.mock('@/composables/useDocuments', () => ({
  useDocuments: () => ({
    get: id => documents.get(id) || null,
    displayTitle: document => document?.title || 'Untitled',
    takesCaret: id => id !== unasked,
  }),
}))

/** The document that came forward unasked, if one did. */
let unasked = ''

const getFile = vi.fn()
const isElsewhere = vi.fn(async () => false)
vi.mock('@/stores/filesStore', () => ({ useFilesStore: () => ({ getFile, isElsewhere }) }))

const downloadBlob = vi.fn()
vi.mock('@/files/download.js', () => ({
  downloadBlob: (...args) => downloadBlob(...args),
  filenameFor: document => `${document.title}.bin`,
}))

// CodeMirror is CodeView's business, tested on its own.
vi.mock('@/components/writer/editor/CodeView.vue', () => ({
  __esModule: true,
  default: {
    name: 'CodeView',
    props: ['content', 'filename', 'startAt'],
    setup(_, { expose }) {
      expose({ scroll: () => codeAt })
      return {}
    },
    template: '<pre data-code-stub :data-filename="filename">{{ content }}</pre>',
  },
}))

/** Where the code view says it is scrolled to. */
let codeAt = null

// The pages are pdf.js's business, tested on their own.
const PdfView = {
  props: ['blob', 'caret'],
  setup(_, { expose }) {
    expose({ scroll: () => null })
    return {}
  },
  template: '<div data-pdf-stub :data-type="blob.type" :data-caret="String(caret)" />',
}

const mountView = documentId =>
  mount(FileView, {
    props: { storyId: 'story_1', documentId },
    global: { plugins: [PrimeVue], stubs: { PdfView } },
  })

describe('FileView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    documents.clear()
    documents.set('img', {
      id: 'img',
      type: 'file',
      title: 'Holiday',
      mime: 'image/png',
      size: 2048,
    })
    documents.set('pdf', { id: 'pdf', type: 'file', title: 'Paper', mime: 'application/pdf' })
    documents.set('docx', {
      id: 'docx',
      type: 'file',
      title: 'Novel',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 3 * 1024 * 1024,
    })
    documents.set('pptx', {
      id: 'pptx',
      type: 'file',
      title: 'Pitch',
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      size: 3 * 1024 * 1024,
    })
    documents.set('epub', {
      id: 'epub',
      type: 'file',
      title: 'Tides',
      mime: 'application/epub+zip',
    })
    URL.createObjectURL = vi.fn(() => 'blob:the-file')
    URL.revokeObjectURL = vi.fn()
    getFile.mockImplementation(async id => new Blob(['bytes'], { type: documents.get(id)?.mime }))
  })

  it('shows a picture, fit to the panel, and at its own size on a click', async () => {
    const wrapper = mountView('img')
    await flushPromises()

    const image = wrapper.find('[data-file-image]')
    expect(image.attributes('src')).toBe('blob:the-file')
    expect(image.attributes('alt')).toBe('Holiday')
    expect(image.classes()).toContain('object-contain')

    await image.trigger('click')
    expect(wrapper.find('[data-file-image]').classes()).toContain('max-w-none')
  })

  it('hands a PDF to the page renderer, with no object URL made for it', async () => {
    const wrapper = mountView('pdf')
    await flushPromises()

    const pages = wrapper.find('[data-pdf-stub]')
    expect(pages.exists()).toBe(true)
    expect(pages.attributes('data-type')).toBe('application/pdf')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('has a PDF take the focus, but not one that came forward unasked', async () => {
    const asked = mountView('pdf')
    await flushPromises()
    expect(asked.find('[data-pdf-stub]').attributes('data-caret')).toBe('true')
    asked.unmount()

    unasked = 'pdf'
    const wrapper = mountView('pdf')
    await flushPromises()
    expect(wrapper.find('[data-pdf-stub]').attributes('data-caret')).toBe('false')
    unasked = ''
  })

  it('shows an epub as its chapters, read out of the file', async () => {
    const epub = minimalEpub(['<p>The <em>tide</em> came in.</p>'], {
      toc: [{ title: 'One', page: 0 }],
    })
    getFile.mockResolvedValue(new Blob([epub], { type: 'application/epub+zip' }))
    const wrapper = mountView('epub')
    await flushPromises()

    const book = wrapper.find('[data-file-reader]')
    expect(book.find('h1').text()).toBe('One')
    expect(book.find('em').text()).toBe('tide')
  })

  it("shows a web page as its article, with nothing of the page's own", async () => {
    documents.set('page', { id: 'page', type: 'file', title: 'Ferries', mime: 'text/html' })
    getFile.mockResolvedValue(
      new Blob(
        [
          '<html><head><script src="https://example.com/a.js"></script></head><body>' +
            '<nav>Home</nav><h1>Ferries</h1><p>One leaves at <em>six</em>.</p>' +
            '<img src="https://example.com/boat.png" onerror="alert(1)"><script>alert(2)</script>' +
            '</body></html>',
        ],
        { type: 'text/html' }
      )
    )
    const wrapper = mountView('page')
    await flushPromises()

    const page = wrapper.find('[data-file-reader]')
    expect(page.find('h1').text()).toBe('Ferries')
    expect(page.find('em').text()).toBe('six')
    expect(page.html()).not.toContain('Home')
    expect(page.find('img').exists()).toBe(false)
    expect(page.find('script').exists()).toBe(false)
    expect(wrapper.find('[data-file-none]').exists()).toBe(false)
  })

  it('says so when a web page has no words to show', async () => {
    documents.set('page', { id: 'page', type: 'file', title: 'Blank', mime: 'text/html' })
    getFile.mockResolvedValue(new Blob(['<p><img src="a.png"></p>'], { type: 'text/html' }))
    const wrapper = mountView('page')
    await flushPromises()

    const none = wrapper.find('[data-file-none]')
    expect(none.text()).toContain('No preview available')
    expect(none.text()).toContain('This page has no text to show.')
  })

  it('says why an epub that cannot be read is not shown', async () => {
    const wrapper = mountView('epub')
    await flushPromises()

    const none = wrapper.find('[data-file-none]')
    expect(none.text()).toContain('No preview available')
    expect(none.text()).toContain('not a zip file')
  })

  it('shows a Word file as its text, read out of the file, without its pictures', async () => {
    const docx = minimalDocx(
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Plans</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>The vault is under the mill.</w:t></w:r></w:p>'
    )
    getFile.mockResolvedValue(new Blob([docx], { type: documents.get('docx').mime }))
    const wrapper = mountView('docx')
    // The converter is loaded with the first Word file, which takes a while
    // on a busy machine.
    await vi.waitFor(() => expect(wrapper.find('[data-file-reader]').exists()).toBe(true), {
      timeout: 15000,
    })

    const text = wrapper.find('[data-file-reader]')
    expect(text.find('h1').text()).toBe('Plans')
    expect(text.text()).toContain('The vault is under the mill.')
  })

  it("says why when a Word file can't be read", async () => {
    const wrapper = mountView('docx')
    await vi.waitFor(() => expect(wrapper.find('[data-file-none]').exists()).toBe(true))

    expect(wrapper.find('[data-file-reader]').exists()).toBe(false)
    expect(wrapper.find('[data-file-none]').text()).toContain('No preview available')
  })

  it('says there is no preview of anything else, and offers the file', async () => {
    const wrapper = mountView('pptx')
    await flushPromises()

    const none = wrapper.find('[data-file-none]')
    expect(none.text()).toContain('No preview available')
    expect(none.text()).toContain('presentationml.presentation · 3.0 MB')
    expect(URL.createObjectURL).not.toHaveBeenCalled()

    await none.find('button').trigger('click')
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Pitch.bin')
  })

  it('says when the bytes are gone, with nothing to download', async () => {
    getFile.mockResolvedValue(null)
    const wrapper = mountView('img')
    await flushPromises()

    const none = wrapper.find('[data-file-none]')
    expect(none.text()).toContain('No preview available')
    expect(none.text()).toContain('not in this project any more')
    expect(none.find('button').exists()).toBe(false)
  })

  it('says how far a file from the sync server has come while it comes', async () => {
    /** @type {(blob: Blob) => void} */
    let finish = () => {}
    getFile.mockImplementation(
      (id, { progress }) =>
        new Promise(resolve => {
          progress(0, 4)
          progress(1, 4)
          finish = resolve
        })
    )
    const wrapper = mountView('pdf')
    await flushPromises()
    expect(wrapper.find('[data-file-downloading]').text()).toContain('Downloading… 25%')

    finish(new Blob(['%PDF'], { type: 'application/pdf' }))
    await flushPromises()
    expect(wrapper.find('[data-file-downloading]').exists()).toBe(false)
    expect(wrapper.find('[data-pdf-stub]').exists()).toBe(true)
  })

  it('offers to try again when a file on the sync server could not be fetched', async () => {
    getFile.mockResolvedValueOnce(null)
    isElsewhere.mockResolvedValueOnce(true)
    const wrapper = mountView('pdf')
    await flushPromises()

    const elsewhere = wrapper.find('[data-file-elsewhere]')
    expect(elsewhere.text()).toContain('Not on this device yet')
    await elsewhere.find('[data-action="fetch-file"]').trigger('click')
    await flushPromises()
    expect(getFile).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-pdf-stub]').exists()).toBe(true)
  })

  it('lets the object URL go when the view does', async () => {
    const wrapper = mountView('img')
    await flushPromises()

    wrapper.unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:the-file')
  })

  describe('a file of text', () => {
    it('has no preview when it came in too large to read, and offers the file', async () => {
      documents.set('large', {
        id: 'large',
        type: 'file',
        title: 'flights.csv',
        mime: 'text/csv',
        size: 247 * 1024 * 1024,
        content: '',
      })
      getFile.mockResolvedValue(new Blob(['a,b'], { type: 'text/csv' }))

      const wrapper = mountView('large')
      await flushPromises()

      expect(wrapper.find('[data-code-stub]').exists()).toBe(false)
      const none = wrapper.find('[data-file-none]')
      expect(none.text()).toContain('No preview available')
      expect(none.text()).toContain('text/csv · 247.0 MB')
      expect(none.find('button').exists()).toBe(true)
    })

    it('still shows a large one as code when it came in with its text', async () => {
      documents.set('older', {
        id: 'older',
        type: 'file',
        title: 'flights.csv',
        mime: 'text/csv',
        size: 247 * 1024 * 1024,
        content: 'a,b',
      })
      getFile.mockResolvedValue(new Blob(['a,b'], { type: 'text/csv' }))

      const wrapper = mountView('older')
      await flushPromises()

      expect(wrapper.find('[data-code-stub]').text()).toBe('a,b')
    })

    it("shows a repository's file, which keeps no bytes, as code", async () => {
      documents.set('src', {
        id: 'src',
        type: 'file',
        title: 'index.ts',
        mime: 'text/x-typescript',
        content: 'export {}\n',
      })
      getFile.mockResolvedValue(null)

      const wrapper = mountView('src')
      await flushPromises()

      const code = wrapper.find('[data-code-stub]')
      expect(code.text()).toBe('export {}')
      expect(code.attributes('data-filename')).toBe('index.ts')
      expect(wrapper.find('[data-file-none]').exists()).toBe(false)
    })

    it('shows a JSON file imported on its own as code, and a web page not as its markup', async () => {
      documents.set('json', {
        id: 'json',
        type: 'file',
        title: 'data',
        mime: 'application/json',
        content: '{"a": 1}',
      })
      documents.set('html', { id: 'html', type: 'file', title: 'Page', mime: 'text/html' })

      const json = mountView('json')
      await flushPromises()
      expect(json.find('[data-code-stub]').exists()).toBe(true)

      const html = mountView('html')
      await flushPromises()
      expect(html.find('[data-code-stub]').exists()).toBe(false)
      expect(html.find('[data-file-reader]').exists()).toBe(true)
    })

    it('still shows a picture as a picture', async () => {
      const wrapper = mountView('img')
      await flushPromises()
      expect(wrapper.find('[data-file-image]').exists()).toBe(true)
      expect(wrapper.find('[data-code-stub]').exists()).toBe(false)
    })
  })

  describe('a PDF’s bookmarks', () => {
    // The pages stand in as what they hand up and what they are asked for.
    const showBookmark = vi.fn()
    const Pages = {
      name: 'PdfView',
      props: ['blob'],
      emits: ['outline', 'place'],
      setup(_, { expose }) {
        expose({ showPage: vi.fn(), showBookmark, scroll: () => null })
        return {}
      },
      template: '<div data-pdf-stub />',
    }

    const mountPdf = () =>
      mount(FileView, {
        props: { storyId: 'story_1', documentId: 'pdf' },
        global: { plugins: [PrimeVue], stubs: { PdfView: Pages } },
      })

    beforeEach(() => clearContents())

    it('hands them to the contents, with where the reader is among them', async () => {
      const wrapper = mountPdf()
      await flushPromises()
      const contents = useContents('story_1')
      expect(contents.entriesOf('pdf')).toEqual([])

      const pages = wrapper.findComponent(Pages)
      pages.vm.$emit('outline', [
        { title: 'Opening', level: 1, page: 1, top: null },
        { title: 'The middle', level: 2, page: 2, top: 400 },
      ])
      expect(contents.entriesOf('pdf')).toEqual([
        { title: 'Opening', depth: 0 },
        { title: 'The middle', depth: 1 },
      ])

      expect(contents.placeOf('pdf')).toBe(-1)
      pages.vm.$emit('place', 1)
      expect(contents.placeOf('pdf')).toBe(1)
    })

    it('goes to one the contents asked for, in its own file and once', async () => {
      mountPdf()
      await flushPromises()

      goToEntry('pdf', 1)
      await flushPromises()
      expect(showBookmark).toHaveBeenCalledTimes(1)
      expect(showBookmark).toHaveBeenCalledWith(1)

      // Another document's is not this view's to go to.
      goToEntry('docx', 0)
      await flushPromises()
      expect(showBookmark).toHaveBeenCalledTimes(1)

      // The same one again is gone to again: the reader has scrolled since.
      goToEntry('pdf', 1)
      await flushPromises()
      expect(showBookmark).toHaveBeenCalledTimes(2)
    })

    it('goes to one asked for before there were pages to show it', async () => {
      goToEntry('pdf', 2)
      mountPdf()
      await flushPromises()

      expect(showBookmark).toHaveBeenCalledTimes(1)
      expect(showBookmark).toHaveBeenCalledWith(2)
    })
  })

  describe('where a reader or a file of text was left', () => {
    const PANEL_TOP = 100
    const BLOCK = 200
    const BLOCK_HEIGHT = 180

    /**
     * Lay the reader out as a browser would: its panel at the top of the
     * window, and each block of its text under the last, scrolled with it.
     */
    const layOut = () => {
      const panelOf = element => element.closest?.('[data-file-reader]')
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
        const panel = panelOf(this)
        const box = (top, height) => ({
          top,
          height,
          bottom: top + height,
          left: 0,
          right: 0,
          width: 0,
        })
        if (this.matches('[data-file-reader]')) return box(PANEL_TOP, 500)
        if (panel && this.parentElement?.tagName === 'ARTICLE') {
          const index = [...this.parentElement.children].indexOf(this)
          return box(PANEL_TOP + 32 + index * BLOCK - panel.scrollTop, BLOCK_HEIGHT)
        }
        return box(0, 0)
      })
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function () {
        return this.matches('[data-file-reader]') ? 500 : 0
      })
    }

    const mountBook = async () => {
      const chapters = Array.from({ length: 8 }, (_, at) => `<p>Paragraph ${at + 1}.</p>`)
      getFile.mockResolvedValue(
        new Blob([minimalEpub([chapters.join('')])], { type: 'application/epub+zip' })
      )
      const wrapper = mountView('epub')
      await flushPromises()
      return wrapper
    }

    const readerOf = wrapper => wrapper.find('[data-file-reader]').element

    beforeEach(() => {
      clearFileViews()
      codeAt = null
      layOut()
    })

    afterEach(() => vi.restoreAllMocks())

    it('keeps the block of a reader’s text at the top of its panel, and starts the next view there', async () => {
      const first = await mountBook()
      // The third block's top 50 px above the panel's.
      readerOf(first).scrollTop = 2 * BLOCK + 32 + 50
      first.unmount()
      expect(placeLeft('epub')).toEqual({ block: 2, down: 50 / BLOCK_HEIGHT })

      const second = await mountBook()
      expect(readerOf(second).scrollTop).toBe(2 * BLOCK + 32 + 50)
    })

    it('keeps nothing of a reader that never showed', async () => {
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(0)
      const wrapper = await mountBook()
      wrapper.unmount()
      expect(placeLeft('epub')).toBeNull()
    })

    it('starts a reader at its top where a place left for it says nothing it can use', async () => {
      rememberPlace('epub', { page: 3, down: 0.5 })
      const wrapper = await mountBook()
      expect(readerOf(wrapper).scrollTop).toBe(0)
    })

    it('hands a file of text where its last view was left', async () => {
      documents.set('code', { id: 'code', type: 'file', title: 'main.py', mime: 'text/x-python' })
      getFile.mockResolvedValue(new Blob(['print(1)'], { type: 'text/x-python' }))
      const first = mountView('code')
      await flushPromises()
      expect(first.findComponent({ name: 'CodeView' }).props('startAt')).toBeNull()
      codeAt = { top: 240, anchor: 'the line at the top' }
      first.unmount()
      expect(placeLeft('code')).toEqual({ top: 240, anchor: 'the line at the top' })

      const second = mountView('code')
      await flushPromises()
      expect(second.findComponent({ name: 'CodeView' }).props('startAt')).toEqual({
        top: 240,
        anchor: 'the line at the top',
      })
    })
  })

  describe('a PDF’s find, and where it was left', () => {
    /** The pages, as what they are asked for and where they say they are. */
    const showMatch = vi.fn()
    const openFind = vi.fn(() => true)
    /** Where the pages say they are scrolled to, or null where they can't say. */
    let at = null
    const Pages = {
      name: 'PdfView',
      props: ['blob', 'startAt', 'caret'],
      setup(_, { expose }) {
        expose({ showBookmark: vi.fn(), showMatch, openFind, scroll: () => at })
        return {}
      },
      template: '<div data-pdf-stub />',
    }

    /** @param {string} [documentId] */
    const mountPdf = (documentId = 'pdf') =>
      mount(FileView, {
        props: { storyId: 'story_1', documentId },
        global: { plugins: [PrimeVue], stubs: { PdfView: Pages } },
      })

    /** Where the pages were told to start. */
    const startedAt = wrapper => wrapper.findComponent(Pages).props('startAt')

    /** A PDF's text as the import keeps it, each page under its marker. */
    const TEXT = '[p.1]\nA ferry leaves.\n\n[p.2]\nThe ferry, and then the ferry.'

    beforeEach(() => {
      clearFileViews()
      at = null
      documents.get('pdf').content = TEXT
      documents.set('pdf2', { id: 'pdf2', type: 'file', title: 'Notes', mime: 'application/pdf' })
    })

    it('opens the PDF’s own find from the tabs’ Find, and none for a file without one', async () => {
      const pdf = mountPdf()
      await flushPromises()
      expect(pdf.vm.findable).toBe(true)
      expect(pdf.vm.openFind()).toBe(true)
      expect(openFind).toHaveBeenCalledTimes(1)

      const picture = mountView('img')
      await flushPromises()
      expect(picture.vm.findable).toBe(false)
      expect(picture.vm.openFind()).toBe(false)
    })

    it('hands a match picked in the project’s search to the pages: its page, and which of the page’s it is', async () => {
      // The second page's second "ferry", picked before the file was open.
      goToMatch({
        documentId: 'pdf',
        query: 'ferry',
        options: { wholeWord: true },
        index: 2,
        at: TEXT.lastIndexOf('ferry'),
      })
      const wrapper = mountPdf()
      await flushPromises()
      expect(showMatch).toHaveBeenCalledTimes(1)
      expect(showMatch).toHaveBeenCalledWith('ferry', { wholeWord: true }, 2, 1)

      // One picked while it is open, the first page's.
      goToMatch({
        documentId: 'pdf',
        query: 'ferry',
        options: {},
        index: 0,
        at: TEXT.indexOf('ferry'),
      })
      await flushPromises()
      expect(showMatch).toHaveBeenLastCalledWith('ferry', {}, 1, 0)

      // Another document's is not this view's to show, and none is taken twice.
      goToMatch({ documentId: 'docx', query: 'ferry', options: {}, index: 0, at: 0 })
      await flushPromises()
      wrapper.unmount()
      mountPdf()
      await flushPromises()
      expect(showMatch).toHaveBeenCalledTimes(2)
    })

    it('keeps where the pages were left as they go, and starts the next view over the file there', async () => {
      const first = mountPdf()
      await flushPromises()
      expect(startedAt(first)).toBeNull()

      at = { page: 5, down: 0.3 }
      first.unmount()
      expect(placeLeft('pdf')).toEqual({ page: 5, down: 0.3 })

      const again = mountPdf()
      await flushPromises()
      expect(startedAt(again)).toEqual({ page: 5, down: 0.3 })
    })

    it('keeps the zoom the pages were left at with their place, and starts the next view at it', async () => {
      const first = mountPdf()
      await flushPromises()

      at = { page: 3, down: 0.5, zoom: 1.5 }
      first.unmount()
      expect(placeLeft('pdf')).toEqual({ page: 3, down: 0.5, zoom: 1.5 })

      const again = mountPdf()
      await flushPromises()
      expect(startedAt(again)).toEqual({ page: 3, down: 0.5, zoom: 1.5 })
    })

    it('keeps each file’s place under its own file as the tab moves from one to another', async () => {
      const wrapper = mountPdf()
      await flushPromises()

      at = { page: 5, down: 0.3 }
      await wrapper.setProps({ documentId: 'pdf2' })
      await flushPromises()
      expect(startedAt(wrapper)).toBeNull()

      at = { page: 2, down: 0.9 }
      await wrapper.setProps({ documentId: 'pdf' })
      await flushPromises()
      expect(startedAt(wrapper)).toEqual({ page: 5, down: 0.3 })
      expect(placeLeft('pdf2')).toEqual({ page: 2, down: 0.9 })
    })

    it('keeps the place it had when the pages can’t say where they are', async () => {
      rememberPlace('pdf', { page: 7, down: 0.5 })
      const wrapper = mountPdf()
      await flushPromises()
      expect(startedAt(wrapper)).toEqual({ page: 7, down: 0.5 })

      // Hidden, or not yet started.
      at = null
      wrapper.unmount()
      expect(placeLeft('pdf')).toEqual({ page: 7, down: 0.5 })
    })
  })
})
