/* global TextEncoder */
import { describe, it, expect, vi } from 'vitest'
import {
  MOST_BOOKMARKS,
  extractPdf,
  imageDecoderAllowed,
  joinPages,
  openPdf,
  outlineOf,
  pageMarker,
  pageText,
  readPdfLayout,
} from '@/files/pdf.js'
import { minimalPdf, nestedOutlinePdf } from './helpers.js'

describe('pageText', () => {
  it('joins the runs on a line and breaks where the page did', () => {
    const items = [
      { str: 'Hello ', hasEOL: false },
      { str: 'world', hasEOL: true },
      { str: 'Second', hasEOL: false },
      { str: ' line', hasEOL: true },
    ]
    expect(pageText(items)).toBe('Hello world\nSecond line')
  })

  it('squashes the spacing a layout leaves and the blank lines it stacks', () => {
    const items = [
      { str: 'A   word', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '  B', hasEOL: true },
    ]
    expect(pageText(items)).toBe('A word\n\nB')
  })

  it('skips an item with no text in it', () => {
    expect(pageText([{ hasEOL: true }, { str: 'x' }])).toBe('x')
  })
})

describe('joinPages', () => {
  it('puts each page under its marker', () => {
    expect(joinPages(['one', 'two'])).toBe('[p.1]\none\n\n[p.2]\ntwo')
  })

  it('keeps the marker of a page with nothing on it', () => {
    expect(joinPages(['one', '', 'three'])).toBe('[p.1]\none\n\n[p.2]\n\n[p.3]\nthree')
  })

  it('is nothing at all when no page has text — a scan', () => {
    expect(joinPages(['', '  ', ''])).toBe('')
  })

  it('counts pages from one, as a reader does', () => {
    expect(pageMarker(1)).toBe('[p.1]')
  })
})

describe('extractPdf', () => {
  it('reads the text of every page, each under its marker', async () => {
    const { pages, text } = await extractPdf(
      minimalPdf([['Hello world', 'Second line'], ['Page two']])
    )

    expect(pages).toBe(2)
    expect(text).toBe('[p.1]\nHello world\nSecond line\n\n[p.2]\nPage two')
  })

  it('says a PDF with no text has none, and still how many pages', async () => {
    const { pages, text } = await extractPdf(minimalPdf([[], []]))

    expect(pages).toBe(2)
    expect(text).toBe('')
  })

  it('takes an ArrayBuffer as readily as bytes', async () => {
    const bytes = minimalPdf([['Buffered']])
    const { text } = await extractPdf(bytes.buffer)

    expect(text).toContain('Buffered')
  })

  it('refuses what is not a PDF', async () => {
    await expect(extractPdf(new TextEncoder().encode('not a pdf'))).rejects.toThrow()
  })
})

describe('imageDecoderAllowed', () => {
  const agents = {
    chrome:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
    firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0',
    safari:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    webkitLinux:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    chromeOnIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
    edgeOnIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/140.0.0.0 Mobile/15E148 Safari/605.1.15',
  }

  it('lets Chromium browsers and Firefox decode with the browser', () => {
    expect(imageDecoderAllowed(agents.chrome)).toBe(true)
    expect(imageDecoderAllowed(agents.edge)).toBe(true)
    expect(imageDecoderAllowed(agents.firefox)).toBe(true)
  })

  it('keeps WebKit to pdf.js, on any platform and under any name', () => {
    expect(imageDecoderAllowed(agents.safari)).toBe(false)
    expect(imageDecoderAllowed(agents.webkitLinux)).toBe(false)
    expect(imageDecoderAllowed(agents.chromeOnIos)).toBe(false)
    expect(imageDecoderAllowed(agents.edgeOnIos)).toBe(false)
  })
})

describe('outlineOf', () => {
  /** A place in a file, as pdf.js names one: a page's reference, a kind, and its numbers. */
  const at = (page, kind = 'Fit', ...numbers) => [{ num: page }, { name: kind }, ...numbers]

  /**
   * A PDF as far as its outline goes: `pages` pages, whose references say
   * which page they are, and the places it has names for.
   */
  const pdfWith = (outline, { pages = 10, named = {}, calls = { destination: 0 } } = {}) => ({
    numPages: pages,
    getOutline: async () => outline,
    getDestination: async name => {
      calls.destination++
      return named[name] ?? null
    },
    getPageIndex: async ref => {
      if (typeof ref?.num !== 'number') throw new Error('no such page')
      return ref.num - 1
    },
  })

  it('reads the bookmarks in the outline’s order, each on its page and at its height', async () => {
    const outline = [
      {
        title: 'Opening',
        dest: at(1),
        items: [
          { title: 'A  section\n of it', dest: at(2, 'XYZ', 0, 400, 0), items: [] },
          { title: 'Another', dest: at(2, 'FitH', 120) },
        ],
      },
      { title: 'By number', dest: [4, { name: 'FitBH' }, 60] },
      { title: 'By name', dest: 'appendix' },
    ]
    const named = { appendix: at(9, 'XYZ', 0, 700, 0) }

    expect(await outlineOf(pdfWith(outline, { named }))).toEqual([
      { title: 'Opening', level: 1, page: 1, top: null },
      { title: 'A section of it', level: 2, page: 2, top: 400 },
      { title: 'Another', level: 2, page: 2, top: 120 },
      // A page given as a number is counted from nothing.
      { title: 'By number', level: 1, page: 5, top: 60 },
      { title: 'By name', level: 1, page: 9, top: 700 },
    ])
  })

  it('has none for a file with no outline, or one that can’t be read', async () => {
    expect(await outlineOf(pdfWith(null))).toEqual([])
    expect(await outlineOf(pdfWith('not a list'))).toEqual([])
    const broken = { ...pdfWith([]), getOutline: () => Promise.reject(new Error('damaged')) }
    expect(await outlineOf(broken)).toEqual([])
  })

  it('leaves out a bookmark that points nowhere, its children keeping their levels', async () => {
    const outline = [
      { title: 'A link to the web', url: 'https://example.com', dest: null },
      { title: 'A name the file hasn’t', dest: 'nowhere' },
      { title: 'A page that can’t be found', dest: [{ gone: true }, { name: 'Fit' }] },
      { title: '   ', dest: at(1) },
      { title: 'No place of its own', items: [{ title: 'Under it', dest: at(3) }] },
    ]

    expect(await outlineOf(pdfWith(outline))).toEqual([
      { title: 'Under it', level: 2, page: 3, top: null },
    ])
  })

  it('leaves out a page the file doesn’t have', async () => {
    const outline = [
      { title: 'Before the first', dest: [-5, { name: 'Fit' }] },
      { title: 'Page nothing', dest: [-1, { name: 'Fit' }] },
      { title: 'Past the last', dest: [99999999, { name: 'Fit' }] },
      { title: 'Between two', dest: [1.5, { name: 'Fit' }] },
      { title: 'No number', dest: [Number.NaN, { name: 'Fit' }] },
      { title: 'The last', dest: [9, { name: 'Fit' }] },
    ]

    expect((await outlineOf(pdfWith(outline))).map(bookmark => bookmark.title)).toEqual([
      'The last',
    ])
  })

  it('takes a height that isn’t a number as no height', async () => {
    const outline = [Number.NaN, Number.POSITIVE_INFINITY, '400', null, undefined].map(
      (height, index) => ({ title: `Bookmark ${index}`, dest: at(1, 'XYZ', 0, height, 0) })
    )

    expect((await outlineOf(pdfWith(outline))).map(bookmark => bookmark.top)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ])
  })

  it('keeps the start of a title that goes on, cut between characters', async () => {
    const outline = [
      { title: 'x'.repeat(1_000_000), dest: at(1) },
      // An emoji is two units, and the cut would fall between them.
      { title: `${'y'.repeat(199)}😀 and more`, dest: at(1) },
      { title: 'z'.repeat(200), dest: at(1) },
    ]
    const titles = (await outlineOf(pdfWith(outline))).map(bookmark => bookmark.title)

    expect(titles[0]).toBe('x'.repeat(200))
    expect(titles[1]).toBe('y'.repeat(199))
    expect(titles[2]).toBe('z'.repeat(200))
  })

  it('reads only so many, however many the file says it has', async () => {
    const outline = Array.from({ length: MOST_BOOKMARKS * 3 }, (_, index) => ({
      title: `Bookmark ${index}`,
      dest: at(1),
    }))
    const placed = await outlineOf(pdfWith(outline))

    expect(placed).toHaveLength(MOST_BOOKMARKS)
    expect(placed.at(-1).title).toBe(`Bookmark ${MOST_BOOKMARKS - 1}`)
  })

  it('stops looking in an outline where nothing points anywhere', async () => {
    const calls = { destination: 0 }
    const outline = Array.from({ length: MOST_BOOKMARKS * 20 }, () => ({
      title: 'Nowhere',
      dest: 'nowhere',
    }))

    expect(await outlineOf(pdfWith(outline, { calls }))).toEqual([])
    expect(calls.destination).toBe(MOST_BOOKMARKS * 4)
  })

  it('reads an outline nested deeper than anything can be called', async () => {
    // Each the only child of the last, far past a call stack's depth.
    let outline = []
    for (let level = 60_000; level >= 1; level--) {
      outline = [{ title: `Level ${level}`, dest: [0, { name: 'Fit' }], items: outline }]
    }
    const placed = await outlineOf(pdfWith(outline))

    expect(placed).toHaveLength(MOST_BOOKMARKS)
    expect(placed[0]).toEqual({ title: 'Level 1', level: 1, page: 1, top: null })
    expect(placed.at(-1).level).toBe(MOST_BOOKMARKS)
  })
})

describe('readPdfLayout', () => {
  it('reads a file’s bookmarks with its pages', async () => {
    const layout = await readPdfLayout(nestedOutlinePdf(3))

    expect(layout.pages).toHaveLength(1)
    expect(layout.outline).toEqual([
      { title: 'Level 1', level: 1, page: 1, top: null },
      { title: 'Level 2', level: 2, page: 1, top: null },
      { title: 'Level 3', level: 3, page: 1, top: null },
    ])
  })

  // pdf.js never answers for an outline nested past what it can hand over:
  // neither the outline nor an error. This one stands in for that.
  it('doesn’t wait for ever on an outline pdf.js never answers for', async () => {
    // Every document pdf.js opens is of one kind, which is asked for its outline.
    const opened = await openPdf(nestedOutlinePdf(1))
    const outline = vi
      .spyOn(Object.getPrototypeOf(opened.document), 'getOutline')
      .mockReturnValue(new Promise(() => {}))
    await opened.close()
    try {
      const layout = await readPdfLayout(nestedOutlinePdf(3), { outlineWait: 50 })

      expect(outline).toHaveBeenCalled()
      // Read as a file with no bookmarks, its pages all the same.
      expect(layout.pages).toHaveLength(1)
      expect(layout.outline).toEqual([])
    } finally {
      outline.mockRestore()
    }
  })
})
