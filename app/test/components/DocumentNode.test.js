/* global Event */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import { unzipSync } from 'fflate'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import DocumentNode from '../../src/components/writer/tree/DocumentNode.vue'
import { useDocuments, clearDocumentInstances } from '../../src/composables/useDocuments'
import { useDocumentsStore } from '../../src/stores/documentsStore'
import { useProjectViewsStore } from '../../src/stores/projectViewsStore.js'
import { useChatsStore } from '../../src/stores/chatsStore'
import { clearChatsInstances } from '../../src/composables/useChats'
import { LONG_PRESS_MS } from '../../src/composables/useLongPress.js'
import { OPEN_AFTER, useTreeDrop } from '../../src/composables/useTreeDrop.js'
import { useTreeHistory } from '../../src/composables/useTreeHistory.js'
import { useApplicationState } from '../../src/composables/useApplicationState'
import { useCardLibraryPanel } from '../../src/composables/useCardLibraryPanel.js'
import { sharing } from '../../src/cloud/people.js'

const reextractFile = vi.fn()
vi.mock('../../src/files/write.js', () => ({ reextractFile: (...args) => reextractFile(...args) }))

/** @type {() => Promise<any>} */
let signIn = () => Promise.resolve(null)
vi.mock('../../src/drive/session.js', async importOriginal => ({
  ...(await importOriginal()),
  signInFor: () => signIn(),
}))

const downloadBlob = vi.fn()
vi.mock('../../src/files/download.js', async importOriginal => ({
  ...(await importOriginal()),
  downloadBlob: (...args) => downloadBlob(...args),
}))

vi.mock('../../src/stores/db', () => ({
  default: {
    documents: {
      where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
    },
    chatProfiles: { toArray: vi.fn(async () => []) },
    jobs: { put: vi.fn(async () => undefined) },
  },
}))

vi.mock('../../src/stores/syncStore', () => ({
  useSyncStore: () => ({ trackChange: vi.fn(), trackDelete: vi.fn(), start: () => false }),
}))

// A real ref, so the template unwraps it: a plain object reads as true there,
// and every row would think it was on a phone. Shared, so a test can be one.
const { screen } = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return { screen: { isMobile: ref(false) } }
})
vi.mock('../../src/composables/useScreenSize', () => ({ useScreenSize: () => screen }))

/** Run a test as on a phone. */
const onPhone = async run => {
  screen.isMobile.value = true
  try {
    await run()
  } finally {
    screen.isMobile.value = false
  }
}

// Reactive, so the tabs recorded on the story are seen to change, as the
// store's would be.
const { mockStory } = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return { mockStory: reactive({ id: 'story_1', title: 'My Novel' }) }
})
vi.mock('../../src/stores/storiesStore', () => ({
  useStoriesStore: () => ({
    getStory: id => (id === 'story_1' ? mockStory : null),
    updateStory: vi.fn((_id, updates) => Object.assign(mockStory, updates)),
  }),
}))

const platform = vi.hoisted(() => ({ desktop: false }))
vi.mock('../../src/platform/desktop.js', async importOriginal => ({
  ...(await importOriginal()),
  isDesktop: () => platform.desktop,
}))

const mountNode = (documentId, props = {}) =>
  mount(DocumentNode, {
    props: { storyId: 'story_1', documentId, ...props },
    global: {
      plugins: [PrimeVue, ConfirmationService, ToastService],
      directives: { tooltip: Tooltip },
    },
  })

/**
 * A node inside a tree on the page, so that the arrows have rows to move
 * between and focus somewhere to go, with the badge a drag of several shows.
 */
const mountInTree = (documentId, props = {}) =>
  mount(
    {
      components: { DocumentNode },
      template:
        '<div data-document-tree><div role="tree"><DocumentNode v-bind="$attrs" /></div><div data-drag-count /></div>',
      inheritAttrs: false,
    },
    {
      attrs: { storyId: 'story_1', documentId, ...props },
      attachTo: document.body,
      global: {
        plugins: [PrimeVue, ConfirmationService, ToastService],
        directives: { tooltip: Tooltip },
      },
    }
  )

const row = (wrapper, documentId) => wrapper.find(`[data-document-id="${documentId}"]`)

describe('DocumentNode', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    vi.clearAllMocks()
    const store = useDocumentsStore()
    api = useDocuments('story_1')
    await api.init()

    // A project's folders come from the template it was created with, not from
    // init, so the tree these tests render is laid down here.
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

  it('renders a folder and its children', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    api.createTextDocument(act.id, 'Opening')

    const wrapper = mountNode(act.id)

    expect(wrapper.text()).toContain('First Act')
    expect(wrapper.text()).toContain('Opening')
  })

  it('keeps a folder the writer shuts shut, with where they left the project', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    api.createTextDocument(act.id, 'Opening')
    const before = mountNode(act.id)
    await row(before, act.id).find('button[aria-label="Collapse"]').trigger('click')
    before.unmount()

    expect(useProjectViewsStore().getView('story_1')?.expanded).toEqual({ [act.id]: false })
    const after = mountNode(act.id)
    expect(row(after, act.id).attributes('aria-expanded')).toBe('false')
    expect(after.text()).not.toContain('Opening')
  })

  it('shows the bare title inside an ordered folder', () => {
    api.createFolder('manuscript_story_1', 'First Act')
    const second = api.createFolder('manuscript_story_1', 'Second Act')

    const text = mountNode(second.id).text()
    expect(text).toContain('Second Act')
    expect(text).not.toContain('2: Second Act')
  })

  it('opens a document when its row is clicked', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountNode(chapter.id)

    await wrapper.find('.group').trigger('click')

    // The old outline toggled a summary here; a document now opens.
    expect(wrapper.emitted('open')).toEqual([[chapter.id]])
  })

  it('keeps the tab a document opened in on a double-click', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountNode(chapter.id)
    api.open(chapter.id, { preview: true })
    expect(api.tabs.value.preview).toBe(chapter.id)

    await wrapper.find('.group').trigger('dblclick')

    expect(api.tabs.value.preview).toBeNull()
  })

  describe('clicked on its title while it is open', () => {
    afterEach(() => vi.useRealTimers())

    /** Click a row's title, as a mouse does. */
    const clickTitle = async (wrapper, detail = 1) => {
      await wrapper.find('.group').trigger('pointerdown', { pointerType: 'mouse' })
      await wrapper.find('[data-title]').trigger('click', { detail })
    }

    it('renames after a moment, as Finder does', async () => {
      vi.useFakeTimers()
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { activeDocumentId: chapter.id })

      await clickTitle(wrapper)
      expect(wrapper.find('input').exists()).toBe(false)
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()

      expect(wrapper.find('input').exists()).toBe(true)
      expect(wrapper.emitted('open')).toBeUndefined()
    })

    it('does not rename on a double-click, which keeps the tab', async () => {
      vi.useFakeTimers()
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { activeDocumentId: chapter.id })

      await clickTitle(wrapper)
      await clickTitle(wrapper, 2)
      await wrapper.find('.group').trigger('dblclick')
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()

      expect(wrapper.find('input').exists()).toBe(false)
    })

    it('does not rename once something else is pressed, or under a finger', async () => {
      vi.useFakeTimers()
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { activeDocumentId: chapter.id })

      await clickTitle(wrapper)
      document.dispatchEvent(new Event('pointerdown'))
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('input').exists()).toBe(false)

      await wrapper.find('.group').trigger('pointerdown', { pointerType: 'touch' })
      await wrapper.find('[data-title]').trigger('click', { detail: 1 })
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()
      expect(wrapper.find('input').exists()).toBe(false)
    })

    it('opens a document that is not open, and does not rename it', async () => {
      vi.useFakeTimers()
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { activeDocumentId: 'something_else' })

      await clickTitle(wrapper)
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()

      expect(wrapper.emitted('open')).toEqual([[chapter.id]])
      expect(wrapper.find('input').exists()).toBe(false)
    })
  })

  it('gives the keys back to the row once a name is settled, for the arrows and Command-Z', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountInTree(chapter.id)
    await row(wrapper, chapter.id).trigger('keydown', { key: 'F2' })

    const input = wrapper.find('input')
    await input.setValue('Chapter One')
    await input.trigger('keyup.enter')
    await wrapper.vm.$nextTick()

    expect(document.activeElement).toBe(row(wrapper, chapter.id).element)
    wrapper.unmount()
  })

  it('lines a document up with the twisty of a folder beside it, with no gap kept for one', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')

    const first = id => mountNode(id).find('.group').element.firstElementChild
    expect(first(act.id).tagName).toBe('BUTTON')
    expect(first(chapter.id).hasAttribute('data-node-icon')).toBe(true)
    // In boxes of one width, so the two are in one column.
    expect(first(act.id).classList).toContain('w-4')
    expect(first(chapter.id).classList).toContain('w-4')
  })

  describe('set in by depth', () => {
    /** Where a row starts, in pixels. */
    const insetOf = (wrapper, id) => parseInt(row(wrapper, id).element.style.paddingLeft, 10)
    /** The list of what a folder holds. */
    const listOf = (wrapper, id) => wrapper.find(`[role="group"][data-folder-id="${id}"]`).element

    it('sets each level in by as much again, the project at the edge', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      const scene = api.createTextDocument(act.id, 'Scene')
      const wrapper = mountInTree('root_story_1')

      expect(insetOf(wrapper, 'root_story_1')).toBe(4)
      expect(insetOf(wrapper, 'manuscript_story_1')).toBe(20)
      expect(insetOf(wrapper, act.id)).toBe(36)
      expect(insetOf(wrapper, scene.id)).toBe(52)
      wrapper.unmount()
    })

    it('draws a folder’s line down from under its twisty, beside what it holds', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      const scene = api.createTextDocument(act.id, 'Scene')
      const wrapper = mountInTree('root_story_1')
      const list = listOf(wrapper, act.id)
      const guide = parseInt(list.style.getPropertyValue('--tree-guide'), 10)
      const twisty = insetOf(wrapper, act.id)

      // Inside the twisty's box, which is 16 pixels wide, at its middle.
      expect(guide).toBe(twisty + 7)
      expect(list.classList).toContain('tree-guide')
      // A row dragged into the list is drawn where the list's own rows are.
      expect(parseInt(list.style.getPropertyValue('--tree-indent'), 10)).toBe(
        insetOf(wrapper, scene.id)
      )
      wrapper.unmount()
    })
  })

  it('keeps a rename, a delete and a drag to take back', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument(act.id, 'Chapter 1')
    const loose = api.createTextDocument('notes_story_1', 'Loose')
    const history = useTreeHistory('story_1')
    const wrapper = mountNode(act.id)
    const menu = () => wrapper.findComponent({ name: 'ContextMenu' }).props('model')

    menu()
      .find(item => item.label === 'Rename')
      .command()
    await wrapper.vm.$nextTick()
    await wrapper.find('input').setValue('Act One')
    await wrapper.find('input').trigger('keyup.enter')
    expect(history.labelOf(history.nextUndo())).toBe('Rename “Act One”')

    // A drag out of the folder, as the lists report it.
    const lists = wrapper.findComponent({ name: 'Draggable' })
    const item = wrapper.find(`[data-document-id="${chapter.id}"]`).element.parentElement
    lists.vm.$emit('start', { item })
    api.moveInto('notes_story_1', chapter.id)
    lists.vm.$emit('end', { item })
    expect(history.labelOf(history.nextUndo())).toBe('Move “Chapter 1”')

    mountNode(loose.id)
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .find(item => item.label === 'Delete')
      .command()
    expect(history.labelOf(history.nextUndo())).toBe('Delete “Loose”')

    history.undo()
    history.undo()
    expect(api.get(chapter.id).parentId).toBe(act.id)
    expect(api.get(loose.id).parentId).toBe('notes_story_1')
  })

  it('carries a link to the document dragged out, and puts it back when let go over text', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument(act.id, 'Chapter 1')
    const history = useTreeHistory('story_1')
    const wrapper = mountNode(act.id)
    const lists = wrapper.findComponent({ name: 'Draggable' })
    const item = wrapper.find(`[data-document-id="${chapter.id}"]`).element.parentElement

    const data = new Map()
    const setData = lists.vm.$attrs.setData ?? lists.vm.$attrs['set-data']
    setData({ setData: (type, value) => data.set(type, value) }, item)
    expect(data.get('text/plain')).toBe('manuscript/First Act/Chapter 1')
    expect(data.get('text/html')).toBe(
      '<a href="/manuscript/First%20Act/Chapter%201.md">Chapter 1</a>'
    )

    // Over the editor's text, as a drop into it.
    const text = document.createElement('div')
    text.className = 'ProseMirror'
    document.body.append(text)
    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => text
    lists.vm.$emit('start', { item })
    api.moveInto('notes_story_1', chapter.id)
    lists.vm.$emit('end', { item, originalEvent: { clientX: 400, clientY: 300 } })
    document.elementFromPoint = elementFromPoint
    text.remove()

    expect(api.get(chapter.id).parentId).toBe(act.id)
    expect(history.nextUndo()).toBeNull()
  })

  it('keeps a document made, or copied, to take back', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument(act.id, 'Chapter 1')
    const history = useTreeHistory('story_1')
    const menu = id => mountNode(id).findComponent({ name: 'ContextMenu' }).props('model')

    menu(act.id)
      .find(item => item.label === 'New folder')
      .command()
    expect(history.nextUndo().verb).toBe('Create')

    menu(chapter.id)
      .find(item => item.label === 'Duplicate')
      .command()
    expect(history.labelOf(history.nextUndo())).toBe('Duplicate “Chapter 1 (2)”')
  })

  it('twists a folder open and shut instead of opening it', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    api.createTextDocument(act.id, 'Opening')
    const wrapper = mountNode(act.id)

    await wrapper.find('.group').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
    expect(wrapper.text()).not.toContain('Opening')

    await wrapper.find('.group').trigger('click')
    expect(wrapper.text()).toContain('Opening')
  })

  describe('a document that holds others', () => {
    /** A card that came in a picture, as the import makes it, with a field under it. */
    const holding = () => {
      const card = useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'file',
        title: 'Wren',
        mime: 'image/png',
        kind: 'card',
      })
      useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: card.id,
        type: 'text',
        title: 'Description',
      })
      return card
    }

    /** A PDF with the Markdown converted from it under it, as Convert makes it. */
    const converted = () => {
      const pdf = useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'file',
        title: 'Rulebook',
        mime: 'application/pdf',
      })
      useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: pdf.id,
        type: 'text',
        title: 'Rulebook (Markdown)',
      })
      return pdf
    }

    /** The labels on a row's menu, without its separators. */
    const menuOf = wrapper =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .filter(item => !item.separator)
        .map(item => item.label)

    /** Drag `documentId` over the middle of a row, as the tracker sees it. */
    const holdOver = (row, documentId) => {
      row.element.getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40 })
      document.elementFromPoint = () => row.element
      useTreeDrop().start('story_1', documentId)
      const over = new Event('dragover')
      Object.assign(over, { clientX: 5, clientY: 20 })
      document.dispatchEvent(over)
    }

    afterEach(() => useTreeDrop().end())

    it('starts shut, opens as a document, and twists open on what it holds', async () => {
      const card = holding()
      const wrapper = mountNode(card.id)
      const cardRow = row(wrapper, card.id)

      expect(cardRow.attributes('aria-expanded')).toBe('false')
      expect(cardRow.find('[data-node-icon]').classes()).toContain('pi-image')
      expect(wrapper.text()).not.toContain('Description')

      await cardRow.trigger('click')
      expect(wrapper.emitted('open')).toEqual([[card.id]])

      await cardRow.find('button[aria-label="Expand"]').trigger('click')
      expect(wrapper.text()).toContain('Description')
      await cardRow.trigger('keydown', { key: 'ArrowLeft' })
      expect(wrapper.text()).not.toContain('Description')
    })

    it('opens when what is opened is under it', async () => {
      const card = holding()
      const description = useDocumentsStore()
        .getChildren(card.id)
        .find(child => child.title === 'Description')
      const wrapper = mountNode(card.id)
      expect(wrapper.text()).not.toContain('Description')

      await wrapper.setProps({ activeDocumentId: description.id })
      expect(row(wrapper, card.id).attributes('aria-expanded')).toBe('true')
      expect(wrapper.text()).toContain('Description')
    })

    it('takes no drop into it, and offers nothing to make in it', async () => {
      const pdf = converted()
      const loose = api.createTextDocument('notes_story_1', 'Loose')
      const wrapper = mountNode(pdf.id)
      const labels = menuOf(wrapper)

      expect(row(wrapper, pdf.id).attributes('data-folder')).toBeUndefined()
      expect(labels).not.toContain('New document')
      expect(labels).not.toContain('New folder')
      expect(labels).not.toContain('Import')
      expect(labels).toContain('Export')

      holdOver(row(wrapper, pdf.id), loose.id)
      await wrapper.vm.$nextTick()
      expect(wrapper.attributes('data-drop-target')).toBeUndefined()
      useTreeDrop().end()
      expect(api.get(loose.id).parentId).toBe('notes_story_1')
    })

    it('is a card that takes documents as a folder does: made in it, and dropped into it', async () => {
      const card = holding()
      const loose = api.createTextDocument('notes_story_1', 'Loose')
      const wrapper = mountNode(card.id)
      const labels = menuOf(wrapper)

      expect(row(wrapper, card.id).attributes('data-folder')).toBe('true')
      expect(labels.slice(0, 3)).toEqual(['New document', 'New folder', 'Keep in order'])
      expect(labels).toContain('Import')
      // Still the picture it is.
      expect(labels).toContain('Export')

      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'New document')
        .command()
      const made = api.childrenOf(card.id).find(child => child.title !== 'Description')
      expect(made).toMatchObject({ type: 'text', parentId: card.id })
      expect(api.tabs.value.active).toBe(made.id)

      holdOver(row(wrapper, card.id), loose.id)
      await wrapper.vm.$nextTick()
      expect(wrapper.attributes('data-drop-target')).toBe('true')
      useTreeDrop().end()
      expect(api.get(loose.id).parentId).toBe(card.id)
    })
  })

  it('marks the active document', () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')

    const active = mountNode(chapter.id, { activeDocumentId: chapter.id })
    const inactive = mountNode(chapter.id, { activeDocumentId: 'something_else' })

    expect(active.find('.group').classes()).toContain('bg-surface-200')
    expect(inactive.find('.group').classes()).not.toContain('bg-surface-200')
    // The pointer over a row tints it a shade lighter, and a selected row not at all.
    expect(inactive.find('.group').classes()).toContain('hover:bg-surface-150')
    expect(active.find('.group').classes()).not.toContain('hover:bg-surface-150')
  })

  it('marks the folders the active document is in, but not the project', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument(act.id, 'Chapter 1')
    const beside = api.createTextDocument(act.id, 'Chapter 2')
    const wrapper = mountInTree('root_story_1', { activeDocumentId: chapter.id })
    const weighty = (/** @type {string} */ id) =>
      row(wrapper, id).find('[data-title]').classes().includes('font-semibold')

    expect(weighty('manuscript_story_1')).toBe(true)
    expect(weighty(act.id)).toBe(true)
    expect(weighty(chapter.id)).toBe(true)
    expect(weighty(beside.id)).toBe(false)
    expect(weighty('notes_story_1')).toBe(false)
    expect(weighty('root_story_1')).toBe(false)
    wrapper.unmount()
  })

  it('draws the tree while two folders are each in the other, the document open in them', () => {
    // As two devices' moves merged can leave it until sync puts it right.
    const store = useDocumentsStore()
    for (const [id, parentId] of [
      ['loop_a', 'loop_b'],
      ['loop_b', 'loop_a'],
    ]) {
      store.createDocument({ id, storyId: 'story_1', parentId, type: 'folder', title: id })
    }
    const inside = api.createTextDocument('loop_a', 'Inside')
    const wrapper = mountInTree('root_story_1', { activeDocumentId: inside.id })

    expect(row(wrapper, 'manuscript_story_1').exists()).toBe(true)
    wrapper.unmount()
  })

  it('opens a rename input for a freshly created document', async () => {
    const created = api.createTextDocument('notes_story_1', '')
    api.requestRename(created.id)

    const wrapper = mountNode(created.id)
    await wrapper.vm.$nextTick()

    // A new node has no name; landing on "Untitled" would mean hunting for it.
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('opens a document in the editor as it is created', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const wrapper = mountNode(act.id)
    const items = wrapper.findComponent({ name: 'ContextMenu' }).props('model')

    items.find(item => item.label === 'New document').command()

    const created = api.childrenOf(act.id).at(-1)
    expect(created.type).toBe('text')
    expect(api.tabs.value.active).toBe(created.id)
    expect(api.pendingRenameId.value).toBe(created.id)
  })

  it('puts the writer in a new document once they have named it', async () => {
    const created = api.createTextDocument('notes_story_1', '')
    api.open(created.id)
    api.requestRename(created.id)
    const focus = vi.spyOn(api, 'focus')
    const wrapper = mountNode(created.id)
    await wrapper.vm.$nextTick()

    const input = wrapper.find('input')
    await input.setValue('Chapter 1')
    await input.trigger('keyup.enter')

    expect(wrapper.emitted('open')).toEqual([[created.id]])
    expect(focus).toHaveBeenCalledWith(created.id)
  })

  it('leaves the focus where the writer took it when a new name is left by clicking away', async () => {
    const created = api.createTextDocument('notes_story_1', '')
    api.open(created.id)
    api.requestRename(created.id)
    const focus = vi.spyOn(api, 'focus')
    const wrapper = mountNode(created.id)
    await wrapper.vm.$nextTick()

    const input = wrapper.find('input')
    await input.setValue('Chapter 1')
    await input.trigger('blur')

    expect(api.get(created.id).title).toBe('Chapter 1')
    expect(wrapper.emitted('open')).toBeUndefined()
    expect(focus).not.toHaveBeenCalled()
  })

  it('writes a rename through to the store', async () => {
    const chapter = api.createTextDocument('notes_story_1', 'Old name')
    api.requestRename(chapter.id)
    const wrapper = mountNode(chapter.id)
    await wrapper.vm.$nextTick()

    const input = wrapper.find('input')
    await input.setValue('New name')
    await input.trigger('keyup.enter')

    expect(api.get(chapter.id).title).toBe('New name')
  })

  it('keeps the old name when a rename is cancelled', async () => {
    const chapter = api.createTextDocument('notes_story_1', 'Old name')
    api.requestRename(chapter.id)
    const wrapper = mountNode(chapter.id)
    await wrapper.vm.$nextTick()

    const input = wrapper.find('input')
    await input.setValue('Discarded')
    await input.trigger('keyup.escape')

    expect(api.get(chapter.id).title).toBe('Old name')
  })

  describe('a name something beside it has', () => {
    const renaming = async title => {
      api.createTextDocument('notes_story_1', 'Riley')
      const chapter = api.createTextDocument('notes_story_1', 'Old name')
      api.requestRename(chapter.id)
      const wrapper = mountNode(chapter.id)
      await wrapper.vm.$nextTick()
      const input = wrapper.find('input')
      await input.setValue(title)
      return { wrapper, input, chapter }
    }

    it('is said under the field on Enter, not as it is typed, in any case', async () => {
      const { wrapper, input } = await renaming('riley ')
      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)

      await input.trigger('keyup.enter')

      expect(wrapper.find('[data-rename-clash]').text()).toBe('“Riley” is already in this folder')
      expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
    })

    it('stops being said once the name is changed', async () => {
      const { wrapper, input } = await renaming('Riley')
      await input.trigger('keyup.enter')

      await input.setValue('Rile')
      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)
      await input.setValue('Riley')
      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)
    })

    it('says so at the top of the project, which is a folder too', async () => {
      const chapter = api.createTextDocument('root_story_1', 'Old name')
      api.requestRename(chapter.id)
      const wrapper = mountNode(chapter.id)
      await wrapper.vm.$nextTick()
      const input = wrapper.find('input')
      await input.setValue('Notes')
      await input.trigger('keyup.enter')

      expect(wrapper.find('[data-rename-clash]').text()).toBe('“notes” is already in this folder')
    })

    it('leaves the field open on Enter, to choose another', async () => {
      const { wrapper, input, chapter } = await renaming('Riley')
      await input.trigger('keyup.enter')

      expect(api.get(chapter.id).title).toBe('Old name')
      expect(wrapper.find('input').exists()).toBe(true)

      await input.setValue('Riley, again')
      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)
      await input.trigger('keyup.enter')
      expect(api.get(chapter.id).title).toBe('Riley, again')
    })

    it('keeps the old name when the field is left', async () => {
      const { wrapper, input, chapter } = await renaming('Riley')
      await input.trigger('blur')

      expect(api.get(chapter.id).title).toBe('Old name')
      expect(wrapper.find('input').exists()).toBe(false)
      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)
    })

    it('is not the document’s own, in another case', async () => {
      const { wrapper, input, chapter } = await renaming('OLD NAME')

      expect(wrapper.find('[data-rename-clash]').exists()).toBe(false)
      await input.trigger('keyup.enter')
      expect(api.get(chapter.id).title).toBe('OLD NAME')
    })
  })

  it('renders the project root with the story name and its folders beneath', () => {
    const wrapper = mountNode('root_story_1')

    expect(wrapper.text()).toContain('My Novel')
    // Rendering the root here is what puts the top level inside a drag list;
    // as a separate header it was the one place nothing could be dragged out of.
    expect(wrapper.text()).toContain('manuscript')
    expect(wrapper.text()).toContain('notes')
    expect(wrapper.findComponent({ name: 'draggable' }).exists()).toBe(true)
  })

  it('renders nothing for a document that has been deleted', () => {
    const chapter = api.createTextDocument('notes_story_1', 'Gone')
    api.remove(chapter.id)

    expect(mountNode(chapter.id).find('.group').exists()).toBe(false)
  })

  it('offers to hide a document from the AI, and to show it again', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountNode(chapter.id)
    const items = () => wrapper.findComponent({ name: 'ContextMenu' }).props('model')
    const labels = () => items().map(item => item.label)

    expect(wrapper.find('span.truncate').classes()).not.toContain('opacity-60')
    items()
      .find(item => item.label === 'Hide from all chats')
      .command()
    await wrapper.vm.$nextTick()

    expect(api.isHidden(chapter.id)).toBe(true)
    // The row dims, with no icon: the one it could carry would not be a
    // toggle. The same menu entry now does the reverse.
    expect(wrapper.find('span.truncate').classes()).toContain('opacity-60')
    expect(wrapper.find('.pi-eye-slash').exists()).toBe(false)
    expect(labels()).toContain('Unhide in all chats')
    expect(labels()).not.toContain('Hide from all chats')
  })

  it('shows a title cut short whole in its tooltip, and a title that fits none', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'A very long chapter title')
    const wrapper = mountNode(chapter.id)
    const title = wrapper.find('span.truncate')
    expect(title.attributes('title')).toBeUndefined()

    Object.defineProperty(title.element, 'scrollWidth', { value: 300, configurable: true })
    Object.defineProperty(title.element, 'clientWidth', { value: 120, configurable: true })
    await title.trigger('mouseenter')
    expect(title.attributes('title')).toBe('A very long chapter title')

    Object.defineProperty(title.element, 'scrollWidth', { value: 120, configurable: true })
    await title.trigger('mouseenter')
    expect(title.attributes('title')).toBeUndefined()
  })

  it('exports a text document with no pictures as markdown, as it stands', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1', 'She *ran*.')
    const items = mountNode(chapter.id).findComponent({ name: 'ContextMenu' }).props('model')

    await items.find(item => item.label === 'Export').command()

    const [blob, filename] = downloadBlob.mock.calls.at(-1)
    expect(filename).toBe('Chapter 1.md')
    expect(blob.type).toBe('text/markdown')
    expect(await blob.text()).toBe('She *ran*.')
  })

  it('exports a folder as a zip of the directory it is, which the project’s root leaves to the project’s own items', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    api.createTextDocument(act.id, 'Chapter 1', 'She ran.')
    const items = mountNode(act.id).findComponent({ name: 'ContextMenu' }).props('model')

    await items.find(item => item.label === 'Export').command()

    const [blob, filename] = downloadBlob.mock.calls.at(-1)
    expect(filename).toBe('First Act.zip')
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(files).sort()).toEqual(['First Act/', 'First Act/Chapter 1.md'])
    expect(new TextDecoder().decode(files['First Act/Chapter 1.md'])).toBe('She ran.')

    const root = mountNode('root_story_1', { canDelete: false })
    const labels = root
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .map(item => item.label)
    expect(labels).not.toContain('Export')
  })

  it('duplicates a text document beside it, and opens the copy', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1', 'She ran.')
    const wrapper = mountNode(chapter.id)

    wrapper
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .find(item => item.label === 'Duplicate')
      .command()

    const copy = api.childrenOf('manuscript_story_1').find(child => child.title === 'Chapter 1 (2)')
    expect(copy.content).toBe('She ran.')
    expect(wrapper.emitted('open')).toEqual([[copy.id]])
  })

  describe('dropped on', () => {
    afterEach(() => {
      useTreeDrop().end()
      vi.useRealTimers()
    })

    /** Drag `documentId` over the middle of a row, as the tracker sees it. */
    const holdOver = (row, documentId) => {
      row.element.getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40 })
      document.elementFromPoint = () => row.element
      useTreeDrop().start('story_1', documentId)
      const over = new Event('dragover')
      Object.assign(over, { clientX: 5, clientY: 20 })
      document.dispatchEvent(over)
    }

    it('marks a folder as where the drop goes, and opens a shut one after a moment', async () => {
      vi.useFakeTimers()
      const act = api.createFolder('manuscript_story_1', 'First Act')
      api.createTextDocument(act.id, 'Opening')
      const loose = api.createTextDocument('notes_story_1', 'Loose')
      const wrapper = mountNode(act.id)
      await row(wrapper, act.id).trigger('click')
      expect(row(wrapper, act.id).attributes('aria-expanded')).toBe('false')

      holdOver(row(wrapper, act.id), loose.id)
      await wrapper.vm.$nextTick()
      // The folder whole, its row and what is in it.
      expect(wrapper.attributes('data-drop-target')).toBe('true')

      vi.advanceTimersByTime(OPEN_AFTER)
      await wrapper.vm.$nextTick()
      expect(row(wrapper, act.id).attributes('aria-expanded')).toBe('true')

      useTreeDrop().end()
      expect(api.get(loose.id).parentId).toBe(act.id)
    })
  })

  it('dims everything under a hidden folder', () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    api.createTextDocument(act.id, 'Opening')
    api.setHidden(act.id, true)

    const rows = mountNode(act.id).findAll('.group')

    expect(rows).toHaveLength(2)
    // Both read as out of the model's reach; the flag is the folder's to lift,
    // from its menu.
    for (const row of rows) {
      expect(row.find('span.truncate').classes()).toContain('opacity-60')
      expect(row.find('.pi-eye-slash').exists()).toBe(false)
    }
  })

  describe('with a chat open', () => {
    const CHAT = 'chat_1'
    let chats

    beforeEach(() => {
      clearChatsInstances()
      chats = useChatsStore()
      chats.chats.set(CHAT, { id: CHAT, storyId: 'story_1', title: 'Chat' })
    })

    const menuOf = wrapper => () => wrapper.findComponent({ name: 'ContextMenu' }).props('model')
    const chatItems = ['Hide from this chat', 'Unhide in this chat']

    it('keeps the chat’s marks out of the menu, where the row’s toggles are', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const labels = menuOf(mountNode(chapter.id, { chatId: CHAT }))().map(item => item.label)

      expect(labels).toContain('Hide from all chats')
      for (const item of chatItems) expect(labels).not.toContain(item)
    })

    it('offers nothing of the chat’s on what every chat is kept from', () =>
      onPhone(() => {
        const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
        api.setHidden(chapter.id, true)
        const wrapper = mountNode(chapter.id, { chatId: CHAT })

        const labels = menuOf(wrapper)().map(item => item.label)
        for (const item of chatItems) expect(labels).not.toContain(item)
        expect(wrapper.find('[data-toggle]').exists()).toBe(false)
      }))

    it('has the eye alone on the row, now that nothing is pinned', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { chatId: CHAT })
      const toggles = wrapper.find('[data-row-toggles]')

      expect(toggles.findAll('button').map(button => button.attributes('data-toggle'))).toEqual([
        'sight',
      ])
      expect(wrapper.find('.pi-thumbtack').exists()).toBe(false)
      for (const label of menuOf(wrapper)().map(item => item.label ?? '')) {
        expect(label).not.toMatch(/pin/i)
      }
    })

    it('shows the eye on hover, and when the keyboard is on it, and takes no clicks until then', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { chatId: CHAT })
      const toggles = wrapper.find('[data-row-toggles]')

      expect(toggles.classes()).toEqual(
        expect.arrayContaining([
          'opacity-0',
          'pointer-events-none',
          'group-hover:opacity-100',
          'group-hover:pointer-events-auto',
          'focus-within:opacity-100',
          'focus-within:pointer-events-auto',
        ])
      )
      // The row is the group whose hover it shows on, and is inside it.
      expect(toggles.element.closest('.group')).toBe(row(wrapper, chapter.id).element)
      // Out of the tab order: the row is the one stop, and the menu has it for the keys.
      expect(wrapper.find('[data-toggle="sight"]').attributes('tabindex')).toBe('-1')
      expect(wrapper.find('[data-toggle="sight"]').attributes('title')).toBe('Hide from this chat')
    })

    it('does not open the document, or keep its tab, when the eye is clicked', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { chatId: CHAT })

      await wrapper.find('[data-toggle="sight"]').trigger('click')
      await wrapper.find('[data-toggle="sight"]').trigger('dblclick')

      expect(wrapper.emitted('open')).toBeUndefined()
      expect(wrapper.emitted('keep')).toBeUndefined()
    })

    it('has no eye with no chat open, nor on the project itself', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')

      expect(mountNode(chapter.id).find('[data-row-toggles]').exists()).toBe(false)
      const root = mountNode('root_story_1', { chatId: CHAT, canDelete: false })
      expect(row(root, 'root_story_1').find(':scope > [data-row-toggles]').exists()).toBe(false)
    })

    it('has the chat’s mark in the menu on a phone, where no row has an eye', () =>
      onPhone(async () => {
        const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
        const wrapper = mountNode(chapter.id, { chatId: CHAT })
        const item = label => menuOf(wrapper)().find(one => one.label === label)
        // The button's menu is the same one.
        const buttonMenu = () =>
          wrapper
            .findComponent({ name: 'TieredMenu' })
            .props('model')
            .map(one => one.label)

        expect(wrapper.find('[data-row-toggles]').exists()).toBe(false)
        expect(item('Hide from this chat').icon).toBe('pi pi-eye-slash')
        expect(item('Unhide in this chat')).toBeUndefined()
        expect(buttonMenu()).toContain('Hide from this chat')

        item('Hide from this chat').command()
        await wrapper.vm.$nextTick()

        expect(chats.getChatById(CHAT).hiddenIds).toEqual([chapter.id])
        expect(item('Hide from this chat')).toBeUndefined()
        expect(item('Unhide in this chat').icon).toBe('pi pi-eye')
        expect(buttonMenu()).toContain('Unhide in this chat')

        item('Unhide in this chat').command()
        await wrapper.vm.$nextTick()
        expect(chats.getChatById(CHAT).hiddenIds).toBeUndefined()
      }))

    it('has it in the menu opened from the keys, which cannot reach the eye, and not on a right click', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { chatId: CHAT })
      const item = label => menuOf(wrapper)().find(one => one.label === label)

      await row(wrapper, chapter.id).trigger('keydown', { key: 'ContextMenu' })
      expect(item('Hide from this chat')).toBeDefined()

      item('Hide from this chat').command()
      await wrapper.vm.$nextTick()
      expect(chats.getChatById(CHAT).hiddenIds).toEqual([chapter.id])
      expect(item('Unhide in this chat')).toBeDefined()

      // The mouse has the row's eye for it.
      await row(wrapper, chapter.id).trigger('contextmenu', { clientX: 40, clientY: 12 })
      for (const label of chatItems) expect(item(label)).toBeUndefined()
    })

    it('shows from the keys’ menu what a hidden folder dims, in its own right', async () => {
      const shelf = api.createFolder('notes_story_1', 'Characters')
      const sheet = api.createTextDocument(shelf.id, 'Maren')
      chats.updateChat(CHAT, { hiddenIds: [shelf.id] })
      const wrapper = mountNode(sheet.id, { chatId: CHAT })

      await row(wrapper, sheet.id).trigger('keydown', { key: 'ContextMenu' })
      menuOf(wrapper)()
        .find(one => one.label === 'Unhide in this chat')
        .command()

      expect(chats.getChatById(CHAT).shownIds).toEqual([sheet.id])
      expect(chats.getChatById(CHAT).hiddenIds).toEqual([shelf.id])
    })

    it('hides from the row, and shows again from the eye', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id, { chatId: CHAT })
      const eye = () => wrapper.find('[data-toggle="sight"]')

      expect(eye().attributes('aria-label')).toBe('Hide from this chat')
      await eye().trigger('click')

      expect(chats.getChatById(CHAT).hiddenIds).toEqual([chapter.id])
      expect(eye().attributes('aria-label')).toBe('Hidden in this chat')
      expect(eye().attributes('aria-pressed')).toBe('true')
      expect(wrapper.find('span.truncate').classes()).toContain('opacity-60')

      await eye().trigger('click')

      expect(chats.getChatById(CHAT).hiddenIds).toBeUndefined()
      expect(eye().attributes('aria-label')).toBe('Hide from this chat')
    })

    it('offers an eye on what a hidden folder dims, and takes the override off again', async () => {
      const shelf = api.createFolder('notes_story_1', 'Characters')
      const vivi = api.createFolder(shelf.id, 'Vivi')
      chats.updateChat(CHAT, { hiddenIds: [shelf.id] })
      const wrapper = mountNode(vivi.id, { chatId: CHAT })
      const eye = () => wrapper.find('[data-toggle="sight"]')

      expect(eye().attributes('aria-label')).toBe('Unhide in this chat')
      await eye().trigger('click')

      expect(chats.getChatById(CHAT).shownIds).toEqual([vivi.id])
      expect(eye().attributes('aria-label')).toBe('Shown in this chat')

      // Back under the folder's hide: the override comes off rather than a
      // hide going on beside it.
      await eye().trigger('click')
      expect(chats.getChatById(CHAT).shownIds).toBeUndefined()
      expect(chats.getChatById(CHAT).hiddenIds).toEqual([shelf.id])
    })
  })

  it('does not offer to hide the project itself', () => {
    const labels = mountNode('root_story_1', { canDelete: false })
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .map(item => item.label)

    expect(labels).not.toContain('Hide from all chats')
  })

  it('offers to copy a link to the document, its path the tools address it by', async () => {
    const act = api.createFolder('manuscript_story_1', 'First Act')
    const chapter = api.createTextDocument(act.id, 'Chapter 1')
    const wrapper = mountNode(chapter.id)
    const items = wrapper.findComponent({ name: 'ContextMenu' }).props('model')

    await items.find(item => item.label === 'Copy link').command()

    expect(writeText).toHaveBeenCalledWith('manuscript/First Act/Chapter 1')
  })

  it('switches a document between plain text and laid out from its menu', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountNode(chapter.id)
    const labels = () =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)

    const item = () =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(each => each.label === 'Edit in plain text editor')

    expect(item().icon).toBe('pi pi-code')
    item().command()
    await wrapper.vm.$nextTick()

    // The same switch, ticked.
    expect(api.isPlain(chapter.id)).toBe(true)
    expect(item().icon).toBe('pi pi-check')
    expect(labels().filter(label => label === 'Edit in plain text editor')).toHaveLength(1)
  })

  it('offers no plain-text switch on a folder', () => {
    const folder = api.createFolder('manuscript_story_1', 'Act')
    const wrapper = mountNode(folder.id)
    const labels = wrapper
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .map(item => item.label)

    expect(labels).not.toContain('Edit in plain text editor')
  })

  it('opens the actions at the pointer on right-click, and from the menu key', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    const wrapper = mountNode(chapter.id)
    const contextMenu = wrapper.findComponent({ name: 'ContextMenu' })

    await wrapper.find('.group').trigger('contextmenu', { clientX: 40, clientY: 12 })
    expect(contextMenu.emitted('before-show')).toHaveLength(1)
    expect(contextMenu.props('model').map(item => item.label)).toContain('Rename')

    await wrapper.find('.group').trigger('keydown', { key: 'ContextMenu' })
    expect(contextMenu.emitted('before-show')).toHaveLength(2)
  })

  it('has a menu button on a phone, and only there', async () => {
    const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
    expect(mountNode(chapter.id).find('.pi-ellipsis-h').exists()).toBe(false)

    await onPhone(() => {
      const wrapper = mountNode(chapter.id)
      expect(wrapper.find('.pi-ellipsis-h').exists()).toBe(true)
      // The same actions as the right-click menu: one set, however asked for.
      expect(
        wrapper
          .findComponent({ name: 'TieredMenu' })
          .props('model')
          .map(i => i.label)
      ).toEqual(
        wrapper
          .findComponent({ name: 'ContextMenu' })
          .props('model')
          .map(i => i.label)
      )
    })
  })

  describe('held under a finger', () => {
    const at = (x, y) => ({ touches: [{ clientX: x, clientY: y }] })

    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('opens the actions where the finger is, and does not open the document', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id)
      const contextMenu = wrapper.findComponent({ name: 'ContextMenu' })

      await row(wrapper, chapter.id).trigger('touchstart', at(40, 12))
      vi.advanceTimersByTime(LONG_PRESS_MS)
      expect(contextMenu.emitted('before-show')).toHaveLength(1)

      const lifted = new Event('touchend', { cancelable: true })
      row(wrapper, chapter.id).element.dispatchEvent(lifted)
      // The click a lifted finger makes would open the document under the menu.
      expect(lifted.defaultPrevented).toBe(true)
    })

    it('leaves a finger that moves first to scroll', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id)
      const contextMenu = wrapper.findComponent({ name: 'ContextMenu' })

      await row(wrapper, chapter.id).trigger('touchstart', at(40, 12))
      await row(wrapper, chapter.id).trigger('touchmove', at(40, 60))
      vi.advanceTimersByTime(LONG_PRESS_MS)

      expect(contextMenu.emitted('before-show')).toBeUndefined()
    })

    it('puts the actions away again when the finger goes on to drag the row', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id)
      const contextMenu = wrapper.findComponent({ name: 'ContextMenu' })

      await row(wrapper, chapter.id).trigger('touchstart', at(40, 12))
      vi.advanceTimersByTime(LONG_PRESS_MS)
      await row(wrapper, chapter.id).trigger('touchmove', at(40, 60))

      expect(contextMenu.emitted('before-hide')).toHaveLength(1)
    })
  })

  it('leaves the browser menu alone inside a rename', async () => {
    const chapter = api.createTextDocument('notes_story_1', 'Old name')
    api.requestRename(chapter.id)
    const wrapper = mountNode(chapter.id)
    await wrapper.vm.$nextTick()

    await wrapper.find('input').trigger('contextmenu')

    // Right-clicking the input is how you paste a title; that is the browser's.
    expect(wrapper.findComponent({ name: 'ContextMenu' }).emitted('before-show')).toBeUndefined()
  })

  describe('from the keyboard', () => {
    it('puts one row in the tab order: the document open, or else the root', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')

      const none = mountNode('root_story_1')
      expect(row(none, 'root_story_1').attributes('tabindex')).toBe('0')
      expect(row(none, chapter.id).attributes('tabindex')).toBe('-1')

      const open = mountNode('root_story_1', { activeDocumentId: chapter.id })
      expect(row(open, 'root_story_1').attributes('tabindex')).toBe('-1')
      expect(row(open, chapter.id).attributes('tabindex')).toBe('0')
      expect(row(open, chapter.id).attributes('aria-selected')).toBe('true')
    })

    it('is one stop for Tab, named by its title alone', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      clearChatsInstances()
      useChatsStore().chats.set('chat_1', { id: 'chat_1', storyId: 'story_1', title: 'Chat' })
      const wrapper = mountNode(act.id, { chatId: 'chat_1' })
      const folder = row(wrapper, act.id)

      expect(folder.attributes('aria-label')).toBe('First Act')
      // The twisty and the chat's toggles are the mouse's; the arrows twist.
      const buttons = folder.findAll('button')
      expect(buttons.length).toBeGreaterThan(1)
      for (const button of buttons) expect(button.attributes('tabindex')).toBe('-1')
    })

    it('gives the focus back to the row when a menu it opened shuts', async () => {
      vi.useFakeTimers()
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountInTree(chapter.id)
      const chapterRow = row(wrapper, chapter.id)

      await chapterRow.trigger('keydown', { key: 'ContextMenu' })
      // Escape, which leaves the focus on the page.
      const focused = /** @type {HTMLElement} */ (document.activeElement)
      focused.blur()
      wrapper.findComponent({ name: 'ContextMenu' }).vm.$emit('hide')
      vi.runAllTimers()

      expect(document.activeElement).toBe(chapterRow.element)
      vi.useRealTimers()
      wrapper.unmount()
    })

    it('opens a document on Enter and on Space', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id)

      await wrapper.find('.group').trigger('keydown', { key: 'Enter' })
      await wrapper.find('.group').trigger('keydown', { key: ' ' })

      expect(wrapper.emitted('open')).toEqual([[chapter.id], [chapter.id]])
    })

    it('twists a folder with the arrows', async () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      api.createTextDocument(act.id, 'Opening')
      const wrapper = mountNode(act.id)
      const folder = wrapper.find('.group')
      expect(folder.attributes('aria-expanded')).toBe('true')

      await folder.trigger('keydown', { key: 'ArrowLeft' })
      expect(folder.attributes('aria-expanded')).toBe('false')
      expect(wrapper.text()).not.toContain('Opening')

      await folder.trigger('keydown', { key: 'ArrowRight' })
      expect(folder.attributes('aria-expanded')).toBe('true')
      expect(wrapper.text()).toContain('Opening')
    })

    it('moves between the rows on screen with the arrows', async () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      const opening = api.createTextDocument(act.id, 'Opening')
      const wrapper = mountInTree('root_story_1')
      const root = row(wrapper, 'root_story_1')

      root.element.focus()
      await root.trigger('keydown', { key: 'ArrowDown' })
      expect(document.activeElement).toBe(row(wrapper, 'manuscript_story_1').element)

      await row(wrapper, 'manuscript_story_1').trigger('keydown', { key: 'End' })
      expect(document.activeElement).toBe(row(wrapper, 'notes_story_1').element)

      // Into an open folder, and back out to it.
      await row(wrapper, act.id).trigger('keydown', { key: 'ArrowRight' })
      expect(document.activeElement).toBe(row(wrapper, opening.id).element)
      await row(wrapper, opening.id).trigger('keydown', { key: 'ArrowLeft' })
      expect(document.activeElement).toBe(row(wrapper, act.id).element)

      await row(wrapper, act.id).trigger('keydown', { key: 'Home' })
      expect(document.activeElement).toBe(root.element)
      wrapper.unmount()
    })

    it('renames on F2', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      const wrapper = mountNode(chapter.id)

      await wrapper.find('.group').trigger('keydown', { key: 'F2' })

      expect(wrapper.find('input').exists()).toBe(true)
    })

    it('leaves the keys of a rename to the field', async () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      api.requestRename(chapter.id)
      const wrapper = mountNode(chapter.id)
      await wrapper.vm.$nextTick()

      await wrapper.find('input').trigger('keydown', { key: 'Enter' })

      expect(wrapper.emitted('open')).toBeUndefined()
    })
  })

  // Off a Mac, as the tests run: Control picks a row, and Delete deletes.
  // DocumentNode.mac.test.js has a Mac's keys.
  describe('selecting several rows', () => {
    /** The documents in notes, which sorts them by name. @type {Record<string, string>} */
    let ids
    /** @type {import('@vue/test-utils').VueWrapper<any>|null} */
    let wrapper = null

    beforeEach(() => {
      ids = Object.fromEntries(
        ['Ash', 'Birch', 'Cedar', 'Elm'].map(title => [
          title,
          api.createTextDocument('notes_story_1', title).id,
        ])
      )
    })

    afterEach(() => {
      wrapper?.unmount()
      wrapper = null
    })

    /** The whole outline, on the page. */
    const outline = (props = {}) => (wrapper = mountInTree('root_story_1', props))

    /** @param {string} title */
    const rowNamed = title => wrapper.find(`[role="treeitem"][aria-label="${title}"]`)

    /** The rows tinted as selected, by title, top to bottom. */
    const selected = () =>
      wrapper
        .findAll('[role="treeitem"][aria-selected="true"]')
        .map(selectedRow => selectedRow.attributes('aria-label'))

    /** Press a key where the focus is, as the keyboard does. */
    const press = async (key, fields = {}) => {
      const event = new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...fields,
      })
      document.activeElement.dispatchEvent(event)
      await flushPromises()
      return event
    }

    /** @param {string} id */
    const menuOf = id =>
      wrapper
        .findAllComponents(DocumentNode)
        .find(node => node.props('documentId') === id)
        .findComponent({ name: 'ContextMenu' })

    it('adds a row to the document open on Control-click, and takes one out, opening nothing', async () => {
      outline({ activeDocumentId: ids.Ash })

      await rowNamed('Cedar').trigger('click', { ctrlKey: true })
      expect(selected()).toEqual(['Ash', 'Cedar'])

      await rowNamed('Ash').trigger('click', { ctrlKey: true })
      expect(selected()).toEqual(['Cedar'])
      expect(wrapper.findComponent(DocumentNode).emitted('open')).toBeUndefined()
    })

    it('leaves the selection to the document open after Delete from the menu of several', async () => {
      outline({ activeDocumentId: ids.Ash })
      await rowNamed('Birch').trigger('click', { ctrlKey: true })
      await rowNamed('Cedar').trigger('click', { ctrlKey: true })
      await rowNamed('Ash').trigger('click', { ctrlKey: true })

      const item = menuOf(ids.Birch)
        .props('model')
        .find(entry => entry.label === 'Delete')
      // As PrimeVue calls a menu item's command.
      item.command({ originalEvent: new window.MouseEvent('click'), item })
      await flushPromises()

      expect(selected()).toEqual(['Ash'])
    })

    it('adds the rows up to one Shift-clicked, and changes that run alone on the next', async () => {
      outline({ activeDocumentId: ids.Ash })

      await rowNamed('Elm').trigger('click', { ctrlKey: true })
      await rowNamed('Birch').trigger('click', { shiftKey: true })
      expect(selected()).toEqual(['Ash', 'Birch', 'Cedar', 'Elm'])

      await rowNamed('Cedar').trigger('click', { shiftKey: true })
      expect(selected()).toEqual(['Ash', 'Cedar', 'Elm'])
      expect(wrapper.findComponent(DocumentNode).emitted('open')).toBeUndefined()
    })

    it('goes back to the document a plain click opens', async () => {
      outline({ activeDocumentId: ids.Ash })
      await rowNamed('Cedar').trigger('click', { ctrlKey: true })

      await rowNamed('Elm').trigger('click')

      expect(wrapper.findComponent(DocumentNode).emitted('open')).toEqual([[ids.Elm]])
      expect(selected()).toEqual(['Ash'])
    })

    it('adds the rows passed with Shift and an arrow, from the row with the focus, not the document open', async () => {
      outline({ activeDocumentId: ids.Ash })
      rowNamed('Birch').element.focus()

      await press('ArrowDown', { shiftKey: true })
      expect(selected()).toEqual(['Birch', 'Cedar'])
      expect(document.activeElement).toBe(rowNamed('Cedar').element)

      await press('ArrowDown', { shiftKey: true })
      expect(selected()).toEqual(['Birch', 'Cedar', 'Elm'])

      await press('ArrowUp', { shiftKey: true })
      await press('ArrowUp', { shiftKey: true })
      expect(selected()).toEqual(['Birch'])
    })

    it('takes the selection with the focus on a plain arrow, Home and End, and into and out of a folder', async () => {
      outline({ activeDocumentId: ids.Ash })
      await rowNamed('Birch').trigger('click', { ctrlKey: true })
      rowNamed('Birch').element.focus()

      // In place of the several selected, as in Finder.
      await press('ArrowDown')
      expect(selected()).toEqual(['Cedar'])

      await press('End')
      expect(selected()).toEqual(['Elm'])

      await press('ArrowLeft')
      expect(document.activeElement).toBe(rowNamed('notes').element)
      expect(selected()).toEqual(['notes'])

      await press('ArrowRight')
      expect(selected()).toEqual(['Ash'])

      // The project's own row is never selected, so nothing is.
      await press('Home')
      expect(document.activeElement).toBe(rowNamed('My Novel').element)
      expect(selected()).toEqual([])
    })

    it('goes back to the document open on Escape, and leaves Escape alone with nothing picked', async () => {
      outline({ activeDocumentId: ids.Ash })
      rowNamed('Cedar').element.focus()
      expect((await press('Escape')).defaultPrevented).toBe(false)

      await rowNamed('Cedar').trigger('click', { ctrlKey: true })
      expect((await press('Escape')).defaultPrevented).toBe(true)

      expect(selected()).toEqual(['Ash'])
    })

    it('deletes what is selected on Delete, as one step, and selects the row the focus goes to', async () => {
      const history = useTreeHistory('story_1')
      outline()
      await rowNamed('Birch').trigger('click', { ctrlKey: true })
      await rowNamed('Cedar').trigger('click', { ctrlKey: true })
      rowNamed('Cedar').element.focus()

      expect((await press('Delete')).defaultPrevented).toBe(true)

      expect(api.get(ids.Birch)).toBeNull()
      expect(api.get(ids.Cedar)).toBeNull()
      expect(document.querySelector('.p-confirmdialog')).toBeNull()
      expect(history.labelOf(history.nextUndo())).toBe('Delete 2 items')
      expect(document.activeElement).toBe(rowNamed('Elm').element)
      expect(selected()).toEqual(['Elm'])

      // And the key goes on from there.
      await press('Delete')
      expect(api.get(ids.Elm)).toBeNull()
      expect(selected()).toEqual(['Ash'])
    })

    it('deletes nothing on Delete from a row with the focus but not the tint', async () => {
      outline({ activeDocumentId: ids.Ash })
      // A folder clicked twists, and is not selected.
      await rowNamed('manuscript').trigger('click')
      rowNamed('manuscript').element.focus()
      await press('Delete')

      rowNamed('My Novel').element.focus()
      await press('Delete')

      expect(api.get('manuscript_story_1')).not.toBeNull()
      expect(api.trashed.value).toEqual([])
    })

    it('offers on the menu of any row selected what can be done to them all', async () => {
      outline({ activeDocumentId: ids.Ash })
      await rowNamed('Cedar').trigger('click', { ctrlKey: true })
      const labels = () =>
        menuOf(ids.Cedar)
          .props('model')
          .map(item => item.label)
      expect(labels()).toEqual(['Hide from all chats', undefined, 'Delete'])

      menuOf(ids.Cedar)
        .props('model')
        .find(item => item.label === 'Hide from all chats')
        .command()
      await nextTick()
      expect([ids.Ash, ids.Birch, ids.Cedar].map(id => api.isHidden(id))).toEqual([
        true,
        false,
        true,
      ])
      expect(labels()[0]).toBe('Unhide in all chats')

      menuOf(ids.Ash)
        .props('model')
        .find(item => item.label === 'Delete')
        .command()
      expect(api.get(ids.Ash)).toBeNull()
      expect(api.get(ids.Cedar)).toBeNull()
      expect(api.get(ids.Birch)).not.toBeNull()
    })

    it('lets the selection go on a right-click outside it, which opens that row’s own menu', async () => {
      outline({ activeDocumentId: ids.Ash })
      await rowNamed('Cedar').trigger('click', { ctrlKey: true })

      await rowNamed('Elm').trigger('contextmenu')

      expect(selected()).toEqual(['Ash'])
      expect(
        menuOf(ids.Elm)
          .props('model')
          .map(item => item.label)
      ).toContain('Rename')
    })

    describe('dragged', () => {
      const notesList = () =>
        wrapper
          .findAllComponents({ name: 'Draggable' })
          .find(list => list.attributes('data-folder-id') === 'notes_story_1')
      /** What the lists move about: a row's node. */
      const itemOf = title => rowNamed(title).element.parentElement

      it('carries the rest of the selection, dimmed where it was, to just after the row dropped', async () => {
        const history = useTreeHistory('story_1')
        outline()
        await rowNamed('Birch').trigger('click', { ctrlKey: true })
        await rowNamed('Elm').trigger('click', { ctrlKey: true })
        const list = notesList()
        const item = itemOf('Birch')

        // Under the pointer, how many go.
        const data = { setData: vi.fn(), setDragImage: vi.fn() }
        const setData = list.vm.$attrs.setData ?? list.vm.$attrs['set-data']
        setData(data, item)
        const badge = wrapper.find('[data-drag-count]').element
        expect(badge.textContent).toBe('2')
        expect(data.setDragImage).toHaveBeenCalledWith(badge, -8, -8)

        list.vm.$emit('start', { item })
        await nextTick()
        expect(rowNamed('Elm').classes()).toContain('opacity-50')
        expect(rowNamed('Cedar').classes()).not.toContain('opacity-50')

        api.moveInto('manuscript_story_1', ids.Birch)
        list.vm.$emit('end', { item })
        await nextTick()

        expect(api.childrenOf('manuscript_story_1').map(child => child.title)).toEqual([
          'Birch',
          'Elm',
        ])
        expect(rowNamed('Elm').classes()).not.toContain('opacity-50')
        expect(history.labelOf(history.nextUndo())).toBe('Move 2 items')
        history.undo()
        expect(api.childrenOf('notes_story_1').map(child => child.title)).toEqual([
          'Ash',
          'Birch',
          'Cedar',
          'Elm',
        ])
      })

      it('drags a row outside the selection alone, letting the selection go', async () => {
        outline({ activeDocumentId: ids.Ash })
        await rowNamed('Elm').trigger('click', { ctrlKey: true })
        const list = notesList()
        const item = itemOf('Cedar')

        list.vm.$emit('start', { item })
        await nextTick()
        expect(selected()).toEqual(['Ash'])
        expect(rowNamed('Elm').classes()).not.toContain('opacity-50')

        api.moveInto('manuscript_story_1', ids.Cedar)
        list.vm.$emit('end', { item })

        expect(api.get(ids.Elm).parentId).toBe('notes_story_1')
      })
    })
  })

  describe('a file', () => {
    const fileNode = (mime, content = '') =>
      useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'file',
        title: 'Paper',
        mime,
        size: 10,
        content,
      })
    const labelsOf = wrapper =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
        .filter(Boolean)

    it('offers its text, a fresh reading of it, and the file itself', () => {
      const labels = labelsOf(mountNode(fileNode('application/pdf').id))
      expect(labels).toContain('Show as text')
      expect(labels).toContain('Re-extract text')
      expect(labels).toContain('Export')
      expect(labels).not.toContain('Edit in plain text editor')
    })

    it('offers conversion for a file with text, and not for a document or a conversion', () => {
      expect(labelsOf(mountNode(fileNode('application/pdf', 'Some text').id))).toContain(
        'Convert to Markdown…'
      )
      expect(labelsOf(mountNode(fileNode('application/pdf').id))).not.toContain(
        'Convert to Markdown…'
      )
      const written = useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'text',
        title: 'Rules (Markdown)',
        content: '# Rules\n\nText.',
      })
      useDocumentsStore().updateDocument(written.id, { convertedFrom: 'doc_pdf' })
      expect(labelsOf(mountNode(written.id))).not.toContain('Convert to Markdown…')
    })

    it('offers neither a fresh reading nor a conversion of an epub, whose chapters are documents', () => {
      const labels = labelsOf(mountNode(fileNode('application/epub+zip').id))
      expect(labels).toContain('Export')
      expect(labels).not.toContain('Re-extract text')
      expect(labels).not.toContain('Convert to Markdown…')
    })

    it('has no text to read again out of a picture', () => {
      const labels = labelsOf(mountNode(fileNode('image/png').id))
      expect(labels).toContain('Show as text')
      expect(labels).not.toContain('Re-extract text')
    })

    it('reads the text again straight away when there is none to lose', async () => {
      reextractFile.mockResolvedValue({ text: 'one two three' })
      const made = fileNode('application/pdf')
      const wrapper = mountNode(made.id)

      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Re-extract text')
        .command()
      await wrapper.vm.$nextTick()

      expect(reextractFile).toHaveBeenCalledWith('story_1', made.id)
    })

    it('asks first when there is text that would be replaced', async () => {
      const made = fileNode('application/pdf', 'edited by hand')
      const wrapper = mountNode(made.id)

      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Re-extract text')
        .command()
      await wrapper.vm.$nextTick()

      expect(reextractFile).not.toHaveBeenCalled()
    })
  })

  describe('a card folder', () => {
    beforeEach(() => useApplicationState().setExtension('roleplay', true))
    afterEach(() => useApplicationState().resetState())

    /** A card folder with its sidecar in it. */
    const cardFolder = () => {
      const store = useDocumentsStore()
      const folder = store.createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'folder',
        title: 'Elara',
        kind: 'card',
      })
      store.createDocument({
        storyId: 'story_1',
        parentId: folder.id,
        type: 'text',
        title: '.card.json',
        kind: 'sidecar',
        content: '{}',
      })
      return folder
    }

    it('is an ordinary folder with roleplay off', () => {
      useApplicationState().setExtension('roleplay', false)
      const labels = mountNode(cardFolder().id)
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
      expect(labels).not.toContain('Chat with Elara…')
      expect(labels).not.toContain('Re-import card…')
    })

    it('offers to import the card again when its sidecar is there', () => {
      const store = useDocumentsStore()
      const folder = store.createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'folder',
        title: 'Elara',
        kind: 'card',
      })
      store.createDocument({
        storyId: 'story_1',
        parentId: folder.id,
        type: 'text',
        title: '.card.json',
        kind: 'sidecar',
        content: '{}',
      })
      const wrapper = mountNode(folder.id)
      const item = wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Re-import card…')

      item.command()
      expect(wrapper.emitted('reimport')).toEqual([[folder.id]])
    })

    it('offers a chat and an import again on a card that is its picture', () => {
      const store = useDocumentsStore()
      const card = store.createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'file',
        title: 'Elara',
        kind: 'card',
        mime: 'image/png',
        size: 10,
      })
      store.createDocument({
        storyId: 'story_1',
        parentId: card.id,
        type: 'text',
        title: '.card.json',
        kind: 'sidecar',
        content: '{}',
      })
      const labels = mountNode(card.id)
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
      expect(labels).toContain('Chat with Elara…')
      expect(labels).toContain('Re-import card…')
    })

    it('has nothing to import again without the sidecar', () => {
      const folder = useDocumentsStore().createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'folder',
        title: 'Elara',
        kind: 'card',
      })
      const labels = mountNode(folder.id)
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
      expect(labels).not.toContain('Re-import card…')
    })
  })

  describe('importing', () => {
    beforeEach(() => useApplicationState().setExtension('roleplay', true))
    afterEach(() => useApplicationState().resetState())

    /** The Import submenu's items, or undefined when the menu has none. */
    const importsOf = wrapper =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Import')?.items

    it('offers every way in under one Import submenu, on a folder only', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      const wrapper = mountNode(act.id)
      const imports = importsOf(wrapper)
      expect(imports.map(item => item.label)).toEqual([
        'Files…',
        'Folder…',
        'Character card…',
        'Repository…',
      ])

      for (const item of imports) item.command()
      expect(wrapper.emitted('import')).toEqual([[act.id]])
      expect(wrapper.emitted('import-folder')).toEqual([[act.id]])
      expect(wrapper.emitted('import-repository')).toEqual([[act.id]])

      // A character card is picked in the library, opened to pick for here.
      const panel = useCardLibraryPanel()
      expect(panel.visible.value).toBe(true)
      expect(panel.into.value).toBe(act.id)
      panel.close()

      const doc = api.createTextDocument('notes_story_1', 'Loose')
      expect(importsOf(mountNode(doc.id))).toBeUndefined()
    })

    it('offers no character card with roleplay off, or the AI', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      useApplicationState().setExtension('roleplay', false)
      expect(importsOf(mountNode(act.id)).map(item => item.label)).not.toContain('Character card…')

      useApplicationState().setExtension('roleplay', true)
      useApplicationState().setAiEnabled(false)
      expect(importsOf(mountNode(act.id)).map(item => item.label)).not.toContain('Character card…')
    })

    it('offers a text document linked to no Doc a new one, and a linked one its Doc', () => {
      const store = useDocumentsStore()
      const doc = api.createTextDocument('notes_story_1', 'Loose')
      const top = wrapper =>
        wrapper
          .findComponent({ name: 'ContextMenu' })
          .props('model')
          .map(item => item.label)
      expect(top(mountNode(doc.id))).not.toContain('Sync to a new Google Doc')

      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-1')
      try {
        expect(top(mountNode(doc.id))).toContain('Sync to a new Google Doc')
        store.updateDocument(doc.id, { drive: { id: 'doc-1' } })
        const linked = top(mountNode(doc.id))
        expect(linked).toContain('Google Doc')
        expect(linked).not.toContain('Sync to a new Google Doc')
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('offers Google Drive in it only when the build names a Google client', () => {
      const act = api.createFolder('manuscript_story_1', 'First Act')
      expect(importsOf(mountNode(act.id)).map(item => item.label)).not.toContain('Google Drive…')

      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-1')
      try {
        const wrapper = mountNode(act.id)
        const imports = importsOf(wrapper)
        expect(imports.map(item => item.label)).toEqual([
          'Files…',
          'Folder…',
          'Character card…',
          'Google Drive…',
          'Repository…',
        ])
        imports.find(item => item.label === 'Google Drive…').command()
        expect(wrapper.emitted('import-drive')).toEqual([[act.id]])
      } finally {
        vi.unstubAllEnvs()
      }
    })
  })

  describe('a document being converted', () => {
    it('spins its icon while a job works on it', async () => {
      const { useJobsStore } = await import('../../src/stores/jobsStore.js')
      const made = api.createTextDocument('notes_story_1', 'Rules')
      const store = useJobsStore()
      const job = await store.createJob({
        storyId: 'story_1',
        kind: 'convert',
        workflow: 'convert',
        documentId: made.id,
        title: 'Convert Rules',
        steps: [{ id: 'a', label: 'a', status: 'running' }],
      })
      await store.updateJob(job.id, { status: 'running' })

      const wrapper = mountNode(made.id)
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-node-icon]').classes()).toContain('pi-spinner')

      await store.updateJob(job.id, { status: 'done' })
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-node-icon]').classes()).not.toContain('pi-spinner')
    })
  })

  describe('a document syncing with its Google Doc', () => {
    it('spins its icon until the sync is done', async () => {
      const made = api.createTextDocument('notes_story_1', 'Rules')
      useDocumentsStore().updateDocument(made.id, { drive: { id: 'doc-1' } })
      /** @type {(value: null) => void} */
      let finish = () => {}
      signIn = () => new Promise(resolve => (finish = resolve))
      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client-1')

      const wrapper = mountNode(made.id)
      const doc = wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Google Doc')
      const done = doc.items.find(item => item.label === 'Sync').command()
      await wrapper.vm.$nextTick()

      const icon = () => wrapper.find('[data-node-icon]')
      expect(icon().classes()).toContain('pi-spinner')
      expect(icon().attributes('title')).toBe('Syncing with Google Docs')

      finish(null)
      await done
      await wrapper.vm.$nextTick()
      expect(icon().classes()).not.toContain('pi-spinner')
      signIn = () => Promise.resolve(null)
      vi.unstubAllEnvs()
    })
  })

  describe('deleted', () => {
    it('goes to the trash without asking, and what is in it with it', () => {
      const folder = api.createFolder('notes_story_1', 'Places')
      const inside = api.createTextDocument(folder.id, 'Harbor')
      const wrapper = mountNode(folder.id)

      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .find(item => item.label === 'Delete')
        .command()

      expect(document.querySelector('.p-confirmdialog')).toBeNull()
      expect(api.get(folder.id)).toBeNull()
      expect(api.get(inside.id)).toBeNull()
      expect(api.trashed.value.map(doc => doc.id)).toEqual([folder.id])
    })
  })

  describe('explored', () => {
    const labelsOf = wrapper =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
        .filter(Boolean)

    it('offers no Explore: exploring is a chat’s, on its model', () => {
      const folder = api.createFolder('notes_story_1', 'Places')

      expect(labelsOf(mountNode(folder.id))).not.toContain('Explore…')
      expect(labelsOf(mountNode('root_story_1', { canDelete: false }))).not.toContain('Explore…')
    })

    it('says so on the spinner while it is being explored', async () => {
      const { useJobsStore } = await import('../../src/stores/jobsStore.js')
      const store = useJobsStore()
      const job = await store.createJob({
        storyId: 'story_1',
        kind: 'explore',
        runsOn: { providerId: 'provider_1', model: 'chat-model' },
        documentId: 'notes_story_1',
        title: 'Explore notes',
        steps: [{ id: 'a', label: 'a', status: 'running' }],
      })
      await store.updateJob(job.id, { status: 'running' })

      const wrapper = mountNode('notes_story_1')
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-node-icon]').attributes('title')).toBe('Exploring')
    })
  })

  describe('with the AI switched off', () => {
    const CHAT = 'chat_1'

    beforeEach(() => {
      clearChatsInstances()
      useChatsStore().chats.set(CHAT, { id: CHAT, storyId: 'story_1', title: 'Chat' })
      useApplicationState().setAiEnabled(false)
    })

    afterEach(() => useApplicationState().resetState())

    const labelsOf = wrapper =>
      wrapper
        .findComponent({ name: 'ContextMenu' })
        .props('model')
        .map(item => item.label)
        .filter(Boolean)

    it('says nothing about what a chat sees, even with one open', () =>
      onPhone(async () => {
        const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
        useChatsStore().updateChat(CHAT, { hiddenIds: [chapter.id] })
        const notes = api.createTextDocument('manuscript_story_1', 'Notes')
        api.setHidden(notes.id, true)

        const hidden = mountNode(chapter.id, { chatId: CHAT })
        expect(hidden.find('span.truncate').classes()).not.toContain('opacity-60')
        expect(labelsOf(hidden)).not.toContain('Unhide in this chat')
        expect(labelsOf(hidden)).not.toContain('Pin to chat')
        expect(labelsOf(hidden)).not.toContain('Hide from all chats')

        const everywhere = mountNode(notes.id, { chatId: CHAT })
        expect(everywhere.find('span.truncate').classes()).not.toContain('opacity-60')
        expect(labelsOf(everywhere)).not.toContain('Unhide in all chats')
      }))

    it('has no toggles for the chat open', () => {
      const chapter = api.createTextDocument('manuscript_story_1', 'Chapter 1')
      expect(mountNode(chapter.id, { chatId: CHAT }).find('[data-toggle]').exists()).toBe(false)
    })

    it('offers no chat with a card, and no conversion of a file', () => {
      const store = useDocumentsStore()
      const card = store.createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'folder',
        title: 'Elara',
        kind: 'card',
      })
      const file = store.createDocument({
        storyId: 'story_1',
        parentId: 'notes_story_1',
        type: 'file',
        title: 'Paper',
        mime: 'application/pdf',
        size: 10,
        content: 'Some text',
      })

      expect(labelsOf(mountNode(card.id))).not.toContain('Chat with Elara…')
      expect(labelsOf(mountNode(file.id))).not.toContain('Convert to Markdown…')
      expect(labelsOf(mountNode(file.id))).toContain('Re-extract text')
    })
  })
})

describe('DocumentNode, in a repository', () => {
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store
  let repository
  let folder
  let source

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    vi.clearAllMocks()
    store = useDocumentsStore()
    await useDocuments('story_1').init()
    repository = store.createDocument({
      storyId: 'story_1',
      parentId: 'root_story_1',
      type: 'folder',
      kind: 'repository',
      title: 'widgets',
      source: { from: 'github', name: 'acme/widgets', imported: 1 },
    })
    folder = store.createDocument({
      storyId: 'story_1',
      parentId: repository.id,
      type: 'folder',
      title: 'src',
    })
    source = store.createDocument({
      storyId: 'story_1',
      parentId: folder.id,
      type: 'file',
      title: 'index.ts',
      mime: 'text/x-typescript',
      content: 'export {}\n',
    })
  })

  const labelsOf = wrapper =>
    wrapper
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .map(item => item.label)
      .filter(Boolean)

  afterEach(() => {
    platform.desktop = false
  })

  it('offers a refresh on the repository, and nothing that makes or imports inside it', () => {
    platform.desktop = true
    const labels = labelsOf(mountNode(repository.id))
    expect(labels).toContain('Refresh repository…')
    expect(labels).toContain('Rename')
    expect(labels).toContain('Delete')
    for (const label of ['New document', 'New folder', 'Import']) {
      expect(labels).not.toContain(label)
    }
  })

  it('offers no refresh of a GitHub repository in a browser, which GitHub does not answer', () => {
    expect(labelsOf(mountNode(repository.id))).not.toContain('Refresh repository…')

    store.updateDocument(repository.id, {
      source: { from: 'folder', name: 'widgets', imported: 1 },
    })
    expect(labelsOf(mountNode(repository.id))).toContain('Refresh repository…')
  })

  it('offers no rename inside it, which a refresh would undo', () => {
    expect(labelsOf(mountNode(folder.id))).not.toContain('Rename')
    expect(labelsOf(mountNode(folder.id))).not.toContain('New document')
  })

  it('offers a source file for export and copying a link to it, and not as text, a conversion or a fresh reading', () => {
    const labels = labelsOf(mountNode(source.id))
    expect(labels).toContain('Export')
    expect(labels).toContain('Copy link')
    for (const label of ['Show as text', 'Convert to Markdown…', 'Re-extract text', 'Rename']) {
      expect(labels).not.toContain(label)
    }
  })

  it('offers a repository import on an ordinary folder', () => {
    const imports = mountNode('root_story_1', { canDelete: false })
      .findComponent({ name: 'ContextMenu' })
      .props('model')
      .find(item => item.label === 'Import').items
    expect(imports.map(item => item.label)).toContain('Repository…')
  })

  it('draws a repository by where it came from, and a source file as code', () => {
    expect(mountNode(repository.id).find('[data-node-icon]').classes()).toContain('pi-github')
    expect(mountNode(source.id).find('[data-node-icon]').classes()).toContain('pi-code')
  })

  it('lets nothing be dragged into a repository or out of one', () => {
    const api = useDocuments('story_1')
    expect(api.canDropInto(folder.id, 'manuscript_story_1')).toBe(false)
    expect(api.canDropInto('root_story_1', source.id)).toBe(false)
    expect(api.canDropInto('root_story_1', repository.id)).toBe(true)
  })

  it('asks about the folder a drag is over, not the one it started in', () => {
    const note = store.createDocument({
      storyId: 'story_1',
      parentId: 'root_story_1',
      type: 'text',
      title: 'Note',
    })
    // Sortable asks the list the drag started in: here, the project's.
    const move = mountNode('root_story_1', { canDelete: false })
      .findComponent({ name: 'draggable' })
      .props('move')
    const over = folderId => ({
      draggedContext: { element: { id: note.id } },
      to: { dataset: { folderId } },
    })

    expect(move(over(repository.id))).toBe(false)
    expect(move(over(folder.id))).toBe(false)
    expect(move(over('root_story_1'))).toBe(true)
  })

  it('names the folder each list is, for a drag to read', () => {
    const list = mountNode(repository.id).find('[role="group"]')
    expect(list.attributes('data-folder-id')).toBe(repository.id)
  })

  it('moves nothing into a repository, or out of one, whatever lets a drop through', () => {
    const api = useDocuments('story_1')
    const note = store.createDocument({
      storyId: 'story_1',
      parentId: 'root_story_1',
      type: 'text',
      title: 'Note',
    })

    api.reorder(folder.id, [source.id, note.id])
    api.reorder('root_story_1', [note.id, source.id])

    expect(store.getDocument(note.id).parentId).toBe('root_story_1')
    expect(store.getDocument(source.id).parentId).toBe(folder.id)
  })

  it('lets a text document that is in a repository be moved out, as it was never its own', () => {
    const api = useDocuments('story_1')
    const stray = store.createDocument({
      storyId: 'story_1',
      parentId: folder.id,
      type: 'text',
      title: 'Stray',
    })

    expect(api.canDropInto('root_story_1', stray.id)).toBe(true)
    api.reorder('root_story_1', [stray.id])
    expect(store.getDocument(stray.id).parentId).toBe('root_story_1')
  })
})

describe('DocumentNode in a project shared with only some of its documents', () => {
  /** @type {ReturnType<typeof useDocuments>} */
  let api
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store

  const PEOPLE = {
    me: 1,
    projects: {
      story_1: {
        role: 'owner',
        owner: 1,
        members: [
          { account: 1, owner: true, display: 'Ada' },
          { account: 2, owner: false, display: 'Grace' },
        ],
      },
    },
    selective: ['story_1'],
    invitations: [],
  }

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    vi.clearAllMocks()
    store = useDocumentsStore()
    api = useDocuments('story_1')
    await api.init()
    sharing.value = PEOPLE
  })

  afterEach(() => {
    sharing.value = { me: null, projects: {}, selective: [], invitations: [] }
  })

  /** @param {string} id */
  const unshare = id => store.setShared(new Map([[id, false]]))

  /** @param {import('@vue/test-utils').VueWrapper} wrapper */
  const items = wrapper => wrapper.findComponent({ name: 'ContextMenu' }).props('model')

  it('marks what the others see, faintly a folder they see only on the way to it', () => {
    const notes = api.createFolder('root_story_1', 'Notes')
    const note = api.createTextDocument(notes.id, 'A note')
    unshare(notes.id)
    const plan = api.createTextDocument('root_story_1', 'The plan')
    unshare(plan.id)
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')

    const wrapper = mountNode('root_story_1')
    const mark = (/** @type {string} */ id) =>
      row(wrapper, id).find('[data-share-mark]').attributes('data-share-mark')
    expect(mark(chapter.id)).toBe('shared')
    expect(mark(note.id)).toBe('shared')
    expect(mark(notes.id)).toBe('partly')
    expect(row(wrapper, plan.id).find('[data-share-mark]').exists()).toBe(false)
    expect(row(wrapper, 'root_story_1').find('[data-share-mark]').exists()).toBe(false)
  })

  it('shares a folder from its menu with everything in it, and stops', async () => {
    const notes = api.createFolder('root_story_1', 'Notes')
    const note = api.createTextDocument(notes.id, 'A note')
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')
    store.setShared(
      new Map([
        [notes.id, false],
        [note.id, false],
      ])
    )
    const wrapper = mountNode(notes.id)

    items(wrapper)
      .find((/** @type {any} */ item) => item.label === 'Share')
      .command()
    await wrapper.vm.$nextTick()
    expect(store.getDocument(notes.id).unshared).toBe(false)
    expect(store.getDocument(note.id).unshared).toBe(false)

    items(wrapper)
      .find((/** @type {any} */ item) => item.label === 'Stop sharing')
      .command()
    await wrapper.vm.$nextTick()
    expect(store.getDocument(notes.id).unshared).toBe(true)
    expect(store.getDocument(note.id).unshared).toBe(true)
    expect(store.getDocument(chapter.id).unshared).toBe(false)
  })

  it('shares what a document holds with the document it is in', async () => {
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')
    const held = (/** @type {string} */ title) =>
      store.createDocument({ storyId: 'story_1', parentId: chapter.id, type: 'text', title })
    const arrival = held('Arrival')
    const escape = held('Escape')
    store.setShared(
      new Map([
        [chapter.id, false],
        [arrival.id, false],
        [escape.id, false],
      ])
    )
    const wrapper = mountNode(arrival.id)

    items(wrapper)
      .find((/** @type {any} */ item) => item.label === 'Share')
      .command()
    await wrapper.vm.$nextTick()
    expect(store.getDocument(arrival.id).unshared).toBe(false)
    expect(store.getDocument(chapter.id).unshared).toBe(false)
    expect(store.getDocument(escape.id).unshared).toBe(true)
  })

  it('shares several selected together, while any of them is unshared, and stops', async () => {
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')
    const plan = api.createTextDocument('root_story_1', 'The plan')
    const other = api.createTextDocument('root_story_1', 'Other')
    unshare(plan.id)
    unshare(other.id)
    const wrapper = mountInTree('root_story_1', { activeDocumentId: chapter.id })
    await row(wrapper, plan.id).trigger('click', { ctrlKey: true })
    const menu = () =>
      wrapper
        .findAllComponents(DocumentNode)
        .find(node => node.props('documentId') === plan.id)
        .findComponent({ name: 'ContextMenu' })
        .props('model')

    menu()
      .find((/** @type {any} */ item) => item.label === 'Share')
      .command()
    await wrapper.vm.$nextTick()
    expect(store.getDocument(plan.id).unshared).toBe(false)
    expect(store.getDocument(other.id).unshared).toBe(true)

    menu()
      .find((/** @type {any} */ item) => item.label === 'Stop sharing')
      .command()
    await wrapper.vm.$nextTick()
    expect(store.getDocument(chapter.id).unshared).toBe(true)
    expect(store.getDocument(plan.id).unshared).toBe(true)
    wrapper.unmount()
  })

  it('marks its rows and offers to stop sharing one before anyone else is in the project', () => {
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')

    // What to hold back is chosen before the first friend is asked in.
    sharing.value = { ...PEOPLE, projects: {} }
    const wrapper = mountNode(chapter.id)
    const mark = wrapper.find('[data-share-mark]')
    expect(mark.attributes('data-share-mark')).toBe('shared')
    expect(mark.attributes('role')).toBe('img')
    expect(mark.attributes('aria-label')).toBe('Shared')
    expect(items(wrapper).map((/** @type {any} */ item) => item.label)).toContain('Stop sharing')
  })

  it('hides its mark on hover where the chat’s eye floats over the end of the row', () => {
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')
    sharing.value = { ...PEOPLE, projects: {} }

    // No chat open: no eye, and the mark stays.
    const alone = mountNode(chapter.id).find('[data-share-mark]')
    expect(alone.classes()).not.toContain('group-hover:invisible')

    clearChatsInstances()
    useChatsStore().chats.set('chat_1', { id: 'chat_1', storyId: 'story_1', title: 'Chat' })
    const wrapper = mountNode(chapter.id, { chatId: 'chat_1' })
    expect(wrapper.find('[data-row-toggles]').exists()).toBe(true)
    expect(wrapper.find('[data-share-mark]').classes()).toContain('group-hover:invisible')
  })

  it('shows nothing of it in a project shared whole', () => {
    const chapter = api.createTextDocument('root_story_1', 'Chapter 1')

    sharing.value = { ...PEOPLE, selective: [] }
    const wrapper = mountNode(chapter.id)
    expect(wrapper.find('[data-share-mark]').exists()).toBe(false)
    const labels = items(wrapper).map((/** @type {any} */ item) => item.label)
    expect(labels).not.toContain('Stop sharing')
    expect(labels).not.toContain('Share')
  })
})
