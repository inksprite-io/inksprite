/* global KeyboardEvent */
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import MessageEditField from '@/components/writer/chats/MessageEditField.vue'

const DOCUMENTS = [
  { key: 'cast', title: 'Cast list', detail: 'Notes', href: 'Notes/Cast%20list.md' },
  { key: 'plan', title: 'Plan', detail: '', href: 'Plan.md' },
]

vi.mock('@/composables/useDocumentLinks.js', () => ({
  useDocumentLinks: () => ({
    suggest: (query, _from, { words } = {}) =>
      DOCUMENTS.filter(entry => entry.title.toLowerCase().includes(query.toLowerCase())).map(
        entry => (words ? { ...entry, words: 120 } : entry)
      ),
    chatLink: (href, words) => `[${words}](<${decodeURI(href).replace(/\.md$/, '')}>)`,
    chatPath: href => decodeURI(href).replace(/\.md$/, ''),
  }),
}))

/** PrimeVue's textarea, as the plain one it draws. */
const Textarea = {
  name: 'Textarea',
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: `<textarea :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`,
}

/** The field in the page, holding what it is given and what is typed into it. */
const mountField = async (props = {}) => {
  const wrapper = mount(MessageEditField, {
    props: {
      storyId: 'story',
      modelValue: '',
      'onUpdate:modelValue': value => wrapper.setProps({ modelValue: value }),
      ...props,
    },
    attrs: { 'aria-label': 'Edit message', rows: 3 },
    attachTo: document.body,
    global: { stubs: { Textarea } },
  })
  // The field is listened to once it is in the page.
  await nextTick()
  return wrapper
}

/** Type into the field, the caret left at the end. */
const type = async (wrapper, text) => {
  const field = wrapper.find('textarea')
  field.element.focus()
  field.element.value = text
  field.element.setSelectionRange(text.length, text.length)
  await field.trigger('input')
  await nextTick()
}

/** Press a key in the field, and say whether anything took it. */
const press = async (wrapper, key) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  wrapper.find('textarea').element.dispatchEvent(event)
  await nextTick()
  await nextTick()
  return event.defaultPrevented
}

const list = wrapper => wrapper.find('[role="listbox"]')
const options = wrapper => wrapper.findAll('[role="option"]').map(option => option.text())

describe('MessageEditField', () => {
  it('hands what it is given to the textarea', async () => {
    const wrapper = await mountField({ modelValue: 'As it was said.' })
    const field = wrapper.find('textarea')

    expect(field.element.value).toBe('As it was said.')
    expect(field.attributes('aria-label')).toBe('Edit message')
    expect(field.attributes('rows')).toBe('3')
    expect(list(wrapper).exists()).toBe(false)
  })

  it('lists the documents under the field after [[', async () => {
    const wrapper = await mountField()

    await type(wrapper, 'See [[pl')

    expect(list(wrapper).exists()).toBe(true)
    // Under it: over it is the message being edited.
    expect(list(wrapper).classes()).toContain('top-full')
    expect(options(wrapper)).toEqual(['Plan'])
    const field = wrapper.find('textarea')
    expect(field.attributes('aria-controls')).toBe(list(wrapper).attributes('id'))
    expect(field.attributes('aria-activedescendant')).toBe(`${list(wrapper).attributes('id')}-0`)
  })

  it('takes Enter for the list while it is open, and puts the document in as a link', async () => {
    const wrapper = await mountField()
    await type(wrapper, 'See [[pl')

    expect(await press(wrapper, 'Enter')).toBe(true)

    expect(wrapper.props('modelValue')).toBe('See [Plan](</Plan>)')
    expect(list(wrapper).exists()).toBe(false)
  })

  it('takes Escape for the list while it is open, and leaves the next to the edit', async () => {
    const wrapper = await mountField()
    await type(wrapper, 'See [[pl')

    expect(await press(wrapper, 'Escape')).toBe(true)
    expect(list(wrapper).exists()).toBe(false)
    expect(wrapper.props('modelValue')).toBe('See [[pl')

    expect(await press(wrapper, 'Escape')).toBe(false)
  })

  it('leaves Enter to the edit where no list is open', async () => {
    const wrapper = await mountField()
    await type(wrapper, 'Nothing to pick.')

    expect(await press(wrapper, 'Enter')).toBe(false)
  })

  it('puts in the one clicked, and moves to the one the pointer is on', async () => {
    const wrapper = await mountField()
    await type(wrapper, '[[')
    expect(options(wrapper)).toEqual(['Cast listNotes', 'Plan'])

    await wrapper.findAll('[role="option"]')[1].trigger('mousemove')
    expect(wrapper.findAll('[role="option"]')[1].attributes('aria-selected')).toBe('true')

    await wrapper.findAll('[role="option"]')[0].trigger('click')
    await nextTick()
    expect(wrapper.props('modelValue')).toBe('[Cast list](</Notes/Cast list>)')
  })

  it('attaches a document after @ in what the writer said, with how long it is', async () => {
    const wrapper = await mountField()

    await type(wrapper, 'Read @pl')
    expect(options(wrapper)).toEqual(['Plan120 words'])

    await press(wrapper, 'Enter')
    expect(wrapper.props('modelValue')).toBe('Read @[Plan](</Plan>)')
  })

  it('attaches nothing in what the model said, and still links', async () => {
    const wrapper = await mountField({ attach: false })

    await type(wrapper, 'Read @pl')
    expect(list(wrapper).exists()).toBe(false)

    await type(wrapper, 'Read [[pl')
    expect(options(wrapper)).toEqual(['Plan'])
  })

  it('takes the focus when it is asked to', async () => {
    const wrapper = await mountField()
    document.body.focus()

    wrapper.vm.focus()

    expect(document.activeElement).toBe(wrapper.find('textarea').element)
  })
})
