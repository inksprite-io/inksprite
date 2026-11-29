<template>
  <!-- Not there for a document with nowhere to go: no headings, or a title alone. -->
  <nav
    v-if="entries.length >= FEWEST"
    ref="section"
    class="relative flex-none min-h-0 flex flex-col border-t border-surface-200 dark:border-surface-700"
    :style="folded ? undefined : { maxHeight: `${share}%` }"
    aria-label="Contents"
    data-contents
  >
    <!-- The edge shared with the outline, dragged to give the contents more
         of the panel or less. They take what they need up to that, so a
         short list leaves the rest to the outline. -->
    <div
      v-if="!folded"
      class="absolute inset-x-0 -top-1 h-2 cursor-row-resize touch-none"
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
      class="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-2 pb-2"
    >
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
import { computed, nextTick, ref, watch } from 'vue'
import { useApplicationState } from '@/composables/useApplicationState'
import { goToEntry, useContents } from '@/composables/useContents.js'
import { FEWEST } from '@/utils/contents.js'

/**
 * The contents of the document showing in the editor, under the outline: its
 * headings, or a PDF's bookmarks, each set in under the one that holds it,
 * with the one the writer is in tinted. A click goes to one
 * (`useContents`).
 *
 * It folds to its heading, and takes as much of the panel as its list needs
 * up to a share the writer sets by dragging its top edge. Both are kept on
 * the device, for every project.
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string} [documentId] - The document open in the editor
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, default: '' },
})

/** `open-document`: an entry was gone to, and its document is to show. */
const emit = defineEmits(['open-document'])

/** The least and the most of the panel the contents can be given, in percent. */
const SHARES = [15, 80]
/** What they are given until the writer says. */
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
/** @type {import('vue').Ref<HTMLElement|null>} */
const list = ref(null)

/**
 * A share of the panel within what the contents can be given.
 *
 * @param {unknown} value
 * @returns {number}
 */
const shareWithin = value =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(SHARES[1], Math.max(SHARES[0], value))
    : SHARE

/** How much of the panel the contents may take, in percent. */
const share = ref(shareWithin(getState('ui.contentsShare')))

/**
 * Drag the top edge: the contents may take the panel from there down.
 *
 * @param {PointerEvent} event
 */
const startDrag = event => {
  const panel = section.value?.parentElement
  const edge = /** @type {HTMLElement} */ (event.currentTarget)
  if (!panel) return
  event.preventDefault()
  edge.setPointerCapture(event.pointerId)
  /** @param {PointerEvent} moved */
  const drag = moved => {
    const box = panel.getBoundingClientRect()
    if (box.height > 0) share.value = shareWithin(((box.bottom - moved.clientY) / box.height) * 100)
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
