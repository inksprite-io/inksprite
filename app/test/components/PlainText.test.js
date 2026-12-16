import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import { EditorView } from '@codemirror/view'
import PlainText from '@/components/writer/editor/PlainText.vue'
import { useLastFind } from '@/composables/useLastFind.js'

const TEXT = 'The road went on.\nAt the end of the road, a gate.\nThen the road again.'

const mountText = () =>
  mount(PlainText, {
    props: { text: TEXT, caret: false },
    attachTo: document.body,
    global: { plugins: [PrimeVue], directives: { tooltip: Tooltip } },
  })

/** @returns {EditorView} */
const viewIn = wrapper => EditorView.findFromDOM(wrapper.find('.cm-editor').element)

describe('PlainText, its find', () => {
  it('opens on what was last looked for with its matches marked, none gone to and the caret left', async () => {
    useLastFind().query.value = 'road'
    const wrapper = mountText()
    await flushPromises()
    const view = viewIn(wrapper)
    view.dispatch({ selection: { anchor: 25 } })

    expect(wrapper.vm.openFind()).toBe(true)
    await flushPromises()
    expect(wrapper.find('[data-find-query]').element.value).toBe('road')
    expect(wrapper.find('[data-find-status]').text()).toBe('3 found')
    expect(view.state.selection.main.from).toBe(25)
    expect(view.state.selection.main.empty).toBe(true)

    // Enter goes to the next after the caret: the second.
    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(wrapper.find('[data-find-status]').text()).toBe('2 of 3')
    wrapper.unmount()
  })

  it('goes to the words selected, as before', async () => {
    useLastFind().query.value = 'gate'
    const wrapper = mountText()
    await flushPromises()
    const view = viewIn(wrapper)
    view.dispatch({ selection: { anchor: 4, head: 8 } })

    wrapper.vm.openFind()
    await flushPromises()
    expect(wrapper.find('[data-find-query]').element.value).toBe('road')
    expect(wrapper.find('[data-find-status]').text()).toBe('1 of 3')
    wrapper.unmount()
  })
})
