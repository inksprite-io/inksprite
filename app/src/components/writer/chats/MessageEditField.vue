<template>
  <!-- Keys reach the list first, on the way down, so that while it is open
       Enter picks from it and Escape puts it away, rather than going to the
       edit. The list opens under the field: above it is the message. -->
  <div class="relative" @keydown.capture="onKeydown">
    <Textarea
      ref="textarea"
      v-model="text"
      v-bind="$attrs"
      auto-resize
      aria-autocomplete="list"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="open ? `${listId}-${active}` : undefined"
    />
    <LinkSuggestions
      v-if="open"
      :id="listId"
      :entries="entries"
      :active="active"
      class="absolute top-full left-0 mt-1 z-20"
      @pick="pick"
      @hover="active = $event"
    />
  </div>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import Textarea from 'primevue/textarea'
import LinkSuggestions from '../editor/LinkSuggestions.vue'
import { useMessageLinks } from '@/composables/useLinkMenu.js'

/**
 * The field a message is edited in, with the documents `[[` and `@` open a
 * list of, as in the chat's box. What it is given goes to the textarea.
 */

defineOptions({ inheritAttrs: false })

const props = defineProps({
  storyId: { type: String, required: true },
  /** Whether `@` attaches here: only in what the writer said. */
  attach: { type: Boolean, default: true },
})

const text = defineModel({ type: String, default: '' })

const textarea = ref(/** @type {{ $el: HTMLTextAreaElement }|null} */ (null))
const field = computed(() => textarea.value?.$el ?? null)

const { open, entries, active, pick, onKeydown } = useMessageLinks(props.storyId, field, text, {
  attach: props.attach,
})
const listId = `message-links-${useId()}`

defineExpose({ focus: () => field.value?.focus() })
</script>
