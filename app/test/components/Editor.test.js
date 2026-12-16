/* global KeyboardEvent, MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import Editor from '@/components/writer/editor/Editor.vue'
import { useEditor, clearEditor } from '@/composables/useEditor.js'
import {
  commentDraft,
  currentComment,
  dropDraft,
  goToComment,
  leaveComment,
  replyRequest,
  takeUpComment,
  useComments,
} from '@/composables/useComments.js'
import { useSidebarTab } from '@/composables/useSidebarTab.js'
import { useFocusMode } from '@/composables/useFocusMode.js'
import { commentRanges } from '@/editor/comments.js'
import { parseFilters } from '@/tts/filters.js'
import { TextSelection } from 'prosemirror-state'
import { useEditorRequest } from '@/composables/useEditorRequest.js'
import { clearContents, goToEntry, useContents } from '@/composables/useContents.js'
import { useLastFind } from '@/composables/useLastFind.js'

const { mockUpdateDocument, mockGetDocument, mockApi, mockDocuments, resetComments } = vi.hoisted(
  () => {
    const documents = new Map([
      ['doc_1', { id: 'doc_1', title: 'Chapter 1', type: 'text', content: '# One\n\nSnow fell.' }],
      ['doc_new', { id: 'doc_new', title: '', type: 'text', content: '' }],
      [
        'doc_link',
        {
          id: 'doc_link',
          title: 'Chapter 3',
          type: 'text',
          content: 'See [the cast](../Notes/Cast%20list.md) first.\n\n## The crew\n\nA pilot.',
        },
      ],
      [
        'doc_2',
        {
          id: 'doc_2',
          title: 'Chapter 2',
          type: 'text',
          content: 'We had a {==cold==}{>>cabcd1<<} attic.',
        },
      ],
      [
        'doc_s',
        {
          id: 'doc_s',
          title: 'Chapter 4',
          type: 'text',
          content: 'A {--cold--}{>>sabcd1<<}{++warm++}{>>sabcd1<<} night.',
        },
      ],
    ])
    // Each test starts from the one comment doc_2 has, on "cold".
    const resetComments = () => {
      for (const document of documents.values()) delete document.comments
      documents.get('doc_2').comments = {
        cabcd1: {
          status: 'open',
          quote: 'cold',
          posts: [{ author: 'writer', text: 'reword', created: 1 }],
        },
      }
      documents.get('doc_s').comments = {
        sabcd1: {
          status: 'open',
          quote: 'cold',
          posts: [],
          suggestion: { text: 'warm', created: 1, chat: 'chat_1' },
        },
      }
    }
    return {
      mockDocuments: documents,
      resetComments,
      mockUpdateDocument: vi.fn(),
      mockGetDocument: vi.fn(id => documents.get(id) || null),
      mockApi: {
        init: vi.fn(async () => {}),
        keep: vi.fn(),
        takesCaret: () => true,
        get: vi.fn(id => documents.get(id) || null),
        displayTitle: vi.fn(document => document.title),
        threadsOf: id => documents.get(id)?.comments,
        setThreads: (id, threads) => {
          documents.get(id).comments = threads
        },
        currentContent: id => documents.get(id)?.content || '',
        childrenOf: () => [],
        pathOf: id => documents.get(id)?.title || '',
      },
    }
  }
)

vi.mock('@/composables/useDocuments', () => ({ useDocuments: () => mockApi }))

const { mockLinks, mockCopy } = vi.hoisted(() => ({
  mockLinks: {
    open: vi.fn(),
    target: vi.fn(),
    addressFor: vi.fn(),
    onClick: vi.fn(),
    suggest: vi.fn(() => []),
    completion: vi.fn(() => null),
    pastedHref: vi.fn(href => href),
  },
  mockCopy: { copyHref: vi.fn() },
}))
vi.mock('@/composables/useDocumentLinks.js', () => ({ useDocumentLinks: () => mockLinks }))
vi.mock('@/composables/useCopyLink.js', () => ({ useCopyLink: () => mockCopy }))

const { mockNarration, mockAppState, mockSpelling } = vi.hoisted(() => ({
  mockNarration: {},
  mockAppState: {},
  mockSpelling: {},
}))
vi.mock('@/composables/useSpelling.js', () => ({ useSpelling: () => mockSpelling }))
vi.mock('@/composables/useToast', () => ({ useToast: () => ({ error: vi.fn() }) }))
vi.mock('@/composables/useNarration', () => ({ useNarration: () => mockNarration }))
vi.mock('@/composables/useApplicationState', () => ({
  useApplicationState: () => mockAppState,
}))
vi.mock('@/stores/documentsStore.js', () => ({
  useDocumentsStore: () => ({ updateDocument: mockUpdateDocument, getDocument: mockGetDocument }),
}))

// The view in front of the state. happy-dom carries it far enough to mount
// and render; the state layer is tested on its own.
describe('Editor', () => {
  const mountEditor = (documentId = 'doc_1') =>
    mount(Editor, {
      props: { storyId: 'story_1', documentId },
      global: { stubs: { ScrollPanel: { template: '<div><slot /></div>' } } },
    })

  beforeEach(() => {
    vi.clearAllMocks()
    clearEditor()
    resetComments()
    mockNarration.watching = ref(0)
    mockNarration.voices = ref([
      { id: 'riley', name: 'Riley', voice: 'af_nicole', color: '#3b82f6' },
    ])
    mockNarration.filterPatterns = ref([])
    mockAppState.highlightSpeakers = ref(true)
    mockAppState.compactText = ref(true)
    mockSpelling.on = ref(false)
    mockSpelling.addWord = vi.fn()
    mockSpelling.addProjectWord = vi.fn()
    mockSpelling.ignore = vi.fn()
  })

  it('opens the find on what was last looked for with its matches marked, none gone to and the caret left', async () => {
    useLastFind().query.value = 'fell'
    // The find's bar is PrimeVue's.
    const wrapper = mount(Editor, {
      props: { storyId: 'story_1', documentId: 'doc_1' },
      global: {
        plugins: [PrimeVue],
        directives: { tooltip: Tooltip },
        stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
      },
    })
    await flushPromises()
    const editor = useEditor()
    const caret = editor.stateOf('doc_1').selection

    expect(wrapper.vm.openFind()).toBe(true)
    await flushPromises()
    expect(wrapper.find('[data-find-query]').element.value).toBe('fell')
    expect(wrapper.find('[data-find-status]').text()).toBe('1 found')
    expect(wrapper.findAll('.find-match')).toHaveLength(1)
    expect(wrapper.findAll('.find-match-current')).toHaveLength(0)
    expect(editor.stateOf('doc_1').selection.eq(caret)).toBe(true)

    // Enter goes to it.
    await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(wrapper.find('[data-find-status]').text()).toBe('1 of 1')
    const { from, to } = editor.stateOf('doc_1').selection
    expect(editor.stateOf('doc_1').doc.textBetween(from, to)).toBe('fell')
  })

  it('opens the document into the editor on mount and renders it', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    expect(mockApi.init).toHaveBeenCalled()
    expect(useEditor().holds('doc_1')).toBe(true)
    expect(wrapper.find('.ProseMirror').exists()).toBe(true)
    expect(wrapper.find('.ProseMirror h1').text()).toBe('One')
    expect(wrapper.find('.ProseMirror p').text()).toBe('Snow fell.')
  })

  it('shows where to start in an empty document, until something is written', async () => {
    const wrapper = mountEditor('doc_new')
    await flushPromises()
    expect(wrapper.find('.ProseMirror .placeholder').attributes('data-placeholder')).toBe(
      'Start writing…'
    )

    const editor = useEditor()
    editor.dispatch('doc_new', editor.stateOf('doc_new').tr.insertText('Once'))
    await flushPromises()
    expect(wrapper.find('.ProseMirror .placeholder').exists()).toBe(false)

    const full = mountEditor()
    await flushPromises()
    expect(full.find('.ProseMirror .placeholder').exists()).toBe(false)
  })

  it('leaves the caret in a field the writer is typing in', async () => {
    // Naming the document in the tree, asking the chat something: the
    // document opening beside them must not take the keystrokes.
    const field = document.createElement('input')
    document.body.appendChild(field)
    field.focus()

    const wrapper = mountEditor()
    await flushPromises()

    expect(document.activeElement).toBe(field)
    wrapper.unmount()
    field.remove()
  })

  it('writes out what changed on unmount, and keeps the document open', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    const editor = useEditor()
    editor.dispatch('doc_1', editor.stateOf('doc_1').tr.insertText(' Hard.'))
    wrapper.unmount()

    expect(editor.holds('doc_1')).toBe(true)
    expect(mockUpdateDocument).toHaveBeenCalledWith('doc_1', {
      content: '# One\n\nSnow fell. Hard.',
    })
  })

  it('resumes what was typed when mounted again', async () => {
    const first = mountEditor()
    await flushPromises()
    const editor = useEditor()
    editor.dispatch('doc_1', editor.stateOf('doc_1').tr.insertText(' Hard.'))
    first.unmount()

    const second = mountEditor()
    await flushPromises()

    expect(second.find('.ProseMirror p').text()).toBe('Snow fell. Hard.')
    expect(editor.holds('doc_1')).toBe(true)
  })

  it('colours a speaker’s lines while the narration is showing, and only then', async () => {
    const original = mockApi.get.getMockImplementation()
    mockApi.get.mockImplementation(id => ({
      id,
      title: 'Chapter 1',
      type: 'text',
      content: 'Snow fell.\n\n"Cold," she said.',
      speakers: [{ text: '"Cold," she said.', index: 1, voiceId: 'riley' }],
    }))

    const wrapper = mountEditor()
    await flushPromises()
    // Nothing is written into the document, and nothing shows while the
    // writer is only writing.
    expect(wrapper.find('[data-speaker]').exists()).toBe(false)

    mockNarration.watching.value = 1
    await flushPromises()
    const marked = wrapper.findAll('[data-speaker="Riley"]')
    expect(marked.map(mark => mark.text())).toEqual(['"Cold," she said.'])
    expect(marked[0].attributes('style')).toContain('background-color')
    expect(useEditor().markdown('doc_1')).toBe('Snow fell.\n\n"Cold," she said.')

    // The colouring follows the text as it is typed.
    const editor = useEditor()
    editor.dispatch('doc_1', editor.stateOf('doc_1').tr.insertText('More snow. ', 1))
    await flushPromises()
    expect(wrapper.findAll('[data-speaker="Riley"]').map(mark => mark.text())).toEqual([
      '"Cold," she said.',
    ])

    mockAppState.highlightSpeakers.value = false
    await flushPromises()
    expect(wrapper.find('[data-speaker]').exists()).toBe(false)

    wrapper.unmount()
    mockApi.get.mockImplementation(original)
  })

  it('greys what the filters leave out while the narration is showing', async () => {
    const original = mockApi.get.getMockImplementation()
    mockApi.get.mockImplementation(id => ({
      id,
      title: 'Chapter 1',
      type: 'text',
      content: 'Snow fell [1].\n\nPage 12',
    }))
    mockNarration.filterPatterns.value = parseFilters('\\s*\\[\\d+\\]\n^Page \\d+$')
    // The speakers' colouring is the writer's to turn off; the greying is not.
    mockAppState.highlightSpeakers.value = false

    const wrapper = mountEditor()
    await flushPromises()
    expect(wrapper.find('[data-skipped]').exists()).toBe(false)

    mockNarration.watching.value = 1
    await flushPromises()
    expect(wrapper.findAll('[data-skipped]').map(mark => mark.element.textContent)).toEqual([
      ' [1]',
      'Page 12',
    ])

    mockNarration.filterPatterns.value = []
    await flushPromises()
    expect(wrapper.find('[data-skipped]').exists()).toBe(false)

    wrapper.unmount()
    mockApi.get.mockImplementation(original)
  })

  it('sets its text close or not as the setting says, while it is open', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const classes = () => wrapper.find('.ProseMirror').classes()

    expect(classes()).toContain('leading-normal!')
    mockAppState.compactText.value = false
    await flushPromises()
    expect(classes()).not.toContain('leading-normal!')
    expect(classes()).toContain('prose')

    wrapper.unmount()
  })

  it('leaves spelling to the browser until the checker is on, and then to the checker', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const attributes = () => wrapper.find('.ProseMirror').attributes()

    expect(attributes().spellcheck).toBeUndefined()
    expect(attributes().autocorrect).toBeUndefined()
    mockSpelling.on.value = true
    await flushPromises()
    expect(attributes()).toMatchObject({ spellcheck: 'false', autocorrect: 'off' })

    wrapper.unmount()
  })

  it('shows a transaction from outside in the view', async () => {
    const wrapper = mountEditor()
    await flushPromises()

    useEditor().appendContent('doc_1', 'Then hail.')
    await flushPromises()

    expect(wrapper.findAll('.ProseMirror p').map(p => p.text())).toEqual([
      'Snow fell.',
      'Then hail.',
    ])
    // The assistant writing in a preview is not the writer keeping it.
    expect(mockApi.keep).not.toHaveBeenCalled()
  })

  describe('links', () => {
    const mountLinked = async () => {
      const wrapper = mount(Editor, {
        props: { storyId: 'story_1', documentId: 'doc_link' },
        attachTo: document.body,
        global: {
          plugins: [PrimeVue],
          stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('names the document a link goes to, in the popover beside the caret', async () => {
      mockLinks.target.mockReturnValue({ id: 'cast', title: 'Cast list', type: 'text' })
      const wrapper = await mountLinked()
      const editor = useEditor()
      const view = wrapper.find('.ProseMirror').element
      view.focus()
      const state = editor.stateOf('doc_link')
      editor.dispatch('doc_link', state.tr.setSelection(TextSelection.create(state.doc, 8)))
      await flushPromises()

      expect(mockLinks.target).toHaveBeenCalledWith('../Notes/Cast%20list.md', 'doc_link')
      expect(wrapper.find('[data-action="open-link"]').text()).toBe('Cast list')
      await wrapper.find('[data-action="open-link"]').trigger('click')
      expect(mockLinks.open).toHaveBeenCalledWith('../Notes/Cast%20list.md', 'doc_link')
      // Copied with its own words.
      await wrapper.find('[data-action="copy-link"]').trigger('click')
      expect(mockCopy.copyHref).toHaveBeenCalledWith(
        '../Notes/Cast%20list.md',
        'doc_link',
        'the cast'
      )
      wrapper.unmount()
    })

    it('opens the field on a link’s words as well as its address', async () => {
      const wrapper = await mountLinked()
      const editor = useEditor()
      wrapper.find('.ProseMirror').element.focus()
      const state = editor.stateOf('doc_link')
      editor.dispatch('doc_link', state.tr.setSelection(TextSelection.create(state.doc, 8)))
      await flushPromises()

      await wrapper.find('[data-action="edit-link"]').trigger('click')
      await flushPromises()
      const words = /** @type {HTMLInputElement} */ (wrapper.find('[data-link-text]').element)
      expect(words.value).toBe('the cast')
      const address = /** @type {HTMLInputElement} */ (wrapper.find('[data-link-address]').element)
      expect(address.value).toBe('../Notes/Cast%20list.md')
      wrapper.unmount()
    })

    it('lists what `[[` could link to under it, and puts in the one picked', async () => {
      mockLinks.suggest.mockReturnValue([
        { key: 'plan', title: 'Plan', detail: '', href: '../Plan.md' },
        { key: 'tides', title: 'Tide tables', detail: 'Notes', href: '../Notes/Tide%20tables.md' },
      ])
      const wrapper = await mountLinked()
      const editor = useEditor()
      wrapper.find('.ProseMirror').element.focus()
      const state = editor.stateOf('doc_link')
      const end = state.doc.firstChild.nodeSize - 1
      editor.dispatch(
        'doc_link',
        state.tr.setSelection(TextSelection.create(state.doc, end)).insertText(' [[ti')
      )
      await flushPromises()

      expect(mockLinks.suggest).toHaveBeenLastCalledWith('ti', 'doc_link')
      const rows = wrapper.findAll('[data-link-suggestions] [role="option"]')
      expect(rows.map(row => row.text())).toEqual(['Plan', 'Tide tablesNotes'])
      await rows[1].trigger('click')
      expect(editor.markdown('doc_link').split('\n')[0]).toBe(
        'See [the cast](../Notes/Cast%20list.md) first. [Tide tables](../Notes/Tide%20tables.md)'
      )
      expect(wrapper.find('[data-link-suggestions]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('fills in the name highlighted in the `[[` list on Tab, and puts in a heading', async () => {
      const documents = [
        { key: 'plan', title: 'Plan', detail: '', href: '../Plan.md' },
        { key: 'tides', title: 'Tide tables', detail: 'Notes', href: '../Notes/Tide%20tables.md' },
      ]
      const headings = [
        {
          key: 'tides#0',
          title: 'High water',
          detail: 'Tide tables',
          href: '../Notes/Tide%20tables.md#High%20water',
          heading: true,
        },
      ]
      mockLinks.suggest.mockImplementation(query => (query.includes('#') ? headings : documents))
      mockLinks.completion.mockImplementation(entry => (entry.heading ? null : entry.title))
      const wrapper = await mountLinked()
      const editor = useEditor()
      const page = wrapper.find('.ProseMirror').element
      page.focus()
      const state = editor.stateOf('doc_link')
      const end = state.doc.firstChild.nodeSize - 1
      editor.dispatch(
        'doc_link',
        state.tr.setSelection(TextSelection.create(state.doc, end)).insertText(' [[ti')
      )
      await flushPromises()
      /** Press a key in the text, as the writer would. */
      const press = async key => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        page.dispatchEvent(event)
        await flushPromises()
        return event
      }
      const firstLine = () => editor.stateOf('doc_link').doc.firstChild.textContent

      await press('ArrowDown')
      expect((await press('Tab')).defaultPrevented).toBe(true)
      // The name in place of what was typed, the list still open to go on from it.
      expect(firstLine()).toBe('See the cast first. [[Tide tables')
      expect(mockLinks.completion).toHaveBeenLastCalledWith(documents[1], 'doc_link')
      expect(mockLinks.suggest).toHaveBeenLastCalledWith('Tide tables', 'doc_link')
      expect(wrapper.find('[data-link-suggestions]').exists()).toBe(true)

      editor.dispatch('doc_link', editor.stateOf('doc_link').tr.insertText('#hi'))
      await flushPromises()
      expect(wrapper.findAll('[data-link-suggestions] [role="option"]')).toHaveLength(1)
      await press('Tab')
      expect(editor.markdown('doc_link').split('\n')[0]).toBe(
        'See [the cast](../Notes/Cast%20list.md) first. [High water](../Notes/Tide%20tables.md#High%20water)'
      )
      expect(wrapper.find('[data-link-suggestions]').exists()).toBe(false)
      mockLinks.suggest.mockImplementation(() => [])
      mockLinks.completion.mockImplementation(() => null)
      wrapper.unmount()
    })

    it('goes to the heading a link asked for, once the document shows', async () => {
      useEditorRequest().goToHeading('doc_link', 'the crew')
      const wrapper = await mountLinked()
      const { selection, doc } = useEditor().stateOf('doc_link')
      expect(doc.resolve(selection.from).parent.textContent).toBe('The crew')
      wrapper.unmount()
    })
  })

  describe('the contents', () => {
    /** The page as it scrolls: what the editor asks for where it is. */
    const Page = { template: '<div><div class="p-scrollpanel-content"><slot /></div></div>' }

    const mountPage = async () => {
      const wrapper = mount(Editor, {
        props: { storyId: 'story_1', documentId: 'doc_c' },
        attachTo: document.body,
        global: { plugins: [PrimeVue], stubs: { ScrollPanel: Page } },
      })
      await flushPromises()
      return wrapper
    }

    /** Let the frame the editor answers in go by. */
    const frame = async () => {
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 40))
      await flushPromises()
    }

    /** Put each heading where a test says it is in the window, which happy-dom has no say on. */
    const place = (wrapper, tops) => {
      wrapper.findAll('h1, h2').forEach((heading, at) => {
        heading.element.getBoundingClientRect = () => ({ top: tops[at] })
      })
    }

    const page = wrapper => wrapper.find('.p-scrollpanel-content')
    const placeNow = () => useContents('story_1').placeOf('doc_c')

    beforeEach(() => {
      clearContents()
      mockDocuments.set('doc_c', {
        id: 'doc_c',
        title: 'The job',
        type: 'text',
        content:
          '# Plan\n\nCase the vault.\n\n## Getting in\n\nBy the roof.\n\n# Aftermath\n\nGone.',
      })
    })

    afterEach(() => mockDocuments.delete('doc_c'))

    it('goes to the entry asked for: the caret at its start, the heading near the top of the page', async () => {
      const wrapper = await mountPage()
      place(wrapper, [40, 340, 640])

      goToEntry('doc_c', 1)
      await frame()

      const { selection, doc } = useEditor().stateOf('doc_c')
      expect(doc.resolve(selection.from).parent.textContent).toBe('Getting in')
      expect(selection.empty).toBe(true)
      expect(selection.$from.parentOffset).toBe(0)
      // Its top brought up to a little under the page's.
      expect(page(wrapper).element.scrollTop).toBe(340 - 16)
      expect(placeNow()).toBe(1)
      wrapper.unmount()
    })

    it('goes to one asked for before the document showed', async () => {
      goToEntry('doc_c', 2)
      const wrapper = await mountPage()
      await frame()

      const { selection, doc } = useEditor().stateOf('doc_c')
      expect(doc.resolve(selection.from).parent.textContent).toBe('Aftermath')
      expect(placeNow()).toBe(2)
      wrapper.unmount()
    })

    it('leaves another document’s entry alone, and one the document doesn’t have', async () => {
      const wrapper = await mountPage()
      const before = useEditor().stateOf('doc_c').selection.from

      goToEntry('doc_1', 0)
      await frame()
      goToEntry('doc_c', 9)
      await frame()

      expect(useEditor().stateOf('doc_c').selection.from).toBe(before)
      wrapper.unmount()
    })

    it('says which heading the writer is under as the page scrolls', async () => {
      const wrapper = await mountPage()
      const scrolled = async tops => {
        place(wrapper, tops)
        await page(wrapper).trigger('scroll')
        await frame()
        return placeNow()
      }

      // The last heading to have come up to a line a little under the top.
      expect(await scrolled([10, 310, 610])).toBe(0)
      expect(await scrolled([-290, 20, 320])).toBe(1)
      expect(await scrolled([-590, -280, 30])).toBe(1)
      expect(await scrolled([-600, -290, 20])).toBe(2)
      // Above the first of them, none.
      expect(await scrolled([100, 400, 700])).toBe(-1)
      wrapper.unmount()
    })

    it('holds the heading gone to until the writer scrolls away', async () => {
      const wrapper = await mountPage()
      // The last heading can't come up to the top: the one before it is still above the line.
      place(wrapper, [-400, 16, 200])
      goToEntry('doc_c', 2)
      await frame()
      expect(placeNow()).toBe(2)

      await page(wrapper).trigger('scroll')
      await frame()
      expect(placeNow()).toBe(2)

      page(wrapper).element.scrollTop -= 50
      await page(wrapper).trigger('scroll')
      await frame()
      expect(placeNow()).toBe(1)
      wrapper.unmount()
    })

    it('says it again when a heading is made', async () => {
      const wrapper = await mountPage()
      await frame()
      // With nothing placed every heading is at the top: under the last of three.
      expect(placeNow()).toBe(2)

      useEditor().appendContent('doc_c', '## Loose ends')
      await frame()

      expect(placeNow()).toBe(3)
      wrapper.unmount()
    })
  })

  describe('find and replace', () => {
    /** The find key, as it is off a Mac, which is what the tests run as. */
    const findKey = target =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true })
      )

    const mountAttached = async () => {
      const wrapper = mount(Editor, {
        props: { storyId: 'story_1', documentId: 'doc_1' },
        attachTo: document.body,
        global: {
          plugins: [PrimeVue],
          stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('opens on the find key in the document, and marks what it finds', async () => {
      const wrapper = await mountAttached()
      const page = wrapper.find('.ProseMirror').element
      page.focus()

      findKey(page)
      await flushPromises()
      expect(wrapper.find('[data-find-bar]').exists()).toBe(true)

      await wrapper.find('[data-find-query]').setValue('snow')
      expect(wrapper.find('[data-find-status]').text()).toBe('1 of 1')
      expect(wrapper.find('.ProseMirror .find-match-current').text()).toBe('Snow')
      wrapper.unmount()
    })

    it('puts the find and its marks away on Escape', async () => {
      const wrapper = await mountAttached()
      wrapper.vm.openFind()
      await flushPromises()
      await wrapper.find('[data-find-query]').setValue('snow')

      await wrapper.find('[data-find-query]').trigger('keydown', { key: 'Escape' })

      expect(wrapper.find('[data-find-bar]').exists()).toBe(false)
      expect(wrapper.find('.ProseMirror .find-match').exists()).toBe(false)
      wrapper.unmount()
    })

    it('asks for the list of keys on Mod-/', async () => {
      const wrapper = await mountAttached()
      const page = wrapper.find('.ProseMirror').element
      page.focus()

      const mod = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
      page.dispatchEvent(
        new KeyboardEvent('keydown', { key: '/', ...mod, bubbles: true, cancelable: true })
      )

      expect(wrapper.emitted('shortcuts')).toHaveLength(1)
      wrapper.unmount()
    })

    it('leaves the key to the browser outside the editor', async () => {
      const wrapper = await mountAttached()
      const elsewhere = document.createElement('input')
      document.body.appendChild(elsewhere)
      elsewhere.focus()

      const event = new KeyboardEvent('keydown', {
        key: 'f',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      elsewhere.dispatchEvent(event)
      await flushPromises()

      expect(event.defaultPrevented).toBe(false)
      expect(wrapper.find('[data-find-bar]').exists()).toBe(false)
      elsewhere.remove()
      wrapper.unmount()
    })

    it('replaces, as an edit that keeps a previewed tab', async () => {
      const wrapper = await mountAttached()
      wrapper.vm.openFind()
      await flushPromises()
      await wrapper.find('[data-find-query]').setValue('snow')
      await wrapper.find('[data-action="toggle-replace"]').trigger('click')
      await wrapper.find('[data-find-replacement]').setValue('Rain')

      await wrapper.find('[data-action="replace"]').trigger('click')

      expect(wrapper.find('.ProseMirror p').text()).toBe('Rain fell.')
      expect(wrapper.find('[data-find-status]').text()).toBe('No results')
      expect(mockApi.keep).toHaveBeenCalledWith('doc_1')
      wrapper.unmount()
    })
  })

  describe('comments', () => {
    beforeEach(() => {
      dropDraft()
      useSidebarTab().take()
    })
    afterEach(() => vi.restoreAllMocks())

    /** On a phone, where a comment is in the bar at the bottom. */
    const onPhone = () => vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390)

    const mountAttached = async documentId => {
      const wrapper = mount(Editor, {
        props: { storyId: 'story_1', documentId },
        attachTo: document.body,
        global: {
          plugins: [PrimeVue],
          directives: { tooltip: Tooltip },
          stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
        },
      })
      await flushPromises()
      return wrapper
    }

    /** Select from `from` to `to` in the document, as the writer would. */
    const select = (documentId, from, to = from) => {
      const editor = useEditor()
      const state = editor.stateOf(documentId)
      editor.dispatch(documentId, state.tr.setSelection(TextSelection.create(state.doc, from, to)))
    }

    /** The comments on the open document, as its marks place them, with what was said last. */
    const marked = documentId =>
      commentRanges(useEditor().stateOf(documentId).doc).map(({ id }) => ({
        id,
        text: mockDocuments.get(documentId).comments?.[id]?.posts.at(-1).text,
      }))

    /** Write in the comment field and press Enter. */
    const write = async (wrapper, text) => {
      const field = wrapper.find('[data-comment-field]')
      await field.setValue(text)
      await field.trigger('keydown', { key: 'Enter' })
      await flushPromises()
    }

    // An id is anybody's to write, on a web page or in a file, and the row's
    // threads are a plain object: `constructor` is on every one.
    describe('a marker whose id is the name of an inherited property', () => {
      it('is pasted as its words alone, and the document goes on being saved', async () => {
        const wrapper = await mountAttached('doc_2')
        const view = wrapper.vm.$.setupState.view
        select('doc_2', useEditor().stateOf('doc_2').doc.content.size - 1)

        view.pasteHTML('<p>Some <mark data-comment-id="constructor">words</mark> here.</p>')
        await flushPromises()

        const editor = useEditor()
        expect(marked('doc_2').map(({ id }) => id)).toEqual(['cabcd1'])
        expect(editor.markdown('doc_2')).toBe(
          'We had a {==cold==}{>>cabcd1<<} attic.Some words here.'
        )
        editor.flush('doc_2')
        expect(mockUpdateDocument).toHaveBeenCalledWith('doc_2', {
          content: 'We had a {==cold==}{>>cabcd1<<} attic.Some words here.',
        })
        wrapper.unmount()
      })

      it('is no comment where a sync brings it into the open document', async () => {
        const wrapper = await mountAttached('doc_2')
        const editor = useEditor()
        const synced = 'We had a {==cold==}{>>cabcd1<<} attic, {==and==}{>>constructor<<} more.'

        editor.takeStored('doc_2', synced, synced)
        editor.dispatch('doc_2', editor.stateOf('doc_2').tr.insertText('!'))
        await flushPromises()

        expect(wrapper.find('.ProseMirror').text()).toBe('We had a cold attic, and more.!')
        expect(wrapper.find('.ProseMirror').html()).toContain('title="reword"')
        editor.flush('doc_2')
        expect(mockUpdateDocument).toHaveBeenCalledWith('doc_2', { content: `${synced}!` })
        wrapper.unmount()
      })

      it('is no comment in a document opened with it in its text', async () => {
        mockDocuments.get('doc_2').content =
          'We had a {==cold==}{>>cabcd1<<} attic, {==and==}{>>constructor<<} more.'
        try {
          const wrapper = await mountAttached('doc_2')
          expect(wrapper.find('.ProseMirror').text()).toBe('We had a cold attic, and more.')
          expect(wrapper.findAll('mark.comment').map(mark => mark.text())).toEqual(['cold'])
          wrapper.unmount()
        } finally {
          mockDocuments.get('doc_2').content = 'We had a {==cold==}{>>cabcd1<<} attic.'
        }
      })
    })

    // What is copied is what was on the page: a suggestion's two halves as
    // plain words, wherever they are pasted.
    describe('a pasted suggestion', () => {
      /** The ids of the suggestions' marks in the open document, in order. */
      const suggested = documentId => {
        const ids = []
        useEditor()
          .stateOf(documentId)
          .doc.descendants(node => {
            for (const mark of node.marks) {
              if (mark.type.name === 'insertion' || mark.type.name === 'deletion') {
                ids.push(mark.attrs.id)
              }
            }
          })
        return ids
      }
      const SUGGESTION =
        '<del class="suggestion" data-suggestion-id="sabcd1">cold</del>' +
        '<ins class="suggestion" data-suggestion-id="sabcd1">warm</ins>'

      it('from another document, or a page, comes as its words alone', async () => {
        const wrapper = await mountAttached('doc_2')
        select('doc_2', useEditor().stateOf('doc_2').doc.content.size - 1)

        wrapper.vm.$.setupState.view.pasteHTML(`<p>A ${SUGGESTION} night.</p>`)
        await flushPromises()

        expect(suggested('doc_2')).toEqual([])
        expect(useEditor().markdown('doc_2')).toBe(
          'We had a {==cold==}{>>cabcd1<<} attic.A coldwarm night.'
        )
        wrapper.unmount()
      })

      it('copied within its own document comes as its words alone, the suggestion where it was', async () => {
        const wrapper = await mountAttached('doc_s')
        const before = suggested('doc_s')
        expect(before.length).toBeGreaterThan(0)
        select('doc_s', useEditor().stateOf('doc_s').doc.content.size - 1)

        wrapper.vm.$.setupState.view.pasteHTML(`<p>${SUGGESTION}</p>`)
        await flushPromises()

        expect(suggested('doc_s')).toEqual(before)
        expect(useEditor().stateOf('doc_s').doc.textContent).toMatch(/coldwarm$/)
        wrapper.unmount()
      })

      it("leaves no comment under its id: a marker with a suggestion's id is pasted as its words", async () => {
        const wrapper = await mountAttached('doc_s')
        const editor = useEditor()
        const all = editor.stateOf('doc_s')
        // Its marks are out of the text, as after a cut or once it is settled.
        editor.dispatch('doc_s', all.tr.delete(1, all.doc.content.size - 1))

        wrapper.vm.$.setupState.view.pasteHTML(
          '<p>Some <mark class="comment" data-comment-id="sabcd1">words</mark> here.</p>'
        )
        await flushPromises()

        expect(commentRanges(editor.stateOf('doc_s').doc)).toEqual([])
        expect(editor.stateOf('doc_s').doc.textContent).toBe('Some words here.')
        wrapper.unmount()
      })

      it('settled since it was copied comes as its words alone, and stays settled', async () => {
        const wrapper = await mountAttached('doc_s')
        const editor = useEditor()
        const all = editor.stateOf('doc_s')
        // Accepted or rejected: its marks are out of the text and its thread is resolved.
        editor.dispatch('doc_s', all.tr.delete(1, all.doc.content.size - 1))
        const thread = mockDocuments.get('doc_s').comments.sabcd1
        mockDocuments.get('doc_s').comments.sabcd1 = {
          ...thread,
          status: 'resolved',
          suggestion: { ...thread.suggestion, settled: 'accepted' },
        }

        wrapper.vm.$.setupState.view.pasteHTML(`<p>A ${SUGGESTION} night.</p>`)
        await flushPromises()

        expect(suggested('doc_s')).toEqual([])
        expect(editor.stateOf('doc_s').doc.textContent).toBe('A coldwarm night.')
        wrapper.unmount()
      })

      it('cut and pasted in its own document is still the suggestion', async () => {
        const wrapper = await mountAttached('doc_s')
        const editor = useEditor()
        const before = suggested('doc_s')
        const all = editor.stateOf('doc_s')
        // The cut: the whole text goes, its marks with it.
        editor.dispatch('doc_s', all.tr.delete(1, all.doc.content.size - 1))
        expect(suggested('doc_s')).toEqual([])

        wrapper.vm.$.setupState.view.pasteHTML(`<p>A ${SUGGESTION} night.</p>`)
        await flushPromises()

        expect(suggested('doc_s')).toEqual(['sabcd1', 'sabcd1'])
        expect(before).toContain('sabcd1')
        wrapper.unmount()
      })

      // As a copy writes it now: spans, which another app shows as plain words.
      const SPANS =
        '<span data-suggestion-id="sabcd1" data-suggestion="del">cold</span>' +
        '<span data-suggestion-id="sabcd1" data-suggestion="ins">warm</span>'

      it('is moved by a cut and paste, and left out of a copy, written as a copy writes it', async () => {
        const wrapper = await mountAttached('doc_s')
        const editor = useEditor()
        const { view } = wrapper.vm.$.setupState

        // A copy, the suggestion still in the text: its words alone.
        view.pasteHTML(`<p>A ${SPANS} night.</p>`)
        await flushPromises()
        expect(suggested('doc_s')).toEqual(['sabcd1', 'sabcd1'])
        expect(editor.stateOf('doc_s').doc.textContent).toContain('A coldwarm night.')

        // A cut: the whole text goes, and the paste brings the suggestion back.
        const all = editor.stateOf('doc_s')
        editor.dispatch('doc_s', all.tr.delete(1, all.doc.content.size - 1))
        expect(suggested('doc_s')).toEqual([])
        view.pasteHTML(`<p>A ${SPANS} night.</p>`)
        await flushPromises()
        expect(suggested('doc_s')).toEqual(['sabcd1', 'sabcd1'])
        wrapper.unmount()
      })
    })

    it('pastes a resolved comment cut from the text with its marker, resolved still', async () => {
      const wrapper = await mountAttached('doc_2')
      const editor = useEditor()
      const all = editor.stateOf('doc_2')
      editor.dispatch('doc_2', all.tr.delete(1, all.doc.content.size - 1))
      const comments = mockDocuments.get('doc_2').comments
      comments.cabcd1 = { ...comments.cabcd1, status: 'resolved' }

      // As a copy writes a comment that shows nothing: a span, not a mark.
      wrapper.vm.$.setupState.view.pasteHTML(
        '<p>A <span data-comment-id="cabcd1">cold</span> night.</p>'
      )
      await flushPromises()

      // Its marker goes where its words go, for opening it again there.
      expect(marked('doc_2').map(({ id }) => id)).toEqual(['cabcd1'])
      expect(editor.stateOf('doc_2').doc.textContent).toBe('A cold night.')
      expect(mockDocuments.get('doc_2').comments.cabcd1.status).toBe('resolved')
      wrapper.unmount()
    })

    it('pastes a copy of a resolved comment as its words alone', async () => {
      const wrapper = await mountAttached('doc_2')
      const editor = useEditor()
      const comments = mockDocuments.get('doc_2').comments
      comments.cabcd1 = { ...comments.cabcd1, status: 'resolved' }
      select('doc_2', 1)

      wrapper.vm.$.setupState.view.pasteHTML(
        '<p>A <span data-comment-id="cabcd1">cold</span> night.</p>'
      )
      await flushPromises()

      // On its own words still, and not on the copy's.
      const { doc } = editor.stateOf('doc_2')
      const on = commentRanges(doc).filter(range => range.id === 'cabcd1')
      expect(on.map(range => doc.textBetween(range.from, range.to))).toEqual(['cold'])
      expect(doc.textContent.startsWith('A cold night.')).toBe(true)
      wrapper.unmount()
    })

    it('offers to comment on selected text, and begins the comment in the Comments tab', async () => {
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      expect(wrapper.find('[data-comment-button]').exists()).toBe(false)

      // "Snow", in the paragraph under the heading.
      select('doc_1', 6, 10)
      await flushPromises()
      await wrapper.find('[data-comment-button]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-comment-button]').exists()).toBe(false)
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(false)
      expect(commentDraft.value).toEqual({ documentId: 'doc_1', passage: 'Snow' })
      expect(useSidebarTab().take()).toEqual({ tab: 'comments', open: true })
      // The passage stays tinted while the comment is written beside it.
      expect(wrapper.find('.ProseMirror .field-target').text()).toBe('Snow')

      // The list makes it.
      useComments('story_1').addDraft('colder?')
      await flushPromises()
      expect(marked('doc_1')).toEqual([{ id: expect.any(String), text: 'colder?' }])
      expect(wrapper.find('.ProseMirror .field-target').exists()).toBe(false)
      expect(commentDraft.value).toBe(null)
      wrapper.unmount()
    })

    it('puts the button, the field and the comment in a bar at the bottom on a phone', async () => {
      const phone = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390)
      const wrapper = await mountAttached('doc_1')
      const bar = () => wrapper.find('[data-comment-bar]')
      wrapper.find('.ProseMirror').element.focus()
      expect(bar().exists()).toBe(false)

      select('doc_1', 6, 10)
      await flushPromises()
      // In the bar, and not over the text as well.
      expect(bar().find('[data-comment-button]').exists()).toBe(true)
      expect(wrapper.findAll('[data-comment-button]')).toHaveLength(1)

      await bar().find('[data-comment-button]').trigger('click')
      await flushPromises()
      expect(bar().find('[data-comment-field]').exists()).toBe(true)
      expect(wrapper.find('.ProseMirror .field-target').text()).toBe('Snow')

      await write(wrapper, 'colder?')

      expect(marked('doc_1')).toEqual([{ id: expect.any(String), text: 'colder?' }])
      // The caret, against the end of the passage, is in the comment.
      expect(bar().find('[data-comment-body]').text()).toBe('colder?')
      expect(wrapper.findAll('[data-comment-popover]')).toHaveLength(1)
      wrapper.unmount()
      phone.mockRestore()
    })

    it('opens no field on a phone where a comment would be on nothing, and makes none', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_1')
      const bar = () => wrapper.find('[data-comment-bar]')
      wrapper.find('.ProseMirror').element.focus()

      // The space in "Snow fell.", and the break between the heading and the paragraph.
      for (const [from, to] of [
        [10, 11],
        [4, 6],
      ]) {
        select('doc_1', from, to)
        await flushPromises()
        await bar().find('[data-comment-button]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-comment-field]').exists()).toBe(false)
      }
      expect(marked('doc_1')).toEqual([])
      expect(mockDocuments.get('doc_1').comments).toBeUndefined()
      wrapper.unmount()
    })

    it('begins a comment on the selection with Mod-Shift-M, and the list can drop it', async () => {
      const wrapper = await mountAttached('doc_1')
      const page = wrapper.find('.ProseMirror').element
      page.focus()
      select('doc_1', 6, 10)

      page.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'M', metaKey: true, shiftKey: true, bubbles: true })
      )
      await flushPromises()
      expect(commentDraft.value).toMatchObject({ documentId: 'doc_1' })

      useComments('story_1').cancelDraft()
      await flushPromises()
      expect(commentDraft.value).toBe(null)
      expect(wrapper.find('.ProseMirror .field-target').exists()).toBe(false)
      expect(marked('doc_1')).toEqual([])
      wrapper.unmount()
    })

    it('drops a new comment whose passage is deleted', async () => {
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_1', 6, 10)
      await flushPromises()
      await wrapper.find('[data-comment-button]').trigger('click')
      await flushPromises()

      const editor = useEditor()
      editor.dispatch('doc_1', editor.stateOf('doc_1').tr.delete(5, 11))
      await flushPromises()
      expect(commentDraft.value).toBe(null)
      wrapper.unmount()
    })

    it('shows the comment the caret is in, until the writer types', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()

      // Inside "cold".
      select('doc_2', 12)
      await flushPromises()
      expect(wrapper.find('[data-comment-popover] [data-comment-body]').text()).toBe('reword')
      expect(wrapper.find('[data-comment-popover] [data-comment-passage]').text()).toBe('cold')

      const editor = useEditor()
      editor.dispatch('doc_2', editor.stateOf('doc_2').tr.insertText('e'))
      await flushPromises()
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(false)

      select('doc_2', 11)
      await flushPromises()
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(true)
      select('doc_2', 3)
      await flushPromises()
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(false)
      wrapper.unmount()
    })

    /** Pick the comment showing under the line, as a click on it picks it. */
    const pick = async wrapper => {
      await wrapper.find('[data-comment-popover] [data-comment-body]').trigger('click')
      await flushPromises()
    }

    it('answers the comment the caret is in once it is picked', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_2', 12)
      await flushPromises()
      expect(wrapper.find('[data-reply-field]').exists()).toBe(false)

      await pick(wrapper)
      const field = wrapper.find('[data-reply-field]')
      expect(document.activeElement).toBe(field.element)
      // The passage stays marked while the selection does not show.
      expect(wrapper.find('.ProseMirror .field-target').text()).toBe('cold')

      await field.setValue('and the tense')
      await field.trigger('keydown', { key: 'Enter' })
      await flushPromises()

      expect(mockDocuments.get('doc_2').comments.cabcd1.posts.map(post => post.text)).toEqual([
        'reword',
        'and the tense',
      ])
      // Still picked, to go on.
      expect(wrapper.find('[data-reply-field]').exists()).toBe(true)
      wrapper.unmount()
    })

    it('asks the Comments tab for a reply to the comment the caret is in with Mod-Shift-M', async () => {
      const wrapper = await mountAttached('doc_2')
      const page = wrapper.find('.ProseMirror').element
      page.focus()
      select('doc_2', 12)
      await flushPromises()
      // Nothing shows under the line on the desktop.
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(false)
      const asked = replyRequest.value

      page.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'M', metaKey: true, shiftKey: true, bubbles: true })
      )
      await flushPromises()
      expect(replyRequest.value).toBe(asked + 1)
      expect(currentComment.value).toMatchObject({ documentId: 'doc_2', id: 'cabcd1' })
      expect(useSidebarTab().take()).toEqual({ tab: 'comments', open: true })
      leaveComment('doc_2')
      wrapper.unmount()
    })

    it('answers the comment the caret is in on a phone with Mod-Shift-M', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_2')
      const page = wrapper.find('.ProseMirror').element
      page.focus()
      select('doc_2', 12)
      await flushPromises()

      page.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'M', metaKey: true, shiftKey: true, bubbles: true })
      )
      await flushPromises()
      expect(document.activeElement).toBe(wrapper.find('[data-reply-field]').element)
      wrapper.unmount()
    })

    it("changes one of the writer's posts from its menu", async () => {
      onPhone()
      const thread = mockDocuments.get('doc_2').comments.cabcd1
      thread.posts.push({ author: 'model', text: 'Shortened it.', created: 2 })
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_2', 12)
      await flushPromises()

      const first = wrapper.findAll('[data-comment-popover] [data-comment-post]')[0]
      await first.find('[data-action="post-menu"]').trigger('click')
      await wrapper.find('[data-comment-popover] [data-action="edit-post"]').trigger('click')
      await flushPromises()
      const field = wrapper.find('[data-edit-field]')
      expect(field.element.value).toBe('reword')
      await field.setValue('reword it')
      await field.trigger('keydown', { key: 'Enter' })
      await flushPromises()

      expect(mockDocuments.get('doc_2').comments.cabcd1.posts.map(post => post.text)).toEqual([
        'reword it',
        'Shortened it.',
      ])
      wrapper.unmount()
    })

    it('deletes a reply alone, and the comment with its first post', async () => {
      onPhone()
      const thread = mockDocuments.get('doc_2').comments.cabcd1
      thread.posts.push({ author: 'model', text: 'Shortened it.', created: 2 })
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_2', 12)
      await flushPromises()
      const deletePost = async index => {
        const post = wrapper.findAll('[data-comment-popover] [data-comment-post]')[index]
        await post.find('[data-action="post-menu"]').trigger('click')
        await wrapper.find('[data-comment-popover] [data-action="delete-post"]').trigger('click')
        await flushPromises()
      }

      await deletePost(1)
      expect(mockDocuments.get('doc_2').comments.cabcd1.posts.map(post => post.text)).toEqual([
        'reword',
      ])

      await deletePost(0)
      expect(mockDocuments.get('doc_2').comments?.cabcd1).toBeUndefined()
      expect(marked('doc_2')).toEqual([])
      expect(wrapper.find('.ProseMirror p').text()).toBe('We had a cold attic.')
      expect(wrapper.find('[data-comment-popover]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('shows what was said on hovering over the passage', async () => {
      const wrapper = await mountAttached('doc_2')
      expect(wrapper.find('.ProseMirror [title]').attributes('title')).toBe('reword')
      wrapper.unmount()
    })

    it('opens a marker with no thread as its passage alone', async () => {
      mockDocuments.get('doc_2').comments = undefined
      const wrapper = await mountAttached('doc_2')
      expect(marked('doc_2')).toEqual([])
      expect(wrapper.find('.ProseMirror p').text()).toBe('We had a cold attic.')
      wrapper.unmount()
    })

    it('begins a comment on the selection from the right-click menu', async () => {
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_2', 2, 4)
      await flushPromises()
      wrapper.findComponent({ name: 'EditorMenu' }).vm.$emit('comment')
      await flushPromises()

      expect(commentDraft.value).toMatchObject({ documentId: 'doc_2', passage: 'e ' })
      wrapper.unmount()
    })

    it('makes the comment the caret is in the current one, until the caret leaves', async () => {
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()

      select('doc_2', 12)
      await flushPromises()
      expect(currentComment.value).toMatchObject({ documentId: 'doc_2', id: 'cabcd1' })
      // Already in view: nothing is left for a view to scroll to.
      expect(takeUpComment('doc_2')).toBe(null)

      select('doc_2', 3)
      await flushPromises()
      expect(currentComment.value).toBe(null)
      wrapper.unmount()
    })

    /**
     * Click at `pos` in the text, as ProseMirror hands a click on: one that
     * neither drags nor shift-clicks, which select instead.
     */
    const clickAt = (wrapper, pos) => {
      const view = wrapper.vm.$.setupState.view
      view.someProp('handleClick', handle => handle(view, pos, new MouseEvent('click')))
    }

    it('turns an open sidebar to the Comments tab on a click in a comment or a suggestion', async () => {
      const wrapper = await mountAttached('doc_2')
      wrapper.find('.ProseMirror').element.focus()

      // Before "cold".
      clickAt(wrapper, 3)
      expect(useSidebarTab().take()).toBe(null)
      // Arrowing in picks the comment and leaves the sidebar where it was.
      select('doc_2', 12)
      await flushPromises()
      expect(useSidebarTab().take()).toBe(null)
      // In "cold", the caret there already or not.
      clickAt(wrapper, 12)
      expect(useSidebarTab().take()).toEqual({ tab: 'comments', open: false })
      wrapper.unmount()

      const suggested = await mountAttached('doc_s')
      // In "warm", which it puts in.
      clickAt(suggested, 9)
      expect(useSidebarTab().take()).toEqual({ tab: 'comments', open: false })
      suggested.unmount()
    })

    it('leaves the sidebar alone on a click in a comment on a phone or in focus mode', async () => {
      const focusMode = useFocusMode()
      focusMode.enter()
      const wrapper = await mountAttached('doc_2')
      clickAt(wrapper, 12)
      expect(useSidebarTab().take()).toBe(null)
      focusMode.leave()
      wrapper.unmount()

      onPhone()
      const phone = await mountAttached('doc_2')
      clickAt(phone, 12)
      expect(useSidebarTab().take()).toBe(null)
      phone.unmount()
    })

    it('leaves the comment the list went to current until the writer moves on', async () => {
      const wrapper = await mountAttached('doc_2')
      goToComment('doc_2', 'cabcd1')
      await flushPromises()

      // The model writing before the caret carries it along; the writer has
      // not moved it.
      const editor = useEditor()
      editor.dispatch('doc_2', editor.stateOf('doc_2').tr.insertText('So ', 1))
      await flushPromises()

      expect(currentComment.value).toMatchObject({ id: 'cabcd1' })
      leaveComment('doc_2')
      wrapper.unmount()
    })

    it('puts the field away when the text changes under it', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_1', 6, 10)
      await flushPromises()
      await wrapper.find('[data-comment-button]').trigger('click')
      await flushPromises()

      // The model writing to the document, say.
      const editor = useEditor()
      editor.dispatch('doc_1', editor.stateOf('doc_1').tr.insertText('Deep ', 6))
      await flushPromises()

      expect(wrapper.find('[data-comment-field]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('offers to accept or reject the suggestion the caret is in, the caret left in the text', async () => {
      const wrapper = await mountAttached('doc_s')
      const page = wrapper.find('.ProseMirror').element
      const bar = () => wrapper.find('[data-text-bar]')
      page.focus()

      select('doc_s', 2)
      await flushPromises()
      expect(bar().exists()).toBe(false)

      // In "cold", which it takes out.
      select('doc_s', 4)
      await flushPromises()
      expect(bar().find('[data-comment-button]').exists()).toBe(false)
      expect(bar().find('[data-action="reject-suggestion"]').exists()).toBe(true)

      await bar().find('[data-action="accept-suggestion"]').trigger('click')
      await flushPromises()
      expect(useEditor().markdown('doc_s')).toBe('A warm night.')
      expect(mockDocuments.get('doc_s').comments.sabcd1.suggestion.settled).toBe('accepted')
      expect(bar().exists()).toBe(false)
      expect(document.activeElement).toBe(page)
      wrapper.unmount()
    })

    it('offers a comment and the suggestion together on a selection in it', async () => {
      const wrapper = await mountAttached('doc_s')
      wrapper.find('.ProseMirror').element.focus()

      // "cold" and "warm", both halves of it.
      select('doc_s', 3, 11)
      await flushPromises()
      const bar = wrapper.find('[data-text-bar]')
      expect(bar.find('[data-comment-button]').text()).toBe('')
      expect(bar.find('[data-comment-button]').attributes('aria-label')).toBe('Comment')

      await bar.find('[data-action="reject-suggestion"]').trigger('click')
      await flushPromises()
      expect(useEditor().markdown('doc_s')).toBe('A cold night.')
      expect(mockDocuments.get('doc_s').comments.sabcd1.suggestion.settled).toBe('rejected')
      wrapper.unmount()
    })

    it('offers nothing for a caret, or once the editor has lost the focus', async () => {
      const wrapper = await mountAttached('doc_1')
      const page = wrapper.find('.ProseMirror').element
      page.focus()

      select('doc_1', 6, 6)
      await flushPromises()
      expect(wrapper.find('[data-comment-button]').exists()).toBe(false)

      select('doc_1', 6, 10)
      await flushPromises()
      expect(wrapper.find('[data-comment-button]').exists()).toBe(true)
      page.blur()
      await flushPromises()
      expect(wrapper.find('[data-comment-button]').exists()).toBe(false)
      wrapper.unmount()
    })

    it('formats selected text from the bar, which stays to show what it has', async () => {
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      const bold = () => wrapper.find('[data-text-bar] [data-format="strong"]')

      select('doc_1', 6, 10)
      await flushPromises()
      expect(bold().attributes('aria-pressed')).toBe('false')

      await bold().trigger('click')
      await flushPromises()
      expect(useEditor().markdown('doc_1')).toBe('# One\n\n**Snow** fell.')
      expect(bold().attributes('aria-pressed')).toBe('true')
      expect(document.activeElement).toBe(wrapper.find('.ProseMirror').element)
      wrapper.unmount()
    })

    it('turns a heading back into normal text from the style menu', async () => {
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      const menu = () => document.querySelector('[data-format-menu]')

      // "One", the heading.
      select('doc_1', 1, 4)
      await flushPromises()
      const style = wrapper.find('[data-format-menu-button="styles"]')
      expect(style.text()).toBe('Heading 1')
      await style.trigger('click')
      await flushPromises()
      const checked = [...menu().querySelectorAll('[aria-checked="true"]')]
      expect(checked.map(item => item.getAttribute('data-format'))).toEqual(['heading1'])

      menu().querySelector('[data-format="paragraph"]').click()
      await flushPromises()
      expect(useEditor().markdown('doc_1')).toBe('One\n\nSnow fell.')
      expect(menu()).toBe(null)
      expect(wrapper.find('[data-format-menu-button="styles"]').text()).toBe('Normal text')
      wrapper.unmount()
    })

    it('clears the marks from the menu of the rest, which Escape puts away', async () => {
      mockDocuments.set('doc_m', { id: 'doc_m', type: 'text', content: '**Snow** ~~fell~~.' })
      const wrapper = await mountAttached('doc_m')
      const page = wrapper.find('.ProseMirror').element
      page.focus()
      const menu = () => document.querySelector('[data-format-menu]')

      select('doc_m', 1, 10)
      await flushPromises()
      await wrapper.find('[data-format-menu-button="marks"]').trigger('click')
      await flushPromises()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      expect(menu()).toBe(null)
      expect(wrapper.find('[data-text-bar]').exists()).toBe(true)

      await wrapper.find('[data-format-menu-button="marks"]').trigger('click')
      await flushPromises()
      menu().querySelector('[data-format="clear"]').click()
      await flushPromises()
      expect(useEditor().markdown('doc_m')).toBe('Snow fell.')
      expect(document.activeElement).toBe(page)
      wrapper.unmount()
      mockDocuments.delete('doc_m')
    })

    it('opens the link field on the selection', async () => {
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_1', 6, 10)
      await flushPromises()

      await wrapper.find('[data-text-bar] [data-format="link"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-link-popover] [data-link-address]').exists()).toBe(true)
      wrapper.unmount()
    })

    it('formats in the bar at the bottom on a phone', async () => {
      onPhone()
      const wrapper = await mountAttached('doc_1')
      wrapper.find('.ProseMirror').element.focus()
      select('doc_1', 6, 10)
      await flushPromises()

      const bar = wrapper.find('[data-comment-bar]')
      await bar.find('[data-format="em"]').trigger('click')
      await flushPromises()
      expect(useEditor().markdown('doc_1')).toBe('# One\n\n*Snow* fell.')
      wrapper.unmount()
    })

    it('marks the comment gone to, until the writer moves on', async () => {
      const wrapper = await mountAttached('doc_2')
      expect(wrapper.find('.ProseMirror .comment-current').exists()).toBe(false)

      goToComment('doc_2', 'cabcd1')
      await flushPromises()
      expect(wrapper.find('.ProseMirror .comment-current').text()).toBe('cold')

      leaveComment('doc_2')
      await flushPromises()
      expect(wrapper.find('.ProseMirror .comment-current').exists()).toBe(false)
      wrapper.unmount()
    })

    describe('a resolved comment', () => {
      /** The one comment doc_2 has, resolved: its marker in the text still. */
      const resolveIt = () => {
        const comments = mockDocuments.get('doc_2').comments
        comments.cabcd1 = { ...comments.cabcd1, status: 'resolved' }
      }

      it('keeps its marker in the text, drawn as no comment by a style that is this editor’s own', async () => {
        const open = await mountAttached('doc_2')
        expect(open.find('[data-resolved-comments]').exists()).toBe(false)
        open.unmount()

        resolveIt()
        const wrapper = await mountAttached('doc_2')
        expect(marked('doc_2').map(({ id }) => id)).toEqual(['cabcd1'])
        const scope = wrapper.find('[data-editor]').attributes('data-editor')
        expect(scope).toBeTruthy()
        expect(wrapper.find('style[data-resolved-comments]').text()).toBe(
          `[data-editor="${scope}"] .ProseMirror mark.comment[data-comment-id="cabcd1"]` +
            '{background-color:transparent!important;border-bottom-color:transparent!important;cursor:inherit!important}'
        )
        // And nothing said on hovering over it.
        expect(wrapper.find('.ProseMirror [title]').exists()).toBe(false)
        wrapper.unmount()
      })

      it('is nothing for the caret, a click, Mod-Shift-M or the menu to find', async () => {
        resolveIt()
        const wrapper = await mountAttached('doc_2')
        const page = wrapper.find('.ProseMirror').element
        page.focus()

        select('doc_2', 12)
        await flushPromises()
        expect(currentComment.value).toBe(null)

        clickAt(wrapper, 12)
        expect(useSidebarTab().take()).toBe(null)

        const asked = replyRequest.value
        page.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'M', metaKey: true, shiftKey: true, bubbles: true })
        )
        await flushPromises()
        expect(replyRequest.value).toBe(asked)
        expect(currentComment.value).toBe(null)

        const menu = wrapper.findComponent({ name: 'EditorMenu' })
        expect(menu.props('shownComment')('cabcd1')).toBe(false)
        wrapper.unmount()
      })

      it('leaves the open comment around it for the caret to find', async () => {
        const wrapper = await mountAttached('doc_2')
        const editor = useEditor()
        const state = editor.stateOf('doc_2')
        // A second comment on "ol" of "cold", resolved: the innermost at the caret.
        mockDocuments.get('doc_2').comments.cdone1 = {
          status: 'resolved',
          quote: 'ol',
          posts: [{ author: 'writer', text: 'done', created: 1 }],
        }
        const mark = state.schema.marks.comment.create({ id: 'cdone1' })
        editor.dispatch('doc_2', state.tr.addMark(11, 13, mark).setMeta('addToHistory', false))
        wrapper.find('.ProseMirror').element.focus()

        select('doc_2', 12)
        await flushPromises()

        expect(currentComment.value).toMatchObject({ documentId: 'doc_2', id: 'cabcd1' })
        expect(wrapper.findComponent({ name: 'EditorMenu' }).props('shownComment')('cabcd1')).toBe(
          true
        )
        leaveComment('doc_2')
        wrapper.unmount()
      })

      it('shows its passage while it is the one picked in the list', async () => {
        resolveIt()
        const wrapper = await mountAttached('doc_2')
        expect(wrapper.find('.ProseMirror .comment-current').exists()).toBe(false)

        goToComment('doc_2', 'cabcd1')
        await flushPromises()
        expect(wrapper.find('.ProseMirror .comment-current').text()).toBe('cold')

        leaveComment('doc_2')
        wrapper.unmount()
      })
    })

    it('copies a comment and a suggestion as spans that show nothing anywhere else', async () => {
      const wrapper = await mountAttached('doc_2')
      const { view } = wrapper.vm.$.setupState
      const holder = document.createElement('div')
      holder.appendChild(
        view.someProp('clipboardSerializer').serializeFragment(view.state.doc.content)
      )
      expect(holder.querySelector('mark')).toBeNull()
      expect(holder.querySelector('span[data-comment-id="cabcd1"]').textContent).toBe('cold')
      wrapper.unmount()

      const suggested = await mountAttached('doc_s')
      const other = suggested.vm.$.setupState.view
      const halves = document.createElement('div')
      halves.appendChild(
        other.someProp('clipboardSerializer').serializeFragment(other.state.doc.content)
      )
      expect(halves.querySelector('ins, del')).toBeNull()
      expect(halves.textContent).toBe('A coldwarm night.')
      suggested.unmount()
    })

    it('takes up a comment gone to before its document opened', async () => {
      goToComment('doc_2', 'cabcd1')
      const wrapper = await mountAttached('doc_2')
      expect(wrapper.find('.ProseMirror .comment-current').text()).toBe('cold')
      leaveComment('doc_2')
      wrapper.unmount()
    })
  })
})
