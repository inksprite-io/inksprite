<template>
  <!-- Escape among the pages puts the find away, as it does in the bar, and
       goes no further: focus mode, which Escape also leaves, stays. -->
  <div
    ref="root"
    class="pdf-view h-full w-full min-w-0 flex flex-col"
    @keydown.esc="finding && ($event.stopPropagation(), closeFind())"
  >
    <!-- Find, over the pages rather than among them. -->
    <FindBar
      v-if="finding"
      ref="findBar"
      class="w-full"
      :query="query"
      :count="count"
      :current="current"
      :searching="reading"
      refinable
      :match-case="matchCase"
      :whole-word="wholeWord"
      @update:query="lookFor"
      @update:match-case="refine({ matchCase: $event })"
      @update:whole-word="refine({ wholeWord: $event })"
      @next="step(1)"
      @previous="step(-1)"
      @close="closeFind"
    />
    <div class="relative flex-1 min-h-0 w-full min-w-0">
      <!-- A stop for the Tab key: the keys scroll the pages from it, and
           Escape among them is heard. -->
      <div
        ref="scroller"
        class="h-full w-full overflow-auto"
        :class="
          unrung
            ? 'outline-none'
            : 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500'
        "
        tabindex="0"
        data-pdf-view
        @blur="unrung = false"
      >
        <div v-if="error" class="h-full flex items-center justify-center px-4 text-center">
          <p class="text-surface-500 dark:text-surface-400" data-pdf-error>{{ error }}</p>
        </div>
        <!-- As wide as the widest page, so a page wider than the panel
             scrolls across rather than losing its left side. -->
        <div v-else ref="stack" class="flex flex-col items-center gap-4 p-4 w-max min-w-full">
          <div
            v-for="page in pages"
            :key="page.number"
            :ref="el => sheet(page, el)"
            class="relative bg-white shadow-md"
            :style="{ width: `${page.width}px`, height: `${page.height}px` }"
            :data-pdf-page="page.number"
            :aria-label="`Page ${page.number}`"
          >
            <canvas class="block w-full h-full"></canvas>
            <div class="textLayer"></div>
          </div>
        </div>
      </div>
      <!-- Over the pages, faint until wanted, and leaving the keys with the
           pages when clicked. -->
      <div
        v-if="pages.length > 0"
        class="absolute top-2 right-5 z-10 flex rounded-full bg-surface-0/70 dark:bg-surface-800/70 shadow-sm opacity-50 hover:opacity-100 focus-within:opacity-100 transition-opacity"
        data-pdf-zoom
        @mousedown.prevent
      >
        <Button
          icon="pi pi-minus"
          severity="secondary"
          text
          rounded
          size="small"
          aria-label="Zoom out"
          :disabled="!canZoomOut"
          data-pdf-zoom-out
          @click="zoomOut"
        />
        <Button
          icon="pi pi-plus"
          severity="secondary"
          text
          rounded
          size="small"
          aria-label="Zoom in"
          :disabled="!canZoomIn"
          data-pdf-zoom-in
          @click="zoomIn"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
/* global AbortController, Blob, CSS, Highlight, IntersectionObserver, performance */
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import FindBar from '@/components/common/FindBar.vue'
import { useFindKey } from '@/composables/useFindKey.js'
import { bookmarksOf, openPdf } from '@/files/pdf.js'
import { matchesIn, pageTextOf, patternOf, placeOf } from '@/files/pdfFind.js'
import { REST, placeAmong, placeFollower, placeIn } from '@/utils/contents.js'
import { isTextField } from '@/utils/focus.js'

/**
 * A PDF as its pages and nothing else: no toolbar, no side pane, no print
 * button, only a minus and a plus over the pages' corner for their size. The
 * pages are stacked, drawn with pdf.js as they scroll into view and let go
 * again as they scroll out, so an eight-hundred-page dissertation costs what
 * the pages on screen cost. Over each drawn page sits pdf.js's text layer, so
 * a passage can be selected and copied into the chat.
 *
 * Their size is the zoom, a part of the size the file gives its pages, which
 * is the size they print at: 1 shows a page as large as the paper. A file
 * opens at its panel's width, or at that size where the panel is wider, and
 * stays at whatever size it is given while the panel is resized around it.
 *
 * The file's bookmarks are read once it is open and handed up (`outline`),
 * for the contents under the outline to list; `showBookmark` goes to one,
 * and `place` says which of them the reader is under as the pages scroll.
 *
 * Only the pages near the screen are in the page, so the browser's own find
 * sees little of the file, and the view has one of its own (`files/pdfFind`):
 * every page's text is read the first time the find is opened, from the page
 * the reader is on round to the one before it, and what is found is marked
 * over the pages drawn, as highlights on their text layers.
 *
 * The browser's own viewer would have done this for no code, but it brings
 * its whole interface along and takes no instruction to leave it behind
 * outside Chrome. WebKitGTK, on the desktop later, has no viewer at all.
 *
 * A view is made each time its tab comes forward, so it starts where the
 * last one over the file was left (`startAt`), at the size it was left at,
 * and says where it is as it goes (`scroll`).
 *
 * @typedef {import('@/composables/useFileView.js').PagePlace} PagePlace
 *
 * @typedef {Object} Props
 * @property {Blob} blob - The file
 * @property {PagePlace|null} [startAt] - Where to start, as `scroll()` left it
 * @property {boolean} [caret] - Whether to take the focus on opening
 */
const props = defineProps({
  blob: { type: Blob, required: true },
  startAt: { type: Object, default: null },
  caret: { type: Boolean, default: true },
})

/**
 * `outline`: the file's bookmarks, once read, in its outline's order.
 * `place`: the index of the bookmark the reader is under, or -1 above the first.
 */
const emit = defineEmits(['outline', 'place'])

/**
 * One page's place on the stack: its size at the current zoom, and what is
 * drawn on it.
 *
 * @typedef {Object} Sheet
 * @property {number} number - Counted from one
 * @property {number} width - CSS pixels, at the current zoom
 * @property {number} height
 * @property {number} ratio - height / width, from the page itself
 * @property {HTMLElement|null} el
 * @property {{cancel(): void}|null} drawing - The render in flight, if any
 * @property {{cancel(): void}|null} text - The text layer in flight, if any
 * @property {HTMLElement[]|null} runs - The text layer's elements once it is
 *   drawn, one for each run of the page's text, in the page's order
 * @property {boolean} drawn
 */

/** How far off screen a page is drawn ahead of time: one screen either way. */
const AHEAD = '100% 0px'

/** CSS pixels to a point, the file's unit: a point is 1/72 inch, a CSS pixel 1/96. */
const PIXELS_PER_POINT = 96 / 72

/** The zooms the minus and the plus step through, as a browser's do. */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]
const LEAST = ZOOMS[0]
const MOST = ZOOMS[ZOOMS.length - 1]

/**
 * The most pixels a page's canvas is given, past which it is drawn coarser
 * and stretched to its size: a browser refuses a canvas much larger, and a
 * page zoomed in on a sharp screen would ask for several times this.
 */
const MOST_PIXELS = 2 ** 24

/** @type {import('vue').Ref<HTMLElement|null>} */
const root = ref(null)
/** @type {import('vue').Ref<HTMLElement|null>} */
const scroller = ref(null)
const stack = ref(null)
/** @type {import('vue').Ref<Sheet[]>} */
const pages = ref([])
const error = ref('')

/** @type {import('vue').ShallowRef<import('@/files/pdf.js').OpenedPdf|null>} */
const opened = shallowRef(null)
/** @type {IntersectionObserver|null} */
let watcher = null
/** @type {ResizeObserver|null} */
let sizer = null
/** The first page's width in points, which every page is laid out at. */
let pointsWide = 0
/**
 * How large the pages are: a part of the size the file gives them, which is
 * the size they print at.
 */
const zoom = ref(1)
/** The zoom is the file's or the writer's, not a stand-in until the panel has a width. */
let zoomChosen = false
let gone = false
/** Aborted as the view goes, for what is read apart from it to stop. */
const leaving = new AbortController()

/** @param {Sheet} page @param {any} el */
const sheet = (page, el) => {
  if (page.el === el) return
  if (page.el && watcher) watcher.unobserve(page.el)
  page.el = el
  if (el && watcher) watcher.observe(el)
}

/** The width the panel has for a page: its own, less the gutters. */
const widthNow = () => {
  const panel = scroller.value
  if (!panel) return 0
  return Math.max(0, Math.floor(panel.clientWidth - 32))
}

/**
 * The zoom a file opens at: the panel's width, and no more than the page's
 * own size. Null while the panel has no width to fit.
 *
 * @returns {number|null}
 */
const fitting = () => {
  const room = widthNow()
  if (!room || !pointsWide) return null
  return Math.min(1, Math.max(LEAST, room / (pointsWide * PIXELS_PER_POINT)))
}

/** Lay the pages out at the zoom, without drawing any. */
const layout = () => {
  const width = Math.round(pointsWide * zoom.value * PIXELS_PER_POINT)
  for (const page of pages.value) {
    page.width = width
    page.height = Math.round(width * page.ratio)
  }
}

/** Open the file and set up a sheet for each page, sized from the first. */
const open = async () => {
  const pdf = await openPdf(await props.blob.arrayBuffer(), { fonts: true })
  if (gone) return void pdf.close()
  opened.value = pdf
  const first = await pdf.document.getPage(1)
  const { width, height } = first.getViewport({ scale: 1 })
  const ratio = height / width
  pointsWide = width
  const [, bottom, , top] = first.view
  // A page turned on its side measures its heights across, and a bookmark
  // on one goes to the top of its page.
  unit = first.rotate % 180 === 0 && top > bottom ? { bottom, height: top - bottom } : null
  first.cleanup()
  /** @type {Sheet[]} */
  const sheets = []
  for (let number = 1; number <= pdf.document.numPages; number++) {
    sheets.push({
      number,
      width: 0,
      height: 0,
      ratio,
      el: null,
      drawing: null,
      text: null,
      runs: null,
      drawn: false,
    })
  }
  pages.value = sheets
  texts = sheets.map(() => null)
  found = sheets.map(() => [])
  const kept = props.startAt?.zoom
  const chosen = Number.isFinite(kept) && kept > 0 ? kept : fitting()
  zoomChosen = chosen !== null
  zoom.value = Math.min(MOST, Math.max(LEAST, chosen ?? 1))
  layout()
}

/** Draw a page at the current fit, and its text over it. */
const draw = async page => {
  const pdf = opened.value
  if (!pdf || !page.el || page.drawn || page.drawing) return
  const canvas = page.el.querySelector('canvas')
  const layer = page.el.querySelector('.textLayer')
  if (!canvas || !layer) return

  const source = await pdf.document.getPage(page.number)
  if (gone || page.el === null) return
  const base = source.getViewport({ scale: 1 })
  // A page of another size than the first takes its own; the stack shifts a
  // little, which is better than a page drawn squashed.
  const ratio = base.height / base.width
  if (Math.abs(ratio - page.ratio) > 0.001) {
    page.ratio = ratio
    page.height = Math.round(page.width * ratio)
  }
  const scale = page.width / base.width
  const viewport = source.getViewport({ scale })
  const context = canvas.getContext('2d')
  if (!context) return
  const dpr = window.devicePixelRatio || 1
  const sharp = Math.min(dpr, Math.sqrt(MOST_PIXELS / (viewport.width * viewport.height)))
  canvas.width = Math.floor(viewport.width * sharp)
  canvas.height = Math.floor(viewport.height * sharp)

  const task = source.render({
    canvasContext: context,
    viewport,
    transform: sharp === 1 ? undefined : [sharp, 0, 0, sharp, 0, 0],
  })
  // Kept raw: pdf.js's classes have private fields, which a reactive proxy cannot reach.
  page.drawing = markRaw(task)
  layer.replaceChildren()
  layer.style.setProperty('--scale-factor', String(scale))
  const text = new pdf.lib.TextLayer({
    textContentSource: source.streamTextContent(),
    container: layer,
    viewport,
  })
  page.text = markRaw(text)
  try {
    await Promise.all([task.promise, text.render()])
    page.drawn = true
    page.runs = markRaw(text.textDivs ?? [])
    repaint()
  } catch (failure) {
    // A cancelled draw is the page scrolling away, not a fault.
    if (!/cancel|abort/i.test(String(failure?.name || failure))) console.error(failure)
  } finally {
    if (page.drawing === task) page.drawing = null
    if (page.text === text) page.text = null
  }
}

/** Let a page's drawing go, so it can be drawn again or forgotten. */
const clear = page => {
  page.drawing?.cancel()
  page.text?.cancel()
  page.drawing = null
  page.text = null
  page.drawn = false
  if (page.runs) repaint()
  page.runs = null
  const canvas = page.el?.querySelector('canvas')
  if (canvas) {
    canvas.width = 0
    canvas.height = 0
  }
  page.el?.querySelector('.textLayer')?.replaceChildren()
}

/** Watch the pages come and go, drawing and clearing as they do. */
const watchPages = () => {
  if (typeof IntersectionObserver === 'undefined') {
    // Nowhere to watch from — under test — so every page is drawn.
    for (const page of pages.value) draw(page)
    return
  }
  watcher = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        const page = pages.value.find(candidate => candidate.el === entry.target)
        if (!page) continue
        if (entry.isIntersecting) draw(page)
        else clear(page)
      }
    },
    { root: scroller.value, rootMargin: AHEAD }
  )
  for (const page of pages.value) if (page.el) watcher.observe(page.el)
}

/**
 * Draw the pages at another size, keeping what is in the middle of the panel
 * where it is.
 *
 * @param {number} next - The zoom
 */
const zoomTo = async next => {
  const panel = scroller.value
  zoomChosen = true
  sizer?.disconnect()
  sizer = null
  if (!panel || !opened.value || next === zoom.value) return
  const box = panel.getBoundingClientRect()
  const middle = placeAt(box.top + panel.clientHeight / 2)
  const across =
    panel.scrollWidth > 0 ? (panel.scrollLeft + panel.clientWidth / 2) / panel.scrollWidth : 0.5
  for (const page of pages.value) clear(page)
  zoom.value = next
  layout()
  await nextTick()
  if (gone) return
  panel.scrollLeft = across * panel.scrollWidth - panel.clientWidth / 2
  if (middle) {
    wanted = { number: middle.page, down: middle.down, rest: panel.clientHeight / 2, mark: -1 }
    showWanted()
  }
  // Watched afresh, so the pages on screen are drawn at the new size.
  for (const page of pages.value) {
    if (!page.el || !watcher) continue
    watcher.unobserve(page.el)
    watcher.observe(page.el)
  }
}

const canZoomIn = computed(() => zoom.value < MOST)
const canZoomOut = computed(() => zoom.value > LEAST)

/** Step to the next zoom up, from wherever the zoom is between them. */
const zoomIn = () => {
  const next = ZOOMS.find(step => step > zoom.value + 0.001)
  if (next) zoomTo(next)
}

/** Step to the next zoom down. */
const zoomOut = () => {
  const next = ZOOMS.filter(step => step < zoom.value - 0.001).at(-1)
  if (next) zoomTo(next)
}

/**
 * Fit the panel's width once it has one, for a view that opened with no
 * zoom of its own in a panel that wasn't showing. From then on the pages keep
 * their size however the panel is resized.
 */
const waitForWidth = () => {
  if (zoomChosen || typeof ResizeObserver === 'undefined' || !scroller.value) return
  sizer = new ResizeObserver(() => {
    const fit = fitting()
    if (fit !== null) zoomTo(fit)
  })
  sizer.observe(scroller.value)
}

/**
 * The first page's box in the file's own units, which a bookmark's height on
 * its page is measured in; null where the heights can't be placed.
 *
 * @type {{ bottom: number, height: number }|null}
 */
let unit = null

/**
 * Where each bookmark is: its page, and how far down the page, from 0 at
 * its top to 1 at its foot.
 *
 * @type {Array<{ page: number, down: number }>}
 */
let marks = []
/** The same as one number each, growing down the file: the page and the part of it above. */
let markPlaces = /** @type {number[]} */ ([])

/**
 * The place asked for, to show once the pages are laid out: a page, how far
 * down it, how far under the panel's top to bring it, and the bookmark that
 * is there if one was gone to.
 *
 * @type {{ number: number, down: number, rest: number, mark: number }|null}
 */
let wanted = null

/** Bring the place asked for to the top of the panel, once there is one to. */
const showWanted = () => {
  if (!wanted) return
  const page = pages.value[wanted.number - 1]
  const panel = scroller.value
  if (!page?.el || !panel) return
  const { down, rest, mark } = wanted
  wanted = null
  panel.scrollTop +=
    page.el.getBoundingClientRect().top -
    panel.getBoundingClientRect().top +
    down * page.height -
    rest
  // The reader is under the bookmark gone to until they scroll away, though
  // the one after it may be on screen too.
  if (mark >= 0) following.restAt(mark)
}

/**
 * Show a page, counted from one: now, or once the file is open.
 *
 * @param {number} number
 */
const showPage = number => {
  wanted = { number, down: 0, rest: REST, mark: -1 }
  showWanted()
}

/** The bookmark asked for, to show once the bookmarks are read; -1 for none. */
let wantedMark = -1

/** Bring the bookmark asked for to the top of the panel, once it is known where it is. */
const showWantedMark = () => {
  const mark = marks[wantedMark]
  if (!mark) return
  wanted = { number: mark.page, down: mark.down, rest: REST, mark: wantedMark }
  wantedMark = -1
  showWanted()
}

/**
 * Whether the focus the view took draws no ring: it came from nowhere, as
 * when the app opens on the file, and a browser rings that as it would a
 * key's. Until the focus next leaves.
 */
const unrung = ref(false)

/**
 * Take the focus, as a text document takes the caret, so that the keys are
 * the view's: the find's among them, which goes to whichever panel has the
 * focus. Not from a field the writer is typing in.
 */
const takeFocus = () => {
  const panel = scroller.value
  if (!panel || isTextField() || document.activeElement === panel) return
  unrung.value = !document.activeElement || document.activeElement === document.body
  panel.focus({ preventScroll: true })
}

/**
 * Show a bookmark, by its place in the outline handed up: now, or once the
 * file is open and its bookmarks are read.
 *
 * @param {number} index
 */
const showBookmark = index => {
  wantedMark = index
  showWantedMark()
  takeFocus()
}

/**
 * Where a page's top is in the window.
 *
 * @param {number} at - The page's place in the file
 */
const topOf = at => pages.value[at]?.el?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY

/** The view has gone to where it starts, and what it says of its place is its own. */
let started = false

/**
 * Start where the last view over the file was left, exactly, unless a place
 * was asked for since: a bookmark, a page, a match.
 */
const startWhereLeft = () => {
  const left = props.startAt
  if (!wanted && left && pages.value[left.page - 1] && Number.isFinite(left.down)) {
    wanted = { number: left.page, down: left.down, rest: 0, mark: -1 }
  }
  showWanted()
  started = true
}

/**
 * The page at a line across the window, and how far down it the line is.
 *
 * @param {number} line
 * @returns {{ page: number, down: number }|null}
 */
const placeAt = line => {
  const at = Math.max(0, placeAmong(pages.value.length, topOf, line))
  const sheet = pages.value[at]
  if (!sheet?.el || sheet.height <= 0) return null
  return { page: sheet.number, down: (line - topOf(at)) / sheet.height }
}

/**
 * Where the view is scrolled to, for the next view over the file to start
 * at: the page at the panel's top and how far down it, not an offset, and
 * the zoom.
 *
 * @returns {PagePlace|null} Null where there is no saying: before the view
 *   has gone to where it starts, or while it is hidden
 */
const scroll = () => {
  const panel = scroller.value
  if (!started || !panel || panel.clientHeight === 0) return null
  const place = placeAt(panel.getBoundingClientRect().top)
  return place && { ...place, zoom: zoom.value }
}

/**
 * Hands up which bookmark the reader is under as the pages scroll: the last
 * one above a line near the top of the panel.
 */
const following = placeFollower({
  scroller: () => scroller.value,
  under: line => {
    if (marks.length === 0) return null
    const sheets = pages.value
    const under = placeAmong(sheets.length, topOf, line)
    if (under < 0) return -1
    const sheet = sheets[under]
    const down =
      sheet.height > 0 ? Math.min(1, Math.max(0, (line - topOf(under)) / sheet.height)) : 0
    return placeIn(markPlaces, sheet.number + down)
  },
  tell: index => emit('place', index),
})

/**
 * Read the file's bookmarks and hand them up, each placed on its page.
 * Apart from the pages and by a worker of their own (`bookmarksOf`), so the
 * pages show without waiting for them, whatever the file says of them.
 */
const readOutline = async () => {
  const outline = await bookmarksOf(await props.blob.arrayBuffer(), { signal: leaving.signal })
  if (gone) return
  const box = unit
  marks = outline.map(({ page, top }) => {
    const down = top === null || !box ? 0 : 1 - (top - box.bottom) / box.height
    // On its page whatever it says, and at the top of it where the file's
    // numbers are no numbers: its own height, or its first page's.
    return { page, down: Number.isFinite(down) ? Math.min(1, Math.max(0, down)) : 0 }
  })
  markPlaces = marks.map(mark => mark.page + mark.down)
  emit('outline', outline)
  showWantedMark()
  following.moved()
}

/** The find's bar is showing. */
const finding = ref(false)
const query = ref('')
const matchCase = ref(false)
const wholeWord = ref(false)
/** How many matches there are, in the pages read so far. */
const count = ref(0)
/** Which of them the reader is on, counted through the file, or -1 for none. */
const current = ref(-1)
/** Whether the pages' text is still being read. */
const reading = ref(false)
/** @type {import('vue').Ref<{ focus: () => void }|null>} */
const findBar = ref(null)

/**
 * Each page's text as the find looks in it, by the page's place in the file;
 * null until it is read.
 *
 * @type {Array<import('@/files/pdfFind.js').PageText|null>}
 */
let texts = []
/** What the query finds on each page read. @type {import('@/editor/search.js').Match[][]} */
let found = []
/** The query as a pattern, while the find is looking for one. @type {RegExp|null} */
let pattern = null
/**
 * The match the reader is on: its page, by its place in the file, and which
 * of the page's matches it is.
 *
 * @type {{ page: number, index: number }|null}
 */
let on = null
/**
 * Where a search starts: a page, and how far into its text, or which of its
 * matches.
 *
 * @type {{ page: number, from?: number, nth?: number }}
 */
let start = { page: 0, from: 0 }
/** When a match was last gone to, in the page's own time. */
let wentAt = 0
/**
 * How long after going to a match it is still brought into sight, in ms: its
 * page is drawn a moment after it is gone to, and may be another height than
 * it was laid out at.
 */
const SETTLE_MS = 1000

/** What the highlights over the pages are called (see the styles below). */
const FOUND = 'pdf-find-match'
const ON = 'pdf-find-match-current'

/** The page's highlight registry, where there is one. */
const registry = () =>
  typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined'
    ? CSS.highlights
    : null

/** A page with nothing on it to find: one that couldn't be read. */
const NO_TEXT = pageTextOf([])

/** The page at the top of the panel, by its place in the file. */
const pageShowing = () => {
  const panel = scroller.value
  if (!panel) return 0
  return Math.max(0, placeAmong(pages.value.length, topOf, panel.getBoundingClientRect().top + 1))
}

/**
 * Read every page's text, from one page round to the one before it, once.
 * What the query finds is counted page by page as they are read.
 *
 * @param {number} from - The page to start with, by its place in the file
 */
const readTexts = async from => {
  const pdf = opened.value
  if (!pdf || reading.value || texts.every(Boolean)) return
  reading.value = true
  const total = texts.length
  for (let step = 0; step < total; step++) {
    const at = (from + step) % total
    if (texts[at]) continue
    let text = NO_TEXT
    try {
      const source = await pdf.document.getPage(at + 1)
      const viewport = source.getViewport({ scale: 1 })
      const content = await source.getTextContent()
      text = pageTextOf(/** @type {any[]} */ (content.items), item => {
        // Where the run's line is, as the page is drawn: turned, if it is turned.
        const [, down] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
        return viewport.height > 0 ? Math.min(1, Math.max(0, down / viewport.height)) : 0
      })
    } catch (failure) {
      if (!gone) console.error(failure)
    }
    if (gone) return
    texts[at] = text
    if (!pattern) continue
    found[at] = matchesIn(text, pattern)
    pick()
    tally()
    if (found[at].length > 0 && pages.value[at].runs) repaint()
  }
  reading.value = false
}

/** Count the matches, and which of them the reader is on. */
const tally = () => {
  let total = 0
  let number = -1
  found.forEach((list, at) => {
    if (on?.page === at) number = total + on.index
    total += list.length
  })
  count.value = total
  current.value = number
}

/**
 * Choose the match the reader is on, if none is: the first from where the
 * search starts, round the file's end to where it started. Not while a page
 * on the way is still to be read, since what it holds would come first.
 */
const pick = () => {
  const total = texts.length
  if (on || !pattern || total === 0) return
  for (let step = 0; step <= total; step++) {
    const at = (start.page + step) % total
    if (!texts[at]) return
    const list = found[at]
    let index = 0
    if (step === 0) {
      const { from = 0, nth } = start
      index =
        nth === undefined
          ? list.findIndex(match => match.from >= from)
          : Math.min(nth, list.length - 1)
    }
    if (index < 0 || index >= list.length) continue
    on = { page: at, index }
    show()
    return
  }
}

/** Find the query in the pages read, and go to the first match from where the search starts. */
const search = () => {
  pattern = finding.value
    ? patternOf(query.value, { matchCase: matchCase.value, wholeWord: wholeWord.value })
    : null
  const looked = pattern
  found = texts.map(text => (text && looked ? matchesIn(text, looked) : []))
  on = null
  pick()
  tally()
  repaint()
}

/**
 * Look for something, from the match the reader is on: as the query grows
 * letter by letter the match stays theirs for as long as it still matches.
 * With no match, from the page they are on.
 *
 * @param {string} text
 */
const lookFor = text => {
  query.value = text
  const match = on && found[on.page]?.[on.index]
  start = on && match ? { page: on.page, from: match.from } : { page: pageShowing(), from: 0 }
  search()
}

/**
 * Look for the same thing another way.
 * @param {{matchCase?: boolean, wholeWord?: boolean}} change
 */
const refine = change => {
  if ('matchCase' in change) matchCase.value = !!change.matchCase
  if ('wholeWord' in change) wholeWord.value = !!change.wholeWord
  lookFor(query.value)
}

/**
 * Go to the next match, or the one before, round the file's ends.
 *
 * @param {1|-1} by
 */
const step = by => {
  if (!on) return
  const total = found.length
  let { page, index } = on
  index += by
  // Off its page's end: on to the nearest page that way with a match.
  for (let turns = 0; (index < 0 || index >= found[page].length) && turns < total; turns++) {
    page = (page + by + total) % total
    index = by > 0 ? 0 : found[page].length - 1
  }
  if (index < 0 || index >= found[page].length) return
  on = { page, index }
  tally()
  repaint()
  show()
}

/**
 * Bring the match the reader is on into sight, from where its line is on
 * its page: the page itself may not be drawn yet.
 */
const show = () => {
  const panel = scroller.value
  const page = on && pages.value[on.page]
  const text = on && texts[on.page]
  if (!on || !panel || !page?.el || !text) return
  const place = placeOf(text, found[on.page][on.index])
  wentAt = performance.now()
  const box = panel.getBoundingClientRect()
  const at = page.el.getBoundingClientRect().top - box.top + (place?.down ?? 0) * page.height
  const margin = Math.min(48, box.height / 4)
  if (at >= margin && at <= box.height - margin) return
  panel.scrollTop += at - box.height / 3
}

/**
 * Bring a match drawn into sight, if it isn't.
 *
 * @param {Range} range
 */
const reveal = range => {
  const panel = scroller.value
  if (!panel) return
  const rect = range.getBoundingClientRect()
  const box = panel.getBoundingClientRect()
  const margin = Math.min(48, box.height / 4)
  if (rect.top >= box.top + margin && rect.bottom <= box.bottom - margin) return
  panel.scrollTop += rect.top - box.top - box.height / 3
}

/**
 * A match on a page that is drawn, as a range over the page's text layer.
 *
 * @param {number} at - The page's place in the file
 * @param {number} index - Which of the page's matches
 * @returns {Range|null} Null where the page isn't drawn
 */
const rangeOf = (at, index) => {
  const runs = pages.value[at]?.runs
  const text = texts[at]
  const place = text && found[at]?.[index] ? placeOf(text, found[at][index]) : null
  const first = place && runs?.[place.from.run]?.firstChild
  const last = place && runs?.[place.to.run]?.firstChild
  if (!place || !first || !last) return null
  const range = document.createRange()
  range.setStart(first, Math.min(place.from.offset, first.nodeValue?.length ?? 0))
  range.setEnd(last, Math.min(place.to.offset, last.nodeValue?.length ?? 0))
  return range
}

/**
 * The most matches marked on a page, and the longest run of text a match is
 * marked in. A file made to can set a million characters in one run too small
 * to see, and a browser marking thousands of matches in it does not survive.
 * Past these a match is still counted and gone to; it is only not marked.
 */
const MOST_MARKS = 2000
const LONGEST_RUN = 2000

/** @param {Range} range */
const markable = range =>
  (range.startContainer.nodeValue?.length ?? 0) <= LONGEST_RUN &&
  (range.endContainer.nodeValue?.length ?? 0) <= LONGEST_RUN

/** Mark every match on the pages drawn, and the one the reader is on apart. */
const paint = () => {
  const highlights = registry()
  if (!finding.value || !pattern) {
    highlights?.delete(FOUND)
    highlights?.delete(ON)
    return
  }
  const now = on ? rangeOf(on.page, on.index) : null
  if (now && performance.now() - wentAt < SETTLE_MS) reveal(now)
  if (!highlights) return
  const all = new Highlight()
  pages.value.forEach((page, at) => {
    if (!page.runs) return
    let marked = 0
    for (let index = 0; index < found[at].length && marked < MOST_MARKS; index++) {
      const range = rangeOf(at, index)
      if (!range || !markable(range)) continue
      all.add(range)
      marked++
    }
  })
  highlights.set(FOUND, all)
  if (now && markable(now)) highlights.set(ON, new Highlight(now))
  else highlights.delete(ON)
}

/** A painting is on its way. */
let painting = false

/** Paint once what has changed is in the page, however much of it changed. */
const repaint = () => {
  if (painting) return
  painting = true
  nextTick(() => {
    painting = false
    if (!gone) paint()
  })
}

/**
 * What is selected among the pages, if it is a few words on one line.
 *
 * @returns {string}
 */
const selectedWords = () => {
  const selection = window.getSelection?.()
  const anchor = selection?.anchorNode
  if (!selection || !anchor || !scroller.value?.contains(anchor)) return ''
  const selected = selection.toString()
  return selected && !selected.includes('\n') && selected.length <= 200 ? selected : ''
}

/**
 * Open the find, or go back to it, looking for what is selected if that is a
 * few words on one line, and otherwise for what was looked for last.
 *
 * @returns {boolean} False before the file is open
 */
const openFind = () => {
  if (!opened.value) return false
  const selected = selectedWords()
  if (selected) query.value = selected
  // A match the reader has scrolled away from is theirs no longer.
  const box = scroller.value?.getBoundingClientRect()
  const sheet = on && pages.value[on.page]?.el?.getBoundingClientRect()
  if (!box || !sheet || sheet.bottom < box.top || sheet.top > box.bottom) on = null
  finding.value = true
  readTexts(pageShowing())
  lookFor(query.value)
  nextTick(() => findBar.value?.focus())
  return true
}

/**
 * Put the find away, leaving the match the reader was on selected, and the
 * keys with the pages.
 */
const closeFind = () => {
  if (!finding.value) return
  const range = on ? rangeOf(on.page, on.index) : null
  finding.value = false
  pattern = null
  paint()
  if (range) {
    const selection = window.getSelection?.()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }
  scroller.value?.focus({ preventScroll: true })
}

/**
 * A match picked elsewhere, waiting for the file to be open.
 *
 * @type {{ text: string, options: import('@/editor/search.js').SearchOptions, page: number, nth: number }|null}
 */
let asked = null

/** Open the find on the match asked for, once the file is open. */
const showAsked = () => {
  const total = pages.value.length
  if (!asked || !opened.value || total === 0) return
  const { text, options, page, nth } = asked
  asked = null
  query.value = text
  matchCase.value = !!options.matchCase
  wholeWord.value = !!options.wholeWord
  finding.value = true
  start = { page: Math.min(Math.max(page, 0), total - 1), nth }
  readTexts(start.page)
  search()
}

/**
 * Open the find on a match picked elsewhere, the project's search: on its
 * page, which shows at once, and on the match once the page's text is read.
 * The focus stays where it is.
 *
 * @param {string} text
 * @param {import('@/editor/search.js').SearchOptions} options
 * @param {number} number - The match's page, counted from one
 * @param {number} nth - How many of the page's matches come before it
 */
const showMatch = (text, options, number, nth) => {
  showPage(number)
  asked = { text, options, page: number - 1, nth }
  showAsked()
}

useFindKey(() => root.value, openFind)
defineExpose({ showPage, showBookmark, openFind, showMatch, scroll })

onMounted(async () => {
  // At once, as a text document takes the caret: later, once the file is
  // open, it would be taken from whatever the writer had gone on to.
  if (props.caret) takeFocus()
  try {
    await open()
  } catch (failure) {
    error.value = 'This PDF could not be opened.'
    console.error(failure)
    return
  }
  if (gone) return
  readOutline().catch(failure => console.error(failure))
  scroller.value?.addEventListener('scroll', following.moved, { passive: true })
  waitForWidth()
  // The sheets are in the DOM once Vue has drawn the list.
  await new Promise(resolve => requestAnimationFrame(resolve))
  if (gone) return
  startWhereLeft()
  watchPages()
  showAsked()
})

onBeforeUnmount(() => {
  gone = true
  leaving.abort()
  scroller.value?.removeEventListener('scroll', following.moved)
  following.stop()
  watcher?.disconnect()
  sizer?.disconnect()
  for (const page of pages.value) clear(page)
  registry()?.delete(FOUND)
  registry()?.delete(ON)
  // Let go of what the find read: whatever outlives the view holds none of it.
  texts = []
  found = []
  pattern = null
  on = null
  opened.value?.close()
  opened.value = null
})
</script>

<style>
/* pdf.js's text layer, as its own stylesheet lays it out: transparent text
   placed over the drawing, sized by the page's scale, selectable. */
.pdf-view .textLayer {
  --user-unit: 1;
  --total-scale-factor: calc(var(--scale-factor) * var(--user-unit));
  --min-font-size: 1;
  --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
  --min-font-size-inv: calc(1 / var(--min-font-size));
  color-scheme: only light;
  position: absolute;
  text-align: initial;
  inset: 0;
  overflow: clip;
  opacity: 1;
  line-height: 1;
  letter-spacing: normal;
  word-spacing: normal;
  text-size-adjust: none;
  forced-color-adjust: none;
  transform-origin: 0 0;
  caret-color: CanvasText;
  z-index: 0;
}
.pdf-view .textLayer :is(span, br) {
  color: transparent;
  position: absolute;
  white-space: pre;
  cursor: text;
  transform-origin: 0% 0%;
  user-select: text;
}
.pdf-view .textLayer > :not(.markedContent),
.pdf-view .textLayer .markedContent span:not(.markedContent) {
  z-index: 1;
  --font-height: 0;
  font-size: calc(var(--text-scale-factor) * var(--font-height));
  --scale-x: 1;
  --rotate: 0deg;
  transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
}
.pdf-view .textLayer .markedContent {
  display: contents;
}
.pdf-view .textLayer span[role='img'] {
  user-select: none;
  cursor: default;
}
.pdf-view .textLayer ::selection {
  background: rgb(0 0 255 / 0.25);
}
.pdf-view .textLayer br::selection {
  background: transparent;
}
.pdf-view .textLayer .endOfContent {
  display: block;
  position: absolute;
  inset: 100% 0 0;
  z-index: 0;
  cursor: default;
  user-select: none;
}
.pdf-view .textLayer.selecting .endOfContent {
  top: 0;
}
/* What the find matched, over the page's own text, and the match the reader
   is on, stronger: the colours the editor's find marks in. A rule each,
   since a browser without highlights throws out a rule that names one. */
::highlight(pdf-find-match) {
  background-color: rgb(250 204 21 / 0.4);
}
::highlight(pdf-find-match-current) {
  background-color: rgb(249 115 22 / 0.6);
}
</style>
