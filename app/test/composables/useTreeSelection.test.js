import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDocuments, clearDocumentInstances } from '@/composables/useDocuments'
import { isDeleteKey, selectKeyOf, useTreeSelection } from '@/composables/useTreeSelection.js'
import { useDocumentsStore } from '@/stores/documentsStore'

vi.mock('@/stores/db', () => ({
  default: {
    documents: {
      where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
    },
    stories: { toArray: vi.fn(async () => []) },
  },
}))

vi.mock('@/stores/syncStore', () => ({
  useSyncStore: () => ({ trackChange: vi.fn(), trackDelete: vi.fn(), start: () => false }),
}))

vi.mock('@/composables/useEditor.js', () => ({
  useEditor: () => ({
    holds: () => false,
    markdown: () => '',
    close: vi.fn(),
    discard: vi.fn(),
    focus: vi.fn(),
  }),
}))

vi.mock('@/stores/storiesStore', () => ({
  useStoriesStore: () => ({
    getStory: id => (id === 'story_1' ? { id, title: 'My Novel' } : null),
    freeName: title => title,
  }),
}))

vi.mock('@/stores/projectViewsStore.js', () => ({
  useProjectViewsStore: () => ({
    ensureInitialized: async () => {},
    getView: () => undefined,
    updateView: vi.fn(),
  }),
}))

describe('useTreeSelection', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  /** @type {ReturnType<typeof useTreeSelection>} */
  let selection
  const ROOT = 'root_story_1'

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    api = useDocuments('story_1')
    await api.init()
    const store = useDocumentsStore()
    for (const [id, ordered] of [
      ['manuscript_story_1', true],
      ['notes_story_1', false],
    ]) {
      store.createDocument({
        id,
        storyId: 'story_1',
        parentId: ROOT,
        type: 'folder',
        title: id.split('_')[0],
        ordered,
      })
    }
    selection = useTreeSelection('story_1')
  })

  const ids = folderId => api.childrenOf(folderId).map(child => child.id)

  it('is the document open until a row is picked, and one selection for the project', () => {
    const a = api.createTextDocument('notes_story_1', 'Elara')
    expect(selection.isSelected(a.id, a.id)).toBe(true)
    expect(selection.isSelected('notes_story_1', a.id)).toBe(false)
    expect(selection.many.value).toBe(false)
    expect(useTreeSelection('story_1')).toBe(selection)
  })

  describe('a Command-click', () => {
    it('adds a row to the document open, and takes one away', () => {
      const a = api.createTextDocument('notes_story_1', 'Elara')
      const b = api.createTextDocument('notes_story_1', 'Mira')

      selection.toggle(b.id, a.id)
      expect(selection.picked.value).toEqual([a.id, b.id])
      expect(selection.many.value).toBe(true)

      selection.toggle(a.id, a.id)
      expect(selection.picked.value).toEqual([b.id])
      expect(selection.isSelected(a.id, a.id)).toBe(false)
    })

    it('starts from nothing when the document open is not on screen', () => {
      const b = api.createTextDocument('notes_story_1', 'Mira')
      selection.toggle(b.id, null)
      expect(selection.picked.value).toEqual([b.id])
    })

    it('never picks the project', () => {
      selection.toggle(ROOT, null)
      expect(selection.picked.value).toBeNull()
    })
  })

  describe('a run of rows', () => {
    const rows = ['root_story_1', 'a', 'b', 'c', 'd']

    it('runs from the document open, and from the row last picked after that', () => {
      selection.extend(rows, 'c', 'a')
      expect(selection.picked.value).toEqual(['a', 'b', 'c'])

      // The run is from the same row, the other way.
      selection.extend(rows, 'root_story_1', 'a')
      expect(selection.picked.value).toEqual(['a'])

      selection.toggle('d', null)
      selection.extend(rows, 'b', null)
      expect(selection.picked.value).toEqual(['b', 'c', 'd'])
    })

    it('runs from the row itself with nothing to run from', () => {
      selection.extend(rows, 'b', null)
      expect(selection.picked.value).toEqual(['b'])
    })

    it('is added to what is selected with Command', () => {
      selection.toggle('a', null)
      selection.toggle('d', null)
      selection.extend(rows, 'b', null, true)
      expect(selection.picked.value).toEqual(['a', 'b', 'c', 'd'])
    })

    it('starts afresh once let go of', () => {
      selection.extend(rows, 'b', 'a')
      selection.letGo()
      selection.extend(rows, 'd', 'c')
      expect(selection.picked.value).toEqual(['c', 'd'])
    })
  })

  it('goes back to the document open when cleared', () => {
    selection.toggle('a', 'b')
    selection.clear()
    expect(selection.picked.value).toBeNull()
    expect(selection.isSelected('b', 'b')).toBe(true)
  })

  it('lets go of what is under a folder shut', () => {
    const a = api.createTextDocument('notes_story_1', 'Elara')
    const b = api.createTextDocument('manuscript_story_1', 'Mira')
    selection.toggle(a.id, b.id)
    selection.forgetUnder('notes_story_1')
    expect(selection.picked.value).toEqual([b.id])
  })

  describe('what is acted on', () => {
    it('is what is still there, less what is in a folder selected with it', () => {
      const a = api.createTextDocument('notes_story_1', 'Elara')
      const b = api.createTextDocument('manuscript_story_1', 'Mira')
      const c = api.createTextDocument('manuscript_story_1', 'Vess')
      selection.toggle(a.id, null)
      selection.toggle('manuscript_story_1', null)
      selection.toggle(b.id, null)
      selection.toggle(c.id, null)
      api.trash(a.id)

      expect(selection.chosen()).toEqual(['manuscript_story_1'])
    })

    it('is in the order of the rows, where they are given', () => {
      const a = api.createTextDocument('notes_story_1', 'Elara')
      const b = api.createTextDocument('notes_story_1', 'Mira')
      selection.toggle(b.id, null)
      selection.toggle(a.id, null)
      expect(selection.chosen()).toEqual([b.id, a.id])
      expect(selection.chosen([ROOT, 'notes_story_1', a.id, b.id])).toEqual([a.id, b.id])
    })
  })

  describe('what a drag carries', () => {
    it('follows the document dragged, in order, into its folder', () => {
      const a = api.createTextDocument('manuscript_story_1', 'One')
      const b = api.createTextDocument('manuscript_story_1', 'Two')
      const x = api.createTextDocument('notes_story_1', 'Elara')
      const y = api.createTextDocument('notes_story_1', 'Mira')

      api.moveInto('manuscript_story_1', x.id)
      selection.follow(x.id, [y.id, a.id])

      expect(ids('manuscript_story_1')).toEqual([b.id, x.id, y.id, a.id])
      expect(ids('notes_story_1')).toEqual([])
    })

    it('leaves where it is what cannot go there', () => {
      const x = api.createTextDocument('notes_story_1', 'Elara')
      const y = api.createTextDocument('notes_story_1', 'Mira')
      const inside = api.createTextDocument('manuscript_story_1', 'One')

      api.moveInto('manuscript_story_1', x.id)
      // A folder does not go into itself.
      selection.follow(x.id, ['manuscript_story_1', y.id])

      expect(api.get('manuscript_story_1').parentId).toBe(ROOT)
      expect(ids('manuscript_story_1')).toEqual([inside.id, x.id, y.id])
    })
  })
})

describe('selectKeyOf', () => {
  const click = keys => ({
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...keys,
  })

  it('reads Control as picking a row and Shift as a run off a Mac', () => {
    expect(selectKeyOf(click({ ctrlKey: true }))).toBe('toggle')
    expect(selectKeyOf(click({ shiftKey: true }))).toBe('range')
    expect(selectKeyOf(click({ shiftKey: true, ctrlKey: true }))).toBe('add-range')
  })

  it('reads a plain click, and one with Option, as no selection', () => {
    expect(selectKeyOf(click({}))).toBeNull()
    expect(selectKeyOf(click({ altKey: true, ctrlKey: true }))).toBeNull()
  })
})

describe('isDeleteKey', () => {
  it('reads Delete alone off a Mac', () => {
    const key = (key, more = {}) => ({
      key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...more,
    })
    expect(isDeleteKey(key('Delete'))).toBe(true)
    expect(isDeleteKey(key('Backspace'))).toBe(false)
    expect(isDeleteKey(key('Delete', { shiftKey: true }))).toBe(false)
  })
})
