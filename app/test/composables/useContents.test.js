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

const {
  clearContents,
  entryAsked,
  foldedIn,
  goToEntry,
  keepBookmarks,
  keepPlace,
  setFolded,
  takeEntry,
  useContents,
} = await import('@/composables/useContents.js')
const { clearFileViews, useFileView } = await import('@/composables/useFileView.js')
const markdown = await import('@/editor/markdown.js')

describe('useContents', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearContents()
    clearFileViews()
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

    it('keeps the reading of one document, the one showing, and none the editor has', () => {
      // The document as the editor has it, read before any reading is counted.
      const open = createEditorState(docs.chapter.content)
      const parse = vi.spyOn(markdown, 'parseMarkdown')
      const contents = useContents('s')
      docs.notes = { id: 'notes', type: 'text', content: '# Notes' }

      contents.entriesOf('chapter')
      contents.entriesOf('chapter')
      expect(parse).toHaveBeenCalledTimes(1)
      // Another document takes its place, and coming back reads it again.
      contents.entriesOf('notes')
      contents.entriesOf('chapter')
      expect(parse).toHaveBeenCalledTimes(3)

      // Once the editor has it, the editor's is the reading.
      mockEditor.stateOf.mockReturnValue(open)
      contents.entriesOf('chapter')
      expect(parse).toHaveBeenCalledTimes(3)
      mockEditor.stateOf.mockReturnValue(null)
      contents.entriesOf('chapter')
      expect(parse).toHaveBeenCalledTimes(4)

      delete docs.notes
      parse.mockRestore()
    })

    it('reads saved text again once it has changed', () => {
      const contents = useContents('s')
      expect(contents.entriesOf('chapter')).toHaveLength(3)
      mockApi.currentContent.mockReturnValue('# Only this')
      expect(contents.entriesOf('chapter')).toEqual([{ title: 'Only this', depth: 0 }])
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

  describe('a PDF showing as its text', () => {
    it('lists nothing, since there are no pages to go to, and lists them again with the file', () => {
      const contents = useContents('s')
      keepBookmarks('paper', [{ title: 'Method', level: 1, page: 2, top: 700 }])
      expect(contents.entriesOf('paper')).toHaveLength(1)

      useFileView('s').setShowsText('paper', true)
      expect(contents.entriesOf('paper')).toEqual([])

      useFileView('s').setShowsText('paper', false)
      expect(contents.entriesOf('paper')).toEqual([{ title: 'Method', depth: 0 }])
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

  describe('what is folded', () => {
    it('keeps the entries folded in each document, by what they are folded by', () => {
      expect([...foldedIn('chapter')]).toEqual([])

      setFolded('chapter', ['The vault', 'The vault\nGetting in'], true)
      setFolded('paper', ['Introduction'], true)
      expect([...foldedIn('chapter')]).toEqual(['The vault', 'The vault\nGetting in'])
      expect([...foldedIn('paper')]).toEqual(['Introduction'])

      setFolded('chapter', ['The vault'], false)
      expect([...foldedIn('chapter')]).toEqual(['The vault\nGetting in'])
    })

    it('unfolds nothing in a document nothing was folded in', () => {
      setFolded('chapter', ['The vault'], false)
      expect(foldedIn('chapter').size).toBe(0)
    })

    it('says so to whoever is watching, a document folded in for the first time too', async () => {
      const { computed } = await import('vue')
      const count = computed(() => foldedIn('chapter').size)
      expect(count.value).toBe(0)
      setFolded('chapter', ['The vault'], true)
      expect(count.value).toBe(1)
      setFolded('chapter', ['Aftermath'], true)
      expect(count.value).toBe(2)
    })
  })
})
