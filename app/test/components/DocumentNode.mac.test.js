import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import DocumentNode from '../../src/components/writer/tree/DocumentNode.vue'
import { useDocuments, clearDocumentInstances } from '../../src/composables/useDocuments'

// On a Mac, which the outline's keys are read for as it loads.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true })
})

vi.mock('../../src/stores/db', () => ({
  default: {
    documents: {
      where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
    },
    chatProfiles: { toArray: vi.fn(async () => []) },
  },
}))

vi.mock('../../src/stores/syncStore', () => ({
  useSyncStore: () => ({ trackChange: vi.fn(), trackDelete: vi.fn(), start: () => false }),
}))

vi.mock('../../src/stores/storiesStore', () => ({
  useStoriesStore: () => ({
    getStory: id => (id === 'story_1' ? { id, title: 'My Novel' } : null),
    updateStory: vi.fn(),
  }),
}))

describe('DocumentNode on a Mac', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  /** @type {Record<string, string>} */
  let ids
  /** @type {import('@vue/test-utils').VueWrapper<any>|null} */
  let wrapper = null

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    api = useDocuments('story_1')
    await api.init()
    const root = api.root.value.id
    ids = Object.fromEntries(
      ['Ash', 'Birch', 'Cedar'].map(title => [title, api.createTextDocument(root, title).id])
    )
    wrapper = mount(
      {
        components: { DocumentNode },
        template: '<div role="tree"><DocumentNode v-bind="$attrs" /></div>',
        inheritAttrs: false,
      },
      {
        attrs: { storyId: 'story_1', documentId: root, activeDocumentId: ids.Ash },
        attachTo: document.body,
        global: { plugins: [PrimeVue, ConfirmationService, ToastService] },
      }
    )
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  /** @param {string} title */
  const rowNamed = title => wrapper.find(`[role="treeitem"][aria-label="${title}"]`)

  const selected = () =>
    wrapper
      .findAll('[role="treeitem"][aria-selected="true"]')
      .map(selectedRow => selectedRow.attributes('aria-label'))

  /** Press a key where the focus is. */
  const press = async (key, fields = {}) => {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...fields })
    )
    await flushPromises()
  }

  it('adds a row to the selection on Command-click, opening nothing', async () => {
    await rowNamed('Cedar').trigger('click', { metaKey: true })

    expect(selected()).toEqual(['Ash', 'Cedar'])
    expect(wrapper.findComponent(DocumentNode).emitted('open')).toBeUndefined()
  })

  it('deletes what is selected on Command-Backspace, as Finder does, and not on Delete', async () => {
    await rowNamed('Birch').trigger('click', { metaKey: true })
    rowNamed('Birch').element.focus()

    await press('Delete')
    await press('Backspace')
    expect(api.get(ids.Birch)).not.toBeNull()

    await press('Backspace', { metaKey: true })
    expect(api.get(ids.Ash)).toBeNull()
    expect(api.get(ids.Birch)).toBeNull()
    expect(api.get(ids.Cedar)).not.toBeNull()
  })
})
