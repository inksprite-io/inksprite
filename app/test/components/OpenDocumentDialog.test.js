import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import OpenDocumentDialog from '@/components/writer/search/OpenDocumentDialog.vue'
import { useDocuments, clearDocumentInstances } from '@/composables/useDocuments'
import { useDocumentsStore } from '@/stores/documentsStore'
import { useApplicationState } from '@/composables/useApplicationState'
import { useEditorRequest } from '@/composables/useEditorRequest.js'

vi.mock('@/stores/db', () => ({
  default: {
    documents: {
      where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
    },
  },
}))

vi.mock('@/stores/syncStore', () => ({
  useSyncStore: () => ({ trackChange: vi.fn(), trackDelete: vi.fn(), start: () => false }),
}))

vi.mock('@/stores/storiesStore', () => ({
  useStoriesStore: () => ({
    getStory: id => (id === 'story_1' ? { id, title: 'My Novel' } : null),
    updateStory: vi.fn(),
  }),
}))

const Dialog = {
  name: 'Dialog',
  props: ['visible', 'header'],
  emits: ['update:visible', 'after-hide'],
  template: '<div v-if="visible" role="dialog"><slot /></div>',
}

const ORDER_KEY = 'ui.documentOrder'
const DAY = 86400000

describe('OpenDocumentDialog', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  /** The documents by title. @type {Record<string, string>} */
  let ids

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    useApplicationState().setState(ORDER_KEY, undefined)
    useEditorRequest().take()
    api = useDocuments('story_1')
    await api.init()

    // Each made a day after the one before.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 10, 1, 12))
    const make = write => {
      vi.setSystemTime(Date.now() + DAY)
      return write()
    }
    const root = api.root.value.id
    const draft = make(() => api.createFolder(root, 'Draft'))
    const part = make(() => api.createFolder(root, 'Part 3'))
    const notes = make(() => api.createTextDocument(root, 'Notes'))
    const made = [
      make(() => api.createTextDocument(draft.id, 'Chapter 10')),
      make(() => api.createTextDocument(part.id, 'Opening')),
      make(() => api.createTextDocument(root, 'Part 3 outline')),
      make(() => api.createTextDocument(draft.id, 'Chapter 2')),
      notes,
      // What a document holds is listed under it, as a folder's is.
      make(() =>
        useDocumentsStore().createDocument({
          storyId: 'story_1',
          parentId: notes.id,
          type: 'text',
          title: 'Harbor',
        })
      ),
    ]
    vi.useRealTimers()
    ids = Object.fromEntries(made.map(document => [document.title, document.id]))
  })

  afterEach(() => vi.useRealTimers())

  const mountDialog = async () => {
    const wrapper = mount(OpenDocumentDialog, {
      props: { visible: false, storyId: 'story_1' },
      global: { plugins: [PrimeVue], stubs: { Dialog } },
    })
    await wrapper.setProps({ visible: true })
    await flushPromises()
    return wrapper
  }

  /** The documents in the table, by path, in order. */
  const paths = wrapper => wrapper.findAll('[data-document]').map(row => row.find('td').text())

  const search = wrapper => wrapper.find('[data-document-search]')

  /** The row Enter would open. */
  const chosen = wrapper => {
    const row = wrapper.find('tr.bg-surface-200')
    return row.exists() ? row.find('td').text() : null
  }

  const byName = () => useApplicationState().setState(ORDER_KEY, { by: 'name', descending: false })

  it('lists every document that opens by its path, folders in it but not as rows', async () => {
    byName()
    const wrapper = await mountDialog()

    expect(paths(wrapper)).toEqual([
      'Draft/Chapter 2',
      'Draft/Chapter 10',
      'Notes',
      'Notes/Harbor',
      'Part 3/Opening',
      'Part 3 outline',
    ])
  })

  it('finds documents by words of their paths as it is typed, those named so first', async () => {
    byName()
    const wrapper = await mountDialog()

    await search(wrapper).setValue('PART 3')
    expect(paths(wrapper)).toEqual(['Part 3 outline', 'Part 3/Opening'])

    await search(wrapper).setValue('draft 10')
    expect(paths(wrapper)).toEqual(['Draft/Chapter 10'])
    expect(wrapper.find('[data-no-documents]').exists()).toBe(false)

    await search(wrapper).setValue('nothing like it')
    expect(paths(wrapper)).toEqual([])
    expect(wrapper.find('[data-no-documents]').text()).toBe('No documents match.')
  })

  it('starts on the latest edited first, and says so', async () => {
    const wrapper = await mountDialog()
    const sortOf = key => wrapper.find(`th[data-column="${key}"]`).attributes('aria-sort')

    expect(sortOf('edited')).toBe('descending')
    expect(sortOf('name')).toBeUndefined()
  })

  it('sorts by a column, names from A and times from the latest, and back on a second click', async () => {
    const wrapper = await mountDialog()
    const sortOf = key => wrapper.find(`th[data-column="${key}"]`).attributes('aria-sort')

    await wrapper.find('[data-sort="name"]').trigger('click')
    expect(sortOf('name')).toBe('ascending')
    expect(paths(wrapper)[0]).toBe('Draft/Chapter 2')

    await wrapper.find('[data-sort="name"]').trigger('click')
    expect(sortOf('name')).toBe('descending')
    expect(paths(wrapper)[0]).toBe('Part 3 outline')

    await wrapper.find('[data-sort="created"]').trigger('click')
    expect(sortOf('created')).toBe('descending')
    expect(sortOf('name')).toBeUndefined()
    expect(paths(wrapper)).toEqual([
      'Notes/Harbor',
      'Draft/Chapter 2',
      'Part 3 outline',
      'Part 3/Opening',
      'Draft/Chapter 10',
      'Notes',
    ])

    await wrapper.find('[data-sort="created"]').trigger('click')
    expect(sortOf('created')).toBe('ascending')
    expect(paths(wrapper)[0]).toBe('Notes')

    await wrapper.find('[data-sort="edited"]').trigger('click')
    expect(sortOf('edited')).toBe('descending')
  })

  it('keeps the order chosen in the app’s settings, for next time', async () => {
    const first = await mountDialog()
    await first.find('[data-sort="name"]').trigger('click')
    expect(useApplicationState().getState(ORDER_KEY)).toEqual({ by: 'name', descending: false })
    await first.find('[data-sort="created"]').trigger('click')
    expect(useApplicationState().getState(ORDER_KEY)).toEqual({ by: 'created', descending: true })
    first.unmount()

    const second = await mountDialog()
    expect(second.find('th[data-column="created"]').attributes('aria-sort')).toBe('descending')
    expect(paths(second)[0]).toBe('Notes/Harbor')
  })

  it('goes back to the latest edited first when what was kept makes no sense', async () => {
    useApplicationState().setState(ORDER_KEY, { by: 'nonsense', descending: false })
    const wrapper = await mountDialog()
    expect(wrapper.find('th[data-column="edited"]').attributes('aria-sort')).toBe('descending')
  })

  it('opens the document picked in a kept tab, shows the editor, and closes', async () => {
    api.open(ids.Notes, { preview: true })
    const wrapper = await mountDialog()

    await wrapper.find(`[data-document="${ids.Opening}"]`).trigger('click')

    expect(api.tabs.value.active).toBe(ids.Opening)
    expect(api.tabs.value.preview).toBe(ids.Notes)
    expect(useEditorRequest().take()).toBe(true)
    expect(wrapper.emitted('update:visible')).toEqual([[false]])
  })

  it('gives the document picked the caret once the dialog has gone', async () => {
    const focus = vi.spyOn(api, 'focus')
    const wrapper = await mountDialog()
    await wrapper.find(`[data-document="${ids.Opening}"]`).trigger('click')
    expect(focus).not.toHaveBeenCalled()

    wrapper.findComponent(Dialog).vm.$emit('after-hide')

    expect(focus).toHaveBeenCalledWith(ids.Opening)
  })

  it('starts over each time it opens', async () => {
    const wrapper = await mountDialog()
    await search(wrapper).setValue('draft')

    await wrapper.setProps({ visible: false })
    await wrapper.setProps({ visible: true })
    await flushPromises()

    expect(search(wrapper).element.value).toBe('')
    expect(paths(wrapper)).toHaveLength(6)
  })

  it('holds 500 documents at most, and finds any of them', async () => {
    const root = api.root.value.id
    for (let at = 1; at <= 500; at++) api.createTextDocument(root, `Page ${at}`)
    const wrapper = await mountDialog()

    expect(paths(wrapper)).toHaveLength(500)

    await search(wrapper).setValue('harbor')
    expect(paths(wrapper)).toEqual(['Notes/Harbor'])
  })

  describe('from the keyboard', () => {
    const press = async (wrapper, key, fields = {}) => {
      await search(wrapper).trigger('keydown', { key, ...fields })
    }

    it('starts on the first document that is not the one showing', async () => {
      byName()
      api.open(ids['Chapter 2'])
      const wrapper = await mountDialog()

      expect(chosen(wrapper)).toBe('Draft/Chapter 10')
    })

    it('starts on the only match, though it is the one showing', async () => {
      api.open(ids['Chapter 2'])
      const wrapper = await mountDialog()

      await search(wrapper).setValue('chapter 2')

      expect(chosen(wrapper)).toBe('Draft/Chapter 2')
    })

    it('moves with the arrows, stopping at the ends, and opens the one chosen on Enter', async () => {
      byName()
      const wrapper = await mountDialog()
      expect(chosen(wrapper)).toBe('Draft/Chapter 2')

      await press(wrapper, 'ArrowUp')
      expect(chosen(wrapper)).toBe('Draft/Chapter 2')
      for (let at = 0; at < 6; at++) await press(wrapper, 'ArrowDown')
      expect(chosen(wrapper)).toBe('Part 3 outline')
      await press(wrapper, 'ArrowUp')
      expect(chosen(wrapper)).toBe('Part 3/Opening')

      await press(wrapper, 'Enter')

      expect(api.tabs.value.active).toBe(ids.Opening)
      expect(wrapper.emitted('update:visible')).toEqual([[false]])
    })

    it('follows the pointer, and starts again on the first when the search or the order changes', async () => {
      byName()
      const wrapper = await mountDialog()

      await wrapper.find(`[data-document="${ids.Notes}"]`).trigger('mousemove')
      expect(chosen(wrapper)).toBe('Notes')

      await wrapper.find('[data-sort="name"]').trigger('click')
      expect(chosen(wrapper)).toBe('Part 3 outline')

      await wrapper.find(`[data-document="${ids.Notes}"]`).trigger('mousemove')
      await search(wrapper).setValue('chapter')
      expect(chosen(wrapper)).toBe('Draft/Chapter 10')
    })

    it('leaves the Enter that ends typing in an input method alone, and does nothing with nothing found', async () => {
      const wrapper = await mountDialog()

      await press(wrapper, 'Enter', { isComposing: true })
      await search(wrapper).setValue('nothing like it')
      await press(wrapper, 'Enter')

      expect(api.tabs.value.active).toBeNull()
      expect(wrapper.emitted('update:visible')).toBeUndefined()
    })
  })
})
