<template>
  <!-- Escape is handled here rather than by the dialog, as in Projects. -->
  <Dialog
    ref="dialog"
    :visible="visible"
    header="Open document"
    modal
    :closable="true"
    :close-on-escape="false"
    :draggable="false"
    :dismissable-mask="true"
    class="w-[min(60rem,95vw)] h-[min(44rem,90vh)]"
    :pt="{
      root: { class: 'overflow-hidden' },
      content: { class: 'flex-1 min-h-0 !p-0 overflow-hidden' },
    }"
    data-open-document-dialog
    @update:visible="$emit('update:visible', $event)"
    @after-hide="focusPicked"
  >
    <div class="flex flex-col h-full min-h-0 bg-surface-0 dark:bg-surface-800">
      <div class="p-3 shrink-0">
        <IconField icon-position="left" class="w-full">
          <InputIcon class="pi pi-search text-surface-300 dark:text-surface-600" />
          <InputText
            v-model="query"
            type="text"
            class="rounded-full! w-full dark:!bg-surface-900"
            size="small"
            placeholder="Search documents…"
            aria-label="Search documents"
            autofocus
            data-document-search
            @keydown="onSearchKey"
          />
        </IconField>
      </div>

      <div ref="scroller" class="flex-1 min-h-0 overflow-y-auto">
        <table class="w-full table-fixed border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th
                v-for="column in COLUMNS"
                :key="column.key"
                scope="col"
                :aria-sort="ariaSort(column.key)"
                class="sticky top-0 z-10 px-3 py-1.5 text-left font-medium text-xs text-surface-600 dark:text-surface-300 border-y border-surface-200 dark:border-surface-700 bg-surface-100 dark:bg-surface-900"
                :class="column.class"
                :data-column="column.key"
              >
                <button
                  type="button"
                  class="flex items-center gap-1 hover:text-surface-900 dark:hover:text-surface-0"
                  :data-sort="column.key"
                  @click="sortBy(column.key)"
                >
                  {{ column.label }}
                  <i
                    v-if="order.by === column.key"
                    class="pi"
                    :class="order.descending ? 'pi-arrow-down' : 'pi-arrow-up'"
                    style="font-size: 0.625rem"
                  />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in shown"
              :key="row.id"
              class="cursor-pointer scroll-mt-8 text-surface-700 dark:text-surface-200"
              :class="{ 'bg-surface-200 dark:bg-surface-700': row.id === chosen?.id }"
              :data-document="row.id"
              @click="pick(row)"
              @mousemove="chosenId = row.id"
            >
              <td class="px-3 py-2">
                <button type="button" class="flex items-center gap-1.5 w-full min-w-0 text-left">
                  <i
                    class="pi-fw shrink-0 text-surface-500"
                    :class="iconOf(row)"
                    style="font-size: 0.75rem"
                  />
                  <span class="flex min-w-0">
                    <span
                      v-if="row.folders.length > 0"
                      class="truncate min-w-0 text-surface-500 dark:text-surface-400"
                      >{{ row.folders.join('/') }}/</span
                    >
                    <span class="truncate shrink-0 max-w-full font-semibold">{{ row.name }}</span>
                  </span>
                </button>
              </td>
              <td class="px-3 py-2 truncate text-surface-500 dark:text-surface-400">
                {{ row.edited ? formatRelativeTime(row.edited) : '' }}
              </td>
              <td
                class="hidden sm:table-cell px-3 py-2 truncate text-surface-500 dark:text-surface-400"
              >
                {{ formatDate(row.created) }}
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="shown.length === 0 && query.trim()"
          class="p-6 text-center text-sm text-surface-500 dark:text-surface-400"
          data-no-documents
        >
          No documents match.
        </p>
      </div>
    </div>
  </Dialog>
</template>

<script setup>
import { computed, nextTick, ref, toRef, watch } from 'vue'
import Dialog from 'primevue/dialog'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import { useApplicationState } from '@/composables/useApplicationState'
import { useDocuments } from '@/composables/useDocuments'
import { useEditorRequest } from '@/composables/useEditorRequest.js'
import { useReactiveTime } from '@/composables/useReactiveTime'
import { useTopmostEscape } from '@/composables/useTopmostEscape.js'
import { leafIcon } from '@/files/icon.js'
import { rootIdFor } from '@/stores/migrations/projectTree.js'
import { documentRows, documentsFound } from '@/utils/documentList.js'
import { formatDate } from '@/utils/formatters.js'

/**
 * The open project's documents, in a table to search by path and sort:
 * picking one opens it in a tab of its own, and shows the editor. The caret
 * stays in the search, where the arrows and Enter pick from the table, and
 * goes to the document picked. The order chosen is kept for next time.
 *
 * @typedef {Object} Props
 * @property {boolean} visible
 * @property {string} storyId - The project open
 */
const props = defineProps({
  visible: { type: Boolean, default: false },
  storyId: { type: String, required: true },
})

const emit = defineEmits(['update:visible'])

/** @typedef {import('@/utils/documentList.js').DocumentOrder} DocumentOrder */
/** @typedef {import('@/utils/documentList.js').DocumentRow} DocumentRow */

/** @type {Array<{key: DocumentOrder['by'], label: string, class: string}>} */
const COLUMNS = [
  { key: 'name', label: 'Name', class: '' },
  { key: 'edited', label: 'Last edited', class: 'w-32' },
  { key: 'created', label: 'Created', class: 'hidden sm:table-cell w-32' },
]

/**
 * How many rows the table holds at most: a project holding a repository has
 * thousands of documents, and the search finds any of them.
 */
const SHOWN_MOST = 500

/** Where the order chosen is kept, in this copy of the app's settings. */
const ORDER_KEY = 'ui.documentOrder'

const appState = useApplicationState()
const editorRequest = useEditorRequest()
const { now, formatRelativeTime } = useReactiveTime()

/** @type {import('vue').Ref<{ mask?: HTMLElement }|null>} */
const dialog = ref(null)
/** @type {import('vue').Ref<HTMLElement|null>} */
const scroller = ref(null)
const query = ref('')
/** @type {import('vue').Ref<string|null>} */
const chosenId = ref(null)
/** The document picked, which has the caret once the table is gone. */
let picked = ''

const api = computed(() => useDocuments(props.storyId))

/**
 * The order the table is in: as last chosen, or the latest edited first.
 * @type {import('vue').ComputedRef<DocumentOrder>}
 */
const order = computed(() => {
  const kept = appState.getState(ORDER_KEY)
  return COLUMNS.some(column => column.key === kept?.by)
    ? { by: kept.by, descending: Boolean(kept.descending) }
    : { by: 'edited', descending: true }
})

/** Every document in the project that opens. */
const rows = computed(() => documentRows(api.value.childrenOf, rootIdFor(props.storyId)))

/** @type {import('vue').ComputedRef<DocumentRow[]>} */
const shown = computed(() =>
  documentsFound(rows.value, query.value, order.value).slice(0, SHOWN_MOST)
)

/** @param {DocumentRow} row */
const iconOf = row => leafIcon(api.value.get, row.document)

/** The document showing in the editor. */
const showing = computed(() => api.value.tabs.value.active)

/**
 * The row Enter opens: the one arrowed or pointed to, or else the first that
 * is not the one showing, the likeliest to be wanted.
 */
const chosen = computed(
  () =>
    shown.value.find(row => row.id === chosenId.value) ??
    shown.value.find(row => row.id !== showing.value) ??
    shown.value[0]
)

watch([query, order], () => {
  chosenId.value = null
})

// Opened, it starts over. It is there for as long as the project is open, so
// the time its "ago"s count from is taken as it opens, not when the minute
// next comes round.
watch(
  () => props.visible,
  visible => {
    if (!visible) return
    now.value = Date.now()
    query.value = ''
    chosenId.value = null
    picked = ''
  }
)

useTopmostEscape(
  toRef(props, 'visible'),
  () => dialog.value?.mask,
  () => emit('update:visible', false)
)

/**
 * @param {string} by
 * @returns {'ascending'|'descending'|undefined}
 */
const ariaSort = by => {
  if (order.value.by !== by) return undefined
  return order.value.descending ? 'descending' : 'ascending'
}

/**
 * Sort by a column, or the other way by the one it is sorted by. Names start
 * from A, and times from the latest.
 * @param {DocumentOrder['by']} by
 */
const sortBy = by => {
  const descending = order.value.by === by ? !order.value.descending : by !== 'name'
  appState.setState(ORDER_KEY, { by, descending })
}

/**
 * Open a document in a tab of its own, kept, as one asked for by name, and
 * the editor with it.
 * @param {DocumentRow} row
 */
const pick = row => {
  picked = row.id
  api.value.open(row.id)
  editorRequest.show()
  emit('update:visible', false)
}

/** Give the document picked the caret, where the dialog would leave it elsewhere. */
const focusPicked = () => {
  if (picked) api.value.focus(picked)
  picked = ''
}

/**
 * Arrow to the next or the last row, keeping it in sight.
 * @param {1|-1} by
 */
const move = by => {
  if (!chosen.value) return
  const at = shown.value.indexOf(chosen.value) + by
  const next = shown.value[Math.max(0, Math.min(at, shown.value.length - 1))]
  chosenId.value = next.id
  nextTick(() =>
    scroller.value?.querySelector(`[data-document="${next.id}"]`)?.scrollIntoView({
      block: 'nearest',
    })
  )
}

/** @param {KeyboardEvent} event */
const onSearchKey = event => {
  if (event.isComposing) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    move(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Enter' && chosen.value) {
    event.preventDefault()
    pick(chosen.value)
  }
}
</script>
