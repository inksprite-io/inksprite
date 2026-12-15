/* global MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ModelChip from '@/components/writer/models/ModelChip.vue'

const providers = {
  openrouter: { id: 'openrouter', name: 'OpenRouter', type: 'openrouter' },
  local: { id: 'local', name: 'Box', type: 'generic', endpoint: 'http://box:1234/v1' },
}
vi.mock('@/composables/useAIConfig', () => ({
  useAIConfig: () => ({ getProvider: id => providers[id] || null }),
}))

// The writer's connections that chat.
const theirs = ref([providers.openrouter, providers.local])
vi.mock('@/composables/useConnections.js', () => ({
  useConnections: () => ({ connectionsFor: () => theirs.value }),
}))

// The models chosen lately, newest first.
const recentModels = ref([])
vi.mock('@/composables/useApplicationState', () => ({
  useApplicationState: () => ({ recentModels }),
}))

// The models each connection's list describes, by connection.
const listed = ref({})
const load = vi.fn(async () => [])
vi.mock('@/composables/useModelLists', () => ({
  useModelLists: () => ({
    listOf: id => (listed.value[id] ? { models: listed.value[id] } : undefined),
    load,
  }),
}))

/** The popover, being asked to open and shut. */
const popover = { show: vi.fn(), hide: vi.fn(), toggle: vi.fn() }

/** The model chosen and its effort, as a holder gives them. */
const CHOSEN = { providerId: 'openrouter', model: 'some/model', effort: 'medium' }

/** Mount it with the popover open: its content, as it shows once opened. */
const mountChip = (props = {}, attrs = {}) =>
  mount(ModelChip, {
    props: { ...CHOSEN, ...props },
    attrs,
    global: {
      plugins: [PrimeVue],
      directives: { tooltip: {} },
      stubs: {
        Popover: {
          name: 'Popover',
          emits: ['show', 'hide'],
          template: '<div data-popover><slot /></div>',
          methods: popover,
        },
      },
    },
  })

const chip = wrapper => wrapper.find('[data-model-chip]')

/** What the chip says, a part at a time: the connection, the model, the effort. */
const words = wrapper =>
  chip(wrapper)
    .findAll('span')
    .filter(span => span.element.children.length === 0)
    .map(span => span.text())

const modelSelect = wrapper => wrapper.findComponent('[data-quick-model]')
const effortSelect = wrapper => wrapper.findComponent('[data-quick-effort]')

describe('ModelChip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    theirs.value = [providers.openrouter, providers.local]
    recentModels.value = []
    listed.value = {}
  })

  it('lists the model chosen, then those used lately, then the recommended ones', async () => {
    listed.value = { openrouter: [{ id: 'some/model', name: 'Some Model' }] }
    recentModels.value = [
      { providerId: 'local', model: 'qwen' },
      { providerId: 'openrouter', model: 'some/model' },
      // On a connection removed since.
      { providerId: 'gone', model: 'old' },
    ]
    const wrapper = mountChip()
    const select = modelSelect(wrapper)

    expect(select.props('modelValue')).toBe('openrouter\nsome/model')
    // Eight at most: the rest are OpenRouter's recommended ones.
    expect(select.props('options').map(one => [one.label, one.detail])).toEqual([
      ['Some Model', 'OpenRouter'],
      ['qwen', 'Box'],
      ['~anthropic/claude-sonnet-latest', 'OpenRouter'],
      ['z-ai/glm-5.2', 'OpenRouter'],
      ['~google/gemini-flash-latest', 'OpenRouter'],
      ['~moonshotai/kimi-latest', 'OpenRouter'],
      ['~deepseek/deepseek-pro-latest', 'OpenRouter'],
      ['google/gemma-4-31b-it:free', 'OpenRouter'],
    ])

    // A pick is the holder's to take: the chip keeps nothing.
    await select.vm.$emit('update:modelValue', 'local\nqwen')
    expect(wrapper.emitted('use')).toEqual([[{ providerId: 'local', model: 'qwen' }]])
    expect(select.props('modelValue')).toBe('openrouter\nsome/model')
  })

  it('offers no recommended ones for a connection with none, and names no connection where there is one', () => {
    theirs.value = [providers.local]

    expect(
      modelSelect(mountChip({ providerId: 'local', model: 'qwen' }))
        .props('options')
        .map(one => [one.label, one.detail])
    ).toEqual([['qwen', '']])
  })

  it('offers a model only the efforts it takes, and shows the one it would be sent', async () => {
    // Always thinks, at two levels: no Disabled, and Medium is sent as High.
    listed.value = {
      openrouter: [
        {
          id: 'some/model',
          traits: {
            reasoning: { optional: false, levels: ['high', 'xhigh'], defaultLevel: 'high' },
          },
        },
      ],
    }
    const wrapper = mountChip()
    const select = effortSelect(wrapper)

    expect(select.props('options').map(option => option.value)).toEqual(['high', 'xhigh'])
    expect(select.props('modelValue')).toBe('high')

    await select.vm.$emit('update:modelValue', 'xhigh')
    expect(wrapper.emitted('update:effort')).toEqual([['xhigh']])
  })

  it('offers what there always was while the model is not described', () => {
    expect(
      effortSelect(mountChip())
        .props('options')
        .map(option => option.value)
    ).toEqual(['disabled', 'enabled', 'low', 'medium', 'high'])
  })

  it('greys the effort out for a model with none to choose, rather than taking it away', () => {
    const select = effortSelect(mountChip({ providerId: 'local', model: 'qwen' }))

    expect(select.exists()).toBe(true)
    expect(select.props('disabled')).toBe(true)
  })

  it('asks for every model from Other models…, shutting the popover', async () => {
    const wrapper = mountChip()

    await wrapper.find('[data-action="other-models"]').trigger('click')

    expect(popover.hide).toHaveBeenCalled()
    expect(wrapper.emitted('other-models')).toHaveLength(1)
    expect(wrapper.emitted('model-settings')).toBeUndefined()
  })

  it('asks for the model’s settings from the button beside Model, shutting the popover', async () => {
    const wrapper = mountChip()
    const sliders = wrapper.find('[data-action="open-model-settings"]')
    expect(sliders.element.tagName).toBe('BUTTON')
    expect(sliders.attributes('aria-label')).toBe('Model settings')
    // In the corner, on the Model label's line.
    expect(sliders.element.parentElement.querySelector('label').textContent).toBe('Model')

    await sliders.trigger('click')

    expect(popover.hide).toHaveBeenCalled()
    expect(wrapper.emitted('model-settings')).toHaveLength(1)
    expect(wrapper.emitted('other-models')).toBeUndefined()
  })

  it('has no settings to open for a model on none of the writer’s connections', () => {
    theirs.value = [providers.local]
    expect(mountChip().find('[data-action="open-model-settings"]').exists()).toBe(false)
  })

  it('has Other models… as a button under the effort, not a row among the models', () => {
    const wrapper = mountChip()
    const other = wrapper.find('[data-action="other-models"]')

    expect(other.element.tagName).toBe('BUTTON')
    expect(other.text()).toBe('Other models…')
    expect(
      modelSelect(wrapper)
        .props('options')
        .some(option => /other models/i.test(option.label))
    ).toBe(false)
    // The model, the effort, then the button.
    const order = [
      ...wrapper
        .find('[data-popover]')
        .element.querySelectorAll(
          '[data-quick-model], [data-quick-effort], [data-action="other-models"]'
        ),
    ]
    expect(order.at(-1)).toBe(other.element)
    expect(order).toHaveLength(3)
  })

  it('says when its popover opens and shuts, asking the menu’s connections what they serve as it opens', async () => {
    recentModels.value = [{ providerId: 'local', model: 'qwen' }]
    listed.value = { openrouter: [{ id: 'some/model', name: 'Some Model' }] }
    const wrapper = mountChip()
    load.mockClear()
    const shown = wrapper.findComponent({ name: 'Popover' })

    shown.vm.$emit('show')
    expect(wrapper.emitted('update:open')).toEqual([[true]])
    // OpenRouter's list is in already.
    expect(load.mock.calls).toEqual([['local']])

    shown.vm.$emit('hide')
    expect(wrapper.emitted('update:open')).toEqual([[true], [false]])
  })

  describe('the chip', () => {
    it('says the connection, the model by its listed name, and the effort', () => {
      listed.value = { openrouter: [{ id: 'some/model', name: 'Some Model' }] }
      const wrapper = mountChip()

      expect(words(wrapper)).toEqual(['OpenRouter', 'Some Model', 'Medium'])
      expect(chip(wrapper).attributes('aria-label')).toBe('Model: OpenRouter, Some Model, Medium')
      expect(chip(wrapper).attributes('aria-haspopup')).toBe('true')
    })

    it('leaves out the maker OpenRouter puts before a name, but says it to a screen reader', () => {
      listed.value = { openrouter: [{ id: 'some/model', name: 'Makers: Some Model' }] }
      const wrapper = mountChip()

      expect(chip(wrapper).find('.font-medium').text()).toBe('Some Model')
      expect(chip(wrapper).attributes('aria-label')).toBe(
        'Model: OpenRouter, Makers: Some Model, Medium'
      )
    })

    it('says a model not listed by its id, without the path before it', () => {
      const wrapper = mountChip()

      expect(chip(wrapper).find('.font-medium').text()).toBe('model')
    })

    it('says Thinking off and Thinking for a switch, and a level by its name', async () => {
      const wrapper = mountChip()

      await wrapper.setProps({ effort: 'disabled' })
      expect(words(wrapper)).toEqual(['OpenRouter', 'model', 'Thinking off'])

      await wrapper.setProps({ effort: 'enabled' })
      expect(words(wrapper)).toEqual(['OpenRouter', 'model', 'Thinking'])

      await wrapper.setProps({ effort: 'high' })
      expect(words(wrapper)).toEqual(['OpenRouter', 'model', 'High'])
    })

    it('says no effort for a model with none to choose', () => {
      const wrapper = mountChip({ providerId: 'local', model: 'qwen' })

      expect(words(wrapper)).toEqual(['Box', 'qwen'])
      expect(chip(wrapper).attributes('aria-label')).toBe('Model: Box, qwen')
    })

    it('says Choose a model with none chosen', () => {
      const wrapper = mountChip({ providerId: null, model: null })

      expect(chip(wrapper).text()).toBe('Choose a model')
      expect(chip(wrapper).attributes('aria-label')).toBe('Model: Choose a model')
      expect(modelSelect(wrapper).props('modelValue')).toBeNull()
      expect(load).not.toHaveBeenCalled()
    })

    it('leaves the connection out of a row under 28rem, and never shrinks the effort', () => {
      const wrapper = mountChip()
      const connection = chip(wrapper)
        .findAll('span')
        .find(span => span.text() === 'OpenRouter')
      const effort = chip(wrapper)
        .findAll('span')
        .find(span => span.text() === 'Medium')

      // Hidden until the chips' row, a container, is `@md` wide: 28rem.
      expect(connection.classes()).toEqual(expect.arrayContaining(['hidden', '@md:inline']))
      expect(effort.classes()).toContain('flex-none')
      // The effort wraps out of sight before the model is cut.
      expect(effort.element.parentElement.className).toContain('flex-wrap')
      expect(effort.element.parentElement.className).toContain('overflow-hidden')
    })

    it('takes where the row places it, and leaves the popover out of it', () => {
      const wrapper = mountChip({}, { class: 'ml-auto' })

      expect(chip(wrapper).classes()).toContain('ml-auto')
      expect(wrapper.find('[data-popover]').classes()).not.toContain('ml-auto')
    })

    it('opens its popover on a click, and beside itself when asked from elsewhere', async () => {
      const wrapper = mountChip()

      await chip(wrapper).trigger('click')
      expect(popover.toggle).toHaveBeenCalledTimes(1)

      // Asked with no click, as a failed reply's fix asks.
      wrapper.vm.show()
      expect(popover.show).toHaveBeenLastCalledWith(
        { currentTarget: chip(wrapper).element },
        chip(wrapper).element
      )

      // Asked with the click on another button, as the banner's asks: the
      // click is handed on, so the popover does not take it for one outside.
      const button = document.createElement('button')
      const click = new MouseEvent('click')
      button.addEventListener('click', event => wrapper.vm.show(event))
      button.dispatchEvent(click)
      expect(popover.show).toHaveBeenLastCalledWith(click, chip(wrapper).element)
    })

    it('asks the model’s connection what it serves, for the model’s name', async () => {
      const wrapper = mountChip()
      expect(load).toHaveBeenCalledWith('openrouter')

      // And another's, as the model chosen moves to it.
      await wrapper.setProps({ providerId: 'local', model: 'qwen' })
      expect(load).toHaveBeenLastCalledWith('local')

      load.mockClear()
      listed.value = { openrouter: [{ id: 'some/model', name: 'Some Model' }] }
      mountChip()
      expect(load).not.toHaveBeenCalled()
    })
  })

  describe('in a row too narrow for the effort', () => {
    /** @type {() => void} */
    let resized

    beforeEach(() => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback) {
            resized = callback
          }
          observe() {}
          disconnect() {}
        }
      )
    })
    afterEach(() => vi.unstubAllGlobals())

    /** Give an element a box, as a layout would. */
    const box = (element, { top = 0, width = 0 }) =>
      (element.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, width }))

    it('holds the chip to the model’s whole name, and lets go once there is room again', async () => {
      const wrapper = mountChip()
      const el = chip(wrapper).element
      const line = el.querySelector('span')
      const [name, effort] = line.children
      Object.defineProperty(name, 'scrollWidth', { value: 70 })

      // Both on one line: nothing held.
      box(el, { width: 150 })
      box(line, { width: 130 })
      box(name, { top: 0, width: 70 })
      box(effort, { top: 0, width: 40 })
      resized()
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('')

      // The effort wrapped to a line of its own, out of sight: the chip is
      // what is around its line (20), the name (70), and a pixel.
      box(el, { width: 120 })
      box(line, { width: 100 })
      box(effort, { top: 16, width: 40 })
      resized()
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('91px')

      // Held while the row has no room for the effort beside it…
      Object.defineProperty(el.parentElement, 'clientWidth', { value: 130, configurable: true })
      resized()
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('91px')

      // …and let go once it has.
      Object.defineProperty(el.parentElement, 'clientWidth', { value: 300, configurable: true })
      resized()
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('')
    })

    it('starts again when what the chip says changes', async () => {
      const wrapper = mountChip()
      const el = chip(wrapper).element
      const line = el.querySelector('span')
      const [name, effort] = line.children
      Object.defineProperty(name, 'scrollWidth', { value: 70 })
      box(el, { width: 120 })
      box(line, { width: 100 })
      box(name, { top: 0 })
      box(effort, { top: 16, width: 40 })
      resized()
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('91px')

      // A model with no effort to show has nothing to hold the chip for.
      await wrapper.setProps({ providerId: 'local', model: 'qwen' })
      await wrapper.vm.$nextTick()
      expect(el.style.maxWidth).toBe('')
    })
  })
})
