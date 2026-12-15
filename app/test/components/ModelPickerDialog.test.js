import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ModelPickerDialog from '@/components/writer/models/ModelPickerDialog.vue'

// The writer's connections that chat.
const theirs = [{ id: 'openrouter' }, { id: 'local' }]
vi.mock('@/composables/useConnections.js', () => ({
  useConnections: () => ({ connectionsFor: () => theirs }),
}))

/** The picker, reduced to what it is shown and its chosen model being opened. */
const openChosen = vi.fn()
const ModelPicker = {
  name: 'ModelPicker',
  props: ['providerId', 'model'],
  emits: ['update:choice', 'use'],
  template: '<div data-picker />',
  methods: { openChosen },
}

/** The dialog, always showing, with its footer under what it holds. */
const Dialog = {
  name: 'Dialog',
  emits: ['update:visible'],
  template: '<div data-dialog><slot /><slot name="footer" /></div>',
}

const mountDialog = props =>
  mount(ModelPickerDialog, {
    props,
    global: { plugins: [PrimeVue], stubs: { Dialog, ModelPicker } },
  })

const picker = wrapper => wrapper.findComponent({ name: 'ModelPicker' })
const useButton = wrapper => wrapper.find('[data-action="use-model"]')

describe('ModelPickerDialog', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens on the model in use, and on its settings when asked', async () => {
    const wrapper = mountDialog({ providerId: 'local', model: 'qwen', settings: true })
    await flushPromises()

    expect(picker(wrapper).props()).toEqual({ providerId: 'local', model: 'qwen' })
    expect(openChosen).toHaveBeenCalledTimes(1)
  })

  it('opens on the list alone when the settings are not asked for', async () => {
    const wrapper = mountDialog({ providerId: 'local', model: 'qwen' })
    await flushPromises()

    expect(picker(wrapper).props()).toEqual({ providerId: 'local', model: 'qwen' })
    expect(openChosen).not.toHaveBeenCalled()
  })

  it('opens on the writer’s first connection, with nothing chosen, for a model on none of theirs', async () => {
    const wrapper = mountDialog({ providerId: 'gone', model: 'old' })
    await flushPromises()

    expect(picker(wrapper).props()).toEqual({ providerId: 'openrouter', model: null })
    expect(useButton(wrapper).attributes('disabled')).toBeDefined()
  })

  it('takes the model clicked on Use, and closes', async () => {
    const wrapper = mountDialog({ providerId: 'local', model: 'qwen' })
    await picker(wrapper).vm.$emit('update:choice', {
      providerId: 'openrouter',
      model: 'some/model',
    })
    expect(picker(wrapper).props('model')).toBe('some/model')

    await useButton(wrapper).trigger('click')

    expect(wrapper.emitted('use')).toEqual([[{ providerId: 'openrouter', model: 'some/model' }]])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('takes a model double-clicked at once', async () => {
    const wrapper = mountDialog({ providerId: 'local', model: 'qwen' })

    await picker(wrapper).vm.$emit('use', { providerId: 'openrouter', model: 'some/model' })

    expect(wrapper.emitted('use')).toEqual([[{ providerId: 'openrouter', model: 'some/model' }]])
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('closes on Cancel, and as the dialog is put away, taking nothing', async () => {
    const wrapper = mountDialog({ providerId: 'local', model: 'qwen' })

    await wrapper
      .findAll('button')
      .find(button => button.text() === 'Cancel')
      .trigger('click')
    wrapper.findComponent({ name: 'Dialog' }).vm.$emit('update:visible', false)

    expect(wrapper.emitted('close')).toHaveLength(2)
    expect(wrapper.emitted('use')).toBeUndefined()
  })
})
