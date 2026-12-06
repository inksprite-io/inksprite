import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { closeHistory, undo } from 'prosemirror-history'
import {
  useComments,
  forgetDone,
  commentDraft,
  currentComment,
  goToComment,
  leaveComment,
  startDraft,
  takeUpComment,
} from '@/composables/useComments'
import { draftRange, withDraft } from '@/editor/commentDraft.js'
import { useDocuments, clearDocumentInstances } from '@/composables/useDocuments'
import { useDocumentsStore } from '@/stores/documentsStore'
import { useEditor, clearEditor } from '@/composables/useEditor.js'
import { commentRanges } from '@/editor/comments.js'
import { parseMarkdown, serializeMarkdown } from '@/editor/markdown.js'
import { rootIdFor } from '@/stores/migrations/projectTree.js'

vi.mock('@/stores/db', () => ({
  default: {
    documents: {
      where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(async () => []) })) })),
      filter: vi.fn(() => ({ toArray: vi.fn(async () => []) })),
      bulkDelete: vi.fn(),
      bulkGet: vi.fn(async () => []),
      get: vi.fn(async () => undefined),
    },
    stories: { toArray: vi.fn(async () => []) },
  },
}))

vi.mock('@/stores/syncStore', () => ({
  useSyncStore: () => ({ trackChange: vi.fn(), trackDelete: vi.fn(), start: () => false }),
}))

const STORY = 'story_1'
const ROOT = rootIdFor(STORY)

const CHAPTER = 'We had a {==cold and narrow==}{>>cabcd1<<} attic.'

/** A post, as of a fixed time. */
const said = (text, author = 'writer') => ({ author, text, created: 1 })
const open = (quote, ...posts) => ({ status: 'open', quote, posts })
const resolved = (quote, ...posts) => ({ ...open(quote, ...posts), status: 'resolved' })

describe('useComments', () => {
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store

  const text = (title, content, comments, parentId = ROOT) =>
    store.createDocument({ storyId: STORY, parentId, type: 'text', title, content, comments })
  const chapter = () =>
    text('Chapter', CHAPTER, { cabcd1: open('cold and narrow', said('reword this')) })
  const thread = (documentId, id) => store.getDocument(documentId).comments?.[id]

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    clearEditor()
    store = useDocumentsStore()
    vi.clearAllMocks()
    await useDocuments(STORY).init()
    leaveComment(currentComment.value?.documentId ?? '')
    forgetDone()
  })

  it("lists each document's comments in the outline's order, and only those with any", () => {
    const notes = store.createDocument({
      storyId: STORY,
      parentId: ROOT,
      type: 'folder',
      title: 'Notes',
    })
    text('B chapter', 'And {==walked==}{>>cabcd2<<} on.', {
      cabcd2: open('walked', said('too slow?')),
    })
    chapter()
    text('C clean', 'Nothing flagged.')
    text(
      'Idea',
      'One {==thought==}{>>cabcd3<<}.',
      { cabcd3: open('thought', said('more')) },
      notes.id
    )

    const { groups } = useComments(STORY)

    expect(groups.value.map(group => [group.path, group.comments.map(c => c.id)])).toEqual([
      ['Notes/Idea', ['cabcd3']],
      ['B chapter', ['cabcd2']],
      ['Chapter', ['cabcd1']],
    ])
    expect(groups.value[2].comments[0]).toMatchObject({
      id: 'cabcd1',
      passage: 'cold and narrow',
      state: 'open',
      thread: { posts: [said('reword this')] },
    })
  })

  it('lists the stale and the resolved apart, and leaves out a marker with no thread', () => {
    text('Chapter', 'A {==b==}{>>cabcd1<<} and {==c==}{>>cnone1<<}.', {
      cabcd1: open('b', said('one')),
      cgone1: open('*old* words', said('two')),
      cdone1: resolved('done', said('three')),
    })
    const [group] = useComments(STORY).groups.value
    expect(group.comments.map(c => c.id)).toEqual(['cabcd1'])
    expect(group.stale).toMatchObject([{ id: 'cgone1', passage: 'old words', state: 'stale' }])
    expect(group.resolved).toMatchObject([{ id: 'cdone1', passage: 'done', state: 'resolved' }])
  })

  it('lists a resolved comment that is on its words still with the resolved, by how they read now', () => {
    text('Chapter', 'A {==b==}{>>cabcd1<<} and {==sea==}{>>cdone1<<}, {==d==}{>>cdone2<<}.', {
      cabcd1: open('b', said('one')),
      cdone2: resolved('d', said('later in the text')),
      cdone1: resolved('ocean', said('earlier in the text')),
      cdone0: resolved('gone', said('its words are gone')),
    })
    const [group] = useComments(STORY).groups.value
    expect(group.comments.map(c => c.id)).toEqual(['cabcd1'])
    // Those on the text first, in its order, then those that are not.
    expect(group.resolved.map(c => [c.id, c.passage, c.state])).toEqual([
      ['cdone1', 'sea', 'resolved'],
      ['cdone2', 'd', 'resolved'],
      ['cdone0', 'gone', 'resolved'],
    ])
    // Which of them has a place in the text to be shown at.
    expect(group.resolved.map(c => !!c.placed)).toEqual([true, true, false])
  })

  it('leaves out a marker whose id is the name of an inherited property', () => {
    const document = text('Chapter', 'A {==b==}{>>cabcd1<<} and {==c==}{>>constructor<<}.', {
      cabcd1: open('b', said('one')),
    })
    const comments = useComments(STORY)
    expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
    expect(comments.threadOf(document.id, 'constructor')).toBeNull()
  })

  it('follows a document open in the editor as it changes', () => {
    const document = text('Chapter', 'Nothing yet.', { cabcd9: open('Nothing', said('hm')) })
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    const { groups } = useComments(STORY)
    expect(groups.value[0].comments).toEqual([])
    expect(groups.value[0].stale.map(c => c.id)).toEqual(['cabcd9'])

    const type = state.schema.marks.comment
    editor.dispatch(document.id, state.tr.addMark(1, 8, type.create({ id: 'cabcd9' })))

    expect(groups.value[0].comments).toMatchObject([{ id: 'cabcd9', passage: 'Nothing' }])
  })

  it('resolves a comment in a closed document: its thread resolved, its text as it was', () => {
    const document = chapter()
    const { groups, resolve } = useComments(STORY)
    goToComment(document.id, 'cabcd1')

    resolve(document.id, 'cabcd1')

    // Its marker stays on its words, so opening it again has nothing to look for.
    expect(store.getDocument(document.id).content).toBe(CHAPTER)
    expect(thread(document.id, 'cabcd1').status).toBe('resolved')
    expect(groups.value[0].comments).toEqual([])
    expect(groups.value[0].resolved.map(c => c.id)).toEqual(['cabcd1'])
    expect(currentComment.value).toBeNull()
    // Resolved already: nothing to do, and nothing noted to take back.
    expect(resolve(document.id, 'cabcd1')).toBe(false)
  })

  it('resolves a comment in an open document without changing it, and a save keeps it resolved', () => {
    const document = chapter()
    const editor = useEditor()
    editor.open(document.id, document.content)
    const { groups, resolve } = useComments(STORY)
    const before = editor.stateOf(document.id)

    resolve(document.id, 'cabcd1')

    const after = editor.stateOf(document.id)
    expect(after.doc.eq(before.doc)).toBe(true)
    expect(after.selection.eq(before.selection)).toBe(true)
    expect(commentRanges(after.doc).map(range => range.id)).toEqual(['cabcd1'])
    expect(groups.value[0].comments).toEqual([])
    expect(groups.value[0].resolved.map(c => c.id)).toEqual(['cabcd1'])
    // Not a change to the text, so the text's own undo has nothing of it.
    expect(undo(after)).toBe(false)

    // Typed in and saved, marker and all: resolved still, by its words as they read.
    editor.dispatch(document.id, after.tr.insertText(' very', 14))
    editor.flush(document.id)
    expect(store.getDocument(document.id).content).toBe(
      'We had a {==cold very and narrow==}{>>cabcd1<<} attic.'
    )
    expect(thread(document.id, 'cabcd1')).toMatchObject({
      status: 'resolved',
      quote: 'cold very and narrow',
    })
    expect(groups.value[0].resolved.map(c => c.passage)).toEqual(['cold very and narrow'])
  })

  it('resolves one of two overlapping comments, the other open on its words', () => {
    const content =
      'We had a {==cold {==and narrow==}{>>cabcd2<<}==}{>>cabcd1<<}{== attic==}{>>cabcd2<<}.'
    const document = text('Chapter', content, {
      cabcd1: open('cold and narrow', said('reword this')),
      cabcd2: open('and narrow attic', said('which attic?')),
    })
    const editor = useEditor()
    editor.open(document.id, document.content)
    const { groups, resolve } = useComments(STORY)

    resolve(document.id, 'cabcd1')

    expect(groups.value[0].comments.map(c => [c.id, c.passage])).toEqual([
      ['cabcd2', 'and narrow attic'],
    ])
    expect(groups.value[0].resolved.map(c => [c.id, c.passage])).toEqual([
      ['cabcd1', 'cold and narrow'],
    ])
    editor.flush(document.id)
    expect(store.getDocument(document.id).content).toBe(content)
  })

  describe('suggestions', () => {
    const SUGGESTED =
      'We had a {==cold and narrow==}{>>cabcd1<<} attic, {--damp--}{>>sabcd1<<}{++dry++}{>>sabcd1<<} and dark.'
    const pending = (quote, text, posts = []) => ({
      status: 'open',
      quote,
      posts,
      suggestion: { text, created: 1, chat: 'chat_1' },
    })
    const suggested = () =>
      text('Chapter', SUGGESTED, {
        cabcd1: open('cold and narrow', said('reword this')),
        sabcd1: pending('damp', 'dry'),
      })

    it('lists one among the comments in the order of the text, with its change', () => {
      suggested()
      const [group] = useComments(STORY).groups.value
      expect(group.comments.map(c => [c.id, c.change ?? null])).toEqual([
        ['cabcd1', null],
        ['sabcd1', { out: 'damp', in: 'dry' }],
      ])
      expect(group.stale).toEqual([])
    })

    it('accepts one in a closed document, keeping its thread settled, and says when', () => {
      const document = suggested()
      const { groups, accept } = useComments(STORY)

      accept(document.id, 'sabcd1')

      expect(store.getDocument(document.id).content).toBe(
        'We had a {==cold and narrow==}{>>cabcd1<<} attic, dry and dark.'
      )
      expect(thread(document.id, 'sabcd1')).toMatchObject({
        status: 'resolved',
        suggestion: { settled: 'accepted', settledAt: expect.any(Number) },
      })
      expect(groups.value[0].resolved).toMatchObject([
        { id: 'sabcd1', state: 'resolved', change: { out: 'damp', in: 'dry' } },
      ])
    })

    it('resolves a comment whose passage accepting takes out, and rejecting none', () => {
      const document = text('Chapter', 'A {--{==cold==}{>>cabcd1<<} --}{>>sabcd1<<}night.', {
        cabcd1: open('cold', said('why cold?')),
        sabcd1: pending('cold ', ''),
      })
      useComments(STORY).accept(document.id, 'sabcd1')
      expect(store.getDocument(document.id).content).toBe('A night.')
      expect(thread(document.id, 'cabcd1').status).toBe('resolved')
    })

    it('opens that comment again when the accept is undone in the text, as the suggestion is', () => {
      const WAITING = 'A {--{==cold==}{>>cabcd1<<} --}{>>sabcd1<<}night.'
      const document = text('Chapter', WAITING, {
        cabcd1: open('cold', said('why cold?')),
        sabcd1: pending('cold ', ''),
      })
      const editor = useEditor()
      editor.open(document.id, document.content)
      const comments = useComments(STORY)
      const waiting = editor.markdown(document.id)

      comments.accept(document.id, 'sabcd1')
      editor.flush(document.id)
      // Resolved with its words, and not where it stands.
      expect(thread(document.id, 'cabcd1')).toMatchObject({ status: 'resolved', gone: true })
      expect(comments.groups.value[0].resolved.map(c => c.id)).toContain('cabcd1')

      // Mod-Z in the text.
      expect(undo(editor.stateOf(document.id), tr => editor.dispatch(document.id, tr))).toBe(true)
      expect(editor.markdown(document.id)).toBe(waiting)
      // At once in the list, before anything is saved.
      const [group] = comments.groups.value
      expect(group.comments.map(c => [c.id, c.state])).toEqual([
        ['cabcd1', 'open'],
        ['sabcd1', 'open'],
      ])
      expect(group.resolved).toEqual([])

      // And on the row with the save.
      editor.flush(document.id)
      expect(thread(document.id, 'cabcd1').status).toBe('open')
      expect('gone' in thread(document.id, 'cabcd1')).toBe(false)
      expect(thread(document.id, 'sabcd1').status).toBe('open')
    })

    it('leaves a comment resolved by hand resolved when an accept over its words is undone in the text', () => {
      const document = text('Chapter', 'A {--{==cold==}{>>cabcd1<<} --}{>>sabcd1<<}night.', {
        cabcd1: open('cold', said('why cold?')),
        sabcd1: pending('cold ', ''),
      })
      const editor = useEditor()
      editor.open(document.id, document.content)
      const comments = useComments(STORY)

      comments.resolve(document.id, 'cabcd1')
      comments.accept(document.id, 'sabcd1')
      editor.flush(document.id)
      // Resolved before its words went, and not because they did.
      expect('gone' in thread(document.id, 'cabcd1')).toBe(false)

      undo(editor.stateOf(document.id), tr => editor.dispatch(document.id, tr))
      editor.flush(document.id)

      expect(thread(document.id, 'cabcd1').status).toBe('resolved')
      expect(thread(document.id, 'sabcd1').status).toBe('open')
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['sabcd1'])
    })

    it('resolves a comment that shows as open while its row has yet to say so', () => {
      // As a merge of two devices can leave it, and as it is between an undo
      // and the save: resolved with its words, which are in the text.
      const document = text('Chapter', 'A {==cold==}{>>cabcd1<<} night.', {
        cabcd1: open('cold', said('why cold?')),
      })
      store.updateDocument(document.id, {
        comments: {
          cabcd1: { ...open('cold', said('why cold?')), status: 'resolved', gone: true },
        },
      })
      const comments = useComments(STORY)
      expect(comments.groups.value[0].comments.map(c => [c.id, c.state])).toEqual([
        ['cabcd1', 'open'],
      ])

      expect(comments.resolve(document.id, 'cabcd1')).toBe(true)

      expect(thread(document.id, 'cabcd1').status).toBe('resolved')
      expect('gone' in thread(document.id, 'cabcd1')).toBe(false)
      expect(comments.groups.value[0].comments).toEqual([])
      // Resolved where it stands, it is resolved already.
      expect(comments.resolve(document.id, 'cabcd1')).toBe(false)
    })

    it("lists a comment resolved with its words by the words, not a suggestion's markup", () => {
      // As an accept leaves it: the quote kept as the text had it, the
      // suggestion's half and all.
      text('Chapter', 'They said it was inedible.', {
        cabcd1: {
          ...open('{--too sour--}{>>sabcd1<<}', said('echo this')),
          status: 'resolved',
          gone: true,
        },
      })
      const comments = useComments(STORY)

      expect(comments.groups.value[0].resolved.map(c => c.passage)).toEqual(['too sour'])
    })

    it('has nothing to resolve in one resolved with its words while they are out of the text', () => {
      const document = text('Chapter', 'A night.', {
        cabcd1: { ...open('cold', said('why cold?')), status: 'resolved', gone: true },
      })
      const comments = useComments(STORY)

      expect(comments.resolve(document.id, 'cabcd1')).toBe(false)

      // Still to be opened when its words come back.
      expect(thread(document.id, 'cabcd1')).toMatchObject({ status: 'resolved', gone: true })
    })

    it('leaves a comment resolved by hand as it is when its words come back', () => {
      const document = text('Chapter', 'A {==cold==}{>>cabcd1<<} night.', {
        cabcd1: open('cold', said('why cold?')),
      })
      const editor = useEditor()
      const state = editor.open(document.id, document.content)
      const comments = useComments(STORY)

      comments.resolve(document.id, 'cabcd1')
      expect('gone' in thread(document.id, 'cabcd1')).toBe(false)
      // Its words deleted, and the delete undone.
      editor.dispatch(document.id, closeHistory(state.tr).delete(3, 7))
      editor.flush(document.id)
      undo(editor.stateOf(document.id), tr => editor.dispatch(document.id, tr))
      editor.flush(document.id)

      expect(store.getDocument(document.id).content).toBe('A {==cold==}{>>cabcd1<<} night.')
      expect(thread(document.id, 'cabcd1').status).toBe('resolved')
      expect(comments.groups.value[0].comments).toEqual([])
    })

    it('resolves nothing for a marker accepting takes out whose id is the name of an inherited property', () => {
      const document = text('Chapter', 'A {--{==cold==}{>>constructor<<} --}{>>sabcd1<<}night.', {
        sabcd1: pending('cold ', ''),
      })
      useComments(STORY).accept(document.id, 'sabcd1')
      expect(store.getDocument(document.id).content).toBe('A night.')
      expect(Object.keys(store.getDocument(document.id).comments)).toEqual(['sabcd1'])
    })

    it('rejects one in an open document as a change to it, which undoing opens again', () => {
      const document = suggested()
      const editor = useEditor()
      editor.open(document.id, document.content)
      const { groups, reject } = useComments(STORY)

      reject(document.id, 'sabcd1')

      const after = editor.stateOf(document.id)
      expect(after.doc.textContent).toBe('We had a cold and narrow attic, damp and dark.')
      expect(groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
      editor.flush(document.id)
      expect(thread(document.id, 'sabcd1').suggestion.settled).toBe('rejected')

      undo(after, tr => editor.dispatch(document.id, tr))
      expect(groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1', 'sabcd1'])
      editor.flush(document.id)
      expect(thread(document.id, 'sabcd1')).toEqual(pending('damp', 'dry'))
    })

    it('takes one accepted in an open document back as undoing there would, and does it again', () => {
      const document = suggested()
      const editor = useEditor()
      editor.open(document.id, document.content)
      const comments = useComments(STORY)
      const ACCEPTED = 'We had a {==cold and narrow==}{>>cabcd1<<} attic, dry and dark.'

      comments.accept(document.id, 'sabcd1')
      expect(editor.markdown(document.id)).toBe(ACCEPTED)

      expect(comments.undo()).toBe(true)
      expect(editor.markdown(document.id)).toBe(SUGGESTED)
      expect(thread(document.id, 'sabcd1')).toEqual(pending('damp', 'dry'))
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1', 'sabcd1'])
      // The step the editor's own undo would have taken: there is none before it.
      expect(undo(editor.stateOf(document.id))).toBe(false)

      expect(comments.redo()).toBe(true)
      expect(editor.markdown(document.id)).toBe(ACCEPTED)
      expect(thread(document.id, 'sabcd1').suggestion.settled).toBe('accepted')
      expect(comments.redo()).toBe(false)

      expect(comments.undo()).toBe(true)
      editor.flush(document.id)
      expect(store.getDocument(document.id).content).toBe(SUGGESTED)
      expect(thread(document.id, 'sabcd1')).toEqual(pending('damp', 'dry'))
      expect(comments.undo()).toBe(false)
    })

    it('takes back two accepted in turn, and none once a change lies between', () => {
      const TWO =
        'A {--cold--}{>>sabcd1<<}{++warm++}{>>sabcd1<<} night, {++very ++}{>>sabcd2<<}dark.'
      const document = text('Chapter', TWO, {
        sabcd1: pending('cold', 'warm'),
        sabcd2: pending('', 'very '),
      })
      const editor = useEditor()
      editor.open(document.id, document.content)
      const comments = useComments(STORY)

      comments.accept(document.id, 'sabcd1')
      comments.accept(document.id, 'sabcd2')
      expect(comments.undo()).toBe(true)
      expect(comments.undo()).toBe(true)
      expect(editor.markdown(document.id)).toBe(TWO)

      comments.accept(document.id, 'sabcd1')
      // Typed and deleted again: the text reads as the accept left it, and
      // the step undoing would take is the deleting.
      const end = () => editor.stateOf(document.id).doc.content.size - 1
      editor.dispatch(document.id, editor.stateOf(document.id).tr.insertText('!', end()))
      editor.dispatch(
        document.id,
        closeHistory(editor.stateOf(document.id).tr.delete(end() - 1, end()))
      )
      expect(comments.undo()).toBe(false)
      expect(editor.markdown(document.id)).toBe('A warm night, {++very ++}{>>sabcd2<<}dark.')
    })

    it('takes one accepted in a closed document back by putting back what it said', () => {
      const CUT = 'A {--{==cold==}{>>cabcd1<<} --}{>>sabcd1<<}night.'
      const document = text('Chapter', CUT, {
        cabcd1: open('cold', said('why cold?')),
        sabcd1: pending('cold ', ''),
      })
      const comments = useComments(STORY)

      comments.accept(document.id, 'sabcd1')
      expect(thread(document.id, 'cabcd1').status).toBe('resolved')

      expect(comments.undo()).toBe(true)
      // As the store keeps any text, in the editor's markup.
      expect(store.getDocument(document.id).content).toBe(serializeMarkdown(parseMarkdown(CUT)))
      expect(thread(document.id, 'sabcd1')).toEqual(pending('cold ', ''))
      expect(thread(document.id, 'cabcd1').status).toBe('open')
    })

    it('leaves one the text has changed around since, and takes back what came before', () => {
      const first = suggested()
      const second = text('Two', 'A {++cold ++}{>>sabcd2<<}night.', {
        sabcd2: pending('', 'cold '),
      })
      const editor = useEditor()
      editor.open(second.id, second.content)
      const comments = useComments(STORY)
      comments.accept(first.id, 'sabcd1')
      comments.accept(second.id, 'sabcd2')
      const typed = editor.stateOf(second.id)
      editor.dispatch(second.id, typed.tr.insertText('!', typed.doc.content.size - 1))

      expect(comments.undo()).toBe(true)
      expect(editor.markdown(second.id)).toBe('A cold night.!')
      expect(store.getDocument(first.id).content).toBe(SUGGESTED)
      expect(comments.undo()).toBe(false)
    })

    it('deletes any post of one alone, the first too, and leaves the suggestion', () => {
      const document = text('Chapter', SUGGESTED, {
        cabcd1: open('cold and narrow', said('reword this')),
        sabcd1: pending('damp', 'dry', [said('Drier.', 'model')]),
      })
      useComments(STORY).deletePost(document.id, 'sabcd1', 0)
      expect(thread(document.id, 'sabcd1').posts).toEqual([])
      expect(store.getDocument(document.id).content).toBe(SUGGESTED)
    })
  })

  it("answers a comment, and changes any of the writer's posts, never the model's", () => {
    const document = chapter()
    const { reply, editPost } = useComments(STORY)

    reply(document.id, 'cabcd1', '  and the  tense ')
    expect(thread(document.id, 'cabcd1').posts.map(p => [p.author, p.text])).toEqual([
      ['writer', 'reword this'],
      ['writer', 'and the tense'],
    ])

    const posts = thread(document.id, 'cabcd1').posts
    store.updateDocument(document.id, {
      comments: {
        cabcd1: { ...thread(document.id, 'cabcd1'), posts: [...posts, said('Done.', 'model')] },
      },
    })

    editPost(document.id, 'cabcd1', 0, 'reword this, please')
    const after = thread(document.id, 'cabcd1').posts
    expect(after[0]).toMatchObject({
      author: 'writer',
      text: 'reword this, please',
      created: 1,
      edited: expect.any(Number),
    })
    expect(after.map(post => post.text)).toEqual(['reword this, please', 'and the tense', 'Done.'])

    editPost(document.id, 'cabcd1', 2, 'not mine to change')
    expect(thread(document.id, 'cabcd1').posts[2].text).toBe('Done.')
  })

  it('deletes a reply alone, and the comment whole by its first post', () => {
    const document = text('Chapter', CHAPTER, {
      cabcd1: open('cold and narrow', said('reword this'), said('Done.', 'model'), said('Thanks.')),
    })
    const { deletePost } = useComments(STORY)

    deletePost(document.id, 'cabcd1', 1)
    expect(thread(document.id, 'cabcd1').posts.map(post => post.text)).toEqual([
      'reword this',
      'Thanks.',
    ])

    deletePost(document.id, 'cabcd1', 0)
    expect(store.getDocument(document.id).comments).toBeUndefined()
    expect(store.getDocument(document.id).content).toBe('We had a cold and narrow attic.')
  })

  it('deletes a comment in an open document outside the undo history', () => {
    const document = chapter()
    const editor = useEditor()
    editor.open(document.id, document.content)
    const { remove } = useComments(STORY)

    remove(document.id, 'cabcd1')

    const after = editor.stateOf(document.id)
    expect(commentRanges(after.doc)).toEqual([])
    expect(store.getDocument(document.id).comments).toBeUndefined()
    // Nothing for undo to bring back: its thread is gone.
    expect(undo(after)).toBe(false)
  })

  it('takes back a resolve by opening the comment again, and does it again', () => {
    const document = chapter()
    const editor = useEditor()
    editor.open(document.id, document.content)
    const comments = useComments(STORY)
    const { doc } = editor.stateOf(document.id)

    comments.resolve(document.id, 'cabcd1')
    expect(comments.undo()).toBe(true)
    expect(thread(document.id, 'cabcd1').status).toBe('open')
    expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])

    expect(comments.redo()).toBe(true)
    expect(thread(document.id, 'cabcd1').status).toBe('resolved')
    expect(comments.undo()).toBe(true)

    // And a reopen, by resolving it again.
    comments.resolve(document.id, 'cabcd1')
    comments.reopen(document.id, 'cabcd1')
    expect(comments.undo()).toBe(true)
    expect(thread(document.id, 'cabcd1').status).toBe('resolved')

    // None of it changed the text, or left anything in its history.
    expect(editor.stateOf(document.id).doc.eq(doc)).toBe(true)
    expect(undo(editor.stateOf(document.id))).toBe(false)
  })

  it('deletes a comment for good: nothing takes it back, nor what was done before it', () => {
    const document = text('Chapter', CHAPTER, {
      cabcd1: open('cold and narrow', said('reword this')),
    })
    const other = text('Two', 'She {==ran==}{>>cabcd2<<}.', { cabcd2: open('ran', said('x')) })
    const editor = useEditor()
    editor.open(document.id, document.content)
    const comments = useComments(STORY)

    comments.reply(other.id, 'cabcd2', 'and then?')
    comments.remove(document.id, 'cabcd1')

    expect(commentRanges(editor.stateOf(document.id).doc)).toEqual([])
    expect(store.getDocument(document.id).comments).toBeUndefined()
    // Mod-Z does not pass over the delete to take the reply back.
    expect(comments.undo()).toBe(false)
    expect(comments.redo()).toBe(false)
    expect(thread(other.id, 'cabcd2').posts.map(post => post.text)).toEqual(['x', 'and then?'])
    expect(undo(editor.stateOf(document.id))).toBe(false)

    // By its first post too, in a document that is not open.
    comments.deletePost(other.id, 'cabcd2', 0)
    expect(store.getDocument(other.id).content).toBe('She ran.')
    expect(store.getDocument(other.id).comments).toBeUndefined()
    expect(comments.undo()).toBe(false)

    // In another project, what was done is still there to take back.
    expect(comments.remove(document.id, 'cabcd1')).toBe(false)
  })

  it('resolves, reopens and deletes a comment whose own id is the name of an inherited property', () => {
    const document = text('Chapter', 'A {==cold==}{>>constructor<<} attic.', {
      constructor: open('cold', said('why cold?')),
    })
    const comments = useComments(STORY)

    comments.resolve(document.id, 'constructor')
    expect(comments.threadOf(document.id, 'constructor').status).toBe('resolved')
    expect(comments.undo()).toBe(true)
    expect(comments.threadOf(document.id, 'constructor')).toMatchObject(
      open('cold', said('why cold?'))
    )

    comments.remove(document.id, 'constructor')
    expect(store.getDocument(document.id).content).toBe('A cold attic.')
    expect(store.getDocument(document.id).comments).toBeUndefined()
  })

  describe('a resolved comment keeps its place', () => {
    /** The chapter open in the editor. @param {string} [content] */
    const opened = (content = CHAPTER) => {
      const document = text('Chapter', content, {
        cabcd1: open('cold and narrow', said('reword this')),
      })
      const editor = useEditor()
      editor.open(document.id, document.content)
      /** The words its marker is on, a run to each paragraph. */
      const on = () => {
        const { doc } = editor.stateOf(document.id)
        return commentRanges(doc)
          .filter(range => range.id === 'cabcd1')
          .map(range => doc.textBetween(range.from, range.to))
      }
      return { document, editor, on }
    }

    it('opens again on its own words, wherever edits have taken them, changing no text', () => {
      const { document, editor, on } = opened(`${CHAPTER}\n\nWe had a cold and narrow attic.`)
      const comments = useComments(STORY)
      comments.resolve(document.id, 'cabcd1')
      // A paragraph put in above, a word beside it, and a space typed last,
      // which the text's Markdown does not hold.
      const state = editor.stateOf(document.id)
      editor.dispatch(document.id, state.tr.insertText('Before all that, ', 1))
      const end = editor.stateOf(document.id).doc.content.size - 1
      editor.dispatch(document.id, editor.stateOf(document.id).tr.insertText(' ', end))
      const typed = editor.stateOf(document.id).doc

      expect(comments.reopen(document.id, 'cabcd1')).toBe(true)

      // Of two sentences the same word for word, its own.
      expect(on()).toEqual(['cold and narrow'])
      expect(editor.markdown(document.id).startsWith('Before all that, We had a {==cold')).toBe(
        true
      )
      expect(editor.stateOf(document.id).doc.eq(typed)).toBe(true)
      expect(thread(document.id, 'cabcd1').status).toBe('open')
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
    })

    it('opens again on a passage that runs over two paragraphs', () => {
      const { document, on } = opened(
        'We had a {==cold and narrow==}{>>cabcd1<<}\n\n{==attic==}{>>cabcd1<<} for a year.'
      )
      const comments = useComments(STORY)
      comments.resolve(document.id, 'cabcd1')

      expect(comments.reopen(document.id, 'cabcd1')).toBe(true)

      expect(on()).toEqual(['cold and narrow', 'attic'])
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
    })

    it('goes with its words when they are deleted, and comes back with them', () => {
      const { document, editor, on } = opened()
      const comments = useComments(STORY)
      comments.resolve(document.id, 'cabcd1')
      const [range] = commentRanges(editor.stateOf(document.id).doc)
      editor.dispatch(document.id, editor.stateOf(document.id).tr.delete(range.from, range.to))

      // Its words are gone: there is nothing to open it on.
      expect(comments.reopen(document.id, 'cabcd1')).toBe(false)
      expect(thread(document.id, 'cabcd1').status).toBe('resolved')

      // Mod-Z in the text puts them back, its marker with them.
      undo(editor.stateOf(document.id), tr => editor.dispatch(document.id, tr))
      expect(on()).toEqual(['cold and narrow'])
      expect(comments.reopen(document.id, 'cabcd1')).toBe(true)
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
    })

    it('is open and without its words where a resolve is taken back after they went', () => {
      const { document, editor } = opened()
      const comments = useComments(STORY)
      comments.resolve(document.id, 'cabcd1')
      const [range] = commentRanges(editor.stateOf(document.id).doc)
      editor.dispatch(document.id, editor.stateOf(document.id).tr.delete(range.from, range.to))

      expect(comments.undo()).toBe(true)

      expect(thread(document.id, 'cabcd1').status).toBe('open')
      expect(comments.groups.value[0].stale.map(c => c.id)).toEqual(['cabcd1'])
      // And on them again once the text's own undo brings them back.
      undo(editor.stateOf(document.id), tr => editor.dispatch(document.id, tr))
      expect(comments.groups.value[0].comments.map(c => c.id)).toEqual(['cabcd1'])
      expect(comments.groups.value[0].stale).toEqual([])
    })
  })

  it('takes back a reply while the thread says what it left it saying, in its project only', () => {
    const document = chapter()
    const comments = useComments(STORY)
    const texts = () => thread(document.id, 'cabcd1').posts.map(post => post.text)

    comments.reply(document.id, 'cabcd1', 'and the tense')
    expect(useComments('story_2').undo()).toBe(false)
    expect(comments.undo()).toBe(true)
    expect(texts()).toEqual(['reword this'])
    expect(comments.redo()).toBe(true)
    expect(texts()).toEqual(['reword this', 'and the tense'])

    store.updateDocument(document.id, {
      comments: {
        cabcd1: {
          ...thread(document.id, 'cabcd1'),
          posts: [...thread(document.id, 'cabcd1').posts, said('Done.', 'model')],
        },
      },
    })
    expect(comments.undo()).toBe(false)
    expect(texts()).toEqual(['reword this', 'and the tense', 'Done.'])
  })

  it('reopens a comment resolved before markers were kept, by finding its words, closed or open', () => {
    const document = text('Chapter', 'We had a cold and narrow attic.', {
      cabcd1: { ...resolved('cold and narrow', said('reword this')), before: 'We had a ' },
    })
    const { reopen } = useComments(STORY)
    expect(reopen(document.id, 'cabcd1')).toBe(true)
    expect(store.getDocument(document.id).content).toBe(CHAPTER)
    expect(thread(document.id, 'cabcd1').status).toBe('open')

    const second = text('Two', 'She ran.', { cabcd2: resolved('ran', said('x')) })
    const editor = useEditor()
    editor.open(second.id, second.content)
    expect(reopen(second.id, 'cabcd2')).toBe(true)
    expect(commentRanges(editor.stateOf(second.id).doc).map(range => range.id)).toEqual(['cabcd2'])
  })

  it('leaves a comment resolved whose words are gone, and deletes one for good', () => {
    const document = text('Chapter', 'Nothing like it.', { cabcd1: resolved('cold', said('x')) })
    const { reopen, remove } = useComments(STORY)
    expect(reopen(document.id, 'cabcd1')).toBe(false)
    expect(thread(document.id, 'cabcd1').status).toBe('resolved')
    remove(document.id, 'cabcd1')
    expect(store.getDocument(document.id).comments).toBeUndefined()
    expect(store.getDocument(document.id).content).toBe('Nothing like it.')
  })

  it('makes a new comment begun in the editor on the passage it holds, and makes it current', () => {
    const document = text('Chapter', 'We had a cold and narrow attic.')
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    // "cold", which the editor keeps while the comment is written.
    editor.dispatch(document.id, withDraft(state.tr, { from: 10, to: 14 }))
    startDraft(document.id, 'cold')
    const { groups, addDraft } = useComments(STORY)
    // A document with no comments yet is listed while one is being written.
    expect(groups.value.map(group => group.documentId)).toEqual([document.id])

    // Typing before it moves it.
    editor.dispatch(document.id, editor.stateOf(document.id).tr.insertText('So ', 1))
    const id = addDraft('Too cold?')

    expect(commentDraft.value).toBe(null)
    const after = editor.stateOf(document.id)
    expect(draftRange(after)).toBe(null)
    const [range] = commentRanges(after.doc)
    expect(range.id).toBe(id)
    expect(after.doc.textBetween(range.from, range.to)).toBe('cold')
    expect(thread(document.id, id).posts).toMatchObject([{ author: 'writer', text: 'Too cold?' }])
    expect(currentComment.value).toMatchObject({ documentId: document.id, id })
    // Undo takes back the typing, and leaves the comment.
    let undone = after
    undo(after, tr => {
      undone = after.apply(tr)
    })
    expect(undone.doc.textContent).toBe('We had a cold and narrow attic.')
    expect(commentRanges(undone.doc).map(each => each.id)).toEqual([id])
  })

  it('makes a new comment on words in a code block, which carry its marker', () => {
    const document = text('Prompt', '```\nYou are an AI agent.\n```')
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    const at = 1 + 'You are an '.length
    editor.dispatch(document.id, withDraft(state.tr, { from: at, to: at + 'AI agent'.length }))
    startDraft(document.id, 'AI agent')

    const id = useComments(STORY).addDraft('Say what kind.')

    const after = editor.stateOf(document.id)
    const [range] = commentRanges(after.doc)
    expect(range.id).toBe(id)
    expect(after.doc.textBetween(range.from, range.to)).toBe('AI agent')
    expect(serializeMarkdown(after.doc)).toBe(
      '```\nYou are an {==AI agent==}{>>' + id + '<<}.\n```'
    )
    expect(thread(document.id, id).quote).toBe('AI agent')
  })

  it('makes no comment on a passage with nothing to carry its marker', () => {
    const document = text('Chapter', 'One.\n\nTwo.')
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    // From the end of one paragraph to the start of the next.
    editor.dispatch(document.id, withDraft(state.tr, { from: 5, to: 7 }))
    startDraft(document.id, '')

    expect(useComments(STORY).addDraft('On nothing.')).toBe(null)

    expect(store.getDocument(document.id).comments).toBeUndefined()
    expect(commentDraft.value).toBe(null)
    expect(draftRange(editor.stateOf(document.id))).toBe(null)
  })

  it('keeps a preview tab its document was commented in, as writing in it does', () => {
    const document = text('Chapter', 'We had a cold and narrow attic.')
    const api = useDocuments(STORY)
    api.open(document.id, { preview: true })
    expect(api.tabs.value.preview).toBe(document.id)
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    editor.dispatch(document.id, withDraft(state.tr, { from: 10, to: 14 }))
    startDraft(document.id, 'cold')

    useComments(STORY).addDraft('Too cold?')

    expect(api.tabs.value.preview).toBe(null)
    expect(api.tabs.value.open).toContain(document.id)
  })

  it('places a new comment among the open ones by where its passage is', () => {
    const document = text('Chapter', 'A {==b==}{>>cabcd1<<} c d {==e==}{>>cabcd2<<} f.', {
      cabcd1: open('b', said('one')),
      cabcd2: open('e', said('two')),
    })
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    const { groups } = useComments(STORY)
    expect(groups.value[0].draftAt).toBe(null)

    // "d", between the two.
    const at = state.doc.textContent.indexOf('d') + 1
    editor.dispatch(document.id, withDraft(state.tr, { from: at, to: at + 1 }))
    startDraft(document.id, 'd')
    expect(groups.value[0].draftAt).toBe(1)

    // "A", before both.
    const now = editor.stateOf(document.id)
    editor.dispatch(document.id, withDraft(now.tr, { from: 1, to: 2 }))
    startDraft(document.id, 'A')
    expect(groups.value[0].draftAt).toBe(0)
  })

  it('drops a new comment, its passage let go in the editor', () => {
    const document = text('Chapter', 'We had a cold and narrow attic.')
    const editor = useEditor()
    const state = editor.open(document.id, document.content)
    editor.dispatch(document.id, withDraft(state.tr, { from: 10, to: 14 }))
    startDraft(document.id, 'cold')

    useComments(STORY).cancelDraft()

    expect(commentDraft.value).toBe(null)
    expect(draftRange(editor.stateOf(document.id))).toBe(null)
  })

  it('does nothing for a comment that is not there', () => {
    const document = chapter()
    goToComment(document.id, 'cabcd1')
    useComments(STORY).resolve(document.id, 'cnope1')
    expect(store.getDocument(document.id).content).toBe(CHAPTER)
    expect(currentComment.value).toMatchObject({ id: 'cabcd1' })
  })

  it('keeps one current comment, asked again each time it is gone to', () => {
    goToComment('doc_1', 'cabcd1')
    const first = currentComment.value
    goToComment('doc_1', 'cabcd1')

    expect(currentComment.value).toMatchObject({ documentId: 'doc_1', id: 'cabcd1' })
    expect(currentComment.value.seq).toBeGreaterThan(first.seq)

    leaveComment('doc_2')
    expect(currentComment.value).not.toBeNull()
    leaveComment('doc_1')
    expect(currentComment.value).toBeNull()
  })

  it('has a going taken up once, by a view on its document', () => {
    goToComment('doc_1', 'cabcd1')

    expect(takeUpComment('doc_2')).toBeNull()
    expect(takeUpComment('doc_1')).toMatchObject({ id: 'cabcd1' })
    // A view opening on the tab again later is left where the writer was.
    expect(takeUpComment('doc_1')).toBeNull()

    goToComment('doc_1', 'cabcd1')
    expect(takeUpComment('doc_1')).toMatchObject({ id: 'cabcd1' })
  })
})
