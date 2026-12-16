<template>
  <div class="h-full w-full min-w-0 flex flex-col bg-surface-100 dark:bg-surface-950">
    <!-- A picture, fit to the panel; a click shows it at its own size. -->
    <div
      v-if="kind === 'image'"
      class="flex-1 min-h-0 overflow-auto flex"
      :class="natural ? 'items-start justify-start' : 'items-center justify-center'"
    >
      <img
        :src="url || undefined"
        :alt="title"
        data-file-image
        :class="
          natural
            ? 'max-w-none cursor-zoom-out'
            : 'max-w-full max-h-full object-contain cursor-zoom-in'
        "
        @click="natural = !natural"
      />
    </div>

    <!-- The pages, and only the pages. -->
    <PdfView
      v-else-if="kind === 'pdf' && blob"
      ref="pdfView"
      :blob="blob"
      :start-at="placeLeft(documentId)"
      :caret="api.takesCaret(documentId)"
      :label="title"
      data-file-pdf
      class="flex-1 min-h-0"
      @outline="keepBookmarks(documentId, $event)"
      @place="keepPlace(documentId, $event)"
    />

    <!-- A book, chapter after chapter, a Word file, or a web page's article,
         read out of the file. -->
    <div
      v-else-if="kind === 'reader'"
      ref="readerPanel"
      class="flex-1 min-h-0 overflow-auto"
      data-file-reader
    >
      <article
        class="prose dark:prose-invert max-w-prose mx-auto px-6 py-8"
        v-html="reading"
      ></article>
    </div>

    <!-- Text: source code, data, anything that reads as it is. -->
    <CodeView
      v-else-if="kind === 'code'"
      ref="codeView"
      :content="document?.content || ''"
      :filename="document?.title || ''"
      :start-at="placeLeft(documentId)"
      class="flex-1 min-h-0"
    />

    <!-- A file another device imported, coming from the sync server. -->
    <div
      v-else-if="kind === 'downloading'"
      class="flex-1 min-h-0 flex items-center justify-center"
      data-file-downloading
    >
      <p class="text-surface-500 dark:text-surface-400">
        <i class="pi pi-spin pi-spinner mr-2"></i>Downloading… {{ percent }}%
      </p>
    </div>

    <!-- One that is there and couldn't be fetched: offline, most likely. -->
    <div v-else-if="kind === 'elsewhere'" class="flex-1 min-h-0 flex items-center justify-center">
      <div class="flex flex-col items-center gap-4 text-center px-4" data-file-elsewhere>
        <i class="pi pi-cloud-download text-6xl text-surface-400"></i>
        <div>
          <h2 class="text-xl font-semibold text-surface-700 dark:text-surface-200">
            Not on this device yet
          </h2>
          <p class="text-surface-500 dark:text-surface-400 mt-2">
            It couldn't be downloaded. Check your connection and try again.
          </p>
        </div>
        <Button
          label="Try again"
          icon="pi pi-refresh"
          severity="secondary"
          outlined
          data-action="fetch-file"
          @click="load"
        />
      </div>
    </div>

    <!-- Anything the panel cannot show, and a file whose bytes are gone. -->
    <div v-else-if="kind === 'none'" class="flex-1 min-h-0 flex items-center justify-center">
      <div class="flex flex-col items-center gap-4 text-center px-4" data-file-none>
        <i class="pi pi-file text-6xl text-surface-400"></i>
        <div>
          <h2 class="text-xl font-semibold text-surface-700 dark:text-surface-200">
            No preview available
          </h2>
          <p class="text-surface-500 dark:text-surface-400 mt-2">{{ detail }}</p>
        </div>
        <Button
          v-if="blob"
          label="Download"
          icon="pi pi-download"
          severity="secondary"
          outlined
          @click="download"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import PdfView from './PdfView.vue'

// CodeMirror and its languages load with the first file of text opened.
const CodeView = defineAsyncComponent(() => import('./CodeView.vue'))
import { useDocuments } from '@/composables/useDocuments'
import { useFilesStore } from '@/stores/filesStore'
import { downloadBlob, filenameFor } from '@/files/download.js'
import { extractEpub } from '@/files/epub.js'
import { DOCX_MIME, docxToMarkdown } from '@/files/docx.js'
import { markdownOfHtml } from '@/files/html.js'
import { withoutPictures } from '@/files/pictures.js'
import {
  EPUB_MIME,
  isImage,
  isText,
  isUnreadText,
  showsAsText,
  sizeLabel,
} from '@/files/inspect.js'
import { renderMarkdown } from '@/utils/markdown.js'
import { goneTo, takeUpMatch } from '@/composables/useProjectSearch.js'
import { entryAsked, keepBookmarks, keepPlace, takeEntry } from '@/composables/useContents.js'
import { pagedMatch } from '@/files/pdfFind.js'
import { placeLeft, rememberPlace } from '@/composables/useFileView.js'
import { placeAmong } from '@/utils/contents.js'

/**
 * A file document, shown as the file: the picture, the PDF's pages
 * (`PdfView`), an epub's chapters, a Word file or a web page's article read
 * out of it again, a file of text as code (`CodeView`) — a repository's files, which keep no bytes since their
 * text is the file, and a JSON or CSV imported on its own — or a line saying
 * there is no preview of this kind and the way to download it instead. Its text is a different view, `RawMarkdown` on its
 * `content`, reached from the tab's menu; this shows the bytes.
 *
 * The bytes are read from the files table when the view is made and let go
 * when it is unmounted, along with the object URL that pointed the browser at
 * a picture. Where a PDF, a reader or a file of text was scrolled to is kept
 * then, and the next view over the file starts there: a tab comes back where
 * it was left.
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string} documentId
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, required: true },
})

const api = useDocuments(props.storyId)
const files = useFilesStore()

const document = computed(() => api.get(props.documentId))
const title = computed(() => api.displayTitle(document.value))
const mime = computed(() => document.value?.mime || '')

/** @type {import('vue').Ref<Blob|null>} */
const blob = ref(null)
/** @type {import('vue').Ref<string|null>} */
const url = ref(null)
/** Whether the bytes have been asked for and answered, so nothing is said before then. */
const loaded = ref(false)
/** How far a download from the sync server has got, while there is one. @type {import('vue').Ref<{done: number, total: number}|null>} */
const downloading = ref(null)
/** Whether the bytes are on the sync server, and couldn't be fetched. */
const elsewhere = ref(false)
/** A picture at its own size rather than fit to the panel. */
const natural = ref(false)
/** An epub's chapters, a Word file or a web page's article as markdown, or null when there is none. @type {import('vue').Ref<string|null>} */
const readingMarkdown = ref(null)
/** The same as HTML, again once any math in it can be typeset. */
const reading = computed(() => readingMarkdown.value && renderMarkdown(readingMarkdown.value))
/** Why an epub, a Word file or a page could not be shown, when it could not. */
const unreadable = ref('')

/** Which view this file gets: nothing until the bytes are known. */
const kind = computed(() => {
  if (!loaded.value) return downloading.value ? 'downloading' : 'loading'
  if (!blob.value && elsewhere.value) return 'elsewhere'
  // A repository's file of text keeps no bytes: its text is the file.
  if (!blob.value) return isText(mime.value) && !isUnreadText(document.value) ? 'code' : 'none'
  if (isImage(mime.value)) return 'image'
  if (mime.value === 'application/pdf') return 'pdf'
  if (reading.value) return 'reader'
  if (showsAsText(mime.value) && !isUnreadText(document.value)) return 'code'
  return 'none'
})

/** What is said under "No preview available": what the file is, or that it is gone. */
const detail = computed(() => {
  const found = document.value
  if (!found) return ''
  if (!blob.value) return 'The file itself is not in this project any more.'
  if (unreadable.value) return unreadable.value
  const bits = [found.mime || 'unknown type']
  if (typeof found.size === 'number') bits.push(sizeLabel(found.size))
  return bits.join(' · ')
})

/** How much of a download is done, out of a hundred. */
const percent = computed(() => {
  const { done = 0, total = 1 } = downloading.value ?? {}
  return Math.floor((100 * done) / Math.max(total, 1))
})

const release = () => {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = null
}

/** Read the bytes and point the browser at them. */
const load = async () => {
  release()
  loaded.value = false
  natural.value = false
  readingMarkdown.value = null
  unreadable.value = ''
  downloading.value = null
  elsewhere.value = false
  const id = props.documentId
  const found = await files.getFile(id, {
    progress: (done, total) => {
      if (props.documentId === id) downloading.value = { done, total }
    },
  })
  // Moved on to another file while this one came.
  if (props.documentId !== id) return
  downloading.value = null
  if (!found) elsewhere.value = await files.isElsewhere(id)
  blob.value = found
  if (found && isImage(mime.value)) url.value = URL.createObjectURL(found)
  if (found && mime.value === EPUB_MIME) await readBook(found)
  if (found && mime.value === DOCX_MIME) await readWord(found)
  if (found && mime.value === 'text/html') await readPage(found)
  loaded.value = true
}

/**
 * Read an epub's chapters out of its bytes, as the import did. From the file
 * rather than the document's text: this view is the file, and the text, which
 * the writer may have cut down, is the other one.
 *
 * @param {Blob} file
 */
const readBook = async file => {
  try {
    const { text } = extractEpub(await file.arrayBuffer())
    if (text) readingMarkdown.value = text
    else unreadable.value = 'There is no text in this epub to show.'
  } catch (error) {
    unreadable.value = error instanceof Error ? error.message : String(error)
  }
}

/**
 * Read a Word file out of its bytes, as markdown, as a repository's import
 * did; its pictures stay in the file.
 *
 * @param {Blob} file
 */
const readWord = async file => {
  try {
    const { markdown } = await docxToMarkdown(await file.arrayBuffer())
    const text = withoutPictures(markdown)
    if (text.trim()) readingMarkdown.value = text
    else unreadable.value = 'There is no text in this Word file to show.'
  } catch (error) {
    unreadable.value = error instanceof Error ? error.message : String(error)
  }
}

/**
 * Read a web page's article out of its bytes: what `markdownOfHtml` keeps
 * of it, rendered as any markdown is, so nothing of the page itself runs or
 * loads. Its markup is not what anyone saved it for.
 *
 * @param {Blob} file
 */
const readPage = async file => {
  const text = markdownOfHtml(await file.text())
  if (text) readingMarkdown.value = text
  else unreadable.value = 'This page has no text to show.'
}

/**
 * @type {import('vue').Ref<{
 *   openFind: () => boolean,
 *   showMatch: (text: string, options: import('@/editor/search.js').SearchOptions, index: number) => void,
 *   scroll: () => import('@/composables/useFileView.js').TextPlace|null,
 * }|null>}
 */
const codeView = ref(null)

/**
 * @type {import('vue').Ref<{
 *   showBookmark: (index: number) => void,
 *   openFind: () => boolean,
 *   showMatch: (text: string, options: import('@/editor/search.js').SearchOptions, page: number, nth: number) => void,
 *   scroll: () => import('@/composables/useFileView.js').PagePlace|null,
 * }|null>}
 */
const pdfView = ref(null)

/** The reader's panel, which scrolls its text. @type {import('vue').Ref<HTMLElement|null>} */
const readerPanel = ref(null)

/**
 * The blocks of a reader's text, in order: its paragraphs, headings, lists.
 *
 * @param {HTMLElement} panel
 * @returns {HTMLCollection|null}
 */
const blocksOf = panel => panel.firstElementChild?.children ?? null

/**
 * Where the reader is scrolled to: the block at the top of its panel, and
 * how far down it the panel's top is.
 *
 * @returns {import('@/composables/useFileView.js').ReadingPlace|null} Null
 *   while there is no reader, or it is hidden
 */
const readingPlace = () => {
  const panel = readerPanel.value
  const blocks = panel && blocksOf(panel)
  if (!panel || !blocks?.length || panel.clientHeight === 0) return null
  const line = panel.getBoundingClientRect().top
  const topOf = (/** @type {number} */ index) => blocks[index].getBoundingClientRect().top
  const block = Math.max(0, placeAmong(blocks.length, topOf, line))
  const box = blocks[block].getBoundingClientRect()
  return { block, down: box.height > 0 ? (line - box.top) / box.height : 0 }
}

/**
 * Scroll the reader to a place, or as near it as the text has.
 *
 * @param {import('@/composables/useFileView.js').ReadingPlace|null} place
 */
const goToReading = place => {
  const panel = readerPanel.value
  const blocks = panel && blocksOf(panel)
  if (!panel || !blocks?.length || !place) return
  if (!Number.isInteger(place.block) || !Number.isFinite(place.down)) return
  const box = blocks[Math.min(Math.max(place.block, 0), blocks.length - 1)].getBoundingClientRect()
  panel.scrollTop += box.top + place.down * box.height - panel.getBoundingClientRect().top
}

/**
 * Where the reader is to be once its text is drawn: where the last view over
 * the file was left, and then, as the text is drawn again (math typeset once
 * it can be), where the reader was before.
 */
let readingAt = /** @type {import('@/composables/useFileView.js').ReadingPlace|null} */ (
  placeLeft(props.documentId)
)
watch(reading, () => (readingAt = readingPlace() ?? readingAt), { flush: 'pre' })
watch(
  [kind, reading, readerPanel],
  () => {
    if (kind.value === 'reader') goToReading(readingAt)
  },
  { flush: 'post' }
)

/**
 * Keep where a file's view is scrolled to, as the view goes.
 *
 * @param {string} documentId - The file the view is over
 */
const leave = documentId => {
  const at = pdfView.value?.scroll() ?? codeView.value?.scroll() ?? readingPlace()
  if (at) rememberPlace(documentId, at)
}

watch(
  () => props.documentId,
  (id, was) => {
    if (was) leave(was)
    load()
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  leave(props.documentId)
  release()
})

/** Hand the writer the file back, named as it came in. */
const download = () => {
  if (blob.value && document.value) downloadBlob(blob.value, filenameFor(document.value))
}

// A match the project's search picked in this file, once there is a view to
// show it, which opens its find on it: code by where the match comes among
// the file's, and a PDF by the page its text has it on, and where it comes
// among that page's. Anything else leaves it for the file's text, if that is
// opened.
watch(
  [kind, codeView, pdfView, goneTo],
  () => {
    const shows = kind.value === 'code' ? codeView.value : kind.value === 'pdf' && pdfView.value
    const match = shows ? takeUpMatch(props.documentId) : null
    if (!match) return
    const { query, options } = match
    if (kind.value === 'code') return void codeView.value?.showMatch(query, options, match.index)
    const text = document.value?.content || ''
    const { page, nth } = pagedMatch(text, query, options, match.at ?? 0)
    pdfView.value?.showMatch(query, options, page, nth)
  },
  { flush: 'post' }
)

// A bookmark the contents went to in this PDF, once there is a view to show
// it, which waits for the file to be read if it has to.
watch(
  [pdfView, entryAsked],
  () => {
    if (!pdfView.value) return
    const index = takeEntry(props.documentId)
    if (index !== null) pdfView.value.showBookmark(index)
  },
  { flush: 'post' }
)

/** Whether there is a find to open: in code and in a PDF, which each have one of their own. */
const findable = computed(() => kind.value === 'code' || kind.value === 'pdf')

/** Open the find of the view the file is shown in, where it has one. */
const openFind = () =>
  (kind.value === 'pdf' ? pdfView.value?.openFind() : codeView.value?.openFind()) ?? false

defineExpose({ findable, openFind })
</script>
