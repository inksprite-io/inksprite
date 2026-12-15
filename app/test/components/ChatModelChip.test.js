/* global Event */
import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import ChatModelChip from '@/components/writer/chats/ChatModelChip.vue'
import { useSettingsPanel } from '@/composables/useSettingsPanel.js'

// The chat's settings, as useChatSettings hands them over.
const preset = ref(/** @type {any} */ ({ providerId: 'openrouter', model: 'some/model' }))
const reasoningEffort = ref('medium')
const setModel = vi.fn()
const setReasoningEffort = vi.fn()
vi.mock('@/composables/useChatSettings', () => ({
  useChatSettings: () => ({ preset, setModel, reasoningEffort, setReasoningEffort }),
}))

/** The chip, reduced to what it is given and its popover being asked for. */
const shown = vi.fn()
const ModelChip = {
  name: 'ModelChip',
  props: ['providerId', 'model', 'effort'],
  emits: ['use', 'update:effort', 'other-models', 'model-settings'],
  template: '<button data-model-chip />',
  methods: { show: shown },
}

describe('ChatModelChip', () => {
  it('gives the chip the chat’s model and effort, and takes its choices to the chat and the settings', async () => {
    const panel = useSettingsPanel()
    const wrapper = mount(ChatModelChip, {
      props: { storyId: 'story_1', chatId: 'chat_1' },
      global: { stubs: { ModelChip } },
    })
    const chip = wrapper.findComponent({ name: 'ModelChip' })

    expect(chip.props()).toEqual({
      providerId: 'openrouter',
      model: 'some/model',
      effort: 'medium',
    })
    expect(chip.attributes('data-chat-model-chip')).toBeDefined()

    chip.vm.$emit('use', { providerId: 'local', model: 'qwen' })
    expect(setModel).toHaveBeenCalledWith('local', 'qwen')
    chip.vm.$emit('update:effort', 'high')
    expect(setReasoningEffort).toHaveBeenCalledWith('high')

    // Every model, in Settings › Models, with no card opened.
    chip.vm.$emit('other-models')
    expect(panel.visible.value).toBe(true)
    expect(panel.takeSection()).toBe('models')
    expect(panel.takePart()).toBeNull()
    panel.close()

    // The chat's model there, on its settings.
    chip.vm.$emit('model-settings')
    expect(panel.takeSection()).toBe('models')
    expect(panel.takePart()).toBe('model')
    panel.close()

    // Asked for from elsewhere, as a failed reply's fix asks.
    const click = new Event('click')
    wrapper.vm.show(click)
    expect(shown).toHaveBeenCalledWith(click)

    // A chat with no model yet.
    preset.value = null
    await wrapper.vm.$nextTick()
    expect(chip.props()).toMatchObject({ providerId: null, model: null })
  })
})
