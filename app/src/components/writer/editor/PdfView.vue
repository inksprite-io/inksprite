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
           Escape among them is heard. No ring, as a text document has none. -->
      <div
        ref="scroller"
        class="h-full w-full overflow-auto touch-pan-x touch-pan-y outline-none"
        tabindex="0"
        role="region"
        :aria-label="label || 'PDF'"
        data-pdf-view
      >
        <div v-if="error" class="h-full flex items-center justify-center px-4 text-center">
          <p class="text-surface-500 dark:text-surface-400" data-pdf-error>{{ error }}</p>
        </div>
        <!-- As wide as the widest page, so a page wider than the panel
             scrolls across rather than losing its left side. In the middle
             of the panel until the panel is resized, and then where they
             were, or as near as shows them whole (`holdPlace`). -->
        <div
          v-else
          ref="stack"
          class="flex flex-col gap-4 w-max min-w-full"
          :class="side ? 'items-start py-4' : 'items-center p-4'"
          :style="
            side ? { paddingLeft: `${side.lead}px`, paddingRight: `${side.trail}px` } : undefined
          "
        >
          <div
            v-for="page in pages"
            :key="page.number"
            :ref="el => sheet(page, el)"
            class="relative bg-white shadow-md"
            :style="{ width: `${page.width}px`, height: `${page.height}px` }"
            :data-pdf-page="page.number"
            role="group"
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
          v-tooltip.bottom="'Zoom out'"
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
          v-tooltip.bottom="'Zoom in'"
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
        <Button
          v-tooltip.bottom="'Fit to width'"
          severity="secondary"
          text
          rounded
          size="small"
          aria-label="Fit to width"
          data-pdf-fit
          @click="fitWidth"
        >
          <template #icon>
            <FitWidthIcon :size="14" class="shrink-0" />
          </template>
        </Button>
      </div>
    </div>
  </div>
</template>

<script setup>
/* global AbortController, Blob, CSS, Highlight, IntersectionObserver, performance */
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import FindBar from '@/components/common/FindBar.vue'
import FitWidthIcon from '@/components/icons/FitWidthIcon.vue'
import { useFindKey } from '@/composables/useFindKey.js'
import { useLastFind } from '@/composables/useLastFind.js'
import { useZoomKeys } from '@/composables/useZoomKeys.js'
import { bookmarksOf, openPdf } from '@/files/pdf.js'
import { matchesIn, pageTextOf, patternOf, placeOf } from '@/files/pdfFind.js'
import { REST, placeAmong, placeFollower, placeIn } from '@/utils/contents.js'
import { isTextField } from '@/utils/focus.js'

/**
 * A PDF as its pages and nothing else: no toolbar, no side pane, no print
 * button, only a minus, a plus and Fit over the pages' corner for their size. The
 * pages are stacked, drawn with pdf.js as they scroll into view and let go
 * again as they scroll out, so an eight-hundred-page dissertation costs what
 * the pages on screen cost. Over each drawn page sits pdf.js's text layer, so
 * a passage can be selected and copied into the chat.
 *
 * Their size is the zoom, a part of the size the file gives its pages, which
 * is the size they print at: 1 shows a page as large as the paper. A file
 * opens at its panel's width, or at that size where the panel is wider, and
 * stays at whatever size it is given while the panel is resized around it;
 * Fit makes it the panel's width again, however wide that is. The pages stay
 * where they are on the screen as the panel is resized, too: a panel dragged
 * beside them slides over them rather than pushing them across, and what goes
 * under its edge is scrolled to; pages that fit the panel whole are kept in
 * view when the window or the chat changes it. A zoom, or Fit, puts them back
 * in the middle.
 * Besides the buttons, the zoom keys change it while the writer is in the
 * pages (`useZoomKeys`), Command-0 to the paper's size, and so does a pinch,
 * on a trackpad or a touch screen, or Control and the wheel, about the point
 * pinched. A page changing size keeps what is drawn on it, stretched, and is
 * drawn again at its new size once the zoom has stopped changing, so a pinch
 * is drawn once, at its end; the text over it follows at once.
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
  /** What a screen reader calls the pages: the file's name. */
  label: { type: String, default: '' },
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
 * @property {number} points - The page's own width, in points
 * @property {{cancel(): void}|null} drawing - The render in flight, if any
 * @property {number} drawingAt - The width it is being drawn at, or 0
 * @property {number} drawnAt - The width it was last drawn at, or 0 for not
 *   drawn: at any other, what is drawn is stretched to the page's size
 * @property {any} text - pdf.js's text layer over the page, from its first
 *   drawing until it is cleared
 * @property {HTMLElement[]|null} runs - The text layer's elements once it is
 *   drawn, one for each run of the page's text, in the page's order
 */

/** How far off screen a page is drawn ahead of time: one screen either way. */
const AHEAD = '100% 0px'

/** The room either side of the pages, in CSS pixels: the stack's padding. */
const GUTTER = 16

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

/**
 * The most pixels the pages near the screen are given together, past which
 * each is drawn coarser: four times a page's most, about 270 MB. Short, wide
 * pages zoomed in are many on and near the screen at once, each as large as
 * a page can be.
 */
const MOST_PIXELS_NEAR = 2 ** 26

/**
 * How long after the zoom last changed the pages are drawn again at their
 * new size, in ms: long enough for a pinch to be drawn once, at its end.
 */
const REDRAW_MS = 150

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
/** The pages on screen, or near enough to it to be drawn. @type {Set<Sheet>} */
const near = new Set()
/** The redraw waiting for the zoom to stop changing, if one is. */
let redrawTimer = 0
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
/**
 * Where the pages are held across the panel: the room left of them and right
 * of them, or null for the middle.
 *
 * @type {import('vue').Ref<{lead: number, trail: number}|null>}
 */
const side = ref(null)
/** The pages' left edge in the window, where they are held as the panel is resized. */
let anchor = /** @type {number|null} */ (null)
/** The panel's left edge and width when the pages were last put there. */
let held = { left: 0, width: 0 }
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
  return Math.max(0, Math.floor(panel.clientWidth - 2 * GUTTER))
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
    // The text over a page drawn follows at once, as the drawing stretches.
    textLayerOf(page)?.style.setProperty('--scale-factor', String(width / page.points))
  }
}

/** @param {Sheet} page @returns {HTMLElement|null} */
const textLayerOf = page => page.el?.querySelector('.textLayer') ?? null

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
      points: width,
      drawing: null,
      drawingAt: 0,
      drawnAt: 0,
      text: null,
      runs: null,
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

/**
 * How many canvas pixels a page is drawn with to each CSS pixel: the
 * screen's own, unless that would pass the most a page is given, or the
 * most the pages near the screen are given together, as large as they are.
 *
 * @param {Sheet} page
 * @param {number} area - The page's, in CSS pixels
 * @returns {number}
 */
const sharpness = (page, area) => {
  let together = area
  for (const other of near) if (other !== page) together += other.width * other.height
  return Math.min(
    window.devicePixelRatio || 1,
    Math.sqrt(MOST_PIXELS / area),
    Math.sqrt(MOST_PIXELS_NEAR / together)
  )
}

/**
 * Draw a page at its size, and lay its text over it the first time. It is
 * drawn apart and put on the page once done, so that until then the page
 * keeps what it had, stretched to its new size. A drawing at another size
 * still going is let go, as it is when the page is back at the size it is
 * drawn at.
 *
 * @param {Sheet} page
 */
const draw = async page => {
  const pdf = opened.value
  const width = page.width
  if (!pdf || !page.el || !width || page.drawingAt === width) return
  page.drawing?.cancel()
  page.drawing = null
  page.drawingAt = 0
  if (page.drawnAt === width) return
  page.drawingAt = width

  const source = await pdf.document.getPage(page.number)
  // Cleared, or drawn at another size, meanwhile.
  if (gone || page.el === null || page.drawingAt !== width) return
  const base = source.getViewport({ scale: 1 })
  page.points = base.width
  // A page of another size than the first takes its own; the stack shifts a
  // little, which is better than a page drawn squashed.
  const ratio = base.height / base.width
  if (Math.abs(ratio - page.ratio) > 0.001) {
    page.ratio = ratio
    page.height = Math.round(width * ratio)
  }
  const scale = width / base.width
  const viewport = source.getViewport({ scale })
  const sharp = sharpness(page, viewport.width * viewport.height)
  const apart = document.createElement('canvas')
  apart.width = Math.floor(viewport.width * sharp)
  apart.height = Math.floor(viewport.height * sharp)
  const canvas = page.el.querySelector('canvas')
  const layer = textLayerOf(page)
  const context = apart.getContext('2d')
  if (!canvas || !layer || !context) {
    page.drawingAt = 0
    return
  }

  const task = source.render({
    canvasContext: context,
    viewport,
    transform: sharp === 1 ? undefined : [sharp, 0, 0, sharp, 0, 0],
  })
  // Kept raw: pdf.js's classes have private fields, which a reactive proxy cannot reach.
  page.drawing = markRaw(task)
  layer.style.setProperty('--scale-factor', String(scale))
  if (!page.text) layText(pdf, page, source, layer, viewport)
  // Laid out already: measured again at the new size, which it was stretched to.
  else if (page.runs) page.text.update({ viewport })
  try {
    await task.promise
    const shown = canvas.getContext('2d')
    if (!shown) return
    canvas.width = apart.width
    canvas.height = apart.height
    shown.drawImage(apart, 0, 0)
    page.drawnAt = width
  } catch (failure) {
    // A cancelled draw is the page scrolling away, or zoomed again, not a fault.
    if (!/cancel|abort/i.test(String(failure?.name || failure))) console.error(failure)
  } finally {
    if (page.drawing === task) {
      page.drawing = null
      page.drawingAt = 0
    }
    apart.width = 0
    apart.height = 0
  }
}

/**
 * Lay a page's text over it, for selecting and for the find, kept until the
 * page is cleared, whatever size it is drawn at after.
 *
 * @param {import('@/files/pdf.js').OpenedPdf} pdf
 * @param {Sheet} page
 * @param {any} source - pdf.js's page
 * @param {HTMLElement} layer
 * @param {any} viewport
 */
const layText = (pdf, page, source, layer, viewport) => {
  layer.replaceChildren()
  const text = markRaw(
    new pdf.lib.TextLayer({
      textContentSource: source.streamTextContent(),
      container: layer,
      viewport,
    })
  )
  page.text = text
  text.render().then(
    () => {
      if (page.text !== text) return
      page.runs = markRaw(text.textDivs ?? [])
      repaint()
    },
    (/** @type {any} */ failure) => {
      if (!/cancel|abort/i.test(String(failure?.name || failure))) console.error(failure)
    }
  )
}

/**
 * Let a page's drawing go, so it can be drawn again or forgotten.
 *
 * @param {Sheet} page
 */
const clear = page => {
  page.drawing?.cancel()
  page.text?.cancel()
  page.drawing = null
  page.drawingAt = 0
  page.drawnAt = 0
  page.text = null
  if (page.runs) repaint()
  page.runs = null
  const canvas = page.el?.querySelector('canvas')
  if (canvas) {
    canvas.width = 0
    canvas.height = 0
  }
  textLayerOf(page)?.replaceChildren()
}

/** Watch the pages come and go, drawing and clearing as they do. */
const watchPages = () => {
  if (typeof IntersectionObserver === 'undefined') {
    // Nowhere to watch from — under test — so every page is drawn.
    for (const page of pages.value) {
      near.add(page)
      draw(page)
    }
    return
  }
  watcher = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        const page = pages.value.find(candidate => candidate.el === entry.target)
        if (!page) continue
        if (entry.isIntersecting) {
          near.add(page)
          // While the zoom is changing, once it stops.
          if (!redrawTimer) draw(page)
        } else {
          near.delete(page)
          clear(page)
        }
      }
    },
    { root: scroller.value, rootMargin: AHEAD }
  )
  for (const page of pages.value) if (page.el) watcher.observe(page.el)
}

/** Draw the pages near the screen at their size, once the zoom has stopped changing. */
const redrawSoon = () => {
  clearTimeout(redrawTimer)
  redrawTimer = window.setTimeout(() => {
    redrawTimer = 0
    for (const page of near) draw(page)
  }, REDRAW_MS)
}

/**
 * Make the pages another size, keeping the point at `at` where it is: the
 * middle of the panel, or where a pinch is. What is drawn is stretched to the
 * new size at once, and drawn again once the zoom stops changing.
 *
 * @param {number} next - The zoom, held between the least and the most
 * @param {{x: number, y: number}} [at] - In the window's coordinates
 */
const zoomTo = async (next, at) => {
  const panel = scroller.value
  zoomChosen = true
  const to = Math.min(MOST, Math.max(LEAST, next))
  if (!panel || !opened.value || Math.abs(to - zoom.value) < 0.0005) return
  const box = panel.getBoundingClientRect()
  const x = at?.x ?? box.left + panel.clientWidth / 2
  const y = at?.y ?? box.top + panel.clientHeight / 2
  // The point as a place on a page, which stays the same place at any size.
  const under = placeAt(y)
  const sheet = under ? pages.value[under.page - 1] : null
  const across =
    sheet?.el && sheet.width > 0 ? (x - sheet.el.getBoundingClientRect().left) / sheet.width : 0
  zoom.value = to
  side.value = null
  layout()
  redrawSoon()
  await nextTick()
  if (gone) return
  if (under && sheet?.el) {
    const now = sheet.el.getBoundingClientRect()
    panel.scrollLeft += now.left + across * sheet.width - x
    panel.scrollTop += now.top + under.down * sheet.height - y
  }
  noteAnchor()
}

/**
 * Make the pages as wide as the panel, whatever size that comes to, and put
 * them back in its middle.
 */
const fitWidth = async () => {
  const panel = scroller.value
  const room = widthNow()
  if (!panel || !room || !pointsWide) return
  await zoomTo(room / (pointsWide * PIXELS_PER_POINT))
  if (gone || !side.value) return
  // At the size already, and held off the middle by a resize.
  side.value = null
  await nextTick()
  panel.scrollLeft = 0
  noteAnchor()
}

const canZoomIn = computed(() => zoom.value < MOST)
const canZoomOut = computed(() => zoom.value > LEAST)

/**
 * Step to the next zoom up or down, from wherever the zoom is between them.
 *
 * @param {1|-1} by
 * @param {{x: number, y: number}} [at]
 */
const stepZoom = (by, at) => {
  const next =
    by > 0
      ? ZOOMS.find(step => step > zoom.value + 0.001)
      : ZOOMS.filter(step => step < zoom.value - 0.001).at(-1)
  if (next) zoomTo(next, at)
}

const zoomIn = () => stepZoom(1)
const zoomOut = () => stepZoom(-1)

useZoomKeys(
  () => root.value,
  command => {
    if (command === 'zoomIn') zoomIn()
    else if (command === 'zoomOut') zoomOut()
    else zoomTo(1)
  }
)

/** A pinch on a trackpad in Safari, which says so in gestures of its own: the zoom it started at. */
let gestureFrom = 0

/**
 * A pinch on a touch screen: the zoom it started at, how far apart the
 * fingers were then, and where their middle was last.
 *
 * @type {{ from: number, apart: number, x: number, y: number }|null}
 */
let touchPinch = null

/**
 * A pinch on a trackpad, which a browser hands the page as the wheel turned
 * with Control down, or Control and the wheel itself: by little and often
 * from a trackpad, and a step at a time from a wheel's notches.
 *
 * @param {WheelEvent} event
 */
const onWheel = event => {
  if (!event.ctrlKey || !opened.value) return
  event.preventDefault()
  if (gestureFrom) return
  const at = { x: event.clientX, y: event.clientY }
  if (event.deltaMode !== 0 || Math.abs(event.deltaY) >= 50) stepZoom(event.deltaY < 0 ? 1 : -1, at)
  else zoomTo(zoom.value * Math.exp(-event.deltaY / 100), at)
}

/** @param {any} event - Safari's GestureEvent */
const onGestureStart = event => {
  event.preventDefault()
  if (!touchPinch) gestureFrom = zoom.value
}

/** @param {any} event */
const onGestureChange = event => {
  event.preventDefault()
  if (gestureFrom && !touchPinch) {
    zoomTo(gestureFrom * event.scale, { x: event.clientX, y: event.clientY })
  }
}

/** @param {any} event */
const onGestureEnd = event => {
  event.preventDefault()
  gestureFrom = 0
}

/**
 * Two fingers' middle, and how far apart they are.
 *
 * @param {TouchEvent} event
 */
const fingers = event => {
  const [one, two] = [event.touches[0], event.touches[1]]
  return {
    x: (one.clientX + two.clientX) / 2,
    y: (one.clientY + two.clientY) / 2,
    apart: Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY),
  }
}

/** @param {TouchEvent} event */
const onTouchStart = event => {
  if (event.touches.length !== 2 || !opened.value) return
  const { x, y, apart } = fingers(event)
  touchPinch = { from: zoom.value, apart, x, y }
}

/**
 * Two fingers moving: the pages grow or shrink about their middle, and follow
 * it as it moves. One finger scrolls as it always does.
 *
 * @param {TouchEvent} event
 */
const onTouchMove = event => {
  const pinch = touchPinch
  const panel = scroller.value
  if (!pinch || !panel || event.touches.length !== 2) return
  const { x, y, apart } = fingers(event)
  // Where the browser was already scrolling, it moves the pages itself.
  if (event.cancelable) {
    event.preventDefault()
    panel.scrollLeft -= x - pinch.x
    panel.scrollTop -= y - pinch.y
  }
  pinch.x = x
  pinch.y = y
  if (pinch.apart > 0) zoomTo((pinch.from * apart) / pinch.apart, { x, y })
}

/** @param {TouchEvent} event */
const onTouchEnd = event => {
  if (event.touches.length < 2) touchPinch = null
}

/** Listen for pinches on the pages, until the view goes. */
const watchPinches = () => {
  const panel = scroller.value
  if (!panel) return
  const { signal } = leaving
  panel.addEventListener('wheel', onWheel, { passive: false, signal })
  panel.addEventListener('gesturestart', onGestureStart, { passive: false, signal })
  panel.addEventListener('gesturechange', onGestureChange, { passive: false, signal })
  panel.addEventListener('gestureend', onGestureEnd, { passive: false, signal })
  panel.addEventListener('touchstart', onTouchStart, { passive: true, signal })
  panel.addEventListener('touchmove', onTouchMove, { passive: false, signal })
  panel.addEventListener('touchend', onTouchEnd, { passive: true, signal })
  panel.addEventListener('touchcancel', onTouchEnd, { passive: true, signal })
}

/**
 * Note where the pages are in the window, and the panel they are in, for
 * the panel's next resize to hold them there. Nothing while the panel shows
 * nothing.
 */
const noteAnchor = () => {
  const panel = scroller.value
  const left = pages.value[0]?.el?.getBoundingClientRect().left
  if (!panel || left === undefined || panel.clientWidth === 0) {
    anchor = null
    return
  }
  anchor = left
  held = { left: panel.getBoundingClientRect().left, width: panel.clientWidth }
}

/**
 * A scroll across moves the pages, and they are held where it leaves them
 * from then on. One that comes of a resize not yet seen to is the browser
 * keeping the scroll inside the panel, not the writer, and is left to it.
 */
const onScroll = () => {
  const panel = scroller.value
  if (!panel || anchor === null) return
  if (panel.clientWidth !== held.width || panel.getBoundingClientRect().left !== held.left) return
  noteAnchor()
}

/** Whether a panel's edge is being dragged: PrimeVue's splitter says so while it is. */
const dragging = () => Boolean(document.querySelector('[data-p-resizing="true"]'))

/**
 * How long after a drag was last seen a resize is still taken as part of it,
 * in ms: a drag let go of while still moving is over by the time its last
 * resize is seen.
 */
const DRAG_ENDING_MS = 250

/** When a panel's edge was last seen being dragged, or let go of. */
let draggedAt = Number.NEGATIVE_INFINITY

/**
 * Note a drag being let go of, before the splitter hears of it: a last small
 * move as it is let go resizes the panel once more after the splitter says
 * the drag is over, and that resize is the drag's.
 */
const onLetGo = () => {
  if (dragging()) draggedAt = performance.now()
}

/**
 * Keep the pages where they were in the window as the panel changes size or
 * place: the room left of them where the panel's edge moved away, and
 * scrolled across where it moved over them. A panel's edge dragged slides
 * over them; otherwise (the window resized, the chat shown or hidden) pages
 * the panel has room for are moved as little as brings them all into view,
 * their gutters narrowed where that is what it takes, rather than left half
 * under its edge. A change of height alone moves nothing.
 */
const holdPlace = async () => {
  const panel = scroller.value
  const width = pages.value[0]?.width ?? 0
  if (!panel || anchor === null || !width) return
  const left = panel.getBoundingClientRect().left
  const wide = panel.clientWidth
  if (left === held.left && wide === held.width) return
  if (dragging()) draggedAt = performance.now()
  // Where the pages' left edge goes in the panel, which may be under its edge.
  let at = anchor - left
  const room = wide - width
  // The room either side: the gutter, or less where that is what shows a
  // page whole, so that nothing then scrolls across.
  let floor = GUTTER
  if (performance.now() - draggedAt > DRAG_ENDING_MS && room >= 0) {
    floor = Math.min(GUTTER, room / 2)
    at = Math.min(Math.max(at, floor), wide - width - floor)
  }
  const lead = Math.max(floor, at)
  const across = lead - at
  const trail = Math.max(floor, wide + across - lead - width)
  side.value = { lead, trail }
  await nextTick()
  if (gone) return
  panel.scrollLeft = across
  noteAnchor()
}

/**
 * Watch the panel's size: fit its width once it has one, for a view that
 * opened with no zoom of its own in a panel that wasn't showing, and from
 * then on keep the pages' size and their place in the window as it changes.
 * A panel that showed nothing in between has them in its middle again.
 */
const watchPanel = () => {
  if (typeof ResizeObserver === 'undefined' || !scroller.value) return
  sizer = new ResizeObserver(() => {
    const panel = scroller.value
    if (!panel || panel.clientWidth === 0) {
      anchor = null
      return
    }
    if (!zoomChosen) {
      const fit = fitting()
      if (fit !== null) zoomTo(fit)
    } else if (anchor === null) {
      side.value = null
      nextTick(noteAnchor)
    } else {
      holdPlace()
    }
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

/**
 * A page, a bookmark or a match was asked for: the view starts there, not
 * where the last one was left, though it was gone to before the view started.
 */
let placeAsked = false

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
  placeAsked = true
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
 * Take the focus, as a text document takes the caret, so that the keys are
 * the view's: the find's among them, which goes to whichever panel has the
 * focus. Not from a field the writer is typing in.
 */
const takeFocus = () => {
  const panel = scroller.value
  if (!panel || isTextField() || document.activeElement === panel) return
  panel.focus({ preventScroll: true })
}

/**
 * Show a bookmark, by its place in the outline handed up: now, or once the
 * file is open and its bookmarks are read.
 *
 * @param {number} index
 */
const showBookmark = index => {
  placeAsked = true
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
  if (!placeAsked && left && pages.value[left.page - 1] && Number.isFinite(left.down)) {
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
const { query, matchCase, wholeWord } = useLastFind()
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
  scroller.value?.addEventListener('scroll', onScroll, { passive: true, signal: leaving.signal })
  for (const type of ['pointerup', 'mouseup', 'touchend', 'keyup']) {
    window.addEventListener(type, onLetGo, { capture: true, passive: true, signal: leaving.signal })
  }
  watchPanel()
  watchPinches()
  // The sheets are in the DOM once Vue has drawn the list.
  await new Promise(resolve => requestAnimationFrame(resolve))
  if (gone) return
  startWhereLeft()
  watchPages()
  showAsked()
  noteAnchor()
})

onBeforeUnmount(() => {
  gone = true
  leaving.abort()
  scroller.value?.removeEventListener('scroll', following.moved)
  following.stop()
  watcher?.disconnect()
  sizer?.disconnect()
  clearTimeout(redrawTimer)
  near.clear()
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
