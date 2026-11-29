<template>
  <div class="h-full w-full flex flex-col">
    <!-- Whichever shows keeps this much more room under its last row
         (`--outline-spare`), so that the contents folding, which makes it
         taller, leaves it where it was scrolled to. -->
    <div class="flex-1 min-h-0" :style="{ '--outline-spare': `${spare}px` }">
      <!-- Hidden rather than taken down while the search shows, so it comes
           back as it was left: where it was scrolled to, what is being
           imported into it. -->
      <DocumentTree
        v-show="!searching"
        :story-id="storyId"
        :document-id="documentId"
        :chat-id="chatId"
        @open="$emit('open-document', $event)"
        @select-chat="$emit('select-chat', $event)"
      />
      <SearchPanel
        v-if="searching"
        :story-id="storyId"
        :document-id="documentId"
        @open-document="$emit('open-document', $event)"
      />
    </div>
    <!-- Under either: where to go in the document open, which a match found
         may be deep in. -->
    <DocumentContents
      :story-id="storyId"
      :document-id="documentId"
      @open-document="$emit('open-document', $event)"
      @spare="spare = $event"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import DocumentContents from './DocumentContents.vue'
import DocumentTree from './DocumentTree.vue'
import SearchPanel from '../search/SearchPanel.vue'
import { searchShowing } from '@/composables/useProjectSearch.js'

/**
 * The outline as the sidebar shows it, and a phone's outline view: the
 * project's documents, or in their place, while the writer searches the
 * project, what the search finds (`useProjectSearch`). The outline's header
 * opens the search and the search's closes it. Under them, the contents of
 * the document open in the editor (`DocumentContents`).
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string} [documentId] - The document open in the editor
 * @property {string|null} [chatId] - The chat open, which the outline shows and hides documents for
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, default: '' },
  chatId: { type: String, default: null },
})

defineEmits(['open-document', 'select-chat'])

const searching = searchShowing(props.storyId)

/** The height the contents gave up by folding, in pixels: none while they are open. */
const spare = ref(0)
</script>
