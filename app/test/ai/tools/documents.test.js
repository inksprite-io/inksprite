import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import {
  projectOverview,
  attachedDocuments,
  readNotes,
  documentLocator,
  executeReadDocument,
  executeSearchDocuments,
  executeCreateDocument,
  executeCreateFolder,
  executeMoveDocument,
  executeUpdateDocument,
  executeAppendDocument,
  executeEditDocument,
  executeListDocuments,
  executeDescribeDocument,
  executeDeleteDocument,
  executeListComments,
  executeAddComment,
  pathInProject,
  digestAbout,
  listDocumentsDefinition,
  LISTING_LIMIT,
  nearestContext,
  applyProposal,
  PROPOSED_NOTE,
  appendTarget,
  appendedText,
} from '@/ai/tools/documents/index.js'
import { useDocumentsStore } from '@/stores/documentsStore'
import { useChatsStore } from '@/stores/chatsStore'
import { useMessagesStore } from '@/stores/messagesStore'
import { clearDocumentInstances } from '@/composables/useDocuments'
import { notesIdFor, manuscriptIdFor, rootIdFor } from '@/stores/migrations/projectTree.js'
import { setLibrarySkills } from '@/ai/skills/index.js'
import { textHash } from '@/ai/context/reads.js'
import { exploreNode } from '@/jobs/index.js'
import { sectionsOfText } from '@/ai/tools/slices.js'
import { basisOf } from '@/jobs/explore.js'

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
const context = { storyId: STORY }

/**
 * The paths a listing of the whole project gives: what the model can see of
 * it, for the chat named or for none.
 *
 * @param {string} [chatId]
 */
const listedPaths = async chatId => {
  const listing = await executeListDocuments({}, { storyId: STORY, ...(chatId ? { chatId } : {}) })
  if (typeof listing !== 'string' || listing.endsWith('is empty.')) return []
  return listing
    .split('\n')
    .filter(line => !line.startsWith(' '))
    .map(line => line.split(' — ')[0].replace(/\/$/, ''))
}

describe('document tools', () => {
  /** @type {ReturnType<typeof useDocumentsStore>} */
  let store

  beforeEach(() => {
    setActivePinia(createPinia())
    clearDocumentInstances()
    store = useDocumentsStore()
    vi.clearAllMocks()
  })

  /** Seed a story that has been through the project-tree migration. */
  const seed = async () => {
    // init() builds the root; a migrated story's manuscript and notes are its
    // own, so they are laid down here like any other folder.
    await projectOverview(STORY)

    store.createDocument({
      id: manuscriptIdFor(STORY),
      storyId: STORY,
      parentId: rootIdFor(STORY),
      type: 'folder',
      title: 'manuscript',
      ordered: true,
    })
    store.createDocument({
      id: notesIdFor(STORY),
      storyId: STORY,
      parentId: rootIdFor(STORY),
      type: 'folder',
      title: 'notes',
    })

    store.updateDocument(rootIdFor(STORY), {
      title: 'My Story',
      summary: 'A knight rides north.',
    })
    store.createDocument({
      id: 'cat_1',
      storyId: STORY,
      parentId: notesIdFor(STORY),
      type: 'folder',
      title: 'Characters',
    })
    store.createDocument({
      id: 'lore_1',
      storyId: STORY,
      parentId: 'cat_1',
      type: 'text',
      title: 'Elara',
      content: 'A knight of the north.',
    })
    store.updateDocument('lore_1', { summary: 'A knight.' })
    store.createDocument({
      id: 'sc_1',
      storyId: STORY,
      parentId: manuscriptIdFor(STORY),
      type: 'text',
      title: 'Chapter 1',
      content: 'Snow fell on the road.',
    })
  }

  describe('a chat’s own marks', () => {
    const CHAT = 'chat_1'
    const inChat = { storyId: STORY, chatId: CHAT }

    /** @param {Object} marks */
    const markChat = marks =>
      useChatsStore().chats.set(CHAT, { id: CHAT, storyId: STORY, ...marks })

    it('keeps what the chat hid out of a listing', async () => {
      await seed()
      markChat({ hiddenIds: [notesIdFor(STORY)] })

      expect(await listedPaths(CHAT)).toEqual(['manuscript', 'manuscript/Chapter 1'])
    })

    it('lists one thing shown under a folder the chat hid, at its full path', async () => {
      await seed()
      markChat({ hiddenIds: [notesIdFor(STORY)], shownIds: ['lore_1'] })

      expect(await listedPaths(CHAT)).toEqual([
        'manuscript',
        'manuscript/Chapter 1',
        'notes/Characters/Elara',
      ])
    })

    it('says how to read a skill’s file asked for as a document', async () => {
      await seed()
      setLibrarySkills([
        {
          id: 'skill_style',
          text: '---\nname: house-style\ndescription: The house style.\n---\n\nSee references/voice.md.\n',
          files: [{ path: 'references/voice.md', content: 'No dashes.' }],
        },
      ])

      try {
        // Asked the way GLM 5.2 asked in the harness, after loading the skill.
        const { error } = await executeReadDocument({ path: 'references/voice.md' }, inChat)

        expect(error).toContain('No document at "references/voice.md"')
        expect(error).toContain('use_skill(name: "house-style", file: "references/voice.md")')
        expect((await executeReadDocument({ path: 'notes/Nobody' }, inChat)).error).toBe(
          'No document at "notes/Nobody". list_documents shows what the project holds.'
        )
      } finally {
        setLibrarySkills([])
      }
    })

    it('gives a path by its id only for a document of the project that the reader sees', async () => {
      await seed()
      // Another project's document, at the path one has here.
      await projectOverview('story_2')
      store.createDocument({
        id: 'manuscript_2',
        storyId: 'story_2',
        parentId: rootIdFor('story_2'),
        type: 'folder',
        title: 'manuscript',
      })
      store.createDocument({
        id: 'sc_other',
        storyId: 'story_2',
        parentId: 'manuscript_2',
        type: 'text',
        title: 'Chapter 1',
        content: 'Another project’s.',
      })
      store.createDocument({
        id: 'sc_hidden',
        storyId: STORY,
        parentId: 'cat_1',
        type: 'text',
        title: 'Spoilers',
        content: 'Hidden from models.',
        hidden: true,
      })

      expect(await pathInProject(inChat, 'sc_1')).toBe('manuscript/Chapter 1')
      expect(await pathInProject(inChat, rootIdFor(STORY))).toBe('/')
      // Each of these is known by its id, and is nobody's here: where it is,
      // and what it is called, is not said.
      for (const id of ['sc_other', rootIdFor('story_2'), 'sc_hidden', 'nothing']) {
        expect(await pathInProject(inChat, id), id).toBe('')
      }
      // Hidden by the chat alone, it is not that chat's, and is another's.
      markChat({ hiddenIds: ['lore_1'] })
      expect(await pathInProject(inChat, 'lore_1')).toBe('')
      expect(await pathInProject({ storyId: STORY, chatId: 'app:app_1' }, 'lore_1')).toBe(
        'notes/Characters/Elara'
      )
    })

    it('names no skill to a connected app, which is told only that nothing is there', async () => {
      await seed()
      setLibrarySkills([
        {
          id: 'skill_style',
          text: '---\nname: house-style\ndescription: The house style.\n---\n\nSee references/voice.md.\n',
          files: [{ path: 'references/voice.md', content: 'No dashes.' }],
        },
      ])
      // A connected app's call: its posts go under its connection's name.
      const app = { storyId: STORY, chatId: 'app:app_1', postsAs: 'Claude Code' }
      const nothing =
        'No document at "references/voice.md". list_documents shows what the project holds.'

      try {
        const args = { path: 'references/voice.md' }
        const answers = [
          await executeReadDocument(args, app),
          await executeDescribeDocument(args, app),
          await executeListComments(args, app),
          await executeAddComment({ ...args, passage: 'a', text: 'b' }, app),
          await executeUpdateDocument({ ...args, content: 'x' }, app),
          await executeEditDocument({ ...args, old: 'a', new: 'b' }, app),
          await executeAppendDocument({ ...args, text: 'x' }, app),
          await executeMoveDocument({ ...args, to: 'elsewhere' }, app),
          await executeDeleteDocument(args, app),
        ]
        for (const answer of answers) expect(answer).toEqual({ error: nothing })
        expect(JSON.stringify(answers)).not.toMatch(/house-style|use_skill/)
      } finally {
        setLibrarySkills([])
      }
    })

    it('does not find, search or write at what the chat hid', async () => {
      await seed()
      markChat({ hiddenIds: ['cat_1'] })

      // To the model a hidden path is not there, so a right guess reads like a
      // wrong one.
      expect(await executeReadDocument({ path: 'notes/Characters/Elara' }, inChat)).toEqual({
        error:
          'No document at "notes/Characters/Elara". list_documents shows what the project holds.',
      })
      expect((await executeSearchDocuments({ query: 'knight' }, inChat)).results).toEqual([])
      expect(
        await executeUpdateDocument(
          { path: 'notes/Characters/Elara', content: 'x' },
          { ...inChat, edits: [] }
        )
      ).toHaveProperty('error')
    })

    it('reads what another chat hid', async () => {
      await seed()
      markChat({ hiddenIds: ['cat_1'] })

      const read = await executeReadDocument({ path: 'notes/Characters/Elara' }, context)
      expect(read.content).toBe('A knight of the north.')
    })

    it('names no child the chat hid when a folder is read', async () => {
      await seed()
      markChat({ hiddenIds: ['cat_1'] })

      expect(await executeListDocuments({ path: 'notes' }, inChat)).toBe('"notes" is empty.')
    })

    it('will not rename on top of what the chat hid', async () => {
      await seed()
      store.createDocument({
        id: 'lore_2',
        storyId: STORY,
        parentId: 'cat_1',
        type: 'text',
        title: 'Riley',
      })
      markChat({ hiddenIds: ['lore_2'] })

      const renamed = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'notes/Characters/Riley' },
        { ...inChat, edits: [] }
      )
      expect(renamed).toEqual({
        error: '"notes/Characters/Riley" is not available. Choose a different title.',
      })
    })

    it('will not create on top of what the chat hid', async () => {
      await seed()
      markChat({ hiddenIds: ['lore_1'] })

      const made = await executeCreateDocument(
        { path: 'notes/Characters/Elara', content: 'x' },
        { ...inChat, edits: [] }
      )
      expect(made).toEqual({
        error: '"notes/Characters/Elara" is not available. Choose a different title.',
      })
    })
  })

  describe('projectOverview', () => {
    it('names the project and says how much is in it, and lists none of it', async () => {
      await seed()
      const overview = await projectOverview(STORY)

      // The project is the container, so its name and the story's overview are
      // what the block says of it; what is in it is a listing away.
      expect(overview).toEqual({
        project: 'My Story',
        summary: 'A knight rides north.',
        size: { documents: 2, folders: 3 },
      })
    })

    it('counts only what the chat can see', async () => {
      await seed()

      expect((await projectOverview(STORY, { hiddenIds: [notesIdFor(STORY)] })).size).toEqual({
        documents: 1,
        folders: 1,
      })
    })

    it('omits an overview nobody wrote rather than sending it empty', async () => {
      await seed()
      store.updateDocument(rootIdFor(STORY), { summary: '' })

      expect(await projectOverview(STORY)).not.toHaveProperty('summary')
    })
  })

  describe('readNotes', () => {
    it('notes the document a read returned, where it was, and its text', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'notes/Characters/Elara' }, context)

      expect(readNotes('read_document', result)).toEqual({
        _document: 'lore_1',
        _path: 'notes/Characters/Elara',
        _hash: textHash('A knight of the north.'),
      })
    })

    it('ignores a write, which the model already knows the contents of', async () => {
      await seed()
      const result = await executeCreateDocument({ path: 'Places', content: '' }, context)

      expect(readNotes('create_document', result)).toBeNull()
    })

    it('ignores a read that found nothing', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'Nowhere' }, context)

      expect(readNotes('read_document', result)).toBeNull()
    })
  })

  describe('documentLocator', () => {
    it('says where a document is now and what it says, and nothing of what is gone', async () => {
      await seed()
      const locate = await documentLocator(STORY)

      expect(locate('lore_1')).toEqual({
        path: 'notes/Characters/Elara',
        text: 'A knight of the north.',
      })
      expect(locate('nothing')).toBeNull()
      expect(locate(notesIdFor(STORY))).toBeNull()
    })

    it('says nothing of a document hidden from the chat', async () => {
      await seed()
      const locate = await documentLocator(STORY, { hiddenIds: ['lore_1'] })

      expect(locate('lore_1')).toBeNull()
    })
  })

  describe('attachedDocuments', () => {
    it('copies each document as it stands, with what a read notes of it', async () => {
      await seed()

      expect(
        await attachedDocuments(STORY, null, ['/notes/Characters/Elara', '/manuscript/Chapter 1'])
      ).toEqual([
        {
          id: 'lore_1',
          path: 'notes/Characters/Elara',
          hash: textHash('A knight of the north.'),
          text: 'A knight of the north.',
        },
        {
          id: 'sc_1',
          path: 'manuscript/Chapter 1',
          hash: textHash('Snow fell on the road.'),
          text: 'Snow fell on the road.',
        },
      ])
    })

    it('attaches a document once, and by a link to one of its headings', async () => {
      await seed()

      const attached = await attachedDocuments(STORY, null, [
        '/notes/Characters/Elara#past',
        'notes/characters/elara',
      ])
      expect(attached.map(each => each.id)).toEqual(['lore_1'])
    })

    it('attaches nothing for a folder, a path with nothing at it, or a hidden document', async () => {
      await seed()
      store.updateDocument('sc_1', { hidden: true })

      expect(
        await attachedDocuments(STORY, null, ['/notes', '/notes/Nobody', '/manuscript/Chapter 1'])
      ).toEqual([])
    })

    it('attaches a long document whole', async () => {
      await seed()
      const long = 'word '.repeat(20000)
      store.updateDocument('sc_1', { content: long })

      const [attached] = await attachedDocuments(STORY, null, ['/manuscript/Chapter 1'])
      expect(attached.text).toBe(long)
    })

    it('says why a file has no text', async () => {
      await seed()
      store.createDocument({
        id: 'file_1',
        storyId: STORY,
        parentId: notesIdFor(STORY),
        type: 'file',
        title: 'Map.png',
        mime: 'image/png',
        content: '',
      })

      const [attached] = await attachedDocuments(STORY, null, ['/notes/Map.png'])
      expect(attached.text).toMatch(/No text could be read out of this file/)
    })
  })

  describe('reads and pins', () => {
    const CHAT = 'chat_1'

    it('says nothing of pins or of how often it was read, and pins nothing', async () => {
      await seed()
      useChatsStore().chats.set(CHAT, { id: CHAT, storyId: STORY })

      const result = await executeReadDocument(
        { path: 'notes/Characters/Elara', keep: true },
        { storyId: STORY, chatId: CHAT }
      )

      expect(result.content).toBe('A knight of the north.')
      expect(result).not.toHaveProperty('pinned-by')
      expect(result).not.toHaveProperty('reads')
      expect(useChatsStore().getChatById(CHAT).pinnedIds).toBeUndefined()
    })
  })

  describe('what explore made of the project', () => {
    /**
     * Give a document or folder the digest explore would make of it now.
     * @param {string} id
     * @param {string} line
     */
    const explored = (id, line) =>
      store.setDigest(id, {
        line,
        text: `${line} More.`,
        of: basisOf(/** @type {any} */ (exploreNode(id))),
        made: 1,
      })

    it('lists what each entry is about under it: the writer’s summary, else the digest', async () => {
      await seed()
      explored('lore_1', 'An entry on Elara.')
      explored('sc_1', 'The ride north begins.')
      explored('cat_1', 'The characters, one entry each.')

      expect(await executeListDocuments({}, context)).toBe(
        [
          'manuscript/',
          'manuscript/Chapter 1 — 5 words',
          '  The ride north begins.',
          'notes/',
          'notes/Characters/',
          '  The characters, one entry each.',
          'notes/Characters/Elara — 5 words',
          '  A knight.',
        ].join('\n')
      )
      expect(listDocumentsDefinition.function.description).toContain('what it is about')
    })

    it('shows a digest only while what it was made from is unchanged', async () => {
      await seed()
      explored('sc_1', 'The ride north begins.')
      explored('cat_1', 'The characters, one entry each.')

      store.updateDocument('sc_1', { content: 'They ride south instead, at dawn.' })
      store.updateDocument('lore_1', { content: 'A knight, and a liar.' })

      const listing = await executeListDocuments({}, context)
      expect(listing).not.toContain('ride north')
      // Something under it changed, so the folder's is not current either.
      expect(listing).not.toContain('one entry each')
      expect(
        await executeDescribeDocument({ path: 'manuscript/Chapter 1' }, context)
      ).not.toHaveProperty('about')
    })

    it('puts the line on each long section it described, where describe_document lists them', async () => {
      await seed()
      store.updateDocument('sc_1', { content: '# The ride\n\nNorth.\n\n# The inn\n\nWarm.' })
      explored('sc_1', 'Two scenes.')
      const { digest } = store.getDocument('sc_1')
      const inn = sectionsOfText('# The ride\n\nNorth.\n\n# The inn\n\nWarm.')[1].link
      store.setDigest('sc_1', {
        ...digest,
        sections: [{ link: inn, line: 'They stop at an inn.' }],
      })

      const described = await executeDescribeDocument({ path: 'manuscript/Chapter 1' }, context)
      expect(described.sections.map(section => section.about)).toEqual([
        undefined,
        'They stop at an inn.',
      ])
      const one = await executeDescribeDocument(
        { path: 'manuscript/Chapter 1', section: inn },
        context
      )
      expect(one.section.about).toBe('They stop at an inn.')

      // Not once the text has moved on.
      store.updateDocument('sc_1', { content: '# The ride\n\nSouth.\n\n# The inn\n\nWarm.' })
      const after = await executeDescribeDocument({ path: 'manuscript/Chapter 1' }, context)
      expect(after.sections.map(section => section.about)).toEqual([undefined, undefined])
    })

    it('describes a document with its digest, and a folder that has one', async () => {
      await seed()
      explored('sc_1', 'The ride north begins.')
      explored('cat_1', 'The characters.')

      expect(
        await executeDescribeDocument({ path: 'manuscript/Chapter 1' }, context)
      ).toMatchObject({
        path: 'manuscript/Chapter 1',
        about: 'The ride north begins. More.',
      })
      expect(await executeDescribeDocument({ path: 'notes/Characters' }, context)).toEqual({
        path: 'notes/Characters/',
        about: 'The characters. More.',
        note: 'list_documents lists what is in it.',
      })
      expect(await executeDescribeDocument({ path: 'notes' }, context)).toHaveProperty('error')
    })

    it('gives the project’s line in the block where the writer wrote no overview', async () => {
      await seed()
      explored(rootIdFor(STORY), 'A novel and its notes.')
      expect(await projectOverview(STORY)).not.toHaveProperty('about')

      store.updateDocument(rootIdFor(STORY), { summary: '' })
      expect(await projectOverview(STORY)).toMatchObject({ about: 'A novel and its notes.' })
    })
  })

  describe('list_documents', () => {
    it('lists the whole project by full path, with lengths, and says nothing of a pin from before', async () => {
      await seed()
      const CHAT = 'chat_1'
      useChatsStore().chats.set(CHAT, { id: CHAT, storyId: STORY, pinnedIds: ['lore_1'] })

      const listing = await executeListDocuments({}, { storyId: STORY, chatId: CHAT })

      expect(listing).toBe(
        [
          'manuscript/',
          'manuscript/Chapter 1 — 5 words',
          'notes/',
          'notes/Characters/',
          'notes/Characters/Elara — 5 words',
          '  A knight.',
        ].join('\n')
      )
    })

    it('lists under one folder, and as deep as asked', async () => {
      await seed()

      expect(await executeListDocuments({ path: 'notes' }, context)).toBe(
        'notes/Characters/\nnotes/Characters/Elara — 5 words\n  A knight.'
      )
      expect(await executeListDocuments({ path: '/', depth: 1 }, context)).toBe(
        'manuscript/ — 1 inside, not listed\nnotes/ — 2 inside, not listed'
      )
    })

    it('lists less deep when everything would not fit, saying what each folder holds', async () => {
      await seed()
      for (let i = 0; i < LISTING_LIMIT; i++) {
        store.createDocument({
          id: `many_${i}`,
          storyId: STORY,
          parentId: 'cat_1',
          type: 'text',
          title: `Person ${i}`,
        })
      }

      const listing = await executeListDocuments({}, context)

      expect(listing).toContain(`notes/Characters/ — ${LISTING_LIMIT + 1} inside, not listed`)
      expect(listing).not.toContain('Person 0')
    })

    it('says a file is one, with its pages', async () => {
      await seed()
      store.createDocument({
        id: 'pdf_1',
        storyId: STORY,
        parentId: notesIdFor(STORY),
        type: 'file',
        title: 'Rules.pdf',
        pages: 12,
        content: 'Roll high.',
      })

      expect(await executeListDocuments({ path: 'notes' }, context)).toContain(
        'notes/Rules.pdf — file, 12 pages, 2 words'
      )
    })

    it('refuses a document, naming the tool that reads one', async () => {
      await seed()
      const result = await executeListDocuments({ path: 'notes/Characters/Elara' }, context)

      expect(result.error).toMatch(/read_document/)
    })

    it('reports a folder that is not there', async () => {
      await seed()
      expect((await executeListDocuments({ path: 'nowhere' }, context)).error).toContain('nowhere')
    })

    it('says where a folder by the name asked for is, when it is not at the top', async () => {
      await seed()

      expect((await executeListDocuments({ path: 'Characters' }, context)).error).toBe(
        'No folder at "Characters". "notes/Characters" goes by that name.'
      )
      // Only a folder: a document by the name is not what a listing wants.
      expect((await executeListDocuments({ path: 'Elara' }, context)).error).toBe(
        'No folder at "Elara". list_documents with no path lists the whole project.'
      )
    })

    it('says an empty folder is empty', async () => {
      await seed()
      store.createDocument({
        id: 'empty',
        storyId: STORY,
        parentId: rootIdFor(STORY),
        type: 'folder',
        title: 'Places',
      })

      expect(await executeListDocuments({ path: 'Places' }, context)).toBe('"Places" is empty.')
      expect(await executeListDocuments({ path: '/', depth: 1 }, context)).toContain(
        'Places/ — empty'
      )
    })

    it('gives the paths the tools resolve, so the model can hand one back', async () => {
      await seed()
      const listed = (await listedPaths()).find(path => path.endsWith('Elara'))

      expect((await executeReadDocument({ path: listed }, context)).title).toBe('Elara')
    })

    it('addresses the project the same way every tool does', async () => {
      // Whatever is listed has to be what the tools accept: "/" is the top.
      await seed()

      expect(await executeListDocuments({ path: '/' }, context)).toContain('notes/')

      const created = await executeCreateFolder({ path: 'Places' }, context)
      expect(store.getDocument(created.document.id).parentId).toBe(rootIdFor(STORY))
    })

    it('takes a leading slash off a path that has one', async () => {
      // A model shown a root of "/" will write "/notes/Elara" eventually.
      await seed()
      const result = await executeReadDocument({ path: '/notes/Characters/Elara' }, context)

      expect(result.title).toBe('Elara')
    })
  })

  describe('read_document', () => {
    it('reads a document by path, as the markdown it holds', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'notes/Characters/Elara' }, context)

      expect(result).toMatchObject({
        id: 'lore_1',
        title: 'Elara',
        type: 'text',
        // Exactly what is stored: the model reads back what it wrote.
        content: 'A knight of the north.',
      })
    })

    it('reports where a document lives', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'notes/Characters/Elara' }, context)
      expect(result.path).toBe('notes/Characters/Elara')
    })

    it('tells two documents with one title apart', async () => {
      await seed()
      // A second "Elara", elsewhere in the tree. A bare title took the first
      // match in tree order, so one of these was unreachable and nothing said
      // which. The path is the only address for exactly this reason.
      store.createDocument({
        id: 'other',
        storyId: STORY,
        parentId: manuscriptIdFor(STORY),
        type: 'text',
        title: 'Elara',
      })

      expect((await executeReadDocument({ path: 'notes/Characters/Elara' }, context)).id).toBe(
        'lore_1'
      )
      expect((await executeReadDocument({ path: 'manuscript/Elara' }, context)).id).toBe('other')
    })

    it('refuses a bare title, which addresses nothing', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'Elara' }, context)

      expect(result.error).toContain('Elara')
      expect(result.content).toBeUndefined()
    })

    it('refuses a folder, naming the tool that lists one', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'notes/Characters' }, context)

      expect(result.error).toMatch(/list_documents/)
      expect(result.content).toBeUndefined()
    })

    it('reports a miss rather than guessing', async () => {
      await seed()
      const result = await executeReadDocument({ path: 'Nobody' }, context)
      expect(result.error).toContain('Nobody')
    })

    describe('a read still in the conversation', () => {
      const CHAT = 'chat_1'
      const inChat = {
        storyId: STORY,
        chatId: CHAT,
        conversation: () => useMessagesStore().getMessagesForChat(CHAT),
      }

      /** A turn that read Elara as she read then, keeping its document calls. */
      const readBefore = (text, args = {}) => {
        useChatsStore().chats.set(CHAT, { id: CHAT, storyId: STORY })
        useMessagesStore().messages.set('m1', {
          id: 'm1',
          chatId: CHAT,
          role: 'assistant',
          content: 'Read.',
          metadata: {
            documentCallsKept: true,
            apiTrajectory: [
              {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'c1',
                    type: 'function',
                    function: {
                      name: 'read_document',
                      arguments: JSON.stringify({ path: 'notes/Characters/Elara', ...args }),
                    },
                  },
                ],
              },
              {
                role: 'tool',
                tool_call_id: 'c1',
                content: '{}',
                _document: 'lore_1',
                _path: 'notes/Characters/Elara',
                _hash: textHash(text),
              },
            ],
          },
          deleted: false,
        })
      }

      it('is not sent twice while the text is the same', async () => {
        await seed()
        readBefore('A knight of the north.')

        const result = await executeReadDocument({ path: 'notes/Characters/Elara' }, inChat)

        expect(result.content).toBeUndefined()
        expect(result.unchanged).toMatch(/above/)
        expect(result.path).toBe('notes/Characters/Elara')
      })

      it('is sent to a caller that does not see the conversation’s calls', async () => {
        // A skill reads the conversation as a transcript: the read above is not
        // in front of it, so it gets the text.
        await seed()
        readBefore('A knight of the north.')

        const result = await executeReadDocument(
          { path: 'notes/Characters/Elara' },
          { storyId: STORY, chatId: CHAT }
        )

        expect(result.content).toBe('A knight of the north.')
      })

      it('is sent again once the text has changed, or for another part', async () => {
        await seed()
        readBefore('A knight of the south.')
        expect(
          (await executeReadDocument({ path: 'notes/Characters/Elara' }, inChat)).content
        ).toBe('A knight of the north.')

        readBefore('A knight of the north.', { from: 5 })
        expect(
          (await executeReadDocument({ path: 'notes/Characters/Elara' }, inChat)).content
        ).toBe('A knight of the north.')
      })
    })

    it('needs a story', async () => {
      const result = await executeReadDocument({ path: 'x' }, {})
      expect(result.error).toContain('No story context')
    })
  })

  describe('the root is addressable', () => {
    // "/" is what every listing prints for the project, so it has to be what
    // the tools take.
    it('resolves as "/"', async () => {
      await seed()
      expect(await executeListDocuments({ path: '/' }, context)).toContain('notes/Characters/Elara')
    })

    it('leaves the overview to the writer: a summary is not a field it takes', async () => {
      await seed()
      const before = store.getDocument(rootIdFor(STORY)).summary
      const result = await executeUpdateDocument(
        { path: '/', updates: { summary: 'A knight rides south instead.' } },
        context
      )

      expect(result.error).toContain('Give the whole new body')
      expect(store.getDocument(rootIdFor(STORY)).summary).toBe(before)
    })
  })

  describe('search_documents', () => {
    it('searches content across the whole project, not just notes', async () => {
      await seed()
      const result = await executeSearchDocuments({ query: 'snow' }, context)

      expect(result.results).toHaveLength(1)
      expect(result.results[0]).toMatchObject({ id: 'sc_1', path: 'manuscript/Chapter 1' })
      expect(result.results[0].passages[0].text).toContain('Snow fell')
    })

    it('matches titles too', async () => {
      await seed()
      const result = await executeSearchDocuments({ query: 'elara' }, context)
      expect(result.results.map(r => r.id)).toEqual(['lore_1'])
    })

    it('returns nothing for an empty query', async () => {
      await seed()
      expect(await executeSearchDocuments({ query: '  ' }, context)).toEqual({ results: [] })
    })
  })

  describe('create_document', () => {
    it('creates a document at the path it was given', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'The Crystal Caves', content: 'Deep.\n\nCold.' },
        context
      )

      expect(result.success).toBe(true)
      expect(result.document.type).toBe('text')
      expect(result.document.path).toBe('The Crystal Caves')
      const created = store.getDocument(result.document.id)
      expect(created.parentId).toBe(rootIdFor(STORY))
      expect(created.content).toBe('Deep.\n\nCold.')
    })

    it('stores what the model wrote, as written', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'Verse', content: '# Verse\n\nOnce *upon* a time\nlong ago' },
        context
      )

      expect(store.getDocument(result.document.id).content).toBe(
        '# Verse\n\nOnce *upon* a time\nlong ago'
      )
    })

    it('keeps a script exactly as written, as a plain document', async () => {
      await seed()
      const code =
        '# The odds\ndef roll(*dice, **rules):\n    return _best(dice)\n\n\n\nx = 2 * 3 * 4\n'
      const result = await executeCreateDocument({ path: 'd20.py', content: code }, context)
      const created = store.getDocument(result.document.id)
      expect(created.plain).toBe(true)
      expect(created.content).toBe(code)

      const notes = await executeCreateDocument({ path: 'Odds', content: code }, context)
      expect(store.getDocument(notes.document.id).plain).toBeUndefined()
      expect(store.getDocument(notes.document.id).content).not.toBe(code)
    })

    it('keeps plain text exactly as written, by its .txt', async () => {
      await seed()
      const text = '# Not a heading\n* not a list\n\n\n\nthree blank lines above\n'
      const result = await executeCreateDocument({ path: 'prompt.txt', content: text }, context)
      const created = store.getDocument(result.document.id)
      expect(created.plain).toBe(true)
      expect(created.content).toBe(text)
    })

    it('reads the folder off the front of the path', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'notes/Characters/Bram', content: 'A smith.' },
        context
      )

      expect(store.getDocument(result.document.id).parentId).toBe('cat_1')
      expect(result.document.title).toBe('Bram')
    })

    it('can create a chapter, which the lore tools never could', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'manuscript/Chapter 2', content: 'Prose.' },
        context
      )
      expect(store.getDocument(result.document.id).parentId).toBe(manuscriptIdFor(STORY))
    })

    it('takes a leading slash, the same as everything else', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: '/notes/Characters/Bram', content: 'A smith.' },
        context
      )
      expect(store.getDocument(result.document.id).parentId).toBe('cat_1')
    })

    it('ignores a summary, which is not the model’s to write', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'Bram', content: '', summary: 'A smith.' },
        context
      )
      expect(store.getDocument(result.document.id).summary).toBe('')
    })

    it('refuses a folder that is not there rather than inventing one', async () => {
      await seed()
      const result = await executeCreateDocument(
        // One letter off "notes". Inventing the parent would leave two folders
        // a letter apart and nothing to notice it by.
        { path: 'note/Characters/Bram', content: 'A smith.' },
        context
      )

      expect(result.error).toContain('note/Characters')
      expect(result.error).toContain('create_folder')
      expect(result.success).toBeUndefined()
    })

    it('refuses a parent that is a document, not a folder', async () => {
      await seed()
      const result = await executeCreateDocument(
        { path: 'notes/Characters/Elara/Sword', content: 'Hers.' },
        context
      )
      expect(result.error).toContain('not a folder')
    })

    it('refuses a path that is already taken', async () => {
      // When the path is the address, two documents sharing one makes the
      // second unreachable.
      await seed()
      const result = await executeCreateDocument(
        { path: 'notes/Characters/Elara', content: 'Another one.' },
        context
      )

      expect(result.error).toContain('already exists')
      expect(result.error).toContain('update_document')
    })

    it('needs a path to put it at', async () => {
      await seed()
      const result = await executeCreateDocument({ path: '  ', content: 'Prose.' }, context)

      expect(result.error).toContain('full path')
      expect(result.success).toBeUndefined()
    })

    it('needs a story', async () => {
      const result = await executeCreateDocument({ path: 'x', content: '' }, {})
      expect(result.error).toContain('No story context')
    })
  })

  describe('create_folder', () => {
    it('creates a folder at the path it was given', async () => {
      await seed()
      const result = await executeCreateFolder({ path: 'notes/Factions' }, context)

      expect(result.success).toBe(true)
      expect(result.document.type).toBe('folder')
      expect(result.document.path).toBe('notes/Factions')
      expect(store.getDocument(result.document.id).parentId).toBe(notesIdFor(STORY))
    })

    it('creates at the top level for a bare name', async () => {
      await seed()
      const result = await executeCreateFolder({ path: 'Places' }, context)
      expect(store.getDocument(result.document.id).parentId).toBe(rootIdFor(STORY))
    })

    it('holds documents once it exists', async () => {
      await seed()
      await executeCreateFolder({ path: 'notes/Factions' }, context)
      const result = await executeCreateDocument(
        { path: 'notes/Factions/The Ashen Court', content: 'They keep the pass.' },
        context
      )

      expect(result.success).toBe(true)
      expect(result.document.path).toBe('notes/Factions/The Ashen Court')
    })

    it('does not invent its own parent either', async () => {
      await seed()
      const result = await executeCreateFolder({ path: 'note/Factions' }, context)
      expect(result.error).toContain('No folder at "note"')
    })

    it('refuses a path that is already taken', async () => {
      await seed()
      const result = await executeCreateFolder({ path: 'notes/Characters' }, context)
      expect(result.error).toContain('already exists')
    })

    it('needs a story', async () => {
      const result = await executeCreateFolder({ path: 'x' }, {})
      expect(result.error).toContain('No story context')
    })
  })

  describe('update_document', () => {
    it('replaces content', async () => {
      await seed()
      const result = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', updates: { content: 'A knight of the south.' } },
        context
      )

      expect(result.success).toBe(true)
      expect(store.getDocument('lore_1').content).toContain('A knight of the south.')
    })

    it('takes the body on its own, as it is now offered', async () => {
      await seed()
      const result = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', content: 'A knight of the east.' },
        context
      )

      expect(result.success).toBe(true)
      expect(store.getDocument('lore_1').content).toBe('A knight of the east.')
    })

    it('sends a rename to move_document', async () => {
      await seed()
      const result = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', updates: { title: 'Elara Vance' } },
        context
      )

      expect(result.error).toContain('move_document')
      expect(store.getDocument('lore_1').title).toBe('Elara')
    })

    it("keeps the writer's comments on what the new body still says, and names the rest", async () => {
      await seed()
      const post = text => ({ author: 'writer', text, created: 1 })
      store.updateDocument('lore_1', {
        content: '{==A knight==}{>>c1abcd<<} of the {==north==}{>>c2abcd<<}.',
        comments: {
          c1abcd: { status: 'open', quote: 'A knight', posts: [post('Which order?')] },
          c2abcd: { status: 'open', quote: 'north', posts: [post('Too cold?')] },
        },
      })

      const result = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', content: 'A knight of the south, and proud of it.' },
        context
      )

      expect(store.getDocument('lore_1').content).toBe(
        '{==A knight==}{>>c1abcd<<} of the south, and proud of it.'
      )
      expect(result.resolvedComments).toEqual([{ id: 'c2abcd', comment: 'Too cold?' }])
      expect(store.getDocument('lore_1').comments.c2abcd.status).toBe('resolved')
    })

    it('refuses to put content in a folder', async () => {
      await seed()
      const result = await executeUpdateDocument(
        { path: 'notes/Characters', updates: { content: 'x' } },
        context
      )
      expect(result.error).toContain('folder has no content')
    })

    it('rejects an update with nothing it can apply', async () => {
      await seed()
      const result = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', updates: { nonsense: true } },
        context
      )
      expect(result.error).toContain('Give the whole new body')
    })
  })

  describe('move_document', () => {
    it('renames a document where it is', async () => {
      await seed()
      const result = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'notes/Characters/Elara Vance' },
        context
      )

      expect(result).toMatchObject({
        success: true,
        from: 'notes/Characters/Elara',
        document: { path: 'notes/Characters/Elara Vance' },
      })
      expect(store.getDocument('lore_1').parentId).toBe('cat_1')
    })

    it('moves a document into another folder, and renames it on the way', async () => {
      await seed()
      const result = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'manuscript/Elara notes' },
        context
      )

      expect(result.document.path).toBe('manuscript/Elara notes')
      expect(store.getDocument('lore_1').parentId).toBe('manuscript_story_1')
    })

    it('moves a folder with everything in it', async () => {
      await seed()
      await executeMoveDocument({ path: 'notes/Characters', to: 'manuscript/Cast' }, context)

      expect(
        (await executeReadDocument({ path: 'manuscript/Cast/Elara' }, context)).content
      ).toContain('A knight')
    })

    it('makes no folder for a path it was not given', async () => {
      await seed()
      const result = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'notes/People/Elara' },
        context
      )

      expect(result.error).toContain('No folder at "notes/People"')
      expect(store.getDocument('lore_1').parentId).toBe('cat_1')
    })

    it('refuses a name something there has, and a folder inside itself', async () => {
      await seed()
      await executeCreateDocument({ path: 'manuscript/Elara', content: 'x' }, context)

      expect(
        (
          await executeMoveDocument(
            { path: 'notes/Characters/Elara', to: 'manuscript/Elara' },
            context
          )
        ).error
      ).toContain('already exists. Choose another name.')
      expect(
        (await executeMoveDocument({ path: 'notes', to: 'notes/Characters/Notes' }, context)).error
      ).toContain('inside itself')
    })

    it('keeps the links to it going there, and says which documents it wrote again', async () => {
      await seed()
      store.updateDocument('sc_1', {
        content: 'Snow fell on [Elara](../notes/Characters/Elara.md).',
      })
      const result = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'notes/Elara Vance' },
        context
      )

      expect(store.getDocument('sc_1').content).toBe(
        'Snow fell on [Elara](../notes/Elara%20Vance.md).'
      )
      expect(result.linksUpdated).toEqual(['manuscript/Chapter 1'])
      // A move that changes no link says nothing of them.
      const back = await executeMoveDocument(
        { path: 'manuscript/Chapter 1', to: 'manuscript/One' },
        context
      )
      expect(back).not.toHaveProperty('linksUpdated')
    })

    it('asks first when the chat does, and moves once accepted', async () => {
      await seed()
      const ctx = { ...context, propose: true, edits: [] }
      const result = await executeMoveDocument(
        { path: 'notes/Characters/Elara', to: 'manuscript/Elara Vance' },
        ctx
      )

      expect(result).toMatchObject({
        proposed: true,
        document: { path: 'notes/Characters/Elara' },
        to: 'manuscript/Elara Vance',
      })
      expect(result.note).toContain('still at "notes/Characters/Elara"')
      expect(store.getDocument('lore_1')).toMatchObject({ parentId: 'cat_1', title: 'Elara' })
      expect(recorded(ctx)).toEqual([
        {
          documentId: 'lore_1',
          path: 'notes/Characters/Elara',
          tool: 'move_document',
          old: 'notes/Characters/Elara',
          new: 'manuscript/Elara Vance',
          status: 'proposed',
        },
      ])

      expect(await applyProposal(STORY, ctx.edits[0])).toEqual({
        documentId: 'lore_1',
        path: 'manuscript/Elara Vance',
        old: 'notes/Characters/Elara',
        new: 'manuscript/Elara Vance',
      })
      expect(store.getDocument('lore_1')).toMatchObject({
        parentId: 'manuscript_story_1',
        title: 'Elara Vance',
      })
    })

    it('proposes nothing it would refuse to do', async () => {
      await seed()
      const ctx = { ...context, propose: true, edits: [] }
      const result = await executeMoveDocument({ path: 'notes', to: 'notes/Characters/Notes' }, ctx)

      expect(result.error).toContain('inside itself')
      expect(ctx.edits).toEqual([])
    })

    it('says why when what it proposed can no longer be done', async () => {
      await seed()
      const ctx = { ...context, propose: true, edits: [] }
      await executeMoveDocument({ path: 'notes/Characters/Elara', to: 'manuscript/Elara' }, ctx)
      store.deleteDocument('lore_1')

      expect(await applyProposal(STORY, ctx.edits[0])).toHaveProperty('error')
    })

    it('records the move, so a rewind can put it back', async () => {
      await seed()
      const ctx = { ...context, edits: [] }
      await executeMoveDocument({ path: 'notes/Characters/Elara', to: 'manuscript/Elara' }, ctx)

      expect(recorded(ctx)).toEqual([
        {
          documentId: 'lore_1',
          path: 'manuscript/Elara',
          tool: 'move_document',
          old: 'notes/Characters/Elara',
          new: 'manuscript/Elara',
        },
      ])
    })
  })

  describe('append_document', () => {
    it('adds to the end, leaving what is there alone', async () => {
      await seed()
      const result = await executeAppendDocument(
        { path: 'manuscript/Chapter 1', text: 'The gate stood open.' },
        context
      )

      expect(result.success).toBe(true)
      const content = store.getDocument('sc_1').content
      expect(content).toContain('Snow fell on the road.')
      expect(content).toContain('The gate stood open.')
      expect(content.indexOf('Snow fell')).toBeLessThan(content.indexOf('The gate'))
    })

    it('refuses a folder', async () => {
      await seed()
      const result = await executeAppendDocument({ path: 'notes/Characters', text: 'x' }, context)
      expect(result.error).toContain('folder has no content')
    })

    it('refuses empty text', async () => {
      await seed()
      const result = await executeAppendDocument(
        { path: 'manuscript/Chapter 1', text: '  ' },
        context
      )
      expect(result.error).toContain('No text provided')
    })

    it('reports a miss rather than guessing', async () => {
      await seed()
      const result = await executeAppendDocument({ path: 'Nobody', text: 'x' }, context)
      expect(result.error).toContain('Nobody')
    })
  })

  describe('appendTarget', () => {
    it('finds the document an append still being written goes to', async () => {
      await seed()
      expect(await appendTarget(STORY, undefined, '/Manuscript/chapter 1')).toEqual({
        documentId: 'sc_1',
        suggested: false,
      })
    })

    it('says the text goes in as a suggestion in a chat that asks first', async () => {
      await seed()
      expect(await appendTarget(STORY, undefined, 'manuscript/Chapter 1', true)).toEqual({
        documentId: 'sc_1',
        suggested: true,
      })
    })

    it('finds nothing the call would be refused, or that is plain', async () => {
      await seed()
      expect(await appendTarget(STORY, undefined, 'Nobody')).toBeNull()
      expect(await appendTarget(STORY, undefined, 'notes/Characters')).toBeNull()

      store.updateDocument('lore_1', { hidden: true })
      expect(await appendTarget(STORY, undefined, 'notes/Characters/Elara')).toBeNull()

      store.updateDocument('sc_1', { plain: true })
      expect(await appendTarget(STORY, undefined, 'manuscript/Chapter 1')).toBeNull()
    })

    it('reads the text as the tool writes it', () => {
      expect(appendedText('A {==cold==}{>>cabcd2<<} night{++, still++}{>>sabcd2<<}.')).toBe(
        'A cold night, still.'
      )
      expect(appendedText(undefined)).toBe('')
    })
  })

  describe('hidden documents', () => {
    // The writer decides what the model gets to see. A hidden document is not
    // in the model's project: not listed, not readable, not searchable — and a
    // path it was never shown reads the same whether it guessed it or not.
    it('are left out of the project listing', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      const paths = await listedPaths()
      expect(paths).not.toContain('notes/Characters/Elara')
      expect(paths).toContain('manuscript/Chapter 1')
    })

    it('take everything under a hidden folder with them', async () => {
      await seed()
      store.updateDocument('cat_1', { hidden: true })

      const paths = await listedPaths()
      expect(paths).not.toContain('notes/Characters')
      expect(paths).not.toContain('notes/Characters/Elara')
      expect(paths).toContain('notes')
    })

    it('cannot be read, even by a path guessed right', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      const result = await executeReadDocument({ path: 'notes/Characters/Elara' }, context)
      expect(result.error).toContain('notes/Characters/Elara')
      expect(result.content).toBeUndefined()
    })

    it('are left out of a folder read', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      expect(await executeListDocuments({ path: 'notes/Characters' }, context)).toBe(
        '"notes/Characters" is empty.'
      )
    })

    it('are not searched', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      const result = await executeSearchDocuments({ query: 'knight' }, context)
      expect(result.results).toEqual([])
    })

    it('cannot be written to', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      const update = await executeUpdateDocument(
        { path: 'notes/Characters/Elara', updates: { summary: 'x' } },
        context
      )
      const append = await executeAppendDocument(
        { path: 'notes/Characters/Elara', text: 'x' },
        context
      )
      const edit = await executeEditDocument(
        { path: 'notes/Characters/Elara', old: 'knight', new: 'baker' },
        context
      )

      expect(update.error).toBeDefined()
      expect(append.error).toBeDefined()
      expect(edit.error).toBeDefined()
      expect(store.getDocument('lore_1').summary).toBe('A knight.')
      expect(store.getDocument('lore_1').content).toBe('A knight of the north.')
    })

    it('still hold their path, so nothing is created on top of one', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })

      const result = await executeCreateDocument(
        { path: 'notes/Characters/Elara', content: 'Another one.' },
        context
      )

      expect(result.error).toContain('not available')
      // Not the visible collision's advice: update_document would find nothing there.
      expect(result.error).not.toContain('update_document')
      expect(store.getChildren('cat_1')).toHaveLength(1)
    })

    it('come back when shown again', async () => {
      await seed()
      store.updateDocument('lore_1', { hidden: true })
      store.updateDocument('lore_1', { hidden: false })

      const paths = await listedPaths()
      expect(paths).toContain('notes/Characters/Elara')
    })
  })

  describe('edit_document', () => {
    const chapter = 'manuscript/Chapter 1'

    it('replaces one passage and leaves the rest as it was', async () => {
      await seed()
      store.updateDocument('sc_1', { content: '# One\n\nSnow fell on the road.\nIt was cold.' })

      const result = await executeEditDocument(
        { path: chapter, old: 'Snow fell on the road.', new: 'Rain lashed the road.' },
        context
      )

      expect(result).toMatchObject({
        success: true,
        document: { id: 'sc_1', path: chapter },
        charactersRemoved: 22,
        charactersWritten: 21,
      })
      expect(store.getDocument('sc_1').content).toBe('# One\n\nRain lashed the road.\nIt was cold.')
    })

    it('removes a passage when the new text is empty', async () => {
      await seed()
      await executeEditDocument({ path: chapter, old: ' on the road', new: '' }, context)
      expect(store.getDocument('sc_1').content).toBe('Snow fell.')
    })

    it('writes a dollar sign as a dollar sign', async () => {
      await seed()
      await executeEditDocument({ path: chapter, old: 'Snow', new: 'It cost $& and' }, context)
      expect(store.getDocument('sc_1').content).toBe('It cost $& and fell on the road.')
    })

    it('refuses a passage that is not there, and shows the nearest lines', async () => {
      await seed()
      store.updateDocument('sc_1', {
        content: '# One\n\nSnow fell on the road.\nThe gate was shut.\nNobody came.',
      })

      const result = await executeEditDocument(
        { path: chapter, old: 'The gate was open.', new: 'x' },
        context
      )

      expect(result.error).toContain('not found')
      expect(result.error).toContain('exactly as read_document gave it')
      expect(result.nearest).toBe('Snow fell on the road.\nThe gate was shut.\nNobody came.')
      expect(store.getDocument('sc_1').content).toContain('The gate was shut.')
    })

    it('says so when only the spacing differs', async () => {
      await seed()
      const result = await executeEditDocument(
        { path: chapter, old: 'Snow fell\non the road.', new: 'x' },
        context
      )
      expect(result.error).toContain('line breaks or spacing differ')
      expect(result.nearest).toBe('Snow fell on the road.')
    })

    it('refuses a passage that appears more than once, with the count', async () => {
      await seed()
      store.updateDocument('sc_1', { content: 'The road. The road. The end.' })

      const result = await executeEditDocument(
        { path: chapter, old: 'The road.', new: 'x' },
        context
      )

      expect(result.error).toContain('appears 2 times')
      expect(store.getDocument('sc_1').content).toBe('The road. The road. The end.')
    })

    it('needs a passage', async () => {
      await seed()
      const result = await executeEditDocument({ path: chapter, old: '', new: 'x' }, context)
      expect(result.error).toContain('append_document')
    })

    it('refuses a folder and a path that is not there', async () => {
      await seed()
      expect(
        (await executeEditDocument({ path: 'notes', old: 'a', new: 'b' }, context)).error
      ).toContain('folder')
      expect(
        (await executeEditDocument({ path: 'Nobody', old: 'a', new: 'b' }, context)).error
      ).toContain('Nobody')
    })
  })

  /** What a context recorded, without the names each change is given. */
  const recorded = ctx => ctx.edits.map(({ id: _id, ...edit }) => edit)

  describe('what a turn records', () => {
    const chapter = 'manuscript/Chapter 1'
    /** A context keeping a record, the way the turn does. */
    const recording = () => ({ ...context, edits: [] })

    it('records an edit as the pair it applied', async () => {
      await seed()
      const ctx = recording()
      await executeEditDocument({ path: chapter, old: 'Snow', new: 'Rain' }, ctx)
      expect(recorded(ctx)).toEqual([
        { documentId: 'sc_1', path: chapter, tool: 'edit_document', old: 'Snow', new: 'Rain' },
      ])
    })

    it('names each change, so a decision on it can be told from the copy', async () => {
      await seed()
      const ctx = recording()
      await executeEditDocument({ path: chapter, old: 'Snow', new: 'Rain' }, ctx)
      await executeAppendDocument({ path: chapter, text: 'More.' }, ctx)
      const ids = ctx.edits.map(edit => edit.id)
      expect(ids.every(id => typeof id === 'string' && id.length > 0)).toBe(true)
      expect(new Set(ids).size).toBe(2)
    })

    it('records a folder it made, so a rewind can take it away', async () => {
      await seed()
      const ctx = recording()
      const made = await executeCreateFolder({ path: 'notes/Factions' }, ctx)
      expect(recorded(ctx)).toEqual([
        {
          documentId: made.document.id,
          path: 'notes/Factions',
          tool: 'create_folder',
          old: '',
          new: '',
        },
      ])
    })

    it('records a rewrite as the smallest pair the two bodies allow', async () => {
      await seed()
      const ctx = recording()
      await executeUpdateDocument(
        { path: chapter, updates: { content: 'Snow fell on the hill.', title: 'One' } },
        ctx
      )
      expect(recorded(ctx)).toEqual([
        { documentId: 'sc_1', path: chapter, tool: 'update_document', old: 'road', new: 'hill' },
      ])
    })

    it('records an append as what arrived at the end', async () => {
      await seed()
      const ctx = recording()
      await executeAppendDocument({ path: chapter, text: 'Then hail.' }, ctx)
      expect(recorded(ctx)).toEqual([
        {
          documentId: 'sc_1',
          path: chapter,
          tool: 'append_document',
          old: '',
          new: '\n\nThen hail.',
        },
      ])
    })

    it('records a creation with what was created', async () => {
      await seed()
      const ctx = recording()
      const result = await executeCreateDocument({ path: 'Verse', content: 'Once.' }, ctx)
      expect(recorded(ctx)).toEqual([
        {
          documentId: result.document.id,
          path: 'Verse',
          tool: 'create_document',
          old: '',
          new: 'Once.',
        },
      ])
    })

    it('records nothing for a change that did not happen', async () => {
      await seed()
      const ctx = recording()
      await executeEditDocument({ path: chapter, old: 'Nope', new: 'x' }, ctx)
      await executeUpdateDocument({ path: chapter, updates: { summary: 'only this' } }, ctx)
      expect(recorded(ctx)).toEqual([])
    })

    it('writes anyway when nobody is keeping a record', async () => {
      await seed()
      await executeEditDocument({ path: chapter, old: 'Snow', new: 'Rain' }, context)
      expect(store.getDocument('sc_1').content).toBe('Rain fell on the road.')
    })
  })

  describe('asking the writer first', () => {
    const chapter = 'manuscript/Chapter 1'
    /** A context that asks first and keeps a record, the way the turn does in ask mode. */
    const asking = () => ({ ...context, propose: true, edits: [] })
    /** The chapter as a plain document, which holds no suggestions: a change to it is proposed in the chat. */
    const seedPlain = async () => {
      await seed()
      store.updateDocument('sc_1', { plain: true })
    }

    it('proposes an edit instead of making it, and tells the model so', async () => {
      await seedPlain()
      const ctx = asking()
      const result = await executeEditDocument({ path: chapter, old: 'Snow', new: 'Rain' }, ctx)

      expect(result).toEqual({ proposed: true, document: { path: chapter }, note: PROPOSED_NOTE })
      expect(store.getDocument('sc_1').content).toBe('Snow fell on the road.')
      expect(recorded(ctx)).toEqual([
        {
          documentId: 'sc_1',
          path: chapter,
          tool: 'edit_document',
          old: 'Snow',
          new: 'Rain',
          status: 'proposed',
        },
      ])
    })

    it('still refuses a misquote, so it is corrected before the writer sees it', async () => {
      await seed()
      const ctx = asking()
      const result = await executeEditDocument({ path: chapter, old: 'Sleet', new: 'x' }, ctx)
      expect(result.error).toContain('not found')
      expect(recorded(ctx)).toEqual([])
    })

    it('proposes a rewrite, and a summary sent with it changes nothing', async () => {
      await seedPlain()
      const ctx = asking()
      const before = store.getDocument('sc_1').summary
      await executeUpdateDocument(
        { path: chapter, updates: { content: 'Rewritten.', summary: 'New summary.' } },
        ctx
      )
      expect(store.getDocument('sc_1').content).toBe('Snow fell on the road.')
      expect(store.getDocument('sc_1').summary).toBe(before)
      expect(recorded(ctx)).toEqual([
        {
          documentId: 'sc_1',
          path: chapter,
          tool: 'update_document',
          old: 'Snow fell on the road.',
          new: 'Rewritten.',
          status: 'proposed',
        },
      ])
    })

    it('proposes an append and a creation', async () => {
      await seedPlain()
      const ctx = asking()
      await executeAppendDocument({ path: chapter, text: 'Then hail.' }, ctx)
      await executeCreateDocument({ path: 'Verse', content: 'Once.', summary: 'A verse.' }, ctx)

      expect(store.getDocument('sc_1').content).toBe('Snow fell on the road.')
      expect(store.getChildren(rootIdFor(STORY)).map(d => d.title)).not.toContain('Verse')
      expect(recorded(ctx)).toEqual([
        {
          documentId: 'sc_1',
          path: chapter,
          tool: 'append_document',
          old: '',
          new: 'Then hail.',
          status: 'proposed',
        },
        {
          documentId: '',
          path: 'Verse',
          tool: 'create_document',
          old: '',
          new: 'Once.',
          status: 'proposed',
        },
      ])
    })

    describe('applyProposal', () => {
      it('makes a script the writer accepted as it was proposed', async () => {
        await seed()
        const code = 'counts = {**a, **b}\n\n\n\nprint(counts)\n'
        const applied = await applyProposal(STORY, {
          documentId: '',
          path: 'tally.py',
          tool: 'create_document',
          old: '',
          new: code,
          status: 'proposed',
        })
        const created = store.getDocument(applied.documentId)
        expect(created.plain).toBe(true)
        expect(created.content).toBe(code)
      })

      it('makes an edit the writer accepted and returns the pair as applied', async () => {
        await seed()
        const applied = await applyProposal(STORY, {
          documentId: 'sc_1',
          path: chapter,
          tool: 'edit_document',
          old: 'Snow',
          new: 'Rain',
          status: 'proposed',
        })
        expect(applied).toEqual({ documentId: 'sc_1', path: chapter, old: 'Snow', new: 'Rain' })
        expect(store.getDocument('sc_1').content).toBe('Rain fell on the road.')
      })

      it('refuses an edit whose passage has changed since', async () => {
        await seed()
        store.updateDocument('sc_1', { content: 'Sleet fell.' })
        const applied = await applyProposal(STORY, {
          documentId: 'sc_1',
          path: chapter,
          tool: 'edit_document',
          old: 'Snow',
          new: 'Rain',
          status: 'proposed',
        })
        expect(applied).toEqual({ error: 'The passage has changed since this was proposed.' })
        expect(store.getDocument('sc_1').content).toBe('Sleet fell.')
      })

      it('appends and rewrites as the tools would have', async () => {
        await seed()
        const appended = await applyProposal(STORY, {
          documentId: 'sc_1',
          path: chapter,
          tool: 'append_document',
          old: '',
          new: 'Then hail.',
          status: 'proposed',
        })
        expect(appended).toMatchObject({ old: '', new: '\n\nThen hail.' })
        const before = store.getDocument('sc_1').content
        const rewritten = await applyProposal(STORY, {
          documentId: 'sc_1',
          path: chapter,
          tool: 'update_document',
          old: 'x',
          new: 'All new.',
          status: 'proposed',
        })
        expect(store.getDocument('sc_1').content).toBe('All new.')
        // The pair as applied, cut small: enough to undo it with.
        expect('All new.'.replace(rewritten.new, rewritten.old)).toBe(before)
      })

      it('creates what was proposed, summary and all', async () => {
        await seed()
        const created = await applyProposal(STORY, {
          documentId: '',
          path: 'Verse',
          tool: 'create_document',
          old: '',
          new: 'Once.',
          summary: 'A verse.',
          status: 'proposed',
        })
        expect(created).toMatchObject({ path: 'Verse', old: '', new: 'Once.' })
        const document = store.getDocument(created.documentId)
        expect(document).toMatchObject({ title: 'Verse', content: 'Once.', summary: 'A verse.' })
      })

      it('reports a document that is gone', async () => {
        await seed()
        const applied = await applyProposal(STORY, {
          documentId: 'nobody',
          path: 'x',
          tool: 'edit_document',
          old: 'a',
          new: 'b',
          status: 'proposed',
        })
        expect(applied.error).toContain('No document')
      })
    })
  })

  describe('a document that holds others', () => {
    /** The seed, with a chapter holding a scene and a card's picture holding its fields. */
    const seedHolding = async () => {
      await seed()
      store.createDocument({
        id: 'arrival',
        storyId: STORY,
        parentId: 'sc_1',
        type: 'text',
        title: 'Arrival',
        content: 'She came by the river.',
      })
      store.createDocument({
        id: 'wren',
        storyId: STORY,
        parentId: notesIdFor(STORY),
        type: 'file',
        title: 'Wren',
        mime: 'image/png',
        kind: 'portrait',
      })
      store.createDocument({
        id: 'description',
        storyId: STORY,
        parentId: 'wren',
        type: 'text',
        title: 'Description',
        content: 'Quick and quiet by the river.',
      })
    }

    it('is listed as a document, with what it holds under it by paths through it', async () => {
      await seedHolding()

      expect(await executeListDocuments({}, context)).toBe(
        [
          'manuscript/',
          'manuscript/Chapter 1 — 5 words',
          'manuscript/Chapter 1/Arrival — 5 words',
          'notes/',
          'notes/Characters/',
          'notes/Characters/Elara — 5 words',
          '  A knight.',
          'notes/Wren — file, png, 0 words',
          'notes/Wren/Description — 6 words',
        ].join('\n')
      )
      expect(await executeListDocuments({ path: 'manuscript', depth: 1 }, context)).toBe(
        'manuscript/Chapter 1 — 5 words, 1 inside, not listed'
      )
    })

    it('lists what it holds, and is a document to read when it holds nothing', async () => {
      await seedHolding()

      expect(await executeListDocuments({ path: 'notes/Wren' }, context)).toBe(
        'notes/Wren/Description — 6 words'
      )
      expect(await executeListDocuments({ path: 'notes/Characters/Elara' }, context)).toEqual({
        error: '"notes/Characters/Elara" is a document, not a folder. read_document reads it.',
      })
    })

    it('reads as itself, saying what it holds, and what it holds by its path', async () => {
      await seedHolding()

      expect(await executeReadDocument({ path: 'manuscript/Chapter 1' }, context)).toMatchObject({
        content: 'Snow fell on the road.',
        holds: '1 inside; list_documents with its path lists them.',
      })
      expect(
        await executeReadDocument({ path: 'manuscript/Chapter 1/Arrival' }, context)
      ).toMatchObject({ content: 'She came by the river.' })
      expect(
        await executeReadDocument({ path: 'notes/Characters/Elara' }, context)
      ).not.toHaveProperty('holds')
      expect(await executeDescribeDocument({ path: 'notes/Wren' }, context)).toMatchObject({
        holds: '1 inside; list_documents with its path lists them.',
      })
    })

    it('says where what it holds is when a read leaves it out of the path', async () => {
      await seedHolding()

      expect(await executeReadDocument({ path: 'notes/Description' }, context)).toEqual({
        error: 'No document at "notes/Description". "notes/Wren/Description" goes by that name.',
      })
    })

    it('is searched with what it holds, and one that holds nothing alone', async () => {
      await seedHolding()

      const paths = async path =>
        (await executeSearchDocuments({ query: 'river', path }, context)).results.map(
          hit => hit.path
        )
      expect(await paths('notes/Wren')).toEqual(['notes/Wren/Description'])
      expect(await paths('manuscript/Chapter 1')).toEqual(['manuscript/Chapter 1/Arrival'])
      expect(await paths('manuscript/Chapter 1/Arrival')).toEqual(['manuscript/Chapter 1/Arrival'])
    })

    it('takes nothing new: a document is made and moved into a folder', async () => {
      await seedHolding()

      expect(
        await executeCreateDocument({ path: 'manuscript/Chapter 1/Leaving', content: 'x' }, context)
      ).toEqual({ error: '"manuscript/Chapter 1" is a document, not a folder' })
      expect(
        await executeMoveDocument(
          { path: 'notes/Characters/Elara', to: 'notes/Wren/Elara' },
          context
        )
      ).toMatchObject({ error: expect.stringContaining('is a document, not a folder') })
    })

    it('renames what it holds where it is, and lets it out, but takes nothing back', async () => {
      await seedHolding()

      expect(
        await executeMoveDocument(
          { path: 'manuscript/Chapter 1/Arrival', to: 'manuscript/Chapter 1/Landing' },
          context
        )
      ).toMatchObject({ success: true, document: { path: 'manuscript/Chapter 1/Landing' } })
      expect(store.getDocument('arrival')).toMatchObject({ parentId: 'sc_1', title: 'Landing' })

      expect(
        await executeMoveDocument(
          { path: 'manuscript/Chapter 1/Landing', to: 'manuscript/Landing' },
          context
        )
      ).toMatchObject({ success: true, document: { path: 'manuscript/Landing' } })
      expect(
        await executeMoveDocument(
          { path: 'manuscript/Landing', to: 'manuscript/Chapter 1/Landing' },
          context
        )
      ).toEqual({ error: '"manuscript/Chapter 1" is a document, not a folder' })
    })

    it('takes a document made and moved into it when it is a card', async () => {
      await seedHolding()
      store.updateDocument('wren', { kind: 'card' })

      expect(
        await executeCreateDocument({ path: 'notes/Wren/Notes', content: 'Owes Elara.' }, context)
      ).toMatchObject({ success: true, document: { path: 'notes/Wren/Notes' } })
      expect(
        await executeMoveDocument(
          { path: 'notes/Characters/Elara', to: 'notes/Wren/Elara' },
          context
        )
      ).toMatchObject({ success: true, document: { path: 'notes/Wren/Elara' } })
      expect(store.getDocument('lore_1').parentId).toBe('wren')
    })

    it('goes to the trash with what it holds, and says how much', async () => {
      await seedHolding()

      expect(await executeDeleteDocument({ path: 'notes/Wren' }, context)).toMatchObject({
        success: true,
        deleted: { path: 'notes/Wren', type: 'file', inside: 1 },
      })
      expect(store.getDocument('description')).toBeNull()
    })
  })

  describe('nearestContext', () => {
    it('picks the line most like the first line of the passage, with its neighbours', () => {
      const content = 'a b c\nsnow fell on the road\nthe gate was shut\nnobody came\nthe end'
      expect(nearestContext(content, 'the gate was open\nand more')).toBe(
        'snow fell on the road\nthe gate was shut\nnobody came'
      )
    })

    it('falls back to the opening when nothing is alike', () => {
      expect(nearestContext('one\ntwo\nthree\nfour', 'zzz qqq')).toBe('one\ntwo\nthree')
      expect(nearestContext('', 'x')).toBe('')
    })
  })

  describe('content goes through the document API', () => {
    // Which knows whether the editor holds the document. These tests have no
    // editor open, so the store is where the words land.
    it('appends as a block of its own', async () => {
      await seed()
      await executeAppendDocument({ path: 'manuscript/Chapter 1', text: 'The gate.' }, context)
      expect(store.getDocument('sc_1').content).toBe('Snow fell on the road.\n\nThe gate.')
    })

    it('replaces content, and leaves the summary alone', async () => {
      await seed()
      const before = store.getDocument('sc_1').summary
      await executeUpdateDocument(
        {
          path: 'manuscript/Chapter 1',
          updates: { content: 'Rain, this time.', summary: 'Elara leaves.' },
        },
        context
      )
      expect(store.getDocument('sc_1').content).toBe('Rain, this time.')
      expect(store.getDocument('sc_1').summary).toBe(before)
    })
  })
})

describe('digestAbout', () => {
  it('puts the line in front of the paragraph unless the paragraph begins with it', () => {
    expect(digestAbout({ line: 'An atlas.', text: 'Its coasts.', of: 'x', made: 1 })).toBe(
      'An atlas. Its coasts.'
    )
    expect(digestAbout({ line: 'An atlas', text: 'Its coasts.', of: 'x', made: 1 })).toBe(
      'An atlas. Its coasts.'
    )
    expect(
      digestAbout({ line: 'An atlas.', text: 'An atlas. Its coasts.', of: 'x', made: 1 })
    ).toBe('An atlas. Its coasts.')
  })
})
