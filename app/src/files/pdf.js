/**
 * @module files/pdf
 * @description A PDF opened: its text, page by page, and its pages for drawing.
 *
 * The text is extracted once, when the file is imported, and stored as the document's
 * `content` — which is what makes a paper a document like any other to the
 * model: it is read, searched, pinned and summarized through the same tools
 * as a chapter, on every model, including one that cannot see a PDF at all.
 *
 * pdf.js does the reading, and only when asked: it is a megabyte and a half
 * of JavaScript that nothing else in the app needs, so it is imported the
 * first time a PDF arrives and not before. The `legacy` build, because the
 * modern one assumes a browser newer than some the app runs in, and because
 * the tests run it under Node, where the legacy build is the one that works
 * without a worker.
 *
 * Each page opens with a marker line — `[p.7]` — so that what the model reads
 * says which page it is on, and a page it names can be found again. A page
 * with no text keeps its marker: the model can then tell a page that is blank
 * from one that is missing. A PDF with no text on any page — a scan — comes
 * out as no text at all, so the import can say so.
 */

/* global Worker */
import { isWebKit } from '@/utils/webkit.js'

/** The library, loaded on first use and then kept. @type {Promise<typeof import('pdfjs-dist')>|null} */
let library = null

/**
 * pdf.js, loaded once.
 *
 * In a browser the parsing runs in a worker, which has to be told where its
 * script is. Where there is no `Worker` — under Node, in the tests — pdf.js
 * falls back to running on the main thread by itself, and the worker script
 * is neither needed nor resolvable.
 *
 * @returns {Promise<typeof import('pdfjs-dist')>}
 */
export function loadPdfjs() {
  if (!library) {
    library = (async () => {
      const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
      if (typeof Worker !== 'undefined') {
        const { default: workerUrl } = await import(
          'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
        )
        lib.GlobalWorkerOptions.workerSrc = workerUrl
      }
      return lib
    })().catch(error => {
      // A failed load is not a fact about the next PDF.
      library = null
      throw error
    })
  }
  return library
}

/**
 * How a page is marked in the text: on a line of its own, ahead of the page.
 *
 * @param {number} page - Counted from one, as a reader would
 * @returns {string}
 */
export function pageMarker(page) {
  return `[p.${page}]`
}

/**
 * One page's text from the items pdf.js found on it.
 *
 * An item is a run of characters where the page put them; `hasEOL` says a
 * line ended after it. Runs are joined as they come and a line break goes in
 * where the page had one, so a column of text reads as its lines. Nothing
 * here reflows paragraphs: a paper's line breaks are what they are, and a
 * model reads through them.
 *
 * @param {Array<{str?: string, hasEOL?: boolean}>} items
 * @returns {string}
 */
export function pageText(items) {
  let out = ''
  for (const item of items) {
    if (typeof item.str !== 'string') continue
    out += item.str
    if (item.hasEOL) out += '\n'
  }
  return out
    .split('\n')
    .map(line => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * The pages as one text, each under its marker — or nothing, when there was
 * nothing on any of them.
 *
 * @param {string[]} pages - Each page's text, in order
 * @returns {string}
 */
export function joinPages(pages) {
  if (pages.every(page => !page.trim())) return ''
  return pages.map((page, at) => `${pageMarker(at + 1)}\n${page}`.trimEnd()).join('\n\n')
}

/**
 * Whether pdf.js may hand a PDF's JPEGs to the browser's `ImageDecoder`.
 *
 * Not in WebKit. Safari has no `ImageDecoder`, so this costs it nothing, but
 * WebKit on Linux has one, and drawing a page through it there brings down the
 * page's process. pdf.js decodes in JavaScript instead, as it already does for
 * any JPEG the API cannot take.
 *
 * @param {string} [userAgent]
 * @returns {boolean}
 */
export function imageDecoderAllowed(userAgent) {
  return !isWebKit(userAgent)
}

/**
 * A PDF opened for reading its pages, and the way to let it go.
 *
 * @typedef {Object} OpenedPdf
 * @property {import('pdfjs-dist').PDFDocumentProxy} document
 * @property {typeof import('pdfjs-dist')} lib - pdf.js itself, for what a
 *   caller draws with: the text layer
 * @property {() => Promise<void>} close - Frees the document and the worker's
 *   side of it; the pages are no good after
 */

/**
 * Open a PDF.
 *
 * For the viewer, which draws pages, and for the reader, which takes their
 * text. Fonts are laid out only when asked, since the text needs none.
 *
 * @param {ArrayBuffer|Uint8Array} data - The file
 * @param {Object} [options]
 * @param {boolean} [options.fonts] - Lay out the fonts the pages name; for drawing
 * @returns {Promise<OpenedPdf>}
 * @throws {Error} When the file is not a PDF pdf.js can open
 */
export async function openPdf(data, { fonts = false } = {}) {
  const lib = await loadPdfjs()
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const task = lib.getDocument({
    data: bytes,
    disableFontFace: !fonts,
    isImageDecoderSupported: imageDecoderAllowed(),
    verbosity: lib.VerbosityLevel.ERRORS,
  })
  try {
    const document = await task.promise
    // The task owns the worker's side of the document; letting it go is what
    // frees the pages.
    return { document, lib, close: () => task.destroy() }
  } catch (error) {
    await task.destroy()
    throw error
  }
}

/**
 * Read a PDF's text.
 *
 * @param {ArrayBuffer|Uint8Array} data - The file
 * @returns {Promise<{pages: number, text: string}>} How many pages it has, and
 *   their text under markers — '' when no page has any
 * @throws {Error} When the file is not a PDF pdf.js can open
 */
export async function extractPdf(data) {
  const { document: pdf, close } = await openPdf(data)
  try {
    /** @type {string[]} */
    const pages = []
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      const content = await page.getTextContent()
      // Marked content has no `str` and is skipped; only the text items count.
      pages.push(pageText(/** @type {Array<{str?: string, hasEOL?: boolean}>} */ (content.items)))
      page.cleanup()
    }
    return { pages: pdf.numPages, text: joinPages(pages) }
  } finally {
    await close()
  }
}

/**
 * A line of a page as it was set: its text, the size most of it is set in,
 * and how far up the page it sits.
 *
 * @typedef {Object} LayoutLine
 * @property {string} text - '' for a blank line between paragraphs
 * @property {number} size - In the page's units; a heading is set larger than the body
 * @property {number} y - Its baseline, measured from the bottom of the page
 * @property {boolean} [bold] - Set in a bold face throughout: a heading at the
 *   body's size can be told from the body by its weight
 */

/**
 * A bookmark from the PDF's own outline, placed: the page it points at, and
 * where on that page when the PDF says.
 *
 * @typedef {Object} Bookmark
 * @property {string} title
 * @property {number} level - 1 for a bookmark at the top of the outline
 * @property {number} page - Counted from one
 * @property {number|null} top - The height on the page it points at, or null for the page as a whole
 */

/**
 * What a PDF's layout says about its structure, beyond its words.
 *
 * @typedef {Object} PdfLayout
 * @property {Array<{number: number, height: number, lines: LayoutLine[]}>} pages - Each
 *   page's height, in the units its lines' heights are measured in, and its lines
 * @property {Bookmark[]} outline - In outline order; empty when the PDF has none
 */

/**
 * One page's lines from the items pdf.js found on it. The same reading as
 * `pageText`, a line where the page ended one, with each line's size and
 * height kept: the size tells a heading from the body, and the height is
 * where a bookmark on the page points.
 *
 * @param {Array<{str?: string, hasEOL?: boolean, height?: number, transform?: number[], fontName?: string}>} items
 * @param {Set<string>} [bold] - The page's fonts that are bold faces, by the names its items use
 * @returns {LayoutLine[]}
 */
export function pageLines(items, bold = new Set()) {
  /** @type {LayoutLine[]} */
  const lines = []
  let text = ''
  /** @type {Map<number, number>} */
  let sizes = new Map()
  /** @type {number|null} */
  let y = null
  let heavy = 0
  let light = 0

  const end = () => {
    const clean = text.replace(/[ \t\u00a0]+/g, ' ').trim()
    if (clean) {
      let size = 0
      let most = -1
      for (const [candidate, chars] of sizes) {
        if (chars > most) {
          most = chars
          size = candidate
        }
      }
      lines.push({
        text: clean,
        size,
        y: y ?? 0,
        ...(heavy > 0 && light === 0 ? { bold: true } : {}),
      })
    } else if (lines.length > 0 && lines[lines.length - 1].text !== '') {
      // A run of blank lines is one paragraph break.
      lines.push({ text: '', size: 0, y: y ?? 0 })
    }
    text = ''
    sizes = new Map()
    y = null
    heavy = 0
    light = 0
  }

  for (const item of items) {
    if (typeof item.str !== 'string') continue
    if (item.str.trim()) {
      const transform = item.transform || []
      if (y === null) y = transform[5] ?? 0
      const height = item.height || Math.hypot(transform[2] || 0, transform[3] || 0)
      const size = Math.round(height * 10) / 10
      sizes.set(size, (sizes.get(size) || 0) + item.str.length)
      const letters = item.str.replace(/[^\p{L}\p{N}]/gu, '').length
      if (bold.has(item.fontName || '')) heavy += letters
      else light += letters
    }
    text += item.str
    if (item.hasEOL) end()
  }
  end()
  while (lines.length > 0 && lines[lines.length - 1].text === '') lines.pop()
  return lines
}

/**
 * How much of an outline is read. A PDF is somebody else's file, and can say
 * it has a million bookmarks, each a page long: no more than these are
 * placed, no more than a few times as many looked at (one that points nowhere
 * is looked at and left out), and a title is its first so many characters.
 */
export const MOST_BOOKMARKS = 5000
const MOST_LOOKED_AT = 4 * MOST_BOOKMARKS
const MOST_TITLE = 200

/**
 * How long a PDF's outline is waited for, in milliseconds: a few times what
 * a long one takes. pdf.js reads the whole of it before any of it is ours to
 * bound, and a file can make that the work of minutes and of gigabytes; and
 * one nested past what pdf.js can hand over it never answers for at all,
 * with the outline or with an error.
 */
const OUTLINE_WAIT = 3000

/**
 * How long placing an outline's bookmarks on their pages is waited for, once
 * the outline is read, in milliseconds. Each is a question to the worker, and
 * a long outline on a slow computer takes a while over them; but there are
 * only so many (`MOST_LOOKED_AT`), and nothing a file says makes one large.
 */
const PLACING_WAIT = 10_000

/**
 * A bookmark's title as it is kept: on one line, and no longer than a title
 * is, cut between characters and not through one.
 *
 * @param {unknown} title
 * @returns {string}
 */
function titleOf(title) {
  const words = String(title || '')
    .slice(0, 4 * MOST_TITLE)
    .replace(/\s+/g, ' ')
    .trim()
  const high = words.charCodeAt(MOST_TITLE - 1)
  const cut =
    words.length <= MOST_TITLE
      ? words
      : words.slice(0, high >= 0xd800 && high <= 0xdbff ? MOST_TITLE - 1 : MOST_TITLE)
  // Written out again, character by character: a piece cut from a string
  // keeps the whole of it, and a megabyte of title would be held for each
  // two hundred characters kept.
  return Array.from(cut).join('')
}

/**
 * The PDF's outline, each bookmark placed on its page. A bookmark that
 * points nowhere this file can find — a web link, a broken destination, a
 * page the file doesn't have — is left out, and its children keep their own
 * levels. A height that isn't a number is no height.
 *
 * Read as far as `MOST_BOOKMARKS`, in the outline's order, by a list of what
 * is still to read and not by going into each bookmark's children in turn:
 * an outline can be nested deeper than a browser can call.
 *
 * @param {import('pdfjs-dist').PDFDocumentProxy} pdf
 * @returns {Promise<Bookmark[]>}
 */
export async function outlineOf(pdf) {
  return placedOf(pdf, await pdf.getOutline().catch(() => null))
}

/**
 * An outline's bookmarks, each placed on its page, as `outlineOf` has them.
 *
 * @param {import('pdfjs-dist').PDFDocumentProxy} pdf
 * @param {unknown} outline - As pdf.js read it
 * @returns {Promise<Bookmark[]>}
 */
async function placedOf(pdf, outline) {
  /** @type {Bookmark[]} */
  const placed = []
  /** What is still to read, the next on top. @type {Array<{ item: any, level: number }>} */
  const waiting = []
  /**
   * @param {unknown} items
   * @param {number} level
   */
  const wait = (items, level) => {
    if (!Array.isArray(items)) return
    for (let at = items.length - 1; at >= 0; at--) waiting.push({ item: items[at], level })
  }
  wait(outline, 1)

  let looked = 0
  while (waiting.length > 0 && placed.length < MOST_BOOKMARKS && looked < MOST_LOOKED_AT) {
    const { item, level } = /** @type {{ item: any, level: number }} */ (waiting.pop())
    looked++
    let page = null
    let top = null
    try {
      let dest = item?.dest
      if (typeof dest === 'string') dest = await pdf.getDestination(dest)
      if (Array.isArray(dest) && dest[0] != null) {
        page = typeof dest[0] === 'number' ? dest[0] + 1 : (await pdf.getPageIndex(dest[0])) + 1
        const kind = dest[1]?.name
        const height =
          kind === 'XYZ' ? dest[3] : kind === 'FitH' || kind === 'FitBH' ? dest[2] : null
        top = Number.isFinite(height) ? height : null
      }
    } catch {
      page = null
    }
    const title = titleOf(item?.title)
    const onAPage = Number.isInteger(page) && page >= 1 && page <= pdf.numPages
    if (title && onAPage) placed.push({ title, level, page: /** @type {number} */ (page), top })
    wait(item?.items, level + 1)
  }
  return placed
}

/**
 * A PDF's bookmarks, read apart from whatever else is reading the file: by
 * a worker of their own, which is ended once they are read, when time is up,
 * or when whoever asked is gone. With no answer in time there are none.
 *
 * There are two times. `wait` is for the outline to be read, which is where
 * a file can ask for anything; `placing`, longer, is for its bookmarks to be
 * found on their pages after that, which is only slow.
 *
 * Apart, because pdf.js reads an outline whole before any of it can be
 * bounded here (`outlineOf`). A megabyte of a file can say a title that
 * long two thousand times over, which is two gigabytes made in the page's
 * own process; and a slow outline holds up the pages drawn by the same
 * worker. A worker asked to stop in the middle of one doesn't hear it, so
 * this one is ended, not asked.
 *
 * Where the browser will start no worker, pdf.js does a worker's reading in
 * the page, which can be neither ended nor timed. Nothing is read there.
 *
 * @param {ArrayBuffer|Uint8Array} data - The file. pdf.js takes it: it is no
 *   good to the caller after
 * @param {object} [options]
 * @param {number} [options.wait] - How long to wait for the outline, in milliseconds
 * @param {number} [options.placing] - How long to wait for its bookmarks to be placed
 * @param {AbortSignal} [options.signal] - Aborted when nobody wants them any more
 * @returns {Promise<Bookmark[]>}
 */
export async function bookmarksOf(
  data,
  { wait = OUTLINE_WAIT, placing = PLACING_WAIT, signal } = {}
) {
  const lib = await loadPdfjs()
  if (signal?.aborted) return []
  const worker = new lib.PDFWorker()
  // Opened by the reading below, where the type checker doesn't follow it.
  let task = /** @type {import('pdfjs-dist').PDFDocumentLoadingTask|null} */ (null)
  /**
   * Give what is being waited for so long from now.
   *
   * @type {(ms: number) => void}
   */
  let within = () => {}
  /** @type {() => void} */
  let settle = () => {}
  /** @type {Promise<Bookmark[]>} */
  const over = new Promise(resolve => {
    const none = () => resolve([])
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer
    let settled = false
    within = ms => {
      clearTimeout(timer)
      if (!settled) timer = setTimeout(none, ms)
    }
    signal?.addEventListener('abort', none, { once: true })
    settle = () => {
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', none)
    }
  })
  within(wait)
  // A file that can't be opened has no bookmarks; whoever shows it says so.
  const read = (async () => {
    await worker.promise
    // Not a worker the browser started: pdf.js's own stand-in for one, in the page.
    if (typeof Worker !== 'undefined' && !(worker.port instanceof Worker)) return []
    task = lib.getDocument({
      data: data instanceof Uint8Array ? data : new Uint8Array(data),
      worker,
      disableFontFace: true,
      isImageDecoderSupported: imageDecoderAllowed(),
      verbosity: lib.VerbosityLevel.ERRORS,
    })
    const pdf = await task.promise
    const outline = await pdf.getOutline()
    within(placing)
    return placedOf(pdf, outline)
  })().catch(() => [])
  try {
    return await Promise.race([read, over])
  } finally {
    settle()
    worker.destroy()
    task?.destroy().catch(() => {})
  }
}

/** A font's name that says it is a bold face. */
const BOLD_FACE = /bold|black|heavy|semibold|demi/i

/**
 * Which of a page's fonts are bold faces. The text items name a font only
 * by an id; its real name — `LMRoman12-Bold` — is known once the page's
 * drawing has been read, which loads the fonts it uses.
 *
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {{items: any[]}} content
 * @returns {Promise<Set<string>>}
 */
async function boldFonts(page, content) {
  const ids = new Set(content.items.map(item => item.fontName).filter(Boolean))
  const bold = new Set()
  if (ids.size === 0) return bold
  try {
    await page.getOperatorList()
  } catch {
    return bold
  }
  for (const id of ids) {
    try {
      const font = page.commonObjs.has(id) ? page.commonObjs.get(id) : null
      if (font && (font.bold || BOLD_FACE.test(String(font.name || '')))) bold.add(id)
    } catch {
      // A font the page never drew; its weight does not matter.
    }
  }
  return bold
}

/**
 * Read a PDF's layout: every page's lines, with their sizes and heights,
 * and the outline the PDF carries. What a conversion plans its sections
 * from; the importer's text is the same words without the layout.
 *
 * @param {ArrayBuffer|Uint8Array} data - The file
 * @param {object} [options]
 * @param {number} [options.outlineWait] - How long to wait for the outline, in milliseconds
 * @returns {Promise<PdfLayout>}
 * @throws {Error} When the file is not a PDF pdf.js can open
 */
export async function readPdfLayout(data, { outlineWait = OUTLINE_WAIT } = {}) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  // pdf.js takes the bytes it is given: these are for the outline's own reading.
  const again = bytes.slice()
  /** @type {PdfLayout['pages']} */
  const pages = []
  const { document: pdf, close } = await openPdf(bytes)
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      const content = await page.getTextContent()
      const [, bottom, , top] = page.view
      pages.push({
        number,
        height: top - bottom,
        lines: pageLines(/** @type {any[]} */ (content.items), await boldFonts(page, content)),
      })
      page.cleanup()
    }
  } finally {
    await close()
  }
  // A conversion waits on this, so not for ever: with no answer in time the
  // file is read as one with no bookmarks.
  return { pages, outline: await bookmarksOf(again, { wait: outlineWait }) }
}
