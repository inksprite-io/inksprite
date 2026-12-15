/* global Blob */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { reactive } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import { useDocuments, clearDocumentInstances } from '@/composables/useDocuments'
import { useDocumentsStore } from '@/stores/documentsStore'
import { useVersionsStore } from '@/stores/versionsStore'
import { settleMarkdown } from '@/editor/markdown.js'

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

// A picture's bytes, by key, as the files table keeps them.
const mockFiles = vi.hoisted(() => {
  const kept = new Map()
  return {
    kept,
    getFile: vi.fn(async key => kept.get(key) ?? null),
    putFile: vi.fn(async (key, _storyId, blob) => {
      kept.set(key, blob)
    }),
  }
})
vi.mock('@/stores/filesStore', () => ({ useFilesStore: () => mockFiles }))

const mockEditor = vi.hoisted(() => ({
  holds: vi.fn(() => false),
  markdown: vi.fn(() => ''),
  replaceContent: vi.fn(),
  appendContent: vi.fn(),
  close: vi.fn(),
  discard: vi.fn(),
  flush: vi.fn(),
  convert: vi.fn(),
  focus: vi.fn(),
}))
vi.mock('@/composables/useEditor.js', () => ({ useEditor: () => mockEditor }))

/** The skill library, for the tabs that hold a skill's file. */
const mockSkills = vi.hoisted(() => ({ loaded: true, ids: new Set(['skill_1']) }))
vi.mock('@/stores/skillStore.js', () => ({
  useSkillStore: () => ({
    loaded: mockSkills.loaded,
    getSkill: id => (mockSkills.ids.has(id) ? { id } : null),
  }),
}))

/** The project's chats, for the tabs that hold a chat's text. */
const mockChats = vi.hoisted(() => ({
  ready: { value: true },
  ids: new Set(['chat_1']),
}))
vi.mock('@/composables/useChats.js', () => ({
  useChats: () => ({
    ready: mockChats.ready,
    isUnstarted: id => id === 'chat_new',
    getChatById: id => (mockChats.ids.has(id) ? { id } : null),
  }),
}))

const mockStory = { id: 'story_1', title: 'My Novel' }
vi.mock('@/stores/storiesStore', () => ({
  useStoriesStore: () => ({
    getStory: id => (id === 'story_1' ? mockStory : null),
    // Another project goes by "Lighthouse".
    freeName: title => (title === 'Lighthouse' ? 'Lighthouse (1)' : title),
  }),
}))

const mockView = reactive({ id: 'story_1', lastDocumentId: null })
const mockUpdateView = vi.fn((_id, updates) => Object.assign(mockView, updates))

/** Where the project was left, or a view from before tabs. */
const rememberView = fields => {
  delete mockView.openDocumentIds
  delete mockView.previewDocumentId
  delete mockView.shownDocumentIds
  delete mockView.closedDocumentIds
  Object.assign(mockView, { lastDocumentId: null }, fields)
}
vi.mock('@/stores/projectViewsStore.js', () => ({
  useProjectViewsStore: () => ({
    ensureInitialized: async () => {},
    getView: id => (id === 'story_1' ? mockView : undefined),
    updateView: mockUpdateView,
  }),
}))

describe('useDocuments', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    vi.clearAllMocks()
    rememberView({})

    store = useDocumentsStore()
    api = useDocuments('story_1')
    await api.init()

    // A project's folders come from the template it was created with, not from
    // init, so the tree these tests work in is laid down here.
    store.createDocument({
      id: 'manuscript_story_1',
      storyId: 'story_1',
      parentId: 'root_story_1',
      type: 'folder',
      title: 'manuscript',
      ordered: true,
    })
    store.createDocument({
      id: 'notes_story_1',
      storyId: 'story_1',
      parentId: 'root_story_1',
      type: 'folder',
      title: 'notes',
    })
  })

  describe('where content goes', () => {
    beforeEach(() => {
      mockEditor.holds.mockReturnValue(false)
      store.createDocument({
        id: 'sc_1',
        storyId: 'story_1',
        parentId: 'manuscript_story_1',
        type: 'text',
        title: 'Chapter 1',
        content: 'Snow fell.',
      })
    })

    it('writes the store when the document is not open', () => {
      api.setContent('sc_1', 'Rain fell.')
      expect(store.getDocument('sc_1').content).toBe('Rain fell.')
      expect(mockEditor.replaceContent).not.toHaveBeenCalled()
    })

    it('appends to the store as a block of its own when the document is not open', () => {
      api.appendContent('sc_1', 'Then hail.')
      expect(store.getDocument('sc_1').content).toBe('Snow fell.\n\nThen hail.')
      expect(mockEditor.appendContent).not.toHaveBeenCalled()
    })

    it('reads the body from the store when the document is not open', () => {
      expect(api.currentContent('sc_1')).toBe('Snow fell.')
      expect(api.currentContent('nobody')).toBe('')
    })

    it('reads the body from the editor when it holds the document, since the store lags it', () => {
      mockEditor.holds.mockImplementation(id => id === 'sc_1')
      mockEditor.markdown.mockReturnValue('Snow fell. And more, unflushed.')

      expect(api.currentContent('sc_1')).toBe('Snow fell. And more, unflushed.')
    })

    it('replaces one passage in the store when the document is not open', () => {
      expect(api.replaceText('sc_1', 'Snow', 'Rain')).toEqual({ applied: true, count: 1 })
      expect(store.getDocument('sc_1').content).toBe('Rain fell.')
    })

    it('replaces the passage in what the editor holds, through the editor', () => {
      mockEditor.holds.mockImplementation(id => id === 'sc_1')
      mockEditor.markdown.mockReturnValue('Snow fell. Then hail.')

      expect(api.replaceText('sc_1', 'hail', 'sleet')).toEqual({ applied: true, count: 1 })
      expect(mockEditor.replaceContent).toHaveBeenCalledWith('sc_1', 'Snow fell. Then sleet.')
      expect(store.getDocument('sc_1').content).toBe('Snow fell.')
    })

    it('changes nothing when the passage is missing or ambiguous', () => {
      expect(api.replaceText('sc_1', 'Rain', 'x')).toEqual({ applied: false, count: 0 })
      expect(api.replaceText('sc_1', '', 'x')).toEqual({ applied: false, count: 0 })
      store.updateDocument('sc_1', { content: 'a a' })
      expect(api.replaceText('sc_1', 'a', 'x')).toEqual({ applied: false, count: 2 })
      expect(store.getDocument('sc_1').content).toBe('a a')
      expect(mockEditor.replaceContent).not.toHaveBeenCalled()
    })

    describe('revertEdit', () => {
      const edit = {
        documentId: 'sc_1',
        path: 'p',
        tool: 'edit_document',
        old: 'Rain',
        new: 'Snow',
      }

      it('puts a passage back when the document still says what the tool left', () => {
        expect(api.revertEdit(edit)).toBe(true)
        expect(store.getDocument('sc_1').content).toBe('Rain fell.')
      })

      it('leaves a passage the writer has edited since, and says so', () => {
        store.updateDocument('sc_1', { content: 'Sleet fell.' })
        expect(api.revertEdit(edit)).toBe(false)
        expect(store.getDocument('sc_1').content).toBe('Sleet fell.')
      })

      it('takes an append off the end', () => {
        store.updateDocument('sc_1', { content: 'Snow fell.\n\nThen hail.' })
        const append = { ...edit, tool: 'append_document', old: '', new: '\n\nThen hail.' }
        expect(api.revertEdit(append)).toBe(true)
        expect(store.getDocument('sc_1').content).toBe('Snow fell.')
      })

      it('removes a created document while it still says what was created', () => {
        const created = { ...edit, tool: 'create_document', old: '', new: 'Snow fell.' }
        expect(api.revertEdit(created)).toBe(true)
        expect(store.getDocument('sc_1')).toBeNull()
      })

      it('keeps a created document the writer has written into', () => {
        const created = { ...edit, tool: 'create_document', old: '', new: 'Once.' }
        expect(api.revertEdit(created)).toBe(false)
        expect(store.getDocument('sc_1')).not.toBeNull()
      })

      it('keeps a created document that has come to hold others', () => {
        const created = { ...edit, tool: 'create_document', old: '', new: 'Snow fell.' }
        store.createDocument({ storyId: 'story_1', parentId: 'sc_1', type: 'text', title: 'Copy' })
        expect(api.revertEdit(created)).toBe(false)
        expect(store.getDocument('sc_1')).not.toBeNull()
      })

      it('puts a document moved out of the one that held it back into it', () => {
        const chapter = api.createTextDocument('manuscript_story_1', 'Chapter')
        const scene = store.createDocument({
          storyId: 'story_1',
          parentId: chapter.id,
          type: 'text',
          title: 'Scene',
        })
        const moved = {
          ...edit,
          documentId: scene.id,
          tool: 'move_document',
          old: 'manuscript/Chapter/Scene',
          new: 'manuscript/Scene',
        }
        api.moveInto('manuscript_story_1', scene.id)

        expect(api.revertEdit(moved)).toBe(true)
        expect(api.get(scene.id)?.parentId).toBe(chapter.id)
      })

      it('removes a folder a tool made once it is empty, and keeps one with something in it', () => {
        const folder = api.createFolder('manuscript_story_1', 'Design')
        const made = { ...edit, documentId: folder.id, tool: 'create_folder', old: '', new: '' }
        const note = api.createTextDocument(folder.id, 'Note')

        expect(api.revertEdit(made)).toBe(false)
        expect(store.getDocument(folder.id)).not.toBeNull()

        store.deleteDocument(note.id)
        expect(api.revertEdit(made)).toBe(true)
        expect(store.getDocument(folder.id)).toBeNull()
      })

      it('puts a moved document back, while it is where the move left it', () => {
        const folder = api.createFolder('manuscript_story_1', 'Drafts')
        const moved = {
          ...edit,
          tool: 'move_document',
          old: 'manuscript/p',
          new: 'manuscript/Drafts/Q',
        }
        store.updateDocument('sc_1', { title: 'p' })
        api.moveInto(folder.id, 'sc_1')
        api.rename('sc_1', 'Q')

        expect(api.revertEdit(moved)).toBe(true)
        expect(api.pathOf('sc_1')).toBe('manuscript/p')
        // Moved on since, by the writer: left where they put it.
        api.rename('sc_1', 'Mine')
        expect(api.revertEdit({ ...moved, new: 'manuscript/p' })).toBe(false)
      })

      it('has nothing to do for a document that is gone', () => {
        expect(api.revertEdit({ ...edit, documentId: 'nobody' })).toBe(false)
      })

      it('goes through the editor when it holds the document', () => {
        mockEditor.holds.mockImplementation(id => id === 'sc_1')
        mockEditor.markdown.mockReturnValue('Snow fell. Unflushed.')
        expect(api.revertEdit(edit)).toBe(true)
        expect(mockEditor.replaceContent).toHaveBeenCalledWith('sc_1', 'Rain fell. Unflushed.')
      })
    })

    describe('reapplyEdit', () => {
      const edit = {
        documentId: 'sc_1',
        path: 'p',
        tool: 'edit_document',
        old: 'Rain',
        new: 'Snow',
      }

      it('makes a change again where the document still says what it replaced', async () => {
        store.updateDocument('sc_1', { content: 'Rain fell.' })
        expect(await api.reapplyEdit(edit)).toBe(true)
        expect(store.getDocument('sc_1').content).toBe('Snow fell.')
      })

      it('leaves a passage the writer has changed since, and says so', async () => {
        store.updateDocument('sc_1', { content: 'Sleet fell.' })
        expect(await api.reapplyEdit(edit)).toBe(false)
        expect(store.getDocument('sc_1').content).toBe('Sleet fell.')
      })

      it('puts an append back on the end', async () => {
        const append = { ...edit, tool: 'append_document', old: '', new: '\n\nThen hail.' }
        expect(await api.reapplyEdit(append)).toBe(true)
        expect(store.getDocument('sc_1').content).toBe('Snow fell.\n\nThen hail.')
      })

      it('makes a folder again under its own id, before the documents that go in it', async () => {
        const made = {
          ...edit,
          documentId: 'folder_design',
          tool: 'create_folder',
          path: 'manuscript/Design',
          old: '',
          new: '',
        }
        const created = {
          ...edit,
          documentId: 'doc_plan',
          tool: 'create_document',
          path: 'manuscript/Design/Plan',
          old: '',
          new: 'A plan.',
        }

        expect(await api.reapplyEdit(made)).toBe(true)
        expect(await api.reapplyEdit(created)).toBe(true)
        expect(store.getDocument('folder_design')).toMatchObject({
          parentId: 'manuscript_story_1',
          type: 'folder',
          title: 'Design',
        })
        expect(store.getDocument('doc_plan').parentId).toBe('folder_design')
      })

      it('brings back a created document that was undone, at its path and with its id', async () => {
        store.deleteDocument('sc_1')
        const created = {
          ...edit,
          tool: 'create_document',
          path: 'manuscript/Chapter 1',
          old: '',
          new: 'Snow fell.',
        }

        expect(await api.reapplyEdit(created)).toBe(true)
        // The undo took the row with it; the edit holds everything to make it
        // again, under the same id so the chat's links still point at it.
        expect(store.getDocument('sc_1')).toMatchObject({
          id: 'sc_1',
          parentId: 'manuscript_story_1',
          type: 'text',
          title: 'Chapter 1',
          content: 'Snow fell.',
        })
      })

      it('puts a created document under the root when its folder is gone too', async () => {
        const created = {
          ...edit,
          documentId: 'sc_9',
          tool: 'create_document',
          path: 'lost/Chapter 9',
          old: '',
          new: 'Once.',
        }

        expect(await api.reapplyEdit(created)).toBe(true)
        expect(store.getDocument('sc_9')).toMatchObject({
          parentId: 'root_story_1',
          title: 'Chapter 9',
          content: 'Once.',
        })
      })

      it('has nothing to do for a created document still there as created', async () => {
        const created = { ...edit, tool: 'create_document', old: '', new: 'Snow fell.' }
        expect(await api.reapplyEdit(created)).toBe(true)
        expect(await api.reapplyEdit({ ...created, new: 'Once.' })).toBe(false)
      })

      it('has nothing to do for a document that is gone', async () => {
        expect(await api.reapplyEdit({ ...edit, documentId: 'nobody' })).toBe(false)
      })

      it('goes through the editor when it holds the document', async () => {
        mockEditor.holds.mockImplementation(id => id === 'sc_1')
        mockEditor.markdown.mockReturnValue('Rain fell. Unflushed.')
        expect(await api.reapplyEdit(edit)).toBe(true)
        expect(mockEditor.replaceContent).toHaveBeenCalledWith('sc_1', 'Snow fell. Unflushed.')
      })
    })

    it('stores text from outside in the form the editor would write', () => {
      api.setContent('sc_1', '* star bullet\n\nRain fell.\n')
      expect(store.getDocument('sc_1').content).toBe('- star bullet\n\nRain fell.')

      api.appendContent('sc_1', '* and hail\n')
      expect(store.getDocument('sc_1').content).toBe('- star bullet\n\nRain fell.\n\n- and hail')

      const created = api.createTextDocument('manuscript_story_1', 'New', 'Text.\n')
      expect(created.content).toBe('Text.')
    })

    it('reverts an edit recorded before the document was opened', () => {
      // The model wrote with a star bullet; the store kept the editor's form.
      api.setContent('sc_1', 'Snow fell.\n\n* a torch')
      const stored = store.getDocument('sc_1').content
      const edit = {
        documentId: 'sc_1',
        path: 'x',
        tool: 'update_document',
        old: 'Snow fell.',
        new: stored,
      }

      // Opening the document changes nothing about how it reads: the editor
      // serializes exactly the form the store kept.
      mockEditor.holds.mockImplementation(id => id === 'sc_1')
      mockEditor.markdown.mockReturnValue(settleMarkdown(stored))

      expect(api.revertEdit(edit)).toBe(true)
      expect(mockEditor.replaceContent).toHaveBeenCalledWith('sc_1', 'Snow fell.')
    })

    it('dispatches to the editor when it holds the document', () => {
      mockEditor.holds.mockImplementation(id => id === 'sc_1')

      api.setContent('sc_1', 'Rain fell.')
      api.appendContent('sc_1', 'Then hail.')

      expect(mockEditor.replaceContent).toHaveBeenCalledWith('sc_1', 'Rain fell.')
      expect(mockEditor.appendContent).toHaveBeenCalledWith('sc_1', 'Then hail.')
      // The editor's projection writes the store, not this.
      expect(store.getDocument('sc_1').content).toBe('Snow fell.')
    })
  })

  describe('plain documents', () => {
    beforeEach(() => {
      mockEditor.holds.mockReturnValue(false)
      store.createDocument({
        id: 'p_1',
        storyId: 'story_1',
        parentId: 'manuscript_story_1',
        type: 'text',
        title: 'Prompt',
        content: '* one',
      })
      store.updateDocument('p_1', { plain: true })
      store.createDocument({
        id: 'd_1',
        storyId: 'story_1',
        parentId: 'manuscript_story_1',
        type: 'text',
        title: 'Chapter',
        content: '- a',
      })
    })

    it('knows which documents are plain', () => {
      expect(api.isPlain('p_1')).toBe(true)
      expect(api.isPlain('d_1')).toBe(false)
      expect(api.isPlain(null)).toBe(false)
    })

    it('stores what is written to a plain document as written', () => {
      api.setContent('p_1', '* two\n\n<x>')
      expect(store.getDocument('p_1').content).toBe('* two\n\n<x>')

      api.appendContent('p_1', '{{y}}')
      expect(store.getDocument('p_1').content).toBe('* two\n\n<x>\n\n{{y}}')
    })

    it('makes a document plain without touching its text', () => {
      api.setPlain('d_1', true)
      expect(store.getDocument('d_1').plain).toBe(true)
      expect(store.getDocument('d_1').content).toBe('- a')
    })

    it('settles the text of a plain document made structured', () => {
      api.setPlain('p_1', false)

      expect(store.getDocument('p_1').plain).toBe(false)
      expect(store.getDocument('p_1').content).toBe('- one')
    })

    it('turns an open document in the editor rather than the store', () => {
      mockEditor.holds.mockImplementation(id => id === 'p_1')
      api.setPlain('p_1', false)

      expect(store.getDocument('p_1').plain).toBe(false)
      expect(store.getDocument('p_1').content).toBe('* one')
      expect(mockEditor.convert).toHaveBeenCalledWith('p_1', false)
    })

    describe('made structured again', () => {
      /** @type {import('vitest').MockInstance} */
      let settling

      beforeEach(() => {
        settling = vi.spyOn(useVersionsStore(), 'settling').mockImplementation(() => {})
      })

      it('keeps the text as typed as a version, where settling changes it', () => {
        api.setPlain('p_1', false)

        expect(settling).toHaveBeenCalledTimes(1)
        expect(settling.mock.calls[0][0]).toMatchObject({ id: 'p_1', content: '* one' })
      })

      it('keeps it of an open document too, with what was typed written out first', () => {
        mockEditor.holds.mockImplementation(id => id === 'p_1')
        // What the editor holds reaches the store as it is written out.
        mockEditor.flush.mockImplementationOnce(id =>
          store.updateDocument(id, { content: '* one\n* two' })
        )
        api.setPlain('p_1', false)

        expect(settling.mock.calls.map(([document]) => document.content)).toEqual(['* one\n* two'])
        expect(mockEditor.convert).toHaveBeenCalledWith('p_1', false)
      })

      it('keeps nothing where the text is already as the editor would write it', () => {
        api.setContent('p_1', '- one')
        api.setPlain('p_1', false)

        expect(settling).not.toHaveBeenCalled()
      })

      it('keeps nothing of a document made plain', () => {
        api.setPlain('d_1', true)

        expect(settling).not.toHaveBeenCalled()
      })
    })

    it('does nothing for a folder, or a document already of that kind', () => {
      api.setPlain('manuscript_story_1', true)
      expect(store.getDocument('manuscript_story_1').plain).toBeUndefined()

      api.setPlain('p_1', true)
      expect(mockEditor.convert).not.toHaveBeenCalled()
    })
  })

  describe('the tabs', () => {
    const text = id =>
      store.createDocument({
        id,
        storyId: 'story_1',
        parentId: 'manuscript_story_1',
        type: 'text',
        title: id,
      })

    beforeEach(() => {
      text('doc_1')
      text('doc_2')
      text('doc_3')
    })

    it('start empty for a project never opened', () => {
      expect(api.tabs.value).toMatchObject({ open: [], active: null, preview: null, shown: [] })
      expect(api.activeDocumentId.value).toBe('')
    })

    it('puts the caret in the document showing, and in no other', () => {
      api.open('doc_1')
      api.open('doc_2')

      api.focus('doc_1')
      expect(mockEditor.focus).not.toHaveBeenCalled()

      api.focus('doc_2')
      expect(mockEditor.focus).toHaveBeenCalledWith('doc_2')
    })

    it('opens a document in a tab of its own, showing', () => {
      api.open('doc_1')
      api.open('doc_2')

      expect(mockUpdateView).toHaveBeenLastCalledWith(
        'story_1',
        expect.objectContaining({
          openDocumentIds: ['doc_1', 'doc_2'],
          lastDocumentId: 'doc_2',
          previewDocumentId: null,
          shownDocumentIds: ['doc_2', 'doc_1'],
        })
      )
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_2'],
        active: 'doc_2',
        preview: null,
        shown: ['doc_2', 'doc_1'],
      })
      expect(api.activeDocumentId.value).toBe('doc_2')
    })

    it('brings a document already open forward where it is', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.open('doc_1')

      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_2'],
        active: 'doc_1',
        preview: null,
        shown: ['doc_1', 'doc_2'],
      })
    })

    describe("a chat's text", () => {
      beforeEach(() => {
        mockChats.ready.value = true
        mockChats.ids = new Set(['chat_1'])
      })

      it('opens in a tab beside the documents', () => {
        api.open('doc_1')
        api.open('chat:chat_1:prompt')

        expect(api.tabs.value).toMatchObject({
          open: ['doc_1', 'chat:chat_1:prompt'],
          active: 'chat:chat_1:prompt',
          preview: null,
          shown: ['chat:chat_1:prompt', 'doc_1'],
        })
      })

      it('is left out once its chat is gone, and kept for the chat not yet started', () => {
        rememberView({
          openDocumentIds: ['chat:chat_gone:prompt', 'chat:chat_1:note', 'chat:chat_new:prompt'],
          lastDocumentId: 'chat:chat_gone:prompt',
        })

        expect(api.tabs.value).toMatchObject({
          open: ['chat:chat_1:note', 'chat:chat_new:prompt'],
          active: 'chat:chat_1:note',
          preview: null,
          shown: ['chat:chat_1:note'],
        })
      })

      it('is kept until the chats are loaded', () => {
        mockChats.ready.value = false
        rememberView({
          openDocumentIds: ['chat:chat_gone:prompt'],
          lastDocumentId: 'chat:chat_gone:prompt',
        })

        expect(api.tabs.value.open).toEqual(['chat:chat_gone:prompt'])
      })
    })

    describe("a skill's file", () => {
      beforeEach(() => {
        mockSkills.loaded = true
      })

      it('is kept while its skill is, and left out once it is gone', () => {
        rememberView({
          openDocumentIds: ['skill:skill_gone', 'skill:skill_1'],
          lastDocumentId: 'skill:skill_gone',
        })

        expect(api.tabs.value.open).toEqual(['skill:skill_1'])
      })

      it('is kept until the library is read', () => {
        mockSkills.loaded = false
        rememberView({
          openDocumentIds: ['skill:skill_gone'],
          lastDocumentId: 'skill:skill_gone',
        })

        expect(api.tabs.value.open).toEqual(['skill:skill_gone'])
      })
    })

    it('gives a view from before tabs one, its last document', () => {
      rememberView({ lastDocumentId: 'doc_2' })
      expect(api.tabs.value).toMatchObject({
        open: ['doc_2'],
        active: 'doc_2',
        preview: null,
        shown: ['doc_2'],
      })
    })

    it('leaves out what is not a text document in the tree', () => {
      rememberView({
        openDocumentIds: ['doc_1', 'manuscript_story_1', 'doc_gone'],
        lastDocumentId: 'doc_gone',
      })
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1'],
        active: 'doc_1',
        preview: null,
        shown: ['doc_1'],
      })
    })

    it('closes a tab, writing the document out, and brings back the one shown before', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.open('doc_3')
      api.open('doc_1')
      api.open('doc_2')

      api.closeTab('doc_2')

      expect(mockEditor.close).toHaveBeenCalledWith('doc_2')
      // Not doc_3, beside it in the strip.
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_3'],
        active: 'doc_1',
        preview: null,
        shown: ['doc_1', 'doc_3'],
      })
      expect(mockView.shownDocumentIds).toEqual(['doc_1', 'doc_3'])
    })

    it('opens the tab closed last again, and then the one closed before it', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.open('doc_3')
      api.closeTab('doc_1')
      api.closeTab('doc_3')
      expect(mockView.closedDocumentIds).toEqual(['doc_3', 'doc_1'])

      api.reopenTab()
      expect(api.tabs.value.open).toEqual(['doc_2', 'doc_3'])
      expect(api.tabs.value.active).toBe('doc_3')

      api.reopenTab()
      expect(api.tabs.value.open).toEqual(['doc_2', 'doc_3', 'doc_1'])
      expect(api.tabs.value.active).toBe('doc_1')
      expect(mockView.closedDocumentIds).toEqual([])
    })

    it('reopens nothing with no tab closed, nor one deleted since it was', () => {
      api.open('doc_1')
      api.reopenTab()
      expect(api.tabs.value.open).toEqual(['doc_1'])

      api.open('doc_2')
      api.open('doc_3')
      api.closeTab('doc_2')
      api.closeTab('doc_3')
      api.remove('doc_3')

      api.reopenTab()
      expect(api.tabs.value.open).toEqual(['doc_1', 'doc_2'])
    })

    it('does not reopen a tab that went because its document was deleted', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.remove('doc_2')

      expect(api.tabs.value.closed).toEqual([])
    })

    it('opens a preview in the preview tab, letting go of what was there', () => {
      api.open('doc_1')
      api.open('doc_2', { preview: true })
      api.open('doc_3', { preview: true })

      expect(mockEditor.close).toHaveBeenCalledWith('doc_2')
      expect(mockEditor.close).not.toHaveBeenCalledWith('doc_1')
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_3'],
        active: 'doc_3',
        preview: 'doc_3',
        shown: ['doc_3', 'doc_1'],
      })
    })

    it('opens the next preview beside a preview that was kept', () => {
      api.open('doc_1', { preview: true })
      api.keep('doc_1')
      api.open('doc_2', { preview: true })

      expect(mockEditor.close).not.toHaveBeenCalled()
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_2'],
        active: 'doc_2',
        preview: 'doc_2',
        shown: ['doc_2', 'doc_1'],
      })
    })

    it('writes nothing to keep a tab that is kept already', () => {
      api.open('doc_1')
      mockUpdateView.mockClear()

      api.keep('doc_1')

      expect(mockUpdateView).not.toHaveBeenCalled()
    })

    it('puts a tab at another place in the strip, and remembers it there', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.open('doc_3')

      api.moveTab('doc_3', 0)

      expect(api.tabs.value).toMatchObject({
        open: ['doc_3', 'doc_1', 'doc_2'],
        active: 'doc_3',
        shown: ['doc_3', 'doc_2', 'doc_1'],
      })
      expect(mockView.openDocumentIds).toEqual(['doc_3', 'doc_1', 'doc_2'])
      expect(mockEditor.close).not.toHaveBeenCalled()
    })

    it('keeps a preview that is moved, so the next opens beside it', () => {
      api.open('doc_1')
      api.open('doc_2', { preview: true })

      api.moveTab('doc_2', 0)
      api.open('doc_3', { preview: true })

      expect(api.tabs.value).toMatchObject({
        open: ['doc_2', 'doc_1', 'doc_3'],
        preview: 'doc_3',
      })
    })

    it('writes nothing for a tab moved to where it is', () => {
      api.open('doc_1')
      api.open('doc_2')
      mockUpdateView.mockClear()

      api.moveTab('doc_2', 1)
      api.moveTab('doc_9', 0)

      expect(mockUpdateView).not.toHaveBeenCalled()
    })

    it('remembers a project closed down to nothing', () => {
      api.open('doc_1')
      api.closeTab('doc_1')

      expect(api.tabs.value).toMatchObject({ open: [], active: null, preview: null, shown: [] })
      expect(mockView.openDocumentIds).toEqual([])
      expect(mockView.lastDocumentId).toBeNull()
    })

    it('lets go of every editor state and keeps the tabs when the project is left', () => {
      api.open('doc_1')
      api.open('doc_2')
      mockUpdateView.mockClear()

      api.releaseTabs()

      expect(mockEditor.close).toHaveBeenCalledWith('doc_1')
      expect(mockEditor.close).toHaveBeenCalledWith('doc_2')
      expect(mockUpdateView).not.toHaveBeenCalled()
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_2'],
        active: 'doc_2',
        preview: null,
        shown: ['doc_2', 'doc_1'],
      })
    })

    it('drops the tabs of what a deletion takes, and their editor state', () => {
      api.open('doc_1')
      api.open('doc_2')
      api.open('doc_3')
      api.open('doc_2')

      api.remove('doc_2')

      expect(mockEditor.discard).toHaveBeenCalledWith('doc_2')
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1', 'doc_3'],
        active: 'doc_3',
        preview: null,
        shown: ['doc_3', 'doc_1'],
      })
      expect(mockView.openDocumentIds).toEqual(['doc_1', 'doc_3'])
    })

    it('drops every tab under a deleted folder', () => {
      api.open('doc_1')
      api.open('doc_2')
      mockUpdateView.mockClear()

      api.remove('manuscript_story_1')

      expect(mockEditor.discard).toHaveBeenCalledWith('doc_1')
      expect(mockEditor.discard).toHaveBeenCalledWith('doc_2')
      expect(api.tabs.value).toMatchObject({ open: [], active: null, preview: null, shown: [] })
      expect(mockUpdateView).toHaveBeenCalledTimes(1)
    })

    it('leaves the tabs alone when the deletion took none of them', () => {
      api.open('doc_1')
      mockUpdateView.mockClear()

      api.remove('doc_3')

      expect(mockUpdateView).not.toHaveBeenCalled()
      expect(api.tabs.value).toMatchObject({
        open: ['doc_1'],
        active: 'doc_1',
        preview: null,
        shown: ['doc_1'],
      })
    })
  })

  describe('the project root', () => {
    it('carries the project name', () => {
      expect(api.displayTitle(api.root.value)).toBe('My Novel')
    })

    it('renames the project like any other node', () => {
      api.rename('root_story_1', 'A Better Title')

      // The root node is authoritative, so there is nothing else to keep in step.
      expect(api.displayTitle(api.root.value)).toBe('A Better Title')
      expect(api.editableTitle('root_story_1')).toBe('A Better Title')
    })

    it('numbers a name another project has', () => {
      expect(api.rename('root_story_1', 'Lighthouse')).toBe(true)

      expect(api.displayTitle(api.root.value)).toBe('Lighthouse (1)')
    })
  })

  it('returns the same instance per story', () => {
    expect(useDocuments('story_1')).toBe(api)
    expect(useDocuments('story_2')).not.toBe(api)
  })

  it('creates the root on init', () => {
    expect(api.root.value?.id).toBe('root_story_1')
  })

  describe('displayTitle', () => {
    it('shows the stored title, in an ordered folder as anywhere else', () => {
      const manuscript = 'manuscript_story_1'
      const first = api.createFolder(manuscript, 'First Act')
      const second = api.createFolder(manuscript, 'Second Act')

      expect(api.displayTitle(first)).toBe('First Act')
      expect(api.displayTitle(second)).toBe('Second Act')
    })

    it('leaves children of an unordered folder alone', () => {
      const riley = api.createTextDocument('notes_story_1', 'Riley')
      expect(api.displayTitle(riley)).toBe('Riley')
    })

    it('leaves the title alone across a reorder', () => {
      const manuscript = 'manuscript_story_1'
      const first = api.createFolder(manuscript, 'First Act')
      const second = api.createFolder(manuscript, 'Second Act')

      api.reorder(manuscript, [second.id, first.id])

      expect(api.displayTitle(api.get(second.id))).toBe('Second Act')
      expect(api.get(second.id).title).toBe('Second Act')
    })

    it('falls back to Untitled for a nameless document', () => {
      const blank = api.createTextDocument('notes_story_1', '')
      expect(api.displayTitle(blank)).toBe('Untitled')
    })
  })

  describe('ordering', () => {
    it('sorts an unordered folder by title', () => {
      const notes = 'notes_story_1'
      api.createTextDocument(notes, 'Riley')
      api.createTextDocument(notes, 'Anthony')

      expect(api.childrenOf(notes).map(d => d.title)).toEqual(['Anthony', 'Riley'])
    })

    it('sorts an ordered folder by position, newest last', () => {
      const manuscript = 'manuscript_story_1'
      api.createFolder(manuscript, 'Zebra')
      api.createFolder(manuscript, 'Apple')

      expect(api.childrenOf(manuscript).map(d => d.title)).toEqual(['Zebra', 'Apple'])
    })

    it('keeps the order showing when a folder is switched to ordered', () => {
      const notes = 'notes_story_1'
      const riley = api.createTextDocument(notes, 'Riley')
      const anthony = api.createTextDocument(notes, 'Anthony')

      // Alphabetical while off...
      expect(api.childrenOf(notes)[0].title).toBe('Anthony')

      api.setOrdered(notes, true)
      // ...and still alphabetical once on: what the writer saw is what stays.
      expect(api.childrenOf(notes).map(d => d.id)).toEqual([anthony.id, riley.id])
      expect(api.get(anthony.id).order).toBe(0)
      expect(api.get(riley.id).order).toBe(1)
    })

    it('takes up the hand-made order again when a folder is switched off and on', () => {
      const manuscript = 'manuscript_story_1'
      const zebra = api.createFolder(manuscript, 'Zebra')
      const apple = api.createFolder(manuscript, 'Apple')

      api.setOrdered(manuscript, false)
      expect(api.childrenOf(manuscript)[0].id).toBe(apple.id)

      // Moved about while sorted by name, then added to.
      const mango = api.createFolder(manuscript, 'Mango')
      api.reorder(manuscript, [mango.id, apple.id, zebra.id])

      api.setOrdered(manuscript, true)
      expect(api.childrenOf(manuscript).map(d => d.id)).toEqual([zebra.id, apple.id, mango.id])
      expect(api.get(manuscript).handOrder).toBeUndefined()
    })

    it('reports whether a folder sequences its children', () => {
      expect(api.isOrdered('manuscript_story_1')).toBe(true)
      expect(api.isOrdered('notes_story_1')).toBe(false)
    })

    it('creates new folders unordered', () => {
      const folder = api.createFolder('root_story_1', 'research')
      expect(api.isOrdered(folder.id)).toBe(false)
    })
  })

  describe('names in a folder', () => {
    const notes = 'notes_story_1'

    it('makes a document under the next free name, whatever its case', () => {
      api.createTextDocument(notes, 'Riley')

      expect(api.createTextDocument(notes, 'riley').title).toBe('riley (2)')
      expect(api.createFolder(notes, 'Riley').title).toBe('Riley (3)')
    })

    it('makes a second unnamed document Untitled (2)', () => {
      expect(api.createTextDocument(notes, '').title).toBe('')
      expect(api.createTextDocument(notes, '').title).toBe('Untitled (2)')
    })

    it('refuses a rename to a name something beside it has', () => {
      api.createTextDocument(notes, 'Riley')
      const anthony = api.createTextDocument(notes, 'Anthony')

      expect(api.rename(anthony.id, 'RILEY')).toBe(false)
      expect(api.get(anthony.id).title).toBe('Anthony')
      expect(api.rename(anthony.id, 'anthony')).toBe(true)
      expect(api.get(anthony.id).title).toBe('anthony')
    })

    it('numbers a document moved in beside one of its name', () => {
      const manuscript = 'manuscript_story_1'
      const here = api.createTextDocument(manuscript, 'Riley')
      const moving = api.createTextDocument(notes, 'Riley')

      api.reorder(manuscript, [moving.id, here.id])

      expect(api.get(moving.id)).toMatchObject({ parentId: manuscript, title: 'Riley (2)' })
      expect(api.get(here.id).title).toBe('Riley')
      expect(api.childrenOf(manuscript).map(d => d.id)).toEqual([moving.id, here.id])
    })

    it('leaves names alone in a reorder within the folder', () => {
      const manuscript = 'manuscript_story_1'
      const first = api.createTextDocument(manuscript, 'One')
      const second = api.createTextDocument(manuscript, 'Two')

      api.reorder(manuscript, [second.id, first.id])

      expect(api.childrenOf(manuscript).map(d => d.title)).toEqual(['Two', 'One'])
    })
  })

  describe('hiding from the model', () => {
    it('is off until the writer turns it on', () => {
      const note = api.createTextDocument('notes_story_1', 'Secret')
      expect(api.isHidden(note.id)).toBe(false)
    })

    it('round-trips through the store', () => {
      const note = api.createTextDocument('notes_story_1', 'Secret')

      api.setHidden(note.id, true)
      expect(api.isHidden(note.id)).toBe(true)
      expect(store.getDocument(note.id).hidden).toBe(true)

      api.setHidden(note.id, false)
      expect(api.isHidden(note.id)).toBe(false)
    })

    it("is the document's own flag, not its folder's", () => {
      // What is under a hidden folder is hidden with it, but the flag stays on
      // the folder: that is where it is switched off again.
      const note = api.createTextDocument('notes_story_1', 'Secret')
      api.setHidden('notes_story_1', true)

      expect(api.isHidden(note.id)).toBe(false)
    })
  })

  describe('pathOf', () => {
    it('spells a document by its titles from the root down, and the root as "/"', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      const opening = api.createTextDocument(act.id, 'Opening')

      expect(api.pathOf('root_story_1')).toBe('/')
      expect(api.pathOf(act.id)).toBe('manuscript/First Act')
      expect(api.pathOf(opening.id)).toBe('manuscript/First Act/Opening')
    })

    it('reads an unnamed document as Untitled, and knows nothing of a stranger', () => {
      const unnamed = api.createTextDocument('notes_story_1', '')
      expect(api.pathOf(unnamed.id)).toBe('notes/Untitled')
      expect(api.pathOf('doc_elsewhere')).toBe('')
    })
  })

  describe('firstTextDocument', () => {
    it('takes the first document in tree order, with no folder singled out', () => {
      // The default structure lands in the manuscript on sort order alone —
      // `manuscript` < `notes` — without this knowing that folder exists.
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const chapter = api.createTextDocument(act.id, 'Chapter 1')
      api.createTextDocument('notes_story_1', 'Riley')

      expect(api.firstTextDocument().id).toBe(chapter.id)
    })

    it('follows the writer when they restructure the project', () => {
      // A project reorganized into books has no `manuscript`; the fallback has
      // to still find something rather than give up.
      api.remove('manuscript_story_1')
      const book = api.createFolder('root_story_1', 'Book One')
      const chapter = api.createTextDocument(book.id, 'Chapter 1')

      expect(api.firstTextDocument().id).toBe(chapter.id)
    })

    it('descends to find a document nested any number of levels down', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const nested = api.createFolder(act.id, 'Fragments')
      const buried = api.createTextDocument(nested.id, 'Opening')

      expect(api.firstTextDocument().id).toBe(buried.id)
    })

    it('looks outside the manuscript when it is empty', () => {
      const note = api.createTextDocument('notes_story_1', 'Riley')
      expect(api.firstTextDocument().id).toBe(note.id)
    })

    it('returns null when the project holds no documents', () => {
      expect(api.firstTextDocument()).toBeNull()
    })

    it("passes over what is hidden, as a card folder's raw JSON is", () => {
      const card = api.createFolder('manuscript_story_1', 'Bram')
      const json = api.createTextDocument(card.id, '.card.json')
      api.setHidden(json.id, true)
      const description = api.createTextDocument(card.id, 'Description')

      expect(api.firstTextDocument().id).toBe(description.id)
    })
  })

  describe('duplicate', () => {
    it('copies a document beside it under the next free name, with what it is', () => {
      const chapter = api.createTextDocument('notes_story_1', 'Riley', 'She *ran*.')
      api.setPlain(chapter.id, true)
      api.setHidden(chapter.id, true)

      const copy = api.duplicate(chapter.id)

      expect(copy).toMatchObject({
        parentId: 'notes_story_1',
        type: 'text',
        title: 'Riley (2)',
        content: 'She *ran*.',
        plain: true,
        hidden: true,
      })
      expect(api.duplicate(copy.id).title).toBe('Riley (3)')
    })

    it('copies the comments with the text that has their markers', () => {
      const chapter = api.createTextDocument('notes_story_1', 'Riley', 'She {==ran==}{>>cabcd1<<}.')
      const thread = {
        status: 'open',
        quote: 'ran',
        posts: [{ author: 'writer', text: 'Faster?', created: 1 }],
      }
      api.setThreads(chapter.id, { cabcd1: thread })

      const copy = api.duplicate(chapter.id)

      expect(copy.content).toBe('She {==ran==}{>>cabcd1<<}.')
      expect(copy.comments.cabcd1).toMatchObject({ status: 'open', posts: thread.posts })
    })

    it('copies its pictures as its own, its text pointed at them', async () => {
      const chapter = api.createTextDocument('notes_story_1', 'Riley')
      const text = `The gate ![](.images/${chapter.id}/gate.png) stood.`
      store.updateDocument(chapter.id, {
        content: text,
        pictures: { 'gate.png': { mime: 'image/png', width: 4, height: 3 } },
      })
      const bytes = new Blob(['png'], { type: 'image/png' })
      mockFiles.kept.set(`${chapter.id}/gate.png`, bytes)

      const copy = api.duplicate(chapter.id)

      expect(copy.content).toBe(`The gate ![](.images/${copy.id}/gate.png) stood.`)
      expect(copy.pictures).toEqual({ 'gate.png': { mime: 'image/png', width: 4, height: 3 } })
      await vi.waitFor(() =>
        expect(mockFiles.putFile).toHaveBeenCalledWith(`${copy.id}/gate.png`, 'story_1', bytes)
      )
    })

    it('goes straight after the original in a folder kept in order', () => {
      const one = api.createTextDocument('manuscript_story_1', 'One')
      const two = api.createTextDocument('manuscript_story_1', 'Two')
      api.setOrdered('manuscript_story_1', true)

      const copy = api.duplicate(one.id)

      expect(api.childrenOf('manuscript_story_1').map(child => child.id)).toEqual([
        one.id,
        copy.id,
        two.id,
      ])
    })

    it('copies nothing but a text document', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      expect(api.duplicate(act.id)).toBeNull()
      expect(api.duplicate('root_story_1')).toBeNull()
    })
  })

  describe('remove', () => {
    it('deletes a whole subtree', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const chapter = api.createTextDocument(act.id, 'Chapter 1')

      expect(api.remove(act.id)).toBe(2)
      expect(api.get(act.id)).toBeNull()
      // A folder deleted without its children would strand them unreachable.
      expect(api.get(chapter.id)).toBeNull()
    })
  })

  describe('trash', () => {
    it('moves a folder to the trash with what is in it, writing out and closing what was open', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const chapter = api.createTextDocument(act.id, 'Chapter 1')
      const other = api.createTextDocument('notes_story_1', 'Elara')
      api.open(chapter.id)
      api.open(other.id)

      expect(api.trash(act.id)).toBe(2)

      expect(mockEditor.close).toHaveBeenCalledWith(act.id)
      expect(mockEditor.close).toHaveBeenCalledWith(chapter.id)
      expect(api.tabs.value.open).toEqual([other.id])
      expect(api.get(chapter.id)).toBeNull()
      expect(api.trashed.value.map(d => d.id)).toEqual([act.id])
    })

    it('brings the next tab forward without the caret, until the writer opens something', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const other = api.createTextDocument('notes_story_1', 'Elara')
      api.open(other.id)
      api.open(chapter.id)
      expect(api.takesCaret(other.id)).toBe(true)

      api.trash(chapter.id)

      expect(api.activeDocumentId.value).toBe(other.id)
      expect(api.takesCaret(other.id)).toBe(false)
      api.open(other.id)
      expect(api.takesCaret(other.id)).toBe(true)
    })

    it('restores a document into the folder it was in', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      api.trash(chapter.id)

      api.restore(chapter.id)

      expect(api.get(chapter.id)?.parentId).toBe('manuscript_story_1')
      expect(api.trashed.value).toEqual([])
    })

    it('restores a document into the document that held it', () => {
      const pdf = api.createTextDocument('notes_story_1', 'Rulebook')
      const copy = store.createDocument({
        storyId: 'story_1',
        parentId: pdf.id,
        type: 'text',
        title: 'Rulebook (Markdown)',
      })
      api.trash(copy.id)

      api.restore(copy.id)

      expect(api.get(copy.id)?.parentId).toBe(pdf.id)
    })

    it('restores to the top of the project when the folder it was in is in the trash too', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const chapter = api.createTextDocument(act.id, 'Chapter 1')
      api.trash(chapter.id)
      api.trash(act.id)

      api.restore(chapter.id)

      expect(api.get(chapter.id)?.parentId).toBe('root_story_1')
      expect(api.trashed.value.map(d => d.id)).toEqual([act.id])
    })

    it("lets a new document take a trashed one's name, and numbers the trashed one back", () => {
      const old = api.createTextDocument('notes_story_1', 'Elara')
      api.trash(old.id)
      const fresh = api.createTextDocument('notes_story_1', 'Elara')

      api.restore(old.id)

      expect(fresh.title).toBe('Elara')
      expect(api.get(old.id)?.title).toBe('Elara (2)')
    })

    it('deletes what is in the trash for good', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      api.createTextDocument(act.id, 'Chapter 1')
      api.trash(act.id)

      expect(api.deleteTrashed(act.id)).toBe(2)
      expect(api.trashed.value).toEqual([])
    })
  })

  describe('canDropInto', () => {
    it('refuses a folder dropped into its own subtree', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const nested = api.createFolder(act.id, 'Fragments')

      expect(api.canDropInto(nested.id, act.id)).toBe(false)
      expect(api.canDropInto(act.id, act.id)).toBe(false)
      expect(api.canDropInto('notes_story_1', act.id)).toBe(true)
    })

    it('is enforced by the store, not just the drag handler', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      const nested = api.createFolder(act.id, 'Fragments')

      expect(() => store.updateDocument(act.id, { parentId: nested.id })).toThrow(
        'into its own subtree'
      )
    })
  })

  describe('takesDocuments', () => {
    it('takes a folder and a card in either shape, and no other document', () => {
      const file = (/** @type {string} */ title, /** @type {string|undefined} */ kind) =>
        store.createDocument({
          storyId: 'story_1',
          parentId: 'notes_story_1',
          type: 'file',
          title,
          mime: 'image/png',
          ...(kind ? { kind } : {}),
        })
      const cardFolder = api.createFolder('notes_story_1', 'Elara')
      store.updateDocument(cardFolder.id, { kind: 'card' })

      expect(api.takesDocuments(api.createFolder('notes_story_1', 'Places'))).toBe(true)
      expect(api.takesDocuments(api.get(cardFolder.id))).toBe(true)
      expect(api.takesDocuments(file('Wren', 'card'))).toBe(true)
      expect(api.takesDocuments(file('Map'))).toBe(false)
      expect(api.takesDocuments(file('Old portrait', 'portrait'))).toBe(false)
      expect(api.takesDocuments(api.createTextDocument('notes_story_1', 'Chapter 1'))).toBe(false)
      expect(api.takesDocuments(null)).toBe(false)
    })
  })

  describe('moveInto', () => {
    it('puts a document at the end of a folder kept in order, under a name of its own there', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      api.setOrdered(act.id, true)
      api.createTextDocument(act.id, 'Opening')
      api.createTextDocument(act.id, 'Riley')
      const riley = api.createTextDocument('notes_story_1', 'Riley')

      api.moveInto(act.id, riley.id)

      expect(api.childrenOf(act.id).map(child => child.title)).toEqual([
        'Opening',
        'Riley',
        'Riley (2)',
      ])
      expect(api.get(riley.id).parentId).toBe(act.id)
    })

    it('leaves a document already in the folder where it is, and refuses its own subtree', () => {
      const act = api.createFolder('manuscript_story_1', 'Act 1')
      api.setOrdered(act.id, true)
      const first = api.createTextDocument(act.id, 'One')
      api.createTextDocument(act.id, 'Two')
      const nested = api.createFolder(act.id, 'Fragments')

      api.moveInto(act.id, first.id)
      expect(api.childrenOf(act.id)[0].id).toBe(first.id)

      api.moveInto(nested.id, act.id)
      expect(api.get(act.id).parentId).toBe('manuscript_story_1')
    })
  })

  describe('links kept', () => {
    /** @type {Record<string, any>} */
    let made

    beforeEach(() => {
      const plan = api.createFolder('notes_story_1', 'Plan')
      made = {
        plan,
        gate: api.createTextDocument(plan.id, 'The Gate', 'Iron, and old.'),
        one: api.createTextDocument(
          'manuscript_story_1',
          'Chapter One',
          'See [the gate](../notes/Plan/The%20Gate.md#iron) and [the plan](/notes/Plan).'
        ),
        cast: api.createTextDocument(
          'notes_story_1',
          'Cast',
          'Back to [one](../manuscript/Chapter%20One.md).'
        ),
      }
    })

    const text = id => api.get(id).content

    it('writes a link again when what it goes to is renamed, keeping what follows its path', () => {
      api.rename(made.gate.id, 'The North Gate')
      expect(text(made.one.id)).toBe(
        'See [the gate](../notes/Plan/The%20North%20Gate.md#iron) and [the plan](/notes/Plan).'
      )
    })

    it('writes the links into a folder again when the folder is renamed, a project path as one', () => {
      api.rename(made.plan.id, 'Plans')
      expect(text(made.one.id)).toBe(
        'See [the gate](../notes/Plans/The%20Gate.md#iron) and [the plan](/notes/Plans).'
      )
    })

    it('writes a moved document’s own links again, and the links to it', () => {
      api.moveInto(made.plan.id, made.cast.id)
      expect(text(made.cast.id)).toBe('Back to [one](../../manuscript/Chapter%20One.md).')

      api.moveInto('manuscript_story_1', made.gate.id)
      expect(text(made.one.id)).toBe(
        'See [the gate](The%20Gate.md#iron) and [the plan](/notes/Plan).'
      )
    })

    it('keeps when each document it writes links in again was last edited, the moved one’s too', () => {
      const edited = id => api.get(id).edited
      const before = { one: edited(made.one.id), cast: edited(made.cast.id) }
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000)
      try {
        api.moveInto(made.plan.id, made.cast.id)
        api.rename(made.gate.id, 'The North Gate')
      } finally {
        clock.mockRestore()
      }
      expect(text(made.cast.id)).toBe('Back to [one](../../manuscript/Chapter%20One.md).')
      expect(text(made.one.id)).toContain('The%20North%20Gate.md')
      expect({ one: edited(made.one.id), cast: edited(made.cast.id) }).toEqual(before)
    })

    it('leaves a link that still goes where it went as it was written', () => {
      const loose = api.createTextDocument('notes_story_1', 'Loose', 'The [gate](<Plan/the gate>).')
      api.rename(made.one.id, 'Chapter 1')
      expect(text(loose.id)).toBe(settleMarkdown('The [gate](<Plan/the gate>).'))
      expect(text(made.cast.id)).toBe('Back to [one](../manuscript/Chapter%201.md).')
    })

    it('moves and renames as one, and says which documents it wrote again', () => {
      const { relinked } = api.keepingLinks(() => {
        api.moveInto('manuscript_story_1', made.gate.id)
        api.rename(made.gate.id, 'Gate')
      })
      expect(relinked).toEqual([made.one.id])
      expect(text(made.one.id)).toBe('See [the gate](Gate.md#iron) and [the plan](/notes/Plan).')
    })

    it('leaves the links alone when a folder is only put in another order', () => {
      api.setOrdered(made.plan.id, true)
      const other = api.createTextDocument(made.plan.id, 'Another')
      const before = text(made.one.id)
      expect(
        api.keepingLinks(() => api.reorder(made.plan.id, [other.id, made.gate.id])).relinked
      ).toEqual([])
      expect(text(made.one.id)).toBe(before)
    })

    it('leaves a link to a document in the trash alone', () => {
      api.trash(made.gate.id)
      api.rename(made.plan.id, 'Plans')
      expect(text(made.one.id)).toBe(
        'See [the gate](../notes/Plan/The%20Gate.md#iron) and [the plan](/notes/Plans).'
      )
    })
  })

  describe('pending rename', () => {
    it('hands a freshly created document to exactly one claimant', () => {
      const created = api.createTextDocument('notes_story_1', '')
      api.requestRename(created.id)

      expect(api.claimRename('some_other_id')).toBe(false)
      expect(api.claimRename(created.id)).toBe(true)
      // Only the first claim wins, so a remount doesn't reopen the input.
      expect(api.claimRename(created.id)).toBe(false)
    })
  })
})
