/**
 * @module ai/tools/documents/read
 * @description `read_document`: a document's text, whole, a slice or a section at a time, or by line.
 */

import { defineTool } from '../defined.js'
import { READ_BUDGET, isLong, offsetOfPage, pageAt, sectionsOfText, sliceAt } from '../slices.js'
import { findSection, sectionTree } from '@/utils/sections.js'
import { readInView } from '@/ai/context/reads.js'
import { isSourceFile } from '@/source/tree.js'
import { languageOf } from '@/source/language.js'
import {
  commentsBetween,
  placedAsRead,
  suggestionsAsRead,
  suggestionsBetween,
} from '../commentReads.js'
import { peopleOf } from '@/cloud/people.js'
import { isData, isUnreadText, sizeLabel } from '@/files/inspect.js'
import { counted } from './common.js'
import {
  chatTitleFor,
  findByPath,
  holdsNote,
  namedElsewhere,
  noDocument,
  open,
  pathOf,
  readKey,
  sizeOf,
} from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */

// ============================================================================
// read_document — a document's text
// ============================================================================

/** @type {ToolDefinition} */
export const readDocumentDefinition = defineTool('tools/documents/read', 'read_document', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    section: {
      type: 'string',
    },
    from: {
      type: 'integer',
    },
    page: {
      type: 'integer',
    },
    line: {
      type: 'integer',
    },
    until: {
      type: 'integer',
    },
  },
  required: ['path'],
})

/** How long a line of code a read shows before it is cut. */
const LINE_LIMIT = 2000

/**
 * What a read was given and had no use for, said, so a model that reached
 * for the wrong way of reading isn't left to think it was used: `line` given
 * a chapter, `page` a document that came whole. Each group is the
 * parameters it covers and why they went unused; those not given are left
 * out of it, and a group with none given says nothing. `from` at 0 is the
 * top, which is where a read starts anyway.
 *
 * @param {Record<string, any>} args
 * @param {Array<[string[], string]>} groups
 * @returns {{ignored?: string}}
 */
function leftOut(args, groups) {
  const given = (/** @type {string} */ name) => {
    const value = args?.[name]
    if (value === undefined || value === null) return false
    if (typeof value === 'string' && !value.trim()) return false
    return !(name === 'from' && Number(value) === 0)
  }
  const said = groups.flatMap(([names, why]) => {
    const unused = names.filter(given).map(name => `\`${name}\``)
    if (unused.length === 0) return []
    const listed =
      unused.length > 1 ? `${unused.slice(0, -1).join(', ')} and ${unused.at(-1)}` : unused[0]
    return [`${listed} ${unused.length > 1 ? 'were' : 'was'} ignored: ${why}.`]
  })
  return said.length > 0 ? { ignored: said.join(' ') } : {}
}

/** What a read by line leaves out, and why. */
const NOT_BY_LINE = /** @type {[string[], string]} */ ([
  ['section', 'page'],
  'a source file is read with `line` and `until`',
])

/** What a read by page leaves out, and why: the page says where to start. */
const PAGE_FIRST = /** @type {[string[], string]} */ ([['from'], '`page` set where to start'])

/** What a read of anything but a source file leaves out, and why. */
const ONLY_BY_LINE = /** @type {[string[], string]} */ ([
  ['line', 'until'],
  'they are only for reading a source file',
])

/**
 * A source file read by line: numbered, from `line` to `until` or as far as
 * a read goes. No sections — a `#` that starts a line of Python or shell is
 * a comment, not a heading — and no offsets: code is cited by line, and the
 * numbers on each line are what make that possible without counting.
 *
 * @param {Document} document
 * @param {Record<string, any>} base - What every read answers with
 * @param {{line?: number, until?: number, from?: number, section?: string, page?: number}} args
 * @returns {Record<string, any>}
 */
function readSource(document, base, args) {
  const text = document.content || ''
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  const total = text ? lines.length : 0
  const kind = {
    type: 'file',
    language: languageOf(document.title || '').language,
  }
  if (total === 0) {
    return {
      ...base,
      ...kind,
      ...leftOut(args, [NOT_BY_LINE]),
      content: '',
      note: 'This file is empty.',
    }
  }

  // A source file has no offsets: a `from` given to one, as a model used to
  // prose will give, is the line it meant.
  const first = Math.max(1, Math.floor(Number(args.line ?? args.from) || 1))
  if (first > total) {
    return { error: `"${base.path}" has ${total} lines; line ${first} is past the end.` }
  }
  const asked = Math.floor(Number(args.until) || 0)
  const last = asked >= first ? Math.min(total, asked) : total

  // As far as the budget goes, but always at least the first line.
  const cost = (/** @type {string} */ line) => Math.min(line.length, LINE_LIMIT) + 8
  let to = first
  let size = cost(lines[first - 1])
  while (to < last && size + cost(lines[to]) <= READ_BUDGET) {
    size += cost(lines[to])
    to++
  }

  const width = String(to).length
  const content = lines
    .slice(first - 1, to)
    .map((line, at) => {
      const shown =
        line.length > LINE_LIMIT
          ? `${line.slice(0, LINE_LIMIT)}… (${counted(line.length - LINE_LIMIT)} more characters)`
          : line
      return `${String(first + at).padStart(width)}\t${shown}`
    })
    .join('\n')

  const whole = first === 1 && to === total
  return {
    ...base,
    ...kind,
    ...(whole ? {} : { line: first, until: to }),
    ...(to < last ? { next: to + 1, note: 'There is more: read again with line: next.' } : {}),
    ...(!whole && to === total ? { note: 'This is the end of the file.' } : {}),
    ...leftOut(args, [NOT_BY_LINE]),
    content,
  }
}

/**
 * Why a file has no text to read, for a model that cannot see the file
 * itself: so it can tell a scan from a document that is empty.
 *
 * @param {Document} document - A file
 * @returns {string}
 */
function unreadNote(document) {
  if (isUnreadText(document)) {
    return `This file is too large to read here, at ${sizeLabel(document.size || 0)}. Code can read it, in a chat with run_python.`
  }
  if (isData(document.mime || '')) {
    return `This is a data file, of ${sizeLabel(document.size || 0)}. Code can read it, in a chat with run_python.`
  }
  return 'No text could be read out of this file. It may be a scan, or a picture.'
}

/**
 * The documents a writer's message attaches, each as it stands now for the
 * chat that reads it: whole, however long, since the writer chose it. A copy,
 * kept on the message and sent from there on every later turn, with what a
 * read notes of a document so that it counts as one. See
 * ai/context/attachments.js.
 *
 * A path the chat sees no document at attaches nothing, a folder among them,
 * and a document named twice is attached once.
 *
 * @param {string} storyId
 * @param {string|null|undefined} chatId
 * @param {string[]} paths - From the top of the project, as a chat's links
 *   are written; a heading after a `#` is let go
 * @returns {Promise<import('@/ai/context/attachments.js').Attachment[]>}
 */
export async function attachedDocuments(storyId, chatId, paths) {
  if (paths.length === 0) return []
  const { api, stored, sees } = await open(storyId, chatId)
  return copiesOf(
    api,
    stored,
    paths.map(path => {
      const hash = path.indexOf('#')
      return (
        findByPath(api, storyId, path, sees) ||
        (hash > 0 ? findByPath(api, storyId, path.slice(0, hash), sees) : null)
      )
    })
  )
}

/**
 * The same for documents named by id rather than by a mention: what a chat
 * on a card opens with. One the chat cannot see is left out.
 *
 * @param {string} storyId
 * @param {string|null|undefined} chatId
 * @param {string[]} ids
 * @returns {Promise<import('@/ai/context/attachments.js').Attachment[]>}
 */
export async function attachedById(storyId, chatId, ids) {
  if (ids.length === 0) return []
  const { api, stored, sees } = await open(storyId, chatId)
  return copiesOf(
    api,
    stored,
    ids.map(id => api.get(id)).filter(document => document && sees(document))
  )
}

/**
 * @param {DocumentsApi} api - As the chat reads the tree
 * @param {DocumentsApi} stored - The tree as it is
 * @param {Array<Document|null|undefined>} documents
 * @returns {import('@/ai/context/attachments.js').Attachment[]} Each once
 */
function copiesOf(api, stored, documents) {
  /** @type {Map<string, import('@/ai/context/attachments.js').Attachment>} */
  const attached = new Map()
  for (const document of documents) {
    if (!document || document.type === 'folder' || attached.has(document.id)) continue
    attached.set(document.id, {
      id: document.id,
      path: pathOf(api, document),
      hash: readKey(stored.get(document.id)),
      text: document.content || (document.type === 'file' ? unreadNote(document) : ''),
    })
  }
  return [...attached.values()]
}

/**
 * @param {{path: string, section?: string, from?: number, page?: number, line?: number, until?: number}} args
 * @param {ToolContext} context
 */
export async function executeReadDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, stored, sees, names, chatId } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }
  if (document.type === 'folder') {
    return { error: `"${args.path}" is a folder. list_documents lists what is in it.` }
  }

  const text = document.content || ''
  const long = isLong(text)

  // The same part of the same text, read in a turn still in view, is above
  // already; a second copy would only cost its length again. Only for a caller
  // that sees the conversation's calls: a skill reads a transcript without them.
  // By the text as stored, which is what the read's note hashed: see readNotes.
  const messages = context.conversation?.()
  const hash = readKey(stored.get(document.id))
  if (messages && readInView(messages, document.id, args, hash)) {
    return {
      path: pathOf(api, document),
      unchanged: 'Unchanged since you read this earlier in the conversation; that read is above.',
    }
  }

  const base = {
    id: document.id,
    title: document.title || '(untitled)',
    path: pathOf(api, document),
    ...sizeOf(document, api.get),
    // Where a page or a file kept from the web came from, to cite it by.
    ...(document.url ? { source: document.url } : {}),
  }

  if (isSourceFile(api.get, document)) return readSource(document, base, args)

  // The open comments whose passages end in what was read, after its text:
  // a comment over the end of a slice comes with the slice that has its last
  // words. In their place, the count of the document's. With them, the
  // changes suggested there that the writer has not settled, whoever made
  // them: the chat's own are in the text it was given, and nothing in the
  // text says so.
  const placed =
    document.type === 'text' ? placedAsRead(stored.get(document.id), names, chatId) : null
  const suggested = suggestionsAsRead(stored.get(document.id), names, chatId)
  /**
   * @template {Record<string, any>} T
   * @param {T} result
   * @param {number} from
   * @param {number} to
   */
  const withComments = (result, from, to) => {
    const people = peopleOf(document.storyId)
    const listed = placed ? commentsBetween(placed, names, from, to, people) : []
    const waiting = suggestionsBetween(suggested.placed, from, to, {
      names,
      chatId,
      people,
      chatTitle: chatTitleFor(context),
    })
    const { comments: _count, ...rest } = result
    return {
      ...rest,
      ...(listed.length > 0 ? { comments: listed } : {}),
      ...(waiting.length > 0 ? { suggestions: waiting } : {}),
      ...(suggested.more > 0 ? { moreSuggestions: suggested.more } : {}),
    }
  }

  // A file answers with the text that was read out of it when it came in —
  // a PDF's, page by page under `[p.N]` markers — which is what there is of
  // it for a model that cannot see the file itself. What it is goes with it,
  // so a model can tell a scan with no text from a document that is empty.
  const kind =
    document.type === 'file'
      ? {
          type: 'file',
          mime: document.mime || '',
          ...(text ? {} : { note: unreadNote(document) }),
        }
      : { type: 'text' }

  const sections = sectionsOfText(text)

  // A section, named by its link: whole when it fits in a read, and a slice
  // at a time within it when it does not, stopping where it ends.
  if (typeof args.section === 'string' && args.section.trim()) {
    const section = findSection(sections, args.section)
    if (!section) {
      return {
        error: `"${args.path}" has no section "${args.section}". describe_document lists its sections.`,
        ...(sections.length > 0 ? { sections: sectionTree(sections, MAP_NODES) } : {}),
      }
    }
    const named = { link: section.link, title: section.title, words: section.words }
    if (section.until - section.offset <= READ_BUDGET) {
      return withComments(
        {
          ...base,
          ...kind,
          section: named,
          ...leftOut(args, [[['from', 'page'], 'the whole section was returned'], ONLY_BY_LINE]),
          content: text.slice(section.offset, section.until),
        },
        section.offset,
        section.until
      )
    }
    const asked = Number(args.from) || 0
    const from = asked > section.offset && asked < section.until ? asked : section.offset
    let slice = sliceAt(text, from)
    const last = slice.to >= section.until
    if (last) {
      slice = {
        ...slice,
        to: section.until,
        text: text.slice(slice.from, section.until),
        next: null,
      }
    }
    const inner = sections.filter(
      other => other.offset > section.offset && other.offset < section.until
    )
    return withComments(
      {
        ...base,
        ...kind,
        section: { ...named, from: section.offset, until: section.until },
        from: slice.from,
        to: slice.to,
        next: slice.next,
        ...(from === section.offset && inner.length > 0
          ? { sections: sectionTree(inner, MAP_NODES) }
          : {}),
        note: last
          ? 'This is the end of the section.'
          : 'The section goes on: read it again with from: next, or read one of its sections by its link.',
        ...leftOut(args, [[['page'], '`section` was read instead'], ONLY_BY_LINE]),
        content: slice.text,
      },
      slice.from,
      slice.to
    )
  }

  // What it holds, said with its text from the top.
  const holding = holdsNote(api, document, sees)
  if (!long) {
    return withComments(
      {
        ...base,
        ...kind,
        ...holding,
        ...leftOut(args, [[['from', 'page'], 'the whole document was returned'], ONLY_BY_LINE]),
        content: text,
      },
      0,
      text.length
    )
  }

  // A long document comes one slice at a time, the first with its top
  // sections and their links; describe_document has the whole tree.
  let from = Number(args.from) || 0
  const paged = typeof args.page === 'number' && args.page > 0
  if (paged) {
    const offset = offsetOfPage(text, Math.floor(args.page))
    if (offset === null) {
      return { error: `"${args.path}" has no page ${args.page}.` }
    }
    from = offset
  }

  const slice = sliceAt(text, from)
  const page = pageAt(text, slice.from)
  return withComments(
    {
      ...base,
      ...kind,
      from: slice.from,
      to: slice.to,
      length: slice.length,
      next: slice.next,
      ...(page !== null ? { page } : {}),
      ...(slice.next === null ? { note: 'This is the end of the document.' } : {}),
      ...(slice.from === 0 ? holding : {}),
      ...(slice.from === 0 && sections.length > 0
        ? {
            sections: sectionTree(sections, MAP_NODES),
            map: 'describe_document lists every section; read one with section: its link.',
          }
        : {}),
      ...leftOut(args, [...(paged ? [PAGE_FIRST] : []), ONLY_BY_LINE]),
      content: slice.text,
    },
    slice.from,
    slice.to
  )
}

/** How many sections a read shows at most, beside its text; describe_document shows more. */
const MAP_NODES = 60
