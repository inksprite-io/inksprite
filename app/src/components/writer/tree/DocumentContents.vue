<template>
  <!-- Always there, at the size it was given, whatever is open: a panel that
       came and went, or grew and shrank, with each document moved the
       outline about over it. Its divider is the colour of the one between
       the panels, at half the width. -->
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
        class="w-full h-8 flex items-center gap-1 pl-3 pr-2 text-left select-none cursor-pointer"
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
    <div
      v-if="!folded"
      ref="list"
      class="relative flex-none overflow-y-auto overflow-x-hidden px-2 pb-2"
      :style="{ height: `${listHeight}px` }"
    >
      <p
        v-if="notice"
        class="pl-6 pr-2 py-1 text-sm text-surface-500 dark:text-surface-400"
        data-notice="no-contents"
      >
        {{ notice }}
      </p>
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
        :aria-current="index === place ? 'location' : undefined"
        :data-contents-entry="index"
        @click="goTo(index)"
      >
        <span class="min-w-0 truncate">{{ entry.title }}</span>
      </button>
    </div>
  </nav>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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

/**
 * What is said in an empty list: that the document has nothing to list.
 * Nothing for what never has: a picture, a script, no document at all.
 */
const notice = computed(() => {
  if (entries.value.length > 0 || !props.documentId) return ''
  const lists = contents.listsOf(props.documentId)
  if (lists === 'headings') return 'No headings in this document.'
  if (lists === 'bookmarks') return 'No bookmarks in this PDF.'
  return ''
})

const folded = computed(() => getState('ui.contentsFolded') === true)

/** @param {boolean} to */
const fold = to => setState('ui.contentsFolded', to)

/** @type {import('vue').Ref<HTMLElement|null>} */
const section = ref(null)
/** @type {import('vue').Ref<HTMLElement|null>} */
const list = ref(null)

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
  const above = section.value.offsetHeight - list.value.offsetHeight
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
  goToEntry(props.documentId, index)
  emit('open-document', props.documentId)
}

// The entry the writer is in stays in sight as the document scrolls: a long
// list follows it, keeping a couple of entries showing past it where it can.
watch([place, folded, () => props.documentId], async () => {
  await nextTick()
  const scroller = list.value
  const row = /** @type {HTMLElement|null} */ (
    scroller?.querySelector(`[data-contents-entry="${place.value}"]`)
  )
  if (!scroller || !row) return
  const room = Math.min(row.offsetHeight * 2, (scroller.clientHeight - row.offsetHeight) / 2)
  const top = row.offsetTop - room
  const bottom = row.offsetTop + row.offsetHeight + room
  if (top < scroller.scrollTop) scroller.scrollTop = top
  else if (bottom > scroller.scrollTop + scroller.clientHeight) {
    scroller.scrollTop = bottom - scroller.clientHeight
  }
})
</script>
