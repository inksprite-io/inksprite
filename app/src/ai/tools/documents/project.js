/**
 * @module ai/tools/documents/project
 * @description The project as the document tools see it: a chat's view of the tree, a document found by its path, what the writer attached to a message, and the project block's overview. See ./index.js.
 */

import { nanoid } from 'nanoid'
import { useDocumentsStore } from '@/stores/documentsStore.js'
import { useChatsStore } from '@/stores/chatsStore.js'
import { useDocuments } from '@/composables/useDocuments.js'
import { rootIdFor } from '@/stores/migrations/projectTree.js'
import { documentPath, documentTitles } from '@/utils/documentPath.js'
import { diffAppend, diffEdit } from '@/utils/edits.js'
import { chatVisibility } from '@/utils/visibility.js'
import { textHash } from '@/ai/context/reads.js'
import { skillWithFile } from '../skills/use_skill.js'
import { isSourceFile, repositoryOf } from '@/source/tree.js'
import { lineCount } from '@/source/text.js'
import { OPEN_MARKUP, countOpen, withoutComments } from '@/editor/comments.js'
import { holdsSuggestions } from '@/editor/suggestionText.js'
import { seenText } from '../commentReads.js'
import { namesOf, substitute } from '@/cards/macros.js'
import { currentDigests } from '@/jobs/index.js'
import { counted } from './common.js'

/**
 * Whether a call is a connected app's, and not a chat's model's: its posts
 * go under a name of its own. It is told nothing of the writer's chats or
 * skills, which are no part of the projects opened to it.
 *
 * @param {ToolContext|null|undefined} context
 * @returns {boolean}
 */
const byConnectedApp = context => Boolean(context?.postsAs)

/**
 * The answer for a path nothing is at. When the path is one of the files of a
 * skill the model loads, it says how that is read: told only that there is no
 * such document, a model asked to read a skill's file goes on looking among
 * the project's. When something elsewhere goes by the name the path ends in,
 * it says where (see `namedElsewhere`).
 *
 * @param {string} path
 * @param {string[]} [named] - Paths of what goes by that name elsewhere
 * @param {ToolContext|null} [context] - Whose call it is. A connected app
 *   has no skills to load, and is not told the name of one of the writer's.
 * @returns {{error: string}}
 */
export function noDocument(path, named = [], context = null) {
  const owner = byConnectedApp(context) ? null : skillWithFile(path)
  return {
    error: owner
      ? `No document at "${path}". It is one of the ${owner} skill's files, not a document: read it with use_skill(name: "${owner}", file: "${path}").`
      : `No document at "${path}". ${goesByThatName(named) || 'list_documents shows what the project holds.'}`,
  }
}

/**
 * Where something by the name a missed path ends in is: a model told to
 * delete "the Standups folder" asks for "Standups", and the folder is
 * "Notes/Standups". Told only that nothing is at "Standups", a model has
 * listed the top of the project, searched for the word, found neither, and
 * told the writer there is no such folder. A model also drops a document
 * that holds others from the path of what it holds, taking "Rules/House
 * rules/House rules (Markdown)" for a slip. Only said, never acted on: two
 * folders can hold one name, and the path is the address.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {string} path
 * @param {(document: Document) => boolean} [sees] - Absent for every document
 * @param {(document: Document) => boolean} [kind] - Which documents count: folders, for a folder asked for
 * @returns {string[]} A few paths, those nearest the top first
 */
export function namedElsewhere(api, storyId, path, sees, kind = () => true) {
  const name = norm(path).replace(/\/+$/, '').split('/').pop()
  if (!name) return []
  return (sees ? visibleDocuments(api, storyId, sees) : allDocuments(api, storyId))
    .filter(document => norm(document.title) === name && kind(document))
    .map(document => pathOf(api, document))
    .sort((a, b) => a.split('/').length - b.split('/').length)
    .slice(0, 3)
}

/**
 * @param {string[]} named - Paths from `namedElsewhere`
 * @returns {string} A sentence saying where they are, or nothing
 */
export function goesByThatName(named) {
  if (named.length === 0) return ''
  if (named.length === 1) return `"${named[0]}" goes by that name.`
  return `These go by that name: ${named.map(path => `"${path}"`).join(', ')}.`
}

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('prosemirror-model').Node} Node */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {ReturnType<typeof useDocuments>} DocumentsApi */

/** @param {string} s */
export const norm = s => (s || '').trim().toLowerCase()

/** @typedef {import('@/types/models.js').DocumentEdit} DocumentEdit */

/**
 * Tell the turn what a tool changed, when the turn is keeping a record. Each
 * change gets a name, so a decision the writer makes on it while the turn is
 * still writing can be told apart from the turn's own copy.
 * @param {ToolContext} context
 * @param {Omit<DocumentEdit, 'id'>} edit
 */
export const record = (context, edit) => context?.edits?.push({ id: nanoid(), ...edit })

/**
 * What the model is told when it tries to write into a file.
 *
 * A file's text is what was read out of the file — a paper's pages — and a
 * model rewriting it would be rewriting the paper. Its title is
 * the listing's and can change; what it says is the file's.
 *
 * @param {string} path
 * @returns {string}
 */
export const fileIsNotWritten = path =>
  `"${path}" is a file. Its text is what was read out of the file and is not written to; put what you have to say in a document of its own.`

/** What the model is told when a change waits on the writer. */
export const PROPOSED_NOTE =
  'Proposed to the writer, who will accept or reject it in the chat. Do not call further tools on this document this turn; tell the writer what you proposed and why.'

/**
 * Record a change as proposed rather than making it, and say so.
 * @param {ToolContext} context
 * @param {Omit<DocumentEdit, 'id'|'status'>} edit - With the tool's own arguments as `old` and `new`
 */
export function propose(context, edit) {
  record(context, { ...edit, status: 'proposed' })
  return { proposed: true, document: { path: edit.path }, note: PROPOSED_NOTE }
}

/**
 * What a write changed, as the smallest pair that can undo it and make it
 * again. An append's is what arrived at the end; see diffAppend. A
 * suggestion's is found where it is, whatever tool made it.
 * @param {string} tool
 * @param {string} before
 * @param {string} after
 * @param {boolean} [suggested]
 */
export const pairOf = (tool, before, after, suggested = false) =>
  tool === 'append_document' && !suggested ? diffAppend(before, after) : diffEdit(before, after)

/**
 * Run a write and record what it changed as the smallest reversible pair,
 * with the comment threads it changed beside the text.
 * @param {ToolContext} context
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {string} tool
 * @param {() => void} write
 * @param {import('@/types/models.js').CommentChange[]} [comments]
 * @param {boolean} [suggested] - Whether the write was a suggestion
 */
export function recording(context, api, document, tool, write, comments, suggested = false) {
  const before = api.currentContent(document.id)
  let from = ''
  api.fromOutside(document.id, 'model', () => {
    // Read here, once the editor has written out what the writer typed:
    // that is theirs, and not what the model had.
    from = keyNow(document.id)
    write()
  })
  noteWrite(context, api, document, from)
  const pair = pairOf(tool, before, api.currentContent(document.id), suggested)
  if (pair) {
    record(context, {
      documentId: document.id,
      path: pathOf(api, document),
      tool,
      ...pair,
      ...(comments?.length ? { comments } : {}),
      ...(suggested ? { suggested: true } : {}),
    })
  }
}

/** @typedef {import('@/utils/visibility.js').ChatMarks} ChatMarks */

/**
 * Load a story's tree and hand back the pieces the tools need, with how the
 * chat asking reads it.
 *
 * A chat with names reads the tree through them: `api` is a view whose
 * documents have the names filled in, and `stored` the tree as it is, for
 * what has to be said about the text itself rather than read from it.
 *
 * @param {string} storyId
 * @param {(ChatMarks & {id?: string, userName?: string, characterName?: string})|string|null} [chat] -
 *   The chat, or its id. Without one only what is hidden outright is left out,
 *   which is what the writer's own Accept reads by, nothing is filled in, and
 *   no suggestion is seen made.
 */
export async function open(storyId, chat) {
  const api = useDocuments(storyId)
  await api.init()
  const marks = typeof chat === 'string' ? useChatsStore().getChatById(chat) : chat
  const chatId = typeof chat === 'string' ? chat : chat?.id
  const { sees, markFor } = chatVisibility(marks, api.get)
  const names = namesOf(marks)
  return {
    api: readerView(api, names, chatId),
    stored: api,
    chatId,
    names,
    store: useDocumentsStore(),
    sees,
    markFor,
    marks,
  }
}

/**
 * The tree as a chat reads it. A text document's text comes without the
 * comments' markup, whose threads a read lists after the text, with the
 * chat's own pending suggestions made and every other not, and a chat with
 * names has them filled in. Documents are what the view hands out, so a
 * tool walking the tree, building a path, reading a body or searching one
 * never meets a marker or a macro, and every offset it gives is of the text
 * the model is shown; writes go to the tree as it is.
 *
 * @param {DocumentsApi} api
 * @param {import('@/cards/macros.js').Names|null} names
 * @param {string|null|undefined} chatId
 * @returns {DocumentsApi}
 */
function readerView(api, names, chatId) {
  const read = (/** @type {Document|undefined} */ document) =>
    document && readable(document, names, chatId)
  return {
    ...api,
    get: id => read(api.get(id)),
    childrenOf: id => api.childrenOf(id).map(read),
  }
}

/**
 * A document as a chat reads it: the names in its title, summary, digest
 * and text, and its text without the comments' markup and with suggestions
 * as the chat sees them. The same document back when there is nothing to
 * change.
 *
 * The text only when it is asked for: a path is built from every document
 * above it, and the tree is walked whole for every listing and search, while
 * the body of a long file is read rarely.
 *
 * @param {Document} document
 * @param {import('@/cards/macros.js').Names|null} names
 * @param {string|null|undefined} chatId
 * @returns {Document}
 */
function readable(document, names, chatId) {
  const content = document.type === 'text' ? document.content || '' : ''
  const marked = content.includes(OPEN_MARKUP) || (!document.plain && holdsSuggestions(content))
  if (!marked && !names) return document
  /** @type {string|null} */
  let shown = null
  const view = { ...document }
  if (names) {
    view.title = substitute(document.title, names)
    if (document.summary) view.summary = substitute(document.summary, names)
    if (document.digest) {
      view.digest = {
        ...document.digest,
        line: substitute(document.digest.line, names),
        text: substitute(document.digest.text, names),
        ...(document.digest.sections
          ? {
              sections: document.digest.sections.map(section => ({
                ...section,
                line: substitute(section.line, names),
              })),
            }
          : {}),
      }
    }
  }
  const text = () =>
    marked ? withoutComments(seenText(document, content, chatId)) : document.content
  return Object.defineProperty(view, 'content', {
    enumerable: true,
    get: () => (shown ??= names ? substitute(text(), names) : text()),
  })
}

/**
 * What a read of a document is told apart by, for telling whether it has
 * changed since: its text as stored and what its comments say, so a reply
 * or a resolve is a change as an edit is. Hashed by `readKey` for a read's
 * note, and by the project block from `documentLocator`'s text.
 *
 * @param {Document|undefined} document - As stored
 * @returns {string}
 */
export function readBasis(document) {
  const content = document?.content || ''
  const threads = document?.comments
  if (!threads) return content
  const said = Object.entries(threads).map(([id, thread]) => [id, thread.status, thread.posts])
  return `${content}\u0000${JSON.stringify(said)}`
}

/**
 * @param {Document|undefined} document - As stored
 * @returns {string}
 */
export const readKey = document => textHash(readBasis(document))

/**
 * A document's key as it is stored now.
 * @param {string} id
 * @returns {string}
 */
export const keyNow = id => readKey(useDocumentsStore().getDocument(id))

/**
 * Tell the turn its model changed a document itself, as the notes the call
 * leaves on its result in the stored trajectory: a read's (see readNotes),
 * and the document's key from before. The project block goes on from them,
 * so the model's own change is not listed as one and somebody else's still
 * is; see ai/context/reads.js.
 *
 * @param {ToolContext} context
 * @param {DocumentsApi} api - As the chat reads it, for the path
 * @param {Document} document - As it is now
 * @param {string} from - Its key before the change; empty for one the call made
 */
export function noteWrite(context, api, document, from) {
  context?.wrote?.({
    _document: document.id,
    _path: pathOf(api, document),
    _hash: keyNow(document.id),
    _from: from,
  })
}

/**
 * What a chat is called, for a suggestion its model made that another reader
 * is told of. Nothing for a connected app's, which has its own name.
 *
 * @param {string} chatId
 * @returns {string}
 */
const chatTitle = chatId => useChatsStore().getChatById(chatId)?.title || ''

/**
 * How a caller is told which chat suggested a change: by its title, for a
 * chat's own model. A connected app is told only that it was the assistant:
 * the writer's chats are no part of what is opened to it, their titles
 * among them.
 *
 * @param {ToolContext} context
 * @returns {((chatId: string) => string)|undefined}
 */
export const chatTitleFor = context => (byConnectedApp(context) ? undefined : chatTitle)

/**
 * The documents in a story, the root first, depth first: a document that
 * holds others before what it holds, as a folder is.
 *
 * The root is included because it is addressable: its title is the story's
 * name and its summary is the overview, both of which appear in every listing.
 * A name the model can read but not resolve would be a trap.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {(document: Document) => boolean} include - Whether a document is
 *   listed. One it refuses is still walked into: a chat can hide a folder
 *   and show one thing in it.
 * @returns {Document[]}
 */
function collectDocuments(api, storyId, include) {
  /** @type {Document[]} */
  const out = []
  const root = api.get(rootIdFor(storyId))
  if (root) out.push(root)

  const walk = (/** @type {string} */ parentId) => {
    for (const child of api.childrenOf(parentId)) {
      if (include(child)) out.push(child)
      walk(child.id)
    }
  }
  walk(rootIdFor(storyId))
  return out
}

/**
 * Every document in a story, hidden or not.
 *
 * Not the model's view — `visibleDocuments` is — and used only where the whole
 * tree has to be consulted, which is whether a path is free.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @returns {Document[]}
 */
export const allDocuments = (api, storyId) => collectDocuments(api, storyId, () => true)

/**
 * The project as the model in one chat may see it.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {(document: Document) => boolean} sees
 * @returns {Document[]}
 */
export const visibleDocuments = (api, storyId, sees) => collectDocuments(api, storyId, sees)

/**
 * Where a document sits, as a slash path.
 *
 * Paths are relative to the project root, so a chapter is
 * "manuscript/Chapter 1" rather than "My Story/manuscript/Chapter 1" — the
 * story's name in front of every path would be noise, and renaming the
 * project would move every document in it.
 *
 * That leaves the root itself with no name, so it is "/". It used to be the
 * story's title, which read fine on its own but was not a path: it prefixed
 * nothing below it, and it was not what `create_document` wanted for the top
 * level. One name for the root, and it is the one the model is shown.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @returns {string}
 */
export function pathOf(api, document) {
  // Spelled in one place, so that what the writer copies from the outline
  // and what the model is shown are the same string. The document is taken
  // as passed: a record names it as it was when the change was made.
  return documentPath(api.get, document)
}

/**
 * A document or folder by its path, as a chat sees and reads it, with its
 * path as the tools give it: for a tool kept in a module of its own. Null
 * when the chat sees nothing there.
 *
 * @param {string} storyId
 * @param {string|null|undefined} chatId
 * @param {string} path - `/` for the project
 * @returns {Promise<{document: Document, path: string}|null>}
 */
export async function documentForChat(storyId, chatId, path) {
  const { api, sees } = await open(storyId, chatId)
  const document = findByPath(api, storyId, path, sees)
  return document ? { document, path: pathOf(api, document) } : null
}

/**
 * Every document a chat sees, as it reads them, each with its path as the
 * tools give it and the titles that path is made of: for a tool kept in a
 * module of its own. The project itself first.
 *
 * @param {string} storyId
 * @param {string|null|undefined} chatId
 * @returns {Promise<{document: Document, path: string, titles: string[]}[]>}
 */
export async function documentsForChat(storyId, chatId) {
  const { api, sees } = await open(storyId, chatId)
  return visibleDocuments(api, storyId, sees).map(document => ({
    document,
    path: pathOf(api, document),
    titles: documentTitles(api.get, document),
  }))
}

/**
 * Find one document by its path.
 *
 * The path is the only address. It is the one the model always has — every
 * listing it sees is built from `pathOf` — and it is the only one that is
 * unique: a bare title took the first match in tree order, so with a "Notes"
 * in two folders the second was unreachable and nothing said so. Ids were
 * worse than redundant, since the project block deliberately withholds them.
 *
 * A leading slash is ignored and matching is case-insensitive. Neither is a
 * second way of addressing anything — they are the same path, written the way
 * a model shown a root of "/" will write it.
 *
 * A document the chat cannot see is not found, unless `sees` is left out to
 * ask for the whole tree. That is for `resolveNewPath` and nothing the model
 * calls: to it, a hidden path is not there.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {string} path
 * @param {(document: Document) => boolean} [sees] - Absent for every document
 * @returns {Document|null}
 */
export function findByPath(api, storyId, path, sees) {
  const trimmed = norm(path)
  if (!trimmed) return null

  const needle = trimmed.replace(/^\/+/, '').replace(/\/+$/, '')
  if (!needle) return api.get(rootIdFor(storyId))

  const documents = sees ? visibleDocuments(api, storyId, sees) : allDocuments(api, storyId)
  return documents.find(document => norm(pathOf(api, document)) === needle) || null
}

/**
 * Resolve the path a new document should be created at.
 *
 * The last segment is its title and everything before it is the folder it goes
 * in, which has to exist already. A model that writes "note/Elara" for
 * "notes/Elara" is told so, rather than getting a second folder one letter from
 * the first and no sign that anything went wrong — the same reason this has
 * never invented a parent. `create_folder` is how a folder comes to exist.
 *
 * Nothing is made inside a repository: its files are what was imported, and
 * a refresh settles it against where it came from.
 *
 * A path that is already taken is refused too. When the path is the address,
 * two documents sharing one makes the second unreachable. That includes a
 * path held by a document the model cannot see: a hidden one still holds its
 * place in the tree, and a second document there would leave the writer with
 * two of the same name and the model with one it can never reach again.
 *
 * The folder may be a card, which takes documents as a folder does. Any other
 * document holds only what an import or Convert put under it: nothing new
 * goes in, but what is there is renamed where it is, so a move names the
 * parent its document is in now as `stayingIn`.
 *
 * @param {DocumentsApi} api
 * @param {string} storyId
 * @param {string} path
 * @param {(document: Document) => boolean} sees
 * @param {{stayingIn?: string}} [options]
 * @returns {{parentId: string, title: string, path: string}|{error: string}}
 */
export function resolveNewPath(api, storyId, path, sees, { stayingIn } = {}) {
  const segments = (path || '')
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean)

  const title = segments.pop()
  if (!title) {
    return { error: 'Give the full path for the new document, e.g. "notes/Characters/Elara".' }
  }

  const parentPath = segments.join('/')
  const parent = parentPath
    ? findByPath(api, storyId, parentPath, sees)
    : api.get(rootIdFor(storyId))
  if (!parent) {
    return {
      error: `No folder at "${parentPath}". list_documents shows the folders that exist; create_folder adds one.`,
    }
  }
  if (!api.takesDocuments(parent) && parent.id !== stayingIn) {
    return { error: `"${parentPath}" is a document, not a folder` }
  }
  if (repositoryOf(api.get, parent)) {
    return { error: `"${parentPath}" is in a repository, which is read-only. Put it elsewhere.` }
  }

  const full = [parentPath, title].filter(Boolean).join('/')
  if (findByPath(api, storyId, full, sees)) {
    return { error: `"${full}" already exists. Use update_document to change it.` }
  }
  if (findByPath(api, storyId, full)) {
    return { error: `"${full}" is not available. Choose a different title.` }
  }

  return { parentId: parent.id, title, path: full }
}

/**
 * @typedef {Object} ProjectOverview
 * @property {string} project - The project's name
 * @property {string} [summary] - The story's overview, when someone wrote one
 * @property {string} [about] - What explore said the project holds, when no
 *   one wrote an overview
 * @property {{documents: number, folders: number}} size - How much of it the
 *   chat can see, so the model knows there is more than the block shows
 */

/**
 * How long a document is, for a model deciding whether to read it whole.
 *
 * A folder has no length of its own. A file says its pages too, when it has
 * them, since a page is what a paged read will take. A source file says
 * lines instead of words: code is read and cited by line. A text document
 * says how many of the writer's comments it holds, when it holds any.
 *
 * @param {Document} document
 * @param {(id: string) => Document|undefined} [get] - For telling a source
 *   file, which is one by being in a repository
 * @returns {{words?: number, pages?: number, lines?: number, comments?: number}}
 */
export function sizeOf(document, get) {
  if (document.type === 'folder') return {}
  if (get && isSourceFile(get, document)) return { lines: lineCount(document.content || '') }
  const comments = document.type === 'text' ? countOpen(document.comments) : 0
  return {
    words: document.wordCount || 0,
    ...(typeof document.pages === 'number' ? { pages: document.pages } : {}),
    ...(comments > 0 ? { comments } : {}),
  }
}
/**
 * Everything below `parentId` that the chat can see, depth first, each with how
 * many levels down it is: under a folder, or under a document that holds
 * others. One the chat cannot see is still walked into: a chat can hide a
 * folder and show one thing in it.
 *
 * @param {DocumentsApi} api
 * @param {string} parentId
 * @param {(document: Document) => boolean} sees
 * @returns {Array<{document: Document, depth: number}>}
 */
export function entriesBelow(api, parentId, sees) {
  /** @type {Array<{document: Document, depth: number}>} */
  const entries = []
  const walk = (/** @type {string} */ id, /** @type {number} */ depth) => {
    for (const child of api.childrenOf(id)) {
      if (sees(child)) entries.push({ document: child, depth })
      walk(child.id, depth + 1)
    }
  }
  walk(parentId, 1)
  return entries
}

/**
 * What a read says of a document that holds others, as an import may make
 * one: how many are under it, and where to find them. Nothing for one that
 * holds nothing the chat can see.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {(document: Document) => boolean} sees
 * @returns {{holds?: string}}
 */
export function holdsNote(api, document, sees) {
  const held = entriesBelow(api, document.id, sees).length
  if (held === 0) return {}
  return { holds: `${counted(held)} inside; list_documents with its path lists them.` }
}

/**
 * What the project block says of the project itself: its name, the story's
 * overview (or the line of explore's digest of it, where there is none), and
 * how much is in it for this chat.
 *
 * Not the tree. The block moves forward to the newest message every turn, so
 * no prompt cache covers it, and a listing there is paid in full on every
 * request; the model lists the project when it needs to.
 *
 * @param {string} storyId
 * @param {ChatMarks|null} [chat] - The chat it is for, whose marks say what it sees
 * @returns {Promise<ProjectOverview|null>}
 */
export async function projectOverview(storyId, chat) {
  const { api, sees } = await open(storyId, chat)
  const root = api.get(rootIdFor(storyId))
  if (!root) return null
  const summary = root.summary?.trim()
  const about = !summary && currentDigests(storyId)(root.id) ? root.digest?.line : undefined
  const seen = visibleDocuments(api, storyId, sees).filter(document => document.id !== root.id)
  const folders = seen.filter(document => document.type === 'folder').length
  return {
    project: root.title || 'Untitled',
    ...(summary ? { summary } : {}),
    ...(about ? { about } : {}),
    size: { documents: seen.length - folders, folders },
  }
}
