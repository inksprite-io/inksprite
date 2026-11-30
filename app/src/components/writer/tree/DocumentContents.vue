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
    <h2 class="flex-none">
      <button
        type="button"
        class="w-full h-8 flex items-center gap-1 pl-3 pr-2 text-left select-none cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500"
        :aria-expanded="!folded"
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
        <span class="flex-1 min-w-0 truncate text-sm font-semibold">Contents</span>
      </button>
    </h2>
    <!-- Scrolled as the outline over it is. One stop for the Tab key, as the
         outline is, and the arrow keys from entry to entry: a long document
         would otherwise be a stop a heading on the way to the editor. -->
    <ScrollPanel
      v-if="!folded"
      ref="list"
      class="flex-none overflow-auto overflow-x-hidden"
      :style="{ height: `${listHeight}px` }"
      data-contents-list
    >
      <div class="px-2 pb-2" @keydown="onKeys">
        <button
          v-for="(entry, index) in entries"
          :key="index"
          type="button"
          class="w-full flex items-center py-1 max-md:py-2.5 pr-1 rounded text-left text-sm cursor-pointer select-none hover:bg-surface-200 dark:hover:bg-surface-700 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500"
          :class="
            index === place
              ? 'text-primary-600 dark:text-primary-400'
              : 'text-surface-700 dark:text-surface-200'
          "
          :style="{ paddingLeft: `${entry.depth * 12 + 24}px` }"
          :tabindex="index === stop ? 0 : -1"
          :aria-current="index === place ? 'location' : undefined"
          :data-contents-entry="index"
          @click="goTo(index)"
        >
          <span class="min-w-0 truncate" @mouseenter="hint">{{ entry.title }}</span>
        </button>
      </div>
    </ScrollPanel>
  </nav>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ScrollPanel from 'primevue/scrollpanel'
import { useApplicationState } from '@/composables/useApplicationState'
import { goToEntry, useContents } from '@/composables/useContents.js'

/**
 * The contents of the document showing in the editor, under the outline: its
 * headings, or a PDF's bookmarks, each set in under the one that holds it,
 * with the one the writer is in tinted. A click goes to one
 * (`useContents`).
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
const fold = to => setState('ui.contentsFolded', to)

/** @type {import('vue').Ref<HTMLElement|null>} */
const section = ref(null)
/** The list's panel. @type {import('vue').Ref<{ $el: HTMLElement }|null>} */
const list = ref(null)

/** What scrolls in the list's panel. @returns {HTMLElement|null} */
const scroller = () => list.value?.$el?.querySelector('.p-scrollpanel-content') ?? null

/**
 * The entry the Tab key comes to: the one the writer is in, or the first. A
 * place is told a moment after the list it is in, and may be past its end.
 */
const stop = computed(() =>
  place.value >= 0 && place.value < entries.value.length ? place.value : 0
)

/**
 * From entry to entry with the arrow keys, and to the first and the last.
 *
 * @param {KeyboardEvent} event
 */
const onKeys = event => {
  const rows = /** @type {HTMLElement[]} */ ([
    .../** @type {HTMLElement} */ (event.currentTarget).querySelectorAll('[data-contents-entry]'),
  ])
  const at = rows.indexOf(/** @type {HTMLElement} */ (event.target))
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key]
  if (at < 0 || to === undefined) return
  event.preventDefault()
  // Past either end there is no entry, and the one in hand keeps the focus.
  rows[to]?.focus()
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

// The entry the writer is in stays in sight as the document scrolls: a long
// list follows it, keeping a couple of entries showing past it where it can.
watch([place, folded, () => props.documentId], async () => {
  const still = clicked === place.value
  clicked = -1
  if (still) return
  await nextTick()
  const panel = scroller()
  const row = /** @type {HTMLElement|null} */ (
    panel?.querySelector(`[data-contents-entry="${place.value}"]`)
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
