<template>
  <Dialog
    :visible="documentId !== null"
    header="Convert to Markdown?"
    :modal="true"
    :close-on-escape="!chipOpen && !choosing"
    class="w-full max-w-lg"
    data-convert-dialog
    @update:visible="open => open || emit('close')"
  >
    <div class="flex flex-col gap-4 text-sm text-surface-700 dark:text-surface-200">
      <!-- The cost keeps its line while there is none to say, a model with
           no price listed, so the dialog is one height whichever is picked. -->
      <div class="flex flex-col gap-1">
        <p data-convert-size>{{ size }}</p>
        <p class="min-h-5" data-convert-cost>{{ cost && `Estimated cost: ${cost}` }}</p>
      </div>
      <div class="@container flex min-w-0">
        <ModelChip
          :provider-id="picked?.providerId ?? null"
          :model="picked?.model ?? null"
          :effort="effort"
          @use="picked = $event"
          @update:effort="ownEffort = $event"
          @update:open="chipOpen = $event"
          @other-models="choosing = 'models'"
          @model-settings="choosing = 'settings'"
        />
      </div>
      <ModelPickerDialog
        v-if="choosing"
        :provider-id="picked?.providerId ?? null"
        :model="picked?.model ?? null"
        :settings="choosing === 'settings'"
        @use="picked = $event"
        @close="choosing = null"
      />
    </div>
    <template #footer>
      <Button
        label="Cancel"
        severity="secondary"
        outlined
        size="small"
        data-action="convert-cancel"
        @click="emit('close')"
      />
      <Button
        label="Convert"
        size="small"
        :disabled="!picked"
        :loading="busy"
        data-action="convert-confirm"
        @click="convert"
      />
    </template>
  </Dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import ModelChip from '../models/ModelChip.vue'
import ModelPickerDialog from '../models/ModelPickerDialog.vue'
import { resolveAISettings } from '@/ai/defaults.js'
import { fitEffort } from '@/ai/capabilities.js'
import { useAIConfig } from '@/composables/useAIConfig'
import { useApplicationState } from '@/composables/useApplicationState'
import { useDocuments } from '@/composables/useDocuments'
import { useJobs } from '@/composables/useJobs.js'
import { useJobsToast } from '@/composables/useJobsToast.js'
import { useModelCapabilities } from '@/composables/useModelCapabilities'
import { useModelLists } from '@/composables/useModelLists'
import { useToast } from '@/composables/useToast.js'
import { conversionTokens, costOf, formatCost, tokenCount } from '@/jobs/estimate.js'

/**
 * Asks before turning a document's text into Markdown, a long job, with what
 * it comes to: the document's words, the tokens the conversion reads and
 * writes, and what they cost on the model, where its price is listed
 * (`jobs/estimate.js`). The model and how hard it thinks are on a chip, as a
 * chat's are. They start on those last converted with, or, the first time,
 * on what new chats start on, and a conversion keeps what it ran on for the
 * next. It runs on that model's settings but for the effort, which is
 * Convert's once chosen here. A choice here is Convert's alone; no chat
 * moves.
 *
 * @typedef {Object} Props
 * @property {string} storyId
 * @property {string|null} documentId - The document asked about; null while closed
 */
const props = defineProps({
  storyId: { type: String, required: true },
  documentId: { type: String, default: null },
})

const emit = defineEmits(['close'])

const aiConfig = useAIConfig()
const { workflows, setWorkflow } = useApplicationState()
const api = useDocuments(props.storyId)
const jobs = useJobs()
const jobsToast = useJobsToast()
const toast = useToast()
const modelLists = useModelLists()

/**
 * The model it converts with: the one last converted with, or the first time,
 * what new chats start on.
 * @type {import('vue').Ref<{providerId: string, model: string}|null>}
 */
const picked = ref(null)
/**
 * How hard the model thinks, where that was chosen for Convert; null for
 * what the model's settings say.
 * @type {import('vue').Ref<string|null>}
 */
const ownEffort = ref(null)
const busy = ref(false)
/**
 * Whether the chip's popover is open. Escape shuts it, or the model picker,
 * and leaves the dialog for the next.
 */
const chipOpen = ref(false)
/**
 * What the model picker is open on: every model, or the picked one's
 * settings. Null while it is shut.
 * @type {import('vue').Ref<'models'|'settings'|null>}
 */
const choosing = ref(null)

watch(
  () => props.documentId,
  id => {
    if (!id) return
    choosing.value = null
    // The chip went with the last dialog, its popover open or not, and
    // never said it had shut.
    chipOpen.value = false
    const own = workflows.value.convert || {}
    const starting = aiConfig.startingPreset.value
    const kept = Boolean(own.providerId && own.model)
    picked.value = kept
      ? {
          providerId: /** @type {string} */ (own.providerId),
          model: /** @type {string} */ (own.model),
        }
      : starting
        ? { providerId: starting.providerId, model: starting.model }
        : null
    ownEffort.value = (kept && own.reasoningEffort) || null
  },
  { immediate: true }
)

/** The effort asked for: Convert's own, or the model's settings'. */
const effort = computed(
  () =>
    ownEffort.value ||
    resolveAISettings(aiConfig.presetOf(picked.value)?.generationOverrides).reasoningEffort
)

// Whether the model thinks as it converts: it is sent an effort, and not
// Disabled.
const capabilities = useModelCapabilities(
  () => picked.value?.providerId,
  () => picked.value?.model
)
const thinks = computed(
  () =>
    capabilities.value.efforts.length > 0 &&
    fitEffort(effort.value, capabilities.value) !== 'disabled'
)

/** About what the conversion reads and writes. */
const tokens = computed(() => {
  const document = props.documentId ? api.get(props.documentId) : null
  return conversionTokens((document?.content || '').length, thinks.value)
})

const size = computed(() => {
  const words = (props.documentId && api.get(props.documentId)?.wordCount) || 0
  const { read, written } = tokens.value
  return `${words.toLocaleString()} words. About ${tokenCount(read + written)} tokens to convert.`
})

/**
 * What a token costs on the model, by its connection's list; a variant
 * OpenRouter routes by (`:nitro`) is listed as its model. Undefined where
 * the list doesn't say, or hasn't come.
 */
const pricing = computed(() => {
  const choice = picked.value
  if (!choice) return undefined
  const listed = modelLists.listOf(choice.providerId)?.models
  const entry =
    listed?.find(one => one.id === choice.model) ??
    listed?.find(one => one.id === choice.model.replace(/:[^/]*$/, ''))
  return entry?.pricing
})

/** About what the conversion costs, or '' on a model with no price listed. */
const cost = computed(() => (pricing.value ? formatCost(costOf(tokens.value, pricing.value)) : ''))

/** Keep the model and the effort as Convert's, and start the conversion on them. */
async function convert() {
  const documentId = props.documentId
  const choice = picked.value
  if (!documentId || !choice || busy.value) return
  setWorkflow('convert', {
    providerId: choice.providerId,
    model: choice.model,
    reasoningEffort: ownEffort.value,
  })
  busy.value = true
  try {
    await jobs.convert(props.storyId, documentId)
    jobsToast.show()
    emit('close')
  } catch (error) {
    toast.error(`The conversion couldn't start. ${/** @type {Error} */ (error).message}`)
  } finally {
    busy.value = false
  }
}
</script>
