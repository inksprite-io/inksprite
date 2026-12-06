/**
 * @module ai/tools/documents/describe
 * @description `describe_document`: a document's sections, for reading by section.
 */

import { defineTool } from '../defined.js'
import { useDocumentsStore } from '@/stores/documentsStore.js'
import { sectionsOfText } from '../slices.js'
import { findSection, sectionPath, sectionTree } from '@/utils/sections.js'
import { isSourceFile } from '@/source/tree.js'
import { languageOf } from '@/source/language.js'
import { currentDigests } from '@/jobs/index.js'
import {
  findByPath,
  holdsNote,
  namedElsewhere,
  noDocument,
  open,
  pathOf,
  readBasis,
  readKey,
  sizeOf,
} from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/utils/visibility.js').ChatMarks} ChatMarks */

// ============================================================================
// describe_document — a document's sections, for reading by section
// ============================================================================

/** @type {ToolDefinition} */
export const describeDocumentDefinition = defineTool(
  'tools/documents/describe',
  'describe_document',
  {
    type: 'object',
    properties: {
      path: {
        type: 'string',
      },
      section: {
        type: 'string',
      },
    },
    required: ['path'],
  }
)

/**
 * @param {{path: string, section?: string}} args
 * @param {ToolContext} context
 */
export async function executeDescribeDocument(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const document = findByPath(api, context.storyId, args.path, sees)
  if (!document) {
    return noDocument(args.path, namedElsewhere(api, context.storyId, args.path, sees), context)
  }
  // What explore wrote of it and of its long sections, for the model, while
  // it is current.
  const digest =
    document.digest && currentDigests(context.storyId)(document.id) ? document.digest : null
  const about = digest ? digestAbout(digest) : undefined
  const lines = sectionLines(digest)
  if (document.type === 'folder') {
    if (!about) {
      return { error: `"${args.path}" is a folder. list_documents lists what is in it.` }
    }
    const path = pathOf(api, document)
    return {
      path: path === '/' ? path : `${path}/`,
      about,
      note: 'list_documents lists what is in it.',
    }
  }
  const base = {
    id: document.id,
    title: document.title || '(untitled)',
    path: pathOf(api, document),
    ...sizeOf(document, api.get),
    ...(about ? { about } : {}),
    ...holdsNote(api, document, sees),
  }
  if (isSourceFile(api.get, document)) {
    return {
      ...base,
      language: languageOf(document.title || '').language,
      note: 'A source file has no sections. read_document reads it by line, with line and until; search_documents finds the lines that mention something.',
    }
  }
  const sections = sectionsOfText(document.content || '')
  if (typeof args.section === 'string' && args.section.trim()) {
    const section = findSection(sections, args.section)
    if (!section) {
      return {
        error: `"${args.path}" has no section "${args.section}".`,
        ...(sections.length > 0
          ? { sections: withSectionLines(sectionTree(sections), lines) }
          : {}),
      }
    }
    const inner = sections.filter(
      other => other.offset > section.offset && other.offset < section.until
    )
    return {
      ...base,
      section: {
        link: section.link,
        title: section.title,
        in: sectionPath(sections, sections.indexOf(section)),
        words: section.words,
        ...(lines.has(section.link) ? { about: lines.get(section.link) } : {}),
      },
      ...(inner.length > 0
        ? { sections: withSectionLines(sectionTree(inner, SUBTREE_LIMIT), lines) }
        : { note: 'This section has no subsections; read_document reads it.' }),
    }
  }
  return {
    ...base,
    ...(sections.length > 0
      ? { sections: withSectionLines(sectionTree(sections), lines) }
      : {
          note: 'This document has no headings. read_document reads it from the top, a slice at a time when it is long.',
        }),
  }
}

/**
 * What explore said of a document or folder, as one paragraph: its line in
 * front of its paragraph, unless the paragraph already begins with it, as it
 * does where the model wrote only the one.
 *
 * @param {import('@/types/models.js').Digest} digest
 * @returns {string}
 */
export function digestAbout({ line, text }) {
  if (!line || text.startsWith(line)) return text
  if (!text) return line
  return `${line}${/[.!?:]$/.test(line) ? '' : '.'} ${text}`
}

/**
 * The lines explore wrote of a document's long sections, by link.
 *
 * @param {import('@/types/models.js').Digest|null|undefined} digest - Current, or none
 * @returns {Map<string, string>}
 */
export function sectionLines(digest) {
  return new Map((digest?.sections || []).map(section => [section.link, section.line]))
}

/**
 * A section tree with explore's line, as `about`, on each section that has
 * one: what is in it, for telling which to read.
 *
 * @param {import('@/utils/sections.js').SectionNode[]} nodes
 * @param {Map<string, string>} lines - By link
 * @returns {import('@/utils/sections.js').SectionNode[]}
 */
export function withSectionLines(nodes, lines) {
  if (lines.size === 0) return nodes
  return nodes.map(({ sections, ...node }) => ({
    ...node,
    ...(lines.has(node.link) ? { about: lines.get(node.link) } : {}),
    ...(sections ? { sections: withSectionLines(sections, lines) } : {}),
  }))
}

/** How many nodes the subsections of one section list: a run of every spell is the answer. */
const SUBTREE_LIMIT = 600

/**
 * What a tool call read, as the notes it leaves on its result in the turn's
 * stored trajectory: the document, the path it was read at, and a hash of the
 * text it read. The project block reads them for what has changed since; see
 * ai/context/reads.js. Stripped before anything is sent, as every key that
 * starts with an underscore is.
 *
 * @param {string} toolName
 * @param {any} result - The tool's own return value, before it was serialized
 * @returns {{_document: string, _path: string, _hash: string}|null} Null for
 *   a call that read no document
 */
export function readNotes(toolName, result) {
  if (toolName !== 'read_document' || typeof result?.id !== 'string') return null
  const hash = readKey(useDocumentsStore().getDocument(result.id))
  return { _document: result.id, _path: result.path || '', _hash: hash }
}

/**
 * Where each document is now for one chat, and what it says, for telling what
 * changed since the model read it. Null for a document the chat can no longer
 * see: deleted, or hidden from it.
 *
 * @param {string} storyId
 * @param {ChatMarks|null} [chat]
 * @returns {Promise<(id: string) => import('@/ai/context/reads.js').Located|null>}
 */
export async function documentLocator(storyId, chat) {
  const { api, stored, sees } = await open(storyId, chat)
  return id => {
    const document = api.get(id)
    if (!document || document.type === 'folder' || !sees(document)) return null
    // The path the chat reads, and the text as stored with what its comments
    // say, which is what a read's note hashed: see readNotes.
    return { path: pathOf(api, document), text: readBasis(stored.get(id)) }
  }
}
