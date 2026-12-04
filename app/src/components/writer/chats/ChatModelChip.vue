<template>
  <ModelChip
    ref="chip"
    :provider-id="preset?.providerId ?? null"
    :model="preset?.model ?? null"
    :effort="reasoningEffort"
    data-chat-model-chip
    @use="setModel($event.providerId, $event.model)"
    @update:effort="setReasoningEffort"
    @other-models="settingsPanel.open('models')"
    @model-settings="settingsPanel.open('models', 'model')"
  />
</template>

<script setup>
import { ref } from 'vue'
import ModelChip from '../models/ModelChip.vue'
import { useChatSettings } from '@/composables/useChatSettings'
import { useSettingsPanel } from '@/composables/useSettingsPanel.js'

/**
 * The chat's model and how hard it thinks, as a chip under its box. Each is
 * the chat's, and the next chat started on its profile starts with it too
 * (useChatSettings). Other models… opens Settings › Models, where a click
 * picks one for the chat, and the sliders open the chat's model there on its
 * settings.
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string} chatId - The chat, which can be the story's unstarted one
 */
const props = defineProps({
  storyId: { type: String, required: true },
  chatId: { type: String, required: true },
})

const { preset, setModel, reasoningEffort, setReasoningEffort } = useChatSettings(
  props.storyId,
  () => props.chatId
)
const settingsPanel = useSettingsPanel()

/** @type {import('vue').Ref<InstanceType<typeof ModelChip>|null>} */
const chip = ref(null)

defineExpose({
  /**
   * Open the popover beside the chip.
   * @param {Event} [event] - The click that asked
   */
  show: event => chip.value?.show(event),
})
</script>
