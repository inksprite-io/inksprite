import { describe, it, expect, beforeEach, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import CommentsPanel from '@/components/writer/comments/CommentsPanel.vue'

const { comments } = vi.hoisted(() => ({ comments: {} }))
vi.mock('@/composables/useComments.js', () => ({ useComments: () => comments }))

const said = (text, author = 'writer') => ({ author, text, created: 1 })
const listed = (id, passage, state, ...posts) => ({
  id,
  passage,
  state,
  thread: { status: state === 'resolved' ? 'resolved' : 'open', quote: passage, posts },
})

const GROUPS = [
  {
    documentId: 'doc_1',
    path: 'Chapters/One',
    comments: [
      listed('cabcd1', 'cold and narrow', 'open', said('reword this')),
      listed('cabcd2', 'walked', 'open', said('too slow?'), said('Shortened it.', 'model')),
    ],
    stale: [listed('cgone1', 'old lines', 'stale', said('check'))],
    resolved: [listed('cdone1', 'done', 'resolved', said('fixed'))],
  },
  {
    documentId: 'doc_2',
    path: 'Notes',
    comments: [listed('cabcd3', 'x', 'open', said('y'))],
    stale: [],
    resolved: [],
  },
]

const mountPanel = (props = {}, options = {}) =>
  mount(CommentsPanel, {
    ...options,
    props: { storyId: 'story_1', documentId: 'doc_1', ...props },
    global: {
      plugins: [PrimeVue],
      directives: { tooltip: Tooltip },
      stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
    },
  })

describe('CommentsPanel', () => {
  beforeEach(() => {
    comments.groups = ref(GROUPS)
    comments.current = ref(null)
    comments.goTo = vi.fn()
    comments.leave = vi.fn()
    comments.resolve = vi.fn()
    comments.reply = vi.fn()
    comments.editPost = vi.fn()
    comments.reopen = vi.fn(() => true)
    comments.deletePost = vi.fn()
    comments.draft = ref(null)
    comments.replyRequest = ref(0)
    comments.addDraft = vi.fn()
    comments.cancelDraft = vi.fn()
    comments.undo = vi.fn(() => true)
    comments.redo = vi.fn(() => true)
  })

  it('lists the comments by document, each with its passage and what was said', () => {
    const wrapper = mountPanel()
    const sections = wrapper.findAll('[data-comments-document]')

    expect(sections.map(section => section.find('button').text())).toEqual([
      'Chapters/One',
      'Notes',
    ])
    // The document open in the editor is marked.
    expect(sections.map(section => section.find('button').attributes('data-open'))).toEqual([
      'true',
      undefined,
    ])
    const first = wrapper.find('[data-comment-entry="cabcd1"]')
    expect(first.text()).toContain('cold and narrow')
    expect(first.text()).toContain('reword this')
  })

  it('says so when there are none', () => {
    comments.groups = ref([])
    expect(mountPanel().find('[data-notice="no-comments"]').exists()).toBe(true)
  })

  /** Pick a thread, as a click on what was said picks it. */
  const pickEntry = (wrapper, id) =>
    wrapper.find(`[data-comment-entry="${id}"] [data-comment-body]`).trigger('click')

  it('goes to a comment, opening its document, and makes it the current one', async () => {
    const wrapper = mountPanel()
    await pickEntry(wrapper, 'cabcd2')

    expect(comments.goTo).toHaveBeenCalledWith('doc_1', 'cabcd2')
    expect(wrapper.emitted('open-document')).toEqual([['doc_1']])
  })

  it('opens the field to reply under the current comment alone, however it came to be', async () => {
    comments.current = ref({ documentId: 'doc_1', id: 'cabcd2', seq: 1 })
    const wrapper = mountPanel()
    const fields = () =>
      wrapper
        .findAll('[data-reply-field]')
        .map(field => field.element.closest('[data-comment-entry]').dataset.commentEntry)
    expect(fields()).toEqual(['cabcd2'])

    // Picked again, it stays as it is.
    await pickEntry(wrapper, 'cabcd2')
    expect(comments.goTo).not.toHaveBeenCalled()
    expect(fields()).toEqual(['cabcd2'])

    // Another made current takes the field.
    comments.current.value = { documentId: 'doc_1', id: 'cabcd1', seq: 2 }
    await wrapper.vm.$nextTick()
    expect(fields()).toEqual(['cabcd1'])

    // Escape in it puts it down.
    await wrapper
      .find('[data-comment-entry="cabcd1"] [data-reply-field]')
      .trigger('keydown', { key: 'Escape' })
    expect(comments.leave).toHaveBeenCalledWith('doc_1')
  })

  it('shows every post of a thread', () => {
    comments.groups = ref([
      {
        ...GROUPS[0],
        comments: [
          listed(
            'cabcd1',
            'cold and narrow',
            'open',
            said('one'),
            said('two', 'model'),
            said('three')
          ),
        ],
      },
    ])
    const wrapper = mountPanel()
    expect(wrapper.findAll('[data-comment-entry="cabcd1"] [data-comment-post]')).toHaveLength(3)
  })

  it('opens a document from its name', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-comments-document="doc_2"] button').trigger('click')
    expect(wrapper.emitted('open-document')).toEqual([['doc_2']])
    expect(comments.goTo).not.toHaveBeenCalled()
  })

  it('resolves one without going to it', async () => {
    const wrapper = mountPanel()
    await wrapper
      .find('[data-comment-entry="cabcd3"] [data-action="resolve-comment"]')
      .trigger('click')

    expect(comments.resolve).toHaveBeenCalledWith('doc_2', 'cabcd3')
    expect(wrapper.emitted('open-document')).toBeUndefined()
  })

  it('accepts and rejects a suggestion from its card, without going to it', async () => {
    const suggestion = {
      id: 'sabcd1',
      passage: 'damp',
      state: 'open',
      change: { out: 'damp', in: 'dry' },
      thread: {
        status: 'open',
        quote: 'damp',
        posts: [],
        suggestion: { text: 'dry', created: 1 },
      },
    }
    comments.groups = ref([{ ...GROUPS[1], comments: [...GROUPS[1].comments, suggestion] }])
    comments.accept = vi.fn()
    comments.reject = vi.fn()
    const wrapper = mountPanel()
    const card = wrapper.find('[data-comment-entry="sabcd1"]')
    expect(card.find('[data-change-in]').text()).toBe('dry')

    await card.find('[data-action="accept-suggestion"]').trigger('click')
    await card.find('[data-action="reject-suggestion"]').trigger('click')

    expect(comments.accept).toHaveBeenCalledWith('doc_2', 'sabcd1')
    expect(comments.reject).toHaveBeenCalledWith('doc_2', 'sabcd1')
    expect(wrapper.emitted('open-document')).toBeUndefined()
  })

  it('names the connected app that suggested a change, and no one for a chat’s model', () => {
    /** A suggestion waiting, made by whoever its thread says. */
    const suggested = (id, by) => ({
      id,
      passage: 'damp',
      state: 'open',
      change: { out: 'damp', in: 'dry' },
      thread: {
        status: 'open',
        quote: 'damp',
        posts: [],
        suggestion: { text: 'dry', created: 1, ...by },
      },
    })
    comments.groups = ref([
      {
        ...GROUPS[1],
        comments: [
          suggested('sabcd1', { chat: 'app:app_1', name: 'Claude Code' }),
          suggested('sabcd2', { chat: 'chat_1' }),
        ],
      },
    ])
    const wrapper = mountPanel()
    const suggester = id => wrapper.find(`[data-comment-entry="${id}"] [data-suggestion-author]`)

    expect(suggester('sabcd1').text()).toBe('Claude Code')
    expect(suggester('sabcd2').exists()).toBe(false)
  })

  it('keeps the focus once what was done takes its button away, and takes it back with Mod-Z', async () => {
    const wrapper = mountPanel({}, { attachTo: document.body })
    const panel = wrapper.find('[data-comments-panel]')
    await wrapper
      .find('[data-comment-entry="cabcd3"] [data-action="resolve-comment"]')
      .trigger('click')
    expect(document.activeElement).toBe(panel.element)

    await panel.trigger('keydown', { key: 'z', metaKey: true })
    expect(comments.undo).toHaveBeenCalledTimes(1)
    await panel.trigger('keydown', { key: 'z', metaKey: true, shiftKey: true })
    await panel.trigger('keydown', { key: 'y', ctrlKey: true })
    expect(comments.redo).toHaveBeenCalledTimes(2)

    // In a field, the field's own.
    comments.current.value = { documentId: 'doc_1', id: 'cabcd1', seq: 1 }
    await flushPromises()
    await wrapper.find('[data-reply-field]').trigger('keydown', { key: 'z', metaKey: true })
    expect(comments.undo).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('says who said each thing', () => {
    const wrapper = mountPanel()
    const authors = entry =>
      wrapper.findAll(`[data-comment-entry="${entry}"] [data-comment-author]`).map(a => a.text())
    expect(authors('cabcd1')).toEqual(['You'])
    expect(authors('cabcd2')).toEqual(['You', 'Assistant'])
  })

  it('says a connected app said what it did, by its connection’s name', () => {
    comments.groups = ref([
      {
        ...GROUPS[1],
        comments: [
          listed(
            'cabcd3',
            'x',
            'open',
            said('y'),
            { ...said('Two words would do.', 'model'), name: 'Claude Code' },
            said('Cut it.', 'model')
          ),
        ],
      },
    ])
    const wrapper = mountPanel()

    expect(
      wrapper.findAll('[data-comment-entry="cabcd3"] [data-comment-author]').map(a => a.text())
    ).toEqual(['You', 'Claude Code', 'Assistant'])
  })

  it('strikes through a comment whose passage is gone, and opens no document for it', async () => {
    const wrapper = mountPanel()
    const stale = wrapper.find('[data-comment-entry="cgone1"]')
    expect(stale.find('[data-comment-passage] s').text()).toBe('old lines')
    await pickEntry(wrapper, 'cgone1')
    expect(comments.goTo).toHaveBeenCalledWith('doc_1', 'cgone1')
    expect(wrapper.emitted('open-document')).toBeUndefined()
    await stale.find('[data-action="resolve-comment"]').trigger('click')
    expect(comments.resolve).toHaveBeenCalledWith('doc_1', 'cgone1')
  })

  it('answers a comment where it is listed', async () => {
    comments.current = ref({ documentId: 'doc_1', id: 'cabcd1', seq: 1 })
    const wrapper = mountPanel()
    const entry = () => wrapper.find('[data-comment-entry="cabcd1"]')
    await entry().find('[data-reply-field]').setValue('Done.')
    await entry().find('[data-reply-field]').trigger('keydown', { key: 'Enter' })
    expect(comments.reply).toHaveBeenCalledWith('doc_1', 'cabcd1', 'Done.')
  })

  it("changes one of the writer's posts from its menu, and deletes a reply alone", async () => {
    const wrapper = mountPanel()
    const entry = () => wrapper.find('[data-comment-entry="cabcd2"]')
    const menuOf = async index => {
      await entry()
        .findAll('[data-comment-post]')
        [index].find('[data-action="post-menu"]')
        .trigger('click')
    }

    await menuOf(0)
    await entry().find('[data-action="edit-post"]').trigger('click')
    const field = entry().find('[data-edit-field]')
    expect(field.element.value).toBe('too slow?')
    await field.setValue('too slow, surely?')
    await field.trigger('keydown', { key: 'Enter' })
    expect(comments.editPost).toHaveBeenCalledWith('doc_1', 'cabcd2', 0, 'too slow, surely?')

    await menuOf(1)
    expect(entry().find('[data-action="edit-post"]').exists()).toBe(false)
    await entry().find('[data-action="delete-post"]').trigger('click')
    expect(comments.deletePost).toHaveBeenCalledWith('doc_1', 'cabcd2', 1)
  })

  it('lists the resolved ones when asked, to reopen or delete', async () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-comment-entry="cdone1"]').exists()).toBe(false)
    await wrapper.find('[data-action="show-resolved"]').trigger('click')
    const done = () => wrapper.find('[data-comment-entry="cdone1"]')
    expect(done().attributes('data-state')).toBe('resolved')
    expect(done().find('[data-action="resolve-comment"]').exists()).toBe(false)

    comments.reopen.mockReturnValueOnce(false)
    await done().find('[data-action="reopen-comment"]').trigger('click')
    expect(comments.reopen).toHaveBeenCalledWith('doc_1', 'cdone1')
    expect(done().find('[data-notice="unplaced"]').exists()).toBe(true)

    // Only while it is so: its words back and the comment open, it is not said.
    const [group] = comments.groups.value
    const [first, ...rest] = group.resolved
    comments.groups.value = [
      { ...group, comments: [...group.comments, { ...first, state: 'open' }], resolved: rest },
    ]
    await nextTick()
    expect(done().attributes('data-state')).toBe('open')
    expect(done().find('[data-notice="unplaced"]').exists()).toBe(false)
    // Nor of one still resolved whose marker is back on its words.
    comments.groups.value = [{ ...group, resolved: [{ ...first, placed: true }, ...rest] }]
    await nextTick()
    expect(done().attributes('data-state')).toBe('resolved')
    expect(done().find('[data-notice="unplaced"]').exists()).toBe(false)
    comments.groups.value = [group]
    await nextTick()

    await done().find('[data-action="post-menu"]').trigger('click')
    await done().find('[data-action="delete-post"]').trigger('click')
    expect(comments.deletePost).toHaveBeenCalledWith('doc_1', 'cdone1', 0)
  })

  it('goes to a resolved comment that is on its words still, opening its document, and to no document for one that is not', async () => {
    comments.groups = ref([
      {
        ...GROUPS[0],
        resolved: [
          { ...listed('cdone2', 'still here', 'resolved', said('fixed')), placed: true },
          listed('cdone1', 'done', 'resolved', said('fixed')),
        ],
      },
    ])
    const wrapper = mountPanel()
    await wrapper.find('[data-action="show-resolved"]').trigger('click')

    await pickEntry(wrapper, 'cdone2')
    expect(comments.goTo).toHaveBeenCalledWith('doc_1', 'cdone2')
    expect(wrapper.emitted('open-document')).toEqual([['doc_1']])

    await pickEntry(wrapper, 'cdone1')
    expect(comments.goTo).toHaveBeenCalledWith('doc_1', 'cdone1')
    expect(wrapper.emitted('open-document')).toHaveLength(1)
  })

  it('takes nothing back with Mod-Z once a comment is deleted, there being nothing noted', async () => {
    comments.undo = vi.fn(() => false)
    const wrapper = mountPanel({}, { attachTo: document.body })
    const panel = wrapper.find('[data-comments-panel]')
    const entry = () => wrapper.find('[data-comment-entry="cabcd3"]')
    await entry().find('[data-action="post-menu"]').trigger('click')
    await entry().find('[data-action="delete-post"]').trigger('click')
    expect(comments.deletePost).toHaveBeenCalledWith('doc_2', 'cabcd3', 0)

    // The key is the panel's still, and says nothing when there is nothing to take back.
    expect(document.activeElement).toBe(panel.element)
    await panel.trigger('keydown', { key: 'z', metaKey: true })
    expect(comments.undo).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.p-toast-message')).toBeNull()
    wrapper.unmount()
  })

  it("writes a new comment in its place among its document's comments, and scrolls to it", async () => {
    const scrolled = vi.fn()
    window.HTMLElement.prototype.scrollIntoView = scrolled
    comments.draft = ref({ documentId: 'doc_1', passage: 'the old pier' })
    comments.groups = ref([{ ...GROUPS[0], draftAt: 1 }, GROUPS[1]])
    const wrapper = mountPanel()
    await flushPromises()

    const order = wrapper
      .findAll('[data-comments-document="doc_1"] [data-comment-entry]')
      .map(entry => entry.attributes('data-comment-entry'))
    expect(order).toEqual(['cabcd1', 'draft', 'cabcd2', 'cgone1'])
    expect(scrolled).toHaveBeenCalledWith({ block: 'center' })

    const draft = wrapper.find('[data-comment-entry="draft"]')
    expect(draft.find('[data-comment-passage]').text()).toBe('the old pier')
    await draft.find('[data-draft-field]').setValue('Which pier?')
    await draft.find('[data-draft-field]').trigger('keydown', { key: 'Enter' })
    expect(comments.addDraft).toHaveBeenCalledWith('Which pier?')

    await draft.find('[data-action="cancel-comment"]').trigger('click')
    expect(comments.cancelDraft).toHaveBeenCalled()
    delete window.HTMLElement.prototype.scrollIntoView
  })

  it('opens on the current comment, and keeps the current one in sight', async () => {
    /** @type {Array<string|null>} */
    const scrolledTo = []
    window.HTMLElement.prototype.scrollIntoView = function () {
      scrolledTo.push(this.getAttribute('data-comment-entry'))
    }
    comments.current = ref({ documentId: 'doc_1', id: 'cabcd2', seq: 1 })
    mountPanel()
    await flushPromises()
    expect(scrolledTo).toEqual(['cabcd2'])

    comments.current.value = { documentId: 'doc_2', id: 'cabcd3', seq: 2 }
    await flushPromises()
    expect(scrolledTo).toEqual(['cabcd2', 'cabcd3'])
    delete window.HTMLElement.prototype.scrollIntoView
  })

  it('lists a document with no comments yet while one is being written on it', () => {
    comments.draft = ref({ documentId: 'doc_3', passage: 'the old pier' })
    comments.groups = ref([
      ...GROUPS,
      { documentId: 'doc_3', path: 'Fresh', comments: [], stale: [], resolved: [], draftAt: 0 },
    ])
    const wrapper = mountPanel()
    expect(
      wrapper.find('[data-comments-document="doc_3"] [data-comment-entry="draft"]').exists()
    ).toBe(true)
  })

  it("gives the current comment's reply field the focus when a reply is asked for", async () => {
    comments.current = ref({ documentId: 'doc_1', id: 'cabcd2', seq: 1 })
    const wrapper = mount(CommentsPanel, {
      props: { storyId: 'story_1', documentId: 'doc_1' },
      attachTo: document.body,
      global: {
        plugins: [PrimeVue],
        directives: { tooltip: Tooltip },
        stubs: { ScrollPanel: { template: '<div><slot /></div>' } },
      },
    })
    comments.replyRequest.value++
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(
      wrapper.find('[data-comment-entry="cabcd2"] [data-reply-field]').element
    )
    wrapper.unmount()
  })

  it('says there are no open ones when the only ones are resolved', () => {
    comments.groups = ref([{ ...GROUPS[0], comments: [], stale: [] }])
    expect(mountPanel().find('[data-notice="no-comments"]').text()).toBe(
      'No open comments in this project.'
    )
  })

  it('marks the current comment', () => {
    comments.current = ref({ documentId: 'doc_1', id: 'cabcd2', seq: 1 })
    const wrapper = mountPanel()
    expect(wrapper.find('[data-comment-entry="cabcd2"]').classes()).toContain('ring-2')
    expect(wrapper.find('[data-comment-entry="cabcd1"]').classes()).not.toContain('ring-2')
  })
})
