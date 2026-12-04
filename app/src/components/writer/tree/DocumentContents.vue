<template>
  <!-- Always there, at the size it was given, whatever is open: a panel that
       came and went, or grew and shrank, with each document moved the
       outline about over it. With nothing to list it is empty, and says
       nothing. Its divider is the colour of the one between the panels, at
       half the width. -->
  <nav
    ref="section"
    class="relative flex-none flex flex-col border-t-2 border-(color:--p-content-border-color)"
    aria-label="Contents"
    data-contents
  >
    <!-- The edge shared with the outline, dragged to give the list more of
         the panel or less. -->
    <div
      v-if="!folded"
      class="absolute inset-x-0 -top-[5px] h-2 cursor-row-resize touch-none"
      data-contents-edge
      @pointerdown="startDrag"
    />
    <!-- The heading folds the panel. A search of the list takes the
         heading's words' place, so the panel is one height searched or not. -->
    <div class="flex-none h-8 flex items-center gap-1 pr-1">
      <h2 :class="searching ? 'flex-none' : 'flex-1 min-w-0'">
        <button
          type="button"
          class="w-full h-8 flex items-center gap-1 pl-3 text-left select-none cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500"
          :aria-expanded="!folded"
          :aria-label="searching ? 'Contents' : undefined"
          data-action="fold-contents"
          @click="fold(!folded)"
        >
          <span
            class="flex-none w-4 h-4 flex items-center justify-center text-surface-500 dark:text-surface-400"
          >
            <i
              :class="folded ? 'pi pi-chevron-right' : 'pi pi-chevron-down'"
              style="font-size: 0.6rem"
            />
          </span>
          <span v-if="!searching" class="flex-1 min-w-0 truncate text-sm font-semibold"
            >Contents</span
          >
        </button>
      </h2>
      <!-- Keys stay here: Enter goes to the first entry found, the down
           arrow into the list, and Escape closes the search and nothing
           else. -->
      <template v-if="searching">
        <InputText
          ref="field"
          v-model="query"
          :size="isMobile ? undefined : 'small'"
          class="flex-1 min-w-0 h-7 !py-0"
          placeholder="Search contents"
          aria-label="Search the contents"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          data-contents-query
          @keydown.esc.stop.prevent="closeSearch"
          @keydown.enter.prevent="goToFound"
          @keydown.down.prevent="focusRow(0)"
        />
        <HeaderButton
          icon="pi pi-times"
          label="Close search"
          data-action="close-contents-search"
          @click="closeSearch"
        />
      </template>
      <template v-else-if="!folded">
        <!-- Every entry that holds others folded, down to the outermost; or
             with nothing left to fold, every one opened. -->
        <HeaderButton
          v-if="foldable"
          :icon="anyOpen ? 'pi pi-angle-double-up' : 'pi pi-angle-double-down'"
          :label="anyOpen ? 'Collapse all' : 'Expand all'"
          data-action="fold-all"
          @click="foldAll(anyOpen)"
        />
        <HeaderButton
          v-if="entries.length > 0"
          icon="pi pi-search"
          label="Search contents"
          data-action="search-contents"
          @click="openSearch"
        />
      </template>
    </div>
    <!-- Scrolled as the outline over it is. One stop for the Tab key, as the
         outline is, and the arrow keys from entry to entry: a long document
         would otherwise be a stop a heading on the way to the editor. An
         entry that holds others has a twisty before it, the mouse's and out
         of the tab order as the outline's are: the left and right arrows
         fold and unfold. -->
    <ScrollPanel
      v-if="!folded"
      ref="list"
      class="flex-none overflow-auto overflow-x-hidden"
      :style="{ height: `${listHeight}px` }"
      data-contents-list
    >
      <div class="px-2 pb-2" @keydown="onKeys">
        <div v-for="row in rows" :key="row.index" class="relative">
          <button
            type="button"
            class="w-full flex items-center py-1 max-md:py-2.5 pr-1 rounded text-left text-sm cursor-pointer select-none hover:bg-surface-200 dark:hover:bg-surface-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500"
            :class="
              row.index === shown
                ? 'text-primary-600 dark:text-primary-400'
                : row.aside
                  ? 'text-surface-400 dark:text-surface-500'
                  : 'text-surface-700 dark:text-surface-200'
            "
            :style="{ paddingLeft: `${row.depth * 12 + 24}px` }"
            :tabindex="row.index === stop ? 0 : -1"
            :aria-current="row.index === shown ? 'location' : undefined"
            :aria-expanded="row.holds ? row.open : undefined"
            :data-contents-entry="row.index"
            @click="goTo(row.index)"
          >
            <span class="min-w-0 truncate" @mouseenter="hint">
              <template v-if="pattern">
                <template v-for="(piece, at) in piecesOf(row.title, pattern)" :key="at">
                  <mark v-if="piece.found" class="find-match rounded-sm text-inherit">{{
                    piece.text
                  }}</mark>
                  <template v-else>{{ piece.text }}</template>
                </template>
              </template>
              <template v-else>{{ row.title }}</template>
            </span>
          </button>
          <button
            v-if="row.holds"
            type="button"
            class="absolute top-1/2 -translate-y-1/2 w-4 h-4 flex items-center justify-center cursor-pointer text-surface-500 dark:text-surface-400"
            :style="{ left: `${row.depth * 12 + 4}px` }"
            tabindex="-1"
            :aria-label="row.open ? 'Collapse' : 'Expand'"
            data-action="fold-entry"
            @click="foldEntry(row, row.open, $event.altKey)"
          >
            <i
              :class="row.open ? 'pi pi-chevron-down' : 'pi pi-chevron-right'"
              style="font-size: 0.6rem"
            />
          </button>
        </div>
      </div>
    </ScrollPanel>
  </nav>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InputText from 'primevue/inputtext'
import ScrollPanel from 'primevue/scrollpanel'
import HeaderButton from '../layout/HeaderButton.vue'
import { useApplicationState } from '@/composables/useApplicationState'
import { foldedIn, goToEntry, setFolded, useContents } from '@/composables/useContents.js'
import { useScreenSize } from '@/composables/useScreenSize'
import { keysUnder, lookingFor, piecesOf, rowFor, rowsFound, rowsOf } from '@/utils/contents.js'

/**
 * The contents of the document showing in the editor, under the outline: its
 * headings, or a PDF's bookmarks, each set in under the one that holds it,
 * with the one the writer is in tinted. A click goes to one
 * (`useContents`).
 *
 * An entry that holds others folds on its twisty, and with Option held so
 * does everything in it; the button beside the heading folds them all, or
 * with none left to fold, opens them all. What is folded is kept for the
 * document while the app is open. With the writer in an entry that is folded
 * away, the entry it is folded under is the one tinted. The magnifier there
 * searches the list: the entries whose words are found, each under the
 * entries that hold it, until the search is closed or another document
 * opens.
 *
 * Its list is a share of the panel's height, the same whatever is open, set
 * by dragging the panel's top edge; it folds to its heading. Both are kept
 * on the device, for every project.
 *
 * Folded, it gives its list's height to the outline above, whose rows would
 * move if the outline was scrolled near its end: there is suddenly less to
 * scroll. So the panel says how much it gave up (`spare`), and the outline
 * keeps that much more room under its last row, and stays where it was.
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string} [documentId] - The document open in the editor
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, default: '' },
})

/**
 * `open-document`: an entry was gone to, and its document is to show.
 * `spare`: how much room the outline is to keep under its rows, in pixels:
 * the list's height while the contents are folded, and none otherwise.
 */
const emit = defineEmits(['open-document', 'spare'])

/** The least and the most of the panel the list can be given, in percent. */
const SHARES = [15, 80]
/** What it is given until the writer says. */
const SHARE = 40

const contents = useContents(props.storyId)
const { getState, setState } = useApplicationState()

const entries = computed(() => (props.documentId ? contents.entriesOf(props.documentId) : []))
const place = computed(() => (props.documentId ? contents.placeOf(props.documentId) : -1))

const folded = computed(() => getState('ui.contentsFolded') === true)

/** @param {boolean} to */
const fold = to => {
  if (to) closeSearch()
  setState('ui.contentsFolded', to)
}

const { isMobile } = useScreenSize()

/** The list is being searched: the field shows in the heading's place. */
const searching = ref(false)
const query = ref('')
/** What the search looks for, while it looks for anything. */
const pattern = computed(() => (searching.value ? lookingFor(query.value) : null))

/** The entries that show: all but those folded away, or what the search found. */
const rows = computed(() =>
  pattern.value
    ? rowsFound(entries.value, pattern.value)
    : rowsOf(entries.value, foldedIn(props.documentId))
)

/** The same, by their places among the document's entries. */
const showing = computed(() => new Set(rows.value.map(row => row.index)))

/**
 * The entry whose row is tinted: the one the writer is in, or with that one
 * folded away, the nearest that holds it and shows.
 */
const shown = computed(() => rowFor(entries.value, showing.value, place.value))

/**
 * Fold an entry, or unfold it; and with it everything set in under it, where
 * that is asked for.
 *
 * @param {import('@/utils/contents.js').ContentsRow} row
 * @param {boolean} to - Folded, or not
 * @param {boolean} [whole] - Everything in it too
 */
const foldEntry = (row, to, whole = false) => {
  setFolded(props.documentId, whole ? keysUnder(entries.value, row.index) : [row.key], to)
}

/** Whether any entry holds others, for there to be something to fold. */
const foldable = computed(() => rows.value.some(row => row.holds))
/** Whether any of those that show is open: whether there is anything left to fold. */
const anyOpen = computed(() => rows.value.some(row => row.holds && row.open))

/**
 * Fold every entry that holds others, or open every one.
 *
 * @param {boolean} to - Folded, or not
 */
const foldAll = to => {
  const keys = to
    ? rowsOf(entries.value)
        .filter(row => row.holds)
        .map(row => row.key)
    : [...foldedIn(props.documentId)]
  setFolded(props.documentId, keys, to)
}

/** The search's field. @type {import('vue').Ref<{ $el: HTMLInputElement }|null>} */
const field = ref(null)

const openSearch = async () => {
  searching.value = true
  await nextTick()
  field.value?.$el?.focus()
}

/**
 * Close the search and forget what it looked for. The keys go to the way
 * back into it, if they were in the search.
 */
const closeSearch = async () => {
  if (!searching.value) return
  const held = section.value?.contains(document.activeElement)
  searching.value = false
  query.value = ''
  await nextTick()
  if (!held) return
  /** @type {HTMLElement|null|undefined} */
  const way = section.value?.querySelector('[data-action="search-contents"]')
  way?.focus()
}

// A search is of one document's contents.
watch(() => props.documentId, closeSearch)

/** Go to the first entry the search found. */
const goToFound = () => {
  const found = rows.value.find(row => !row.aside)
  if (pattern.value && found) goTo(found.index)
}

/**
 * Put the keys on a row of the list.
 *
 * @param {number} at - Its place among the rows that show
 */
const focusRow = at => {
  /** @type {NodeListOf<HTMLElement>|undefined} */
  const items = list.value?.$el?.querySelectorAll('[data-contents-entry]')
  items?.[at]?.focus()
}

/** @type {import('vue').Ref<HTMLElement|null>} */
const section = ref(null)
/** The list's panel. @type {import('vue').Ref<{ $el: HTMLElement }|null>} */
const list = ref(null)

/** What scrolls in the list's panel. @returns {HTMLElement|null} */
const scroller = () => list.value?.$el?.querySelector('.p-scrollpanel-content') ?? null

/**
 * The entry the Tab key comes to: the one tinted, or the first that shows.
 * A place is told a moment after the list it is in, and may be past its end.
 */
const stop = computed(() => (shown.value >= 0 ? shown.value : (rows.value[0]?.index ?? 0)))

/**
 * From entry to entry with the arrow keys, and to the first and the last.
 * The right arrow unfolds an entry, or goes into one that is open; the left
 * one folds it, or goes out to the entry that holds it. Up from the first
 * entry of a search is its field.
 *
 * @param {KeyboardEvent} event
 */
const onKeys = event => {
  const items = /** @type {HTMLElement[]} */ ([
    .../** @type {HTMLElement} */ (event.currentTarget).querySelectorAll('[data-contents-entry]'),
  ])
  const at = items.indexOf(/** @type {HTMLElement} */ (event.target))
  const row = rows.value[at]
  if (at < 0 || !row) return
  /** The row the keys go to, by its place among those that show. @type {number|undefined} */
  let to
  if (event.key === 'ArrowDown') to = at + 1
  else if (event.key === 'ArrowUp') to = at - 1
  else if (event.key === 'Home') to = 0
  else if (event.key === 'End') to = items.length - 1
  else if (event.key === 'ArrowRight' && row.holds) {
    if (row.open) to = at + 1
    else foldEntry(row, false)
  } else if (event.key === 'ArrowLeft' && row.holds && row.open) foldEntry(row, true)
  else if (event.key === 'ArrowLeft') {
    to = at - 1
    while (to >= 0 && rows.value[to].depth >= row.depth) to--
  } else return
  event.preventDefault()
  if (to === -1 && event.key === 'ArrowUp' && searching.value) field.value?.$el?.focus()
  // Past either end there is no entry, and the one in hand keeps the focus.
  else if (to !== undefined) items[to]?.focus()
}

/**
 * The whole of a title cut short, on hovering over it, as a row of the
 * outline has it.
 *
 * @param {MouseEvent} event
 */
const hint = event => {
  const title = /** @type {HTMLElement} */ (event.currentTarget)
  if (title.scrollWidth > title.clientWidth) title.title = title.textContent ?? ''
  else title.removeAttribute('title')
}

/**
 * A share of the panel within what the list can be given.
 *
 * @param {unknown} value
 * @returns {number}
 */
const shareWithin = value =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(SHARES[1], Math.max(SHARES[0], value))
    : SHARE

/** How much of the panel's height the list takes, in percent. */
const share = ref(shareWithin(getState('ui.contentsShare')))

/** The height of the panel the contents are in, in pixels. */
const panelHeight = ref(0)
/** @type {ResizeObserver|null} */
let sizer = null

onMounted(() => {
  const panel = section.value?.parentElement
  if (!panel) return
  panelHeight.value = panel.clientHeight
  if (typeof ResizeObserver === 'undefined') return
  sizer = new ResizeObserver(() => {
    panelHeight.value = panel.clientHeight
  })
  sizer.observe(panel)
})
onBeforeUnmount(() => sizer?.disconnect())

/** The list's height, in pixels: its share of the panel. */
const listHeight = computed(() => Math.round((share.value / 100) * panelHeight.value))

watch([folded, listHeight], () => emit('spare', folded.value ? listHeight.value : 0), {
  immediate: true,
})

/**
 * Drag the top edge: the list takes the panel from under its heading down.
 *
 * @param {PointerEvent} event
 */
const startDrag = event => {
  const panel = section.value?.parentElement
  const edge = /** @type {HTMLElement} */ (event.currentTarget)
  if (!panel || !section.value || !list.value) return
  event.preventDefault()
  edge.setPointerCapture(event.pointerId)
  // What is between the edge and the list: the divider and the heading.
  const above = section.value.offsetHeight - list.value.$el.offsetHeight
  // Where on the edge it was taken hold of, so that holding it moves nothing.
  const held = event.clientY - section.value.getBoundingClientRect().top
  /** @param {PointerEvent} moved */
  const drag = moved => {
    const box = panel.getBoundingClientRect()
    if (box.height <= 0) return
    const top = moved.clientY - held
    share.value = shareWithin(((box.bottom - top - above) / box.height) * 100)
  }
  const drop = () => {
    edge.removeEventListener('pointermove', drag)
    edge.removeEventListener('pointerup', drop)
    edge.removeEventListener('pointercancel', drop)
    setState('ui.contentsShare', Math.round(share.value))
  }
  edge.addEventListener('pointermove', drag)
  edge.addEventListener('pointerup', drop)
  edge.addEventListener('pointercancel', drop)
}

/**
 * Go to an entry, in the editor, which the frame shows if it is hidden: on
 * a phone it is another view.
 *
 * @param {number} index
 */
const goTo = index => {
  // The one the writer is in already won't be come to, to be forgotten then.
  if (index !== place.value) clicked = index
  goToEntry(props.documentId, index)
  emit('open-document', props.documentId)
}

/**
 * The entry just clicked, or -1. The list stays where it is for it: it was
 * in sight to be clicked, and moving it would move the rows under the
 * pointer.
 */
let clicked = -1

// A search shows what it found from the top.
watch(pattern, async () => {
  if (!pattern.value) return
  await nextTick()
  const panel = scroller()
  if (panel) panel.scrollTop = 0
})

// The entry the writer is in stays in sight as the document scrolls: a long
// list follows it, keeping a couple of entries showing past it where it can.
// So does the entry it is folded under, and it comes back into sight when a
// search is closed.
watch([place, shown, folded, () => props.documentId, searching], async () => {
  const still = clicked === place.value
  clicked = -1
  if (still) return
  await nextTick()
  const panel = scroller()
  const row = /** @type {HTMLElement|null} */ (
    panel?.querySelector(`[data-contents-entry="${shown.value}"]`)
  )
  if (!panel || !row) return
  const room = Math.min(row.offsetHeight * 2, (panel.clientHeight - row.offsetHeight) / 2)
  const top = row.offsetTop - room
  const bottom = row.offsetTop + row.offsetHeight + room
  if (top < panel.scrollTop) panel.scrollTop = top
  else if (bottom > panel.scrollTop + panel.clientHeight) {
    panel.scrollTop = bottom - panel.clientHeight
  }
})
</script>
