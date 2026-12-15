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
    const rows = ['root_story_1', 'a', 'b', 'c', 'd', 'e', 'f']

    it('is added to what was selected, and changed alone by the next Shift-click', () => {
      // A open, C added with Command, then Shift-click on F.
      selection.toggle('c', 'a')
      selection.extend(rows, 'f', 'a')
      expect(selection.picked.value).toEqual(['a', 'c', 'd', 'e', 'f'])

      // A Shift-click back from F shortens the run, and A stays.
      selection.extend(rows, 'd', 'a')
      expect(selection.picked.value).toEqual(['a', 'c', 'd'])

      // The run turns past its start, the other way.
      selection.extend(rows, 'b', 'a')
      expect(selection.picked.value).toEqual(['a', 'b', 'c'])
    })

    it('runs from the document open when nothing was picked', () => {
      selection.extend(rows, 'c', 'a')
      expect(selection.picked.value).toEqual(['a', 'b', 'c'])

      selection.extend(rows, 'root_story_1', 'a')
      expect(selection.picked.value).toEqual(['a'])
    })

    it('runs from the row itself with nothing to run from', () => {
      selection.extend(rows, 'b', null)
      expect(selection.picked.value).toEqual(['b'])
    })

    it('starts afresh from a row the focus moved to, which alone is selected', () => {
      selection.extend(rows, 'c', 'a')
      selection.moveTo('d')
      expect(selection.picked.value).toEqual(['d'])
      expect(selection.isSelected('a', 'a')).toBe(false)

      selection.extend(rows, 'e', null, 'd')
      expect(selection.picked.value).toEqual(['d', 'e'])
    })

    it('runs from the row with the focus alone, not the document open', () => {
      selection.extend(rows, 'e', null, 'd')
      expect(selection.picked.value).toEqual(['d', 'e'])
    })

    it('selects nothing on the project’s own row', () => {
      selection.moveTo(ROOT)
      expect(selection.picked.value).toEqual([])
      expect(selection.chosen()).toEqual([])
    })
  })

  describe('a document opened', () => {
    it('takes the selection back to it', () => {
      selection.toggle('b', 'a')
      selection.opened('c')
      expect(selection.picked.value).toBeNull()
    })

    it('keeps the rows picked while the outline was opening it', () => {
      selection.open('a')
      expect(selection.openOf('z')).toBe('a')
      selection.toggle('c', selection.openOf('z'))
      selection.opened('a')
      expect(selection.picked.value).toEqual(['a', 'c'])
      expect(selection.openOf('a')).toBe('a')

      // Anything opened after that is opened from somewhere else.
      selection.opened('d')
      expect(selection.picked.value).toBeNull()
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

    it('comes to an end where a synced tree loops before it is put right', () => {
      const store = useDocumentsStore()
      store.createDocument({
        id: 'a',
        storyId: 'story_1',
        parentId: 'b',
        type: 'folder',
        title: 'a',
      })
      store.createDocument({
        id: 'b',
        storyId: 'story_1',
        parentId: 'a',
        type: 'folder',
        title: 'b',
      })
      selection.toggle('a', null)
      selection.toggle('notes_story_1', null)
      expect(selection.chosen()).toEqual(['a', 'notes_story_1'])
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
    expect(selectKeyOf(click({ shiftKey: true, ctrlKey: true }))).toBe('range')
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
