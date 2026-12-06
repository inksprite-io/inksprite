import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import {
  documentLocator,
  executeAddComment,
  executeAppendDocument,
  executeCreateDocument,
  executeEditDocument,
  executeReadDocument,
  executeReplyComment,
  executeResolveComment,
  executeUpdateDocument,
  projectOverview,
  readNotes,
} from '@/ai/tools/documents/index.js'
import { changedSinceRead } from '@/ai/context/reads.js'
import { useDocumentsStore } from '@/stores/documentsStore'
import { clearDocumentInstances } from '@/composables/useDocuments'
import { useEditor } from '@/composables/useEditor.js'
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

const TOOLS = {
  read_document: executeReadDocument,
  append_document: executeAppendDocument,
  edit_document: executeEditDocument,
  update_document: executeUpdateDocument,
  create_document: executeCreateDocument,
  add_comment: executeAddComment,
  reply_comment: executeReplyComment,
  resolve_comment: executeResolveComment,
}

/**
 * What the project block lists as changed after the model's own calls: the
 * tools run as a turn runs them, each result keeping the notes it left, and
 * the block asked what has changed since.
 */
describe("the model's own changes to documents", () => {
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store
  /** The chat so far. */
  let chat

  const text = (title, content, extra = {}) =>
    store.createDocument({
      storyId: STORY,
      parentId: rootIdFor(STORY),
      type: 'text',
      title,
      content,
      ...extra,
    })

  /**
   * A turn of the model's that made these calls, each `[tool, args]`, added
   * to the chat.
   *
   * @param {Array<[string, Record<string, any>]>} calls
   * @param {Record<string, any>} [context] - Beside the project's
   * @returns {Promise<any[]>} What each call answered
   */
  const turn = async (calls, context = {}) => {
    const apiTrajectory = []
    const results = []
    for (const [name, args] of calls) {
      const id = `call_${chat.length}_${results.length}`
      let wrote
      const result = await TOOLS[name](args, {
        storyId: STORY,
        ...context,
        wrote: note => {
          wrote = note
        },
      })
      results.push(result)
      apiTrajectory.push(
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
          ],
        },
        {
          role: 'tool',
          tool_call_id: id,
          content: JSON.stringify(result),
          ...readNotes(name, result),
          ...wrote,
        }
      )
    }
    chat.push({
      id: `m${chat.length}`,
      role: 'assistant',
      content: 'Done.',
      metadata: { callsKept: true, apiTrajectory },
    })
    return results
  }

  const changed = async () => changedSinceRead(chat, await documentLocator(STORY))

  beforeEach(async () => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    store = useDocumentsStore()
    chat = []
    vi.clearAllMocks()
    // Builds the root, which the documents go in.
    await projectOverview(STORY)
  })

  it('lists a document the writer edited after it was read', async () => {
    const log = text('Game Log', 'Day one.')
    await turn([['read_document', { path: 'Game Log' }]])
    store.updateDocument(log.id, { content: 'Day 1.' })

    expect(await changed()).toEqual([{ path: 'Game Log', since: 'edited' }])
  })

  it('does not list a document for what the model added to it, turn after turn', async () => {
    text('Game Log', 'Day one.')
    await turn([
      ['read_document', { path: 'Game Log' }],
      ['append_document', { path: 'Game Log', text: 'Day two.' }],
    ])
    expect(await changed()).toEqual([])

    await turn([['append_document', { path: 'Game Log', text: 'Day three.' }]])
    expect(await changed()).toEqual([])
  })

  it('does not list one for an edit or a rewrite of the model’s', async () => {
    const log = text('Game Log', 'Day one.\n\nDay two.')
    await turn([
      ['read_document', { path: 'Game Log' }],
      ['edit_document', { path: 'Game Log', old: 'Day two.', new: 'The second day.' }],
    ])
    expect(store.getDocument(log.id).content).toContain('The second day.')
    expect(await changed()).toEqual([])

    await turn([['update_document', { path: 'Game Log', content: 'Nothing happened.' }]])
    expect(store.getDocument(log.id).content).toBe('Nothing happened.')
    expect(await changed()).toEqual([])
  })

  it('does not list one for a comment the model left, answered or resolved', async () => {
    text('Game Log', 'Day one. The party slept.')
    await turn([['read_document', { path: 'Game Log' }]])

    const [made] = await turn([
      ['add_comment', { path: 'Game Log', passage: 'The party slept', text: 'Where?' }],
    ])
    expect(made.comment).toBeTruthy()
    expect(await changed()).toEqual([])

    await turn([['reply_comment', { path: 'Game Log', id: made.comment, text: 'In the cave.' }]])
    expect(await changed()).toEqual([])

    await turn([['resolve_comment', { path: 'Game Log', id: made.comment }]])
    expect(await changed()).toEqual([])
  })

  it('does not list one for a change the model suggested', async () => {
    text('Game Log', 'Day one.')
    const [, suggested] = await turn(
      [
        ['read_document', { path: 'Game Log' }],
        ['append_document', { path: 'Game Log', text: 'Day two.' }],
      ],
      { propose: true, chatId: 'chat_1' }
    )
    expect(suggested.suggested).toBeTruthy()

    expect(await changed()).toEqual([])
  })

  it('lists what the writer changed after the model’s own change', async () => {
    const log = text('Game Log', 'Day one.')
    await turn([
      ['read_document', { path: 'Game Log' }],
      ['append_document', { path: 'Game Log', text: 'Day two.' }],
    ])
    store.updateDocument(log.id, { content: 'Day 1.\n\nDay two.' })

    expect(await changed()).toEqual([{ path: 'Game Log', since: 'edited' }])
  })

  it('goes on listing what the writer changed before the model’s own change, until it is read', async () => {
    const log = text('Game Log', 'Day one.')
    await turn([['read_document', { path: 'Game Log' }]])
    store.updateDocument(log.id, { content: 'Day 1.' })

    await turn([['append_document', { path: 'Game Log', text: 'Day two.' }]])
    expect(await changed()).toEqual([{ path: 'Game Log', since: 'edited' }])

    await turn([
      ['read_document', { path: 'Game Log' }],
      ['append_document', { path: 'Game Log', text: 'Day three.' }],
    ])
    expect(await changed()).toEqual([])
  })

  it('does not list one open in the editor, with the text shown arriving', async () => {
    const log = text('Game Log', 'Day one.')
    const editor = useEditor()
    editor.open(log.id, 'Day one.')
    await turn([['read_document', { path: 'Game Log' }]])

    // The call's text is drawn at the document's end while it is written.
    editor.showPreview(log.id, 'call_1', false)
    await turn([['append_document', { path: 'Game Log', text: 'Day two.' }]])
    editor.endPreview('call_1')

    expect(store.getDocument(log.id).content).toBe('Day one.\n\nDay two.')
    expect(await changed()).toEqual([])
    editor.close(log.id)
  })

  it('counts what the writer typed and the editor had not yet written out as theirs', async () => {
    const log = text('Game Log', 'Day one.')
    await turn([['read_document', { path: 'Game Log' }]])

    // Open in the editor, and typed in: the store hears of it after a pause.
    const editor = useEditor()
    const state = editor.open(log.id, 'Day one.')
    editor.dispatch(log.id, state.tr.insertText('Before all that. ', 1))
    expect(store.getDocument(log.id).content).toBe('Day one.')

    await turn([['append_document', { path: 'Game Log', text: 'Day two.' }]])
    expect(store.getDocument(log.id).content).toBe('Before all that. Day one.\n\nDay two.')
    expect(await changed()).toEqual([{ path: 'Game Log', since: 'edited' }])
    editor.close(log.id)
  })

  it('has a document the model made, and lists it once the writer edits it', async () => {
    const [made] = await turn([['create_document', { path: 'Game Log', content: 'Day one.' }]])
    await turn([['append_document', { path: 'Game Log', text: 'Day two.' }]])
    expect(await changed()).toEqual([])

    store.updateDocument(made.document.id, { content: 'Day 1.\n\nDay two.' })
    expect(await changed()).toEqual([{ path: 'Game Log', since: 'edited' }])
  })

  it('says nothing of a document the model added to without reading', async () => {
    const log = text('Game Log', 'Day one.')
    await turn([['append_document', { path: 'Game Log', text: 'Day two.' }]])
    store.updateDocument(log.id, { content: 'Day 1.' })

    expect(await changed()).toEqual([])
  })

  it('leaves no note for a change that waits on the writer in the chat', async () => {
    text('script.py', 'print(1)', { plain: true })
    const wrote = vi.fn()

    const proposed = await executeAppendDocument(
      { path: 'script.py', text: 'print(2)' },
      { storyId: STORY, propose: true, wrote }
    )

    expect(proposed.proposed).toBe(true)
    expect(wrote).not.toHaveBeenCalled()
  })
})
