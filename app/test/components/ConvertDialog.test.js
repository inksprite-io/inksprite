import { describe, it, expect, beforeEach, vi } from 'vitest'
import { computed, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConvertDialog from '@/components/writer/tree/ConvertDialog.vue'

const providers = {
  openrouter: { id: 'openrouter', name: 'OpenRouter', type: 'openrouter' },
  local: { id: 'local', name: 'Box', type: 'generic', endpoint: 'http://box:1234/v1' },
}

// What new chats start on, and each model's settings, by connection and model.
const starting = ref(/** @type {any} */ (null))
const settings = ref(/** @type {Record<string, any>} */ ({}))
vi.mock('@/composables/useAIConfig', () => ({
  useAIConfig: () => ({
    getProvider: id => providers[id] || null,
    startingPreset: computed(() => starting.value),
    presetOf: choice =>
      choice ? (settings.value[`${choice.providerId}\n${choice.model}`] ?? null) : null,
  }),
}))

// Convert's own model and effort, kept from the last conversion.
const workflows = ref(/** @type {Record<string, any>} */ ({}))
const setWorkflow = vi.fn()
vi.mock('@/composables/useApplicationState', () => ({
  useApplicationState: () => ({ workflows, setWorkflow }),
}))

/** A document of 40,000 characters: 10,000 tokens or so. */
const documents = {
  paper: { id: 'paper', content: 'x'.repeat(40000), wordCount: 7000 },
  notes: { id: 'notes', content: 'x'.repeat(400), wordCount: 70 },
}
vi.mock('@/composables/useDocuments', () => ({
  useDocuments: () => ({ get: id => documents[id] ?? null }),
}))

const convert = vi.fn()
vi.mock('@/composables/useJobs.js', () => ({ useJobs: () => ({ convert }) }))

const showJobs = vi.fn()
vi.mock('@/composables/useJobsToast.js', () => ({ useJobsToast: () => ({ show: showJobs }) }))

const toastError = vi.fn()
vi.mock('@/composables/useToast.js', () => ({ useToast: () => ({ error: toastError }) }))

// The models each connection's list describes, by connection.
const listed = ref(/** @type {Record<string, any[]>} */ ({}))
vi.mock('@/composables/useModelLists', () => ({
  useModelLists: () => ({
    listOf: id => (listed.value[id] ? { models: listed.value[id] } : undefined),
    load: async () => [],
  }),
}))

/** A token read and a token written, in dollars. */
const PRICED = { prompt: 0.000003, completion: 0.000015 }

/** The chip, reduced to what it is given and what it says back. */
const ModelChip = {
  name: 'ModelChip',
  props: ['providerId', 'model', 'effort'],
  emits: ['use', 'update:effort', 'update:open', 'other-models', 'model-settings'],
  template: '<button data-model-chip />',
}

const ModelPickerDialog = {
  name: 'ModelPickerDialog',
  props: ['providerId', 'model', 'settings'],
  emits: ['use', 'close'],
  template: '<div data-model-picker-dialog />',
}

/** The dialog, showing while it is visible, its footer under what it holds. */
const Dialog = {
  name: 'Dialog',
  props: ['visible', 'header', 'closeOnEscape'],
  emits: ['update:visible'],
  template:
    '<div v-if="visible" data-dialog><h2>{{ header }}</h2><slot /><slot name="footer" /></div>',
}

const mountDialog = (documentId = 'paper') =>
  mount(ConvertDialog, {
    props: { storyId: 'story_1', documentId },
    global: { plugins: [PrimeVue], stubs: { Dialog, ModelChip, ModelPickerDialog } },
  })

const chip = wrapper => wrapper.findComponent({ name: 'ModelChip' })
const picker = wrapper => wrapper.findComponent({ name: 'ModelPickerDialog' })
const dialog = wrapper => wrapper.findComponent({ name: 'Dialog' })
const size = wrapper => wrapper.find('[data-convert-size]').text()
const cost = wrapper => wrapper.find('[data-convert-cost]').text()
const confirmButton = wrapper => wrapper.find('[data-action="convert-confirm"]')

describe('ConvertDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    starting.value = { providerId: 'openrouter', model: 'some/model' }
    settings.value = {}
    workflows.value = {}
    listed.value = { openrouter: [{ id: 'some/model', pricing: PRICED }] }
    convert.mockResolvedValue(undefined)
  })

  it('asks about the document it is given, and shows nothing without one', () => {
    const wrapper = mountDialog()
    expect(wrapper.find('[data-dialog] h2').text()).toBe('Convert to Markdown?')

    expect(mountDialog(null).find('[data-dialog]').exists()).toBe(false)
  })

  it('says the words, the tokens the conversion comes to, and what they cost on the model', () => {
    const wrapper = mountDialog()

    // A model that thinks at Medium: what it thinks is counted with what it writes.
    expect(size(wrapper)).toBe('7,000 words. About 42k tokens to convert.')
    expect(cost(wrapper)).toBe('Estimated cost: ~$0.36')
  })

  it('counts no thinking for a model that is not thinking, as its effort is changed', async () => {
    const wrapper = mountDialog()

    await chip(wrapper).vm.$emit('update:effort', 'disabled')

    expect(chip(wrapper).props('effort')).toBe('disabled')
    expect(size(wrapper)).toBe('7,000 words. About 33k tokens to convert.')
    expect(cost(wrapper)).toBe('Estimated cost: ~$0.22')
  })

  it('prices a variant OpenRouter routes by as its model', () => {
    starting.value = { providerId: 'openrouter', model: 'some/model:nitro' }

    expect(cost(mountDialog())).toBe('Estimated cost: ~$0.36')
  })

  it('keeps the cost’s line, empty, for a model with no price listed', () => {
    starting.value = { providerId: 'local', model: 'qwen' }
    const wrapper = mountDialog()

    // A server at home has no effort to choose, so nothing is thought.
    expect(size(wrapper)).toBe('7,000 words. About 33k tokens to convert.')
    expect(wrapper.find('[data-convert-cost]').exists()).toBe(true)
    expect(cost(wrapper)).toBe('')
  })

  it('starts the first time on what new chats start on, at the effort its settings say', () => {
    settings.value = {
      'openrouter\nsome/model': { generationOverrides: { reasoningEffort: 'high' } },
    }

    expect(chip(mountDialog()).props()).toEqual({
      providerId: 'openrouter',
      model: 'some/model',
      effort: 'high',
    })
  })

  it('starts on the model and the effort last converted with', () => {
    workflows.value = { convert: { providerId: 'local', model: 'qwen', reasoningEffort: 'low' } }

    expect(chip(mountDialog()).props()).toEqual({
      providerId: 'local',
      model: 'qwen',
      effort: 'low',
    })
  })

  it('has nothing to convert with, until a model is chosen, with no model to start on', async () => {
    starting.value = null
    const wrapper = mountDialog()

    expect(chip(wrapper).props('model')).toBeNull()
    expect(confirmButton(wrapper).attributes('disabled')).toBeDefined()
    expect(cost(wrapper)).toBe('')

    await chip(wrapper).vm.$emit('use', { providerId: 'openrouter', model: 'some/model' })
    expect(chip(wrapper).props('model')).toBe('some/model')
    expect(confirmButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('keeps the model and the effort chosen as Convert’s, and starts the conversion', async () => {
    const wrapper = mountDialog()
    await chip(wrapper).vm.$emit('use', { providerId: 'local', model: 'qwen' })
    await chip(wrapper).vm.$emit('update:effort', 'low')

    await confirmButton(wrapper).trigger('click')
    await flushPromises()

    expect(setWorkflow).toHaveBeenCalledWith('convert', {
      providerId: 'local',
      model: 'qwen',
      reasoningEffort: 'low',
    })
    expect(convert).toHaveBeenCalledWith('story_1', 'paper')
    expect(showJobs).toHaveBeenCalled()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('leaves the effort to the model’s settings where none was chosen', async () => {
    const wrapper = mountDialog()

    await confirmButton(wrapper).trigger('click')
    await flushPromises()

    expect(setWorkflow).toHaveBeenCalledWith('convert', {
      providerId: 'openrouter',
      model: 'some/model',
      reasoningEffort: null,
    })
  })

  it('says why a conversion didn’t start, and stays open', async () => {
    convert.mockRejectedValue(new Error('The file is gone.'))
    const wrapper = mountDialog()

    await confirmButton(wrapper).trigger('click')
    await flushPromises()

    expect(toastError).toHaveBeenCalledWith("The conversion couldn't start. The file is gone.")
    expect(showJobs).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('closes on Cancel, and as the dialog is put away', async () => {
    const wrapper = mountDialog()

    await wrapper.find('[data-action="convert-cancel"]').trigger('click')
    dialog(wrapper).vm.$emit('update:visible', false)

    expect(wrapper.emitted('close')).toHaveLength(2)
    expect(convert).not.toHaveBeenCalled()
  })

  it('opens every model from the chip’s Other models…, and takes the one used', async () => {
    const wrapper = mountDialog()
    expect(picker(wrapper).exists()).toBe(false)

    await chip(wrapper).vm.$emit('other-models')
    expect(picker(wrapper).props()).toEqual({
      providerId: 'openrouter',
      model: 'some/model',
      settings: false,
    })

    await picker(wrapper).vm.$emit('use', { providerId: 'local', model: 'qwen' })
    await picker(wrapper).vm.$emit('close')
    expect(picker(wrapper).exists()).toBe(false)
    expect(chip(wrapper).props('model')).toBe('qwen')
  })

  it('opens the model’s settings from the chip’s sliders', async () => {
    const wrapper = mountDialog()

    await chip(wrapper).vm.$emit('model-settings')

    expect(picker(wrapper).props('settings')).toBe(true)
  })

  it('leaves Escape to the chip’s popover and to the model picker while they are open', async () => {
    const wrapper = mountDialog()
    const closesOnEscape = () => dialog(wrapper).props('closeOnEscape')
    expect(closesOnEscape()).toBe(true)

    await chip(wrapper).vm.$emit('update:open', true)
    expect(closesOnEscape()).toBe(false)
    await chip(wrapper).vm.$emit('update:open', false)
    expect(closesOnEscape()).toBe(true)

    await chip(wrapper).vm.$emit('other-models')
    expect(closesOnEscape()).toBe(false)
    await picker(wrapper).vm.$emit('close')
    expect(closesOnEscape()).toBe(true)
  })

  it('starts afresh for the next document, whatever was left open', async () => {
    const wrapper = mountDialog()
    await chip(wrapper).vm.$emit('use', { providerId: 'local', model: 'qwen' })
    await chip(wrapper).vm.$emit('update:open', true)
    await chip(wrapper).vm.$emit('model-settings')

    // Closed with the chip's popover open, which never said it shut.
    await wrapper.setProps({ documentId: null })
    await wrapper.setProps({ documentId: 'notes' })

    expect(picker(wrapper).exists()).toBe(false)
    expect(dialog(wrapper).props('closeOnEscape')).toBe(true)
    expect(chip(wrapper).props('model')).toBe('some/model')
    expect(size(wrapper)).toBe('70 words. About 400 tokens to convert.')
  })
})
