import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createEditorState } from '@/editor/state.js'

const docs = {
  chapter: {
    id: 'chapter',
    type: 'text',
    content: '# The vault\n\nDark.\n\n## Getting in\n\nA window.\n\n# Aftermath',
  },
  script: { id: 'script', type: 'text', plain: true, content: '# a comment\n\n# another' },
  paper: { id: 'paper', type: 'file', mime: 'application/pdf', content: '[p.1]\n# Not a heading' },
  drafts: { id: 'drafts', type: 'folder' },
}

const { mockApi, mockEditor } = vi.hoisted(() => ({
  mockApi: { get: vi.fn(), isPlain: vi.fn(), currentContent: vi.fn() },
  mockEditor: { stateOf: vi.fn() },
}))
vi.mock('@/composables/useDocuments.js', () => ({ useDocuments: () => mockApi }))
vi.mock('@/composables/useEditor.js', () => ({ useEditor: () => mockEditor }))

const { clearContents, entryAsked, goToEntry, keepBookmarks, keepPlace, takeEntry, useContents } =
  await import('@/composables/useContents.js')

describe('useContents', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearContents()
    mockApi.get.mockImplementation(id => docs[id] ?? null)
    mockApi.isPlain.mockImplementation(id => !!docs[id]?.plain)
    mockApi.currentContent.mockImplementation(id => docs[id]?.content ?? '')
    mockEditor.stateOf.mockReturnValue(null)
  })

  describe('entriesOf', () => {
    it("lists a text document's headings from its saved text", () => {
      expect(useContents('s').entriesOf('chapter')).toEqual([
        { title: 'The vault', depth: 0 },
        { title: 'Getting in', depth: 1 },
        { title: 'Aftermath', depth: 0 },
      ])
    })

    it('reads the document as the editor has it, when it is open', () => {
      mockEditor.stateOf.mockReturnValue(createEditorState('# Rewritten\n\n## Since'))
      expect(useContents('s').entriesOf('chapter')).toEqual([
        { title: 'Rewritten', depth: 0 },
        { title: 'Since', depth: 1 },
      ])
      expect(mockApi.currentContent).not.toHaveBeenCalled()
    })

    it('hands out the same list while the headings read the same', () => {
      const contents = useContents('s')
      mockEditor.stateOf.mockReturnValue(createEditorState('# One\n\nA word.'))
      const before = contents.entriesOf('chapter')
      mockEditor.stateOf.mockReturnValue(createEditorState('# One\n\nA word more.'))
      expect(contents.entriesOf('chapter')).toBe(before)
      mockEditor.stateOf.mockReturnValue(createEditorState('# Another\n\nA word more.'))
      expect(contents.entriesOf('chapter')).not.toBe(before)
    })

    it('parses saved text once while it stays the same', () => {
      const contents = useContents('s')
      expect(contents.entriesOf('chapter')).toBe(contents.entriesOf('chapter'))
    })

    it('has none for a plain document, a folder, or no document', () => {
      const contents = useContents('s')
      expect(contents.entriesOf('script')).toEqual([])
      expect(contents.entriesOf('drafts')).toEqual([])
      expect(contents.entriesOf('gone')).toEqual([])
    })

    it("lists a PDF's bookmarks once its view has read them, and not its text", () => {
      const contents = useContents('s')
      expect(contents.entriesOf('paper')).toEqual([])
      keepBookmarks('paper', [
        { title: 'Method', level: 1, page: 2, top: 700 },
        { title: 'Sampling', level: 2, page: 3, top: null },
      ])
      expect(contents.entriesOf('paper')).toEqual([
        { title: 'Method', depth: 0 },
        { title: 'Sampling', depth: 1 },
      ])
    })
  })

  describe('listsOf', () => {
    it('says a laid out text lists headings, whether it has any', () => {
      expect(useContents('s').listsOf('chapter')).toBe('headings')
    })

    it('says a PDF lists bookmarks once its view has read them, even if it has none', () => {
      const contents = useContents('s')
      expect(contents.listsOf('paper')).toBeNull()
      keepBookmarks('paper', [])
      expect(contents.listsOf('paper')).toBe('bookmarks')
    })

    it('says nothing of a plain document, a folder, or no document', () => {
      const contents = useContents('s')
      expect(contents.listsOf('script')).toBeNull()
      expect(contents.listsOf('drafts')).toBeNull()
      expect(contents.listsOf('gone')).toBeNull()
    })
  })

  describe('where the writer is', () => {
    it('is nowhere until a view says', () => {
      expect(useContents('s').placeOf('chapter')).toBe(-1)
    })

    it('is what the view of the document last said', () => {
      const contents = useContents('s')
      keepPlace('chapter', 2)
      keepPlace('paper', 0)
      expect(contents.placeOf('chapter')).toBe(2)
      expect(contents.placeOf('paper')).toBe(0)
    })
  })

  describe('going to an entry', () => {
    it('is taken up once, by the view of its document', () => {
      goToEntry('chapter', 1)
      expect(takeEntry('paper')).toBeNull()
      expect(takeEntry('chapter')).toBe(1)
      expect(takeEntry('chapter')).toBeNull()
    })

    it('is asked again by going to the same entry again', () => {
      goToEntry('chapter', 1)
      const first = entryAsked.value
      expect(takeEntry('chapter')).toBe(1)
      goToEntry('chapter', 1)
      expect(entryAsked.value).not.toEqual(first)
      expect(takeEntry('chapter')).toBe(1)
    })

    it('shows the writer there at once', () => {
      goToEntry('chapter', 2)
      expect(useContents('s').placeOf('chapter')).toBe(2)
    })
  })
})
