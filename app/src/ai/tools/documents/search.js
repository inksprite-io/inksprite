/**
 * @module ai/tools/documents/search
 * @description `search_documents`: where a word or phrase is said, across titles and text.
 */

import { defineTool } from '../defined.js'
import { isLong, pageAt, sectionsOfText } from '../slices.js'
import { sectionIndexAt, sectionPath, slugOf } from '@/utils/sections.js'
import { isSourceFile } from '@/source/tree.js'
import { ancestorsOf } from '@/utils/ancestors.js'
import { findByPath, norm, open, pathOf, sizeOf, visibleDocuments } from './project.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */

// ============================================================================
// search_documents — substring across titles and content
// ============================================================================

/** @type {ToolDefinition} */
export const searchDocumentsDefinition = defineTool('tools/documents/search', 'search_documents', {
  type: 'object',
  properties: {
    path: {
      type: 'string',
    },
    query: {
      type: 'string',
    },
  },
  required: ['query'],
})

/** How many documents a search reports, and how many passages from each. */
const SEARCH_LIMIT = 20
const SNIPPETS_PER_DOCUMENT = 3

/** How many lines of one source file a search shows, and how much of each. */
const LINES_PER_FILE = 8
const HIT_LINE_LIMIT = 200

/**
 * The lines of a source file that say something, each with its number: the
 * line as it is, cut to a window around the hit when it is long, and never
 * run together with the next the way a passage of prose is.
 *
 * @param {string} text
 * @param {string} needle - Lowercased
 * @returns {Array<{line: number, text: string}>}
 */
function linesSaying(text, needle) {
  /** @type {Array<{line: number, text: string}>} */
  const found = []
  const lines = text.split('\n')
  for (let at = 0; at < lines.length && found.length < LINES_PER_FILE; at++) {
    const index = lines[at].toLowerCase().indexOf(needle)
    if (index === -1) continue
    const line = lines[at]
    if (line.trim().length <= HIT_LINE_LIMIT) {
      found.push({ line: at + 1, text: line.trim() })
      continue
    }
    const start = Math.max(0, index - 80)
    const end = Math.min(line.length, start + HIT_LINE_LIMIT)
    found.push({
      line: at + 1,
      text: `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${end < line.length ? '…' : ''}`,
    })
  }
  return found
}

/**
 * Whether a document is under a folder, at any depth.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {string} folderId
 */
function isUnder(api, document, folderId) {
  for (const at of ancestorsOf(api.get, document)) if (at.id === folderId) return true
  return false
}

/**
 * The passages around each place a document says something, up to a few.
 *
 * @param {string} text
 * @param {string} needle - Lowercased
 * @returns {Array<{at: number, text: string}>} Each with the offset of the hit it is around
 */
function snippetsOf(text, needle) {
  const lower = text.toLowerCase()
  /** @type {Array<{at: number, text: string}>} */
  const snippets = []
  for (
    let index = lower.indexOf(needle);
    index !== -1 && snippets.length < SNIPPETS_PER_DOCUMENT;
    index = lower.indexOf(needle, index + needle.length)
  ) {
    const start = Math.max(0, index - 80)
    const end = Math.min(text.length, index + needle.length + 80)
    snippets.push({
      at: index,
      text:
        (start > 0 ? '…' : '') +
        text.slice(start, end).replace(/\s+/g, ' ') +
        (end < text.length ? '…' : ''),
    })
  }
  return snippets
}

/**
 * How many times a document says something, across its text.
 * @param {string} lower - The text, lowercased
 * @param {string} needle - Lowercased
 */
const countOf = (lower, needle) => (needle ? lower.split(needle).length - 1 : 0)

/**
 * A document searched for one needle: where it says it, and how often.
 *
 * @param {Document} document
 * @param {string} needle - Lowercased
 * @returns {{matches: number, snippets: Array<{at: number, text: string}>, inTitle: boolean}|null}
 *   Null when the document does not say it anywhere
 */
function findIn(document, needle) {
  const text = document.content || ''
  const inTitle = norm(document.title).includes(needle)
  const snippets = snippetsOf(text, needle)
  if (!inTitle && snippets.length === 0) return null
  return { matches: countOf(text.toLowerCase(), needle), snippets, inTitle }
}

/** A word's letters and digits, the runs a loose match keeps in order. */
const RUN = /[\p{L}\p{N}]+/gu

/**
 * Words as a document may write them: the same letters and digits in order,
 * with any punctuation or spacing between them, or none, so `k=60` finds
 * `k = 60` and `re-rank` finds `rerank`; and a word in quotes or brackets
 * without them. Null when that is no different from the words as given.
 *
 * @param {string} words - Lowercased
 * @returns {RegExp|string|null}
 */
function looseMatch(words) {
  const runs = words.match(RUN) || []
  // Runs of letters and digits hold nothing a pattern would read as syntax.
  if (runs.length > 1) return new RegExp(runs.join('[^\\p{L}\\p{N}]*'), 'u')
  return runs.length === 1 && runs[0] !== words ? runs[0] : null
}

/**
 * How a document writes what a search looks for: the words themselves, or
 * what a loose match found in its text or its title. Null when it has neither.
 *
 * @param {Document} document
 * @param {string|RegExp} term - Lowercased
 * @returns {string|null}
 */
function spelledIn(document, term) {
  if (typeof term === 'string') return term
  const found = term.exec((document.content || '').toLowerCase()) || term.exec(norm(document.title))
  return found ? found[0] : null
}

/**
 * A document searched for words, however it writes them.
 *
 * @param {Document} document
 * @param {string|RegExp} term - Lowercased
 */
function findLoosely(document, term) {
  const spelled = spelledIn(document, term)
  const found = spelled ? findIn(document, spelled) : null
  return found && spelled ? { ...found, spelled } : null
}

/**
 * The passages a hit shows, each saying where it is in a long document, so
 * the model reads from that one rather than from the top or from the first.
 * A short document is read whole, so its passages say nothing.
 *
 * A long document with sections shows one passage from each of the first
 * few sections that say it, each with the section it is in — its link and
 * where it sits — so the next step is reading that section, not a slice of
 * the document around an offset.
 *
 * @param {Document} document
 * @param {Array<{at: number, text: string}>} snippets
 * @param {string} [needle] - Lowercased, for finding a passage in each section
 * @returns {{passages: Array<{text: string, at?: number, page?: number, section?: string, in?: string}>, sections?: number}}
 */
function passagesOf(document, snippets, needle) {
  const text = document.content || ''
  if (!isLong(text)) return { passages: snippets.map(({ text }) => ({ text })) }
  const sections = sectionsOfText(text)
  if (sections.length === 0 || !needle) {
    return {
      passages: snippets.map(({ at, text: passage }) => {
        const page = pageAt(text, at)
        return { at, ...(page !== null ? { page } : {}), text: passage }
      }),
    }
  }

  // One passage per section, in the order the text has them.
  const lower = text.toLowerCase()
  /** @type {Map<number, number>} section index → the first hit in it */
  const first = new Map()
  let scanned = 0
  for (
    let index = lower.indexOf(needle);
    index !== -1 && scanned < SCAN_LIMIT;
    index = lower.indexOf(needle, index + needle.length), scanned++
  ) {
    // A line of the index a conversion puts on top names the section; it
    // is not a place the text says it.
    const lineStart = text.lastIndexOf('\n', index) + 1
    if (INDEX_LINE.test(text.slice(lineStart, index + needle.length + 200))) continue
    const section = sectionIndexAt(sections, index)
    if (!first.has(section)) first.set(section, index)
  }
  const passages = [...first.entries()].slice(0, SECTIONS_PER_DOCUMENT).map(([section, at]) => {
    const [snippet] = snippetsOf(text.slice(Math.max(0, at - 80), at + needle.length + 80), needle)
    const page = pageAt(text, at)
    return {
      ...(section >= 0
        ? { section: sections[section].link, in: sectionPath(sections, section) }
        : {}),
      at,
      ...(page !== null ? { page } : {}),
      text: snippet ? snippet.text : '',
    }
  })
  return { passages, sections: first.size }
}

/** A line of a converted document's index: a link to one of its sections. */
const INDEX_LINE = /^[ \t]*- \[[^\n]*\]\(#[^)\s]+\)/

/** How many hits in one document a search looks through for their sections. */
const SCAN_LIMIT = 2000

/** How many sections of one document a search shows a passage from. */
const SECTIONS_PER_DOCUMENT = 6

/** How many sections titled with the words a search lists per document. */
const TITLED_LIMIT = 5

/**
 * The sections of a document titled with the words searched for: the ones
 * named exactly that first, then the ones whose titles hold them — so a
 * search for a spell leads with the spell's own entry, not the first page
 * that mentions it.
 *
 * @param {Document} document
 * @param {string} needle - Lowercased
 * @returns {{titled: Array<{section: string, in: string, words: number}>, exact: boolean}}
 */
function titledSections(document, needle) {
  const sections = sectionsOfText(document.content || '')
  const exact = []
  const holding = []
  sections.forEach((section, index) => {
    const title = norm(section.title)
    if (title === needle || section.link === slugOf(needle)) exact.push(index)
    else if (title.includes(needle)) holding.push(index)
  })
  const titled = [...exact, ...holding].slice(0, TITLED_LIMIT).map(index => ({
    section: sections[index].link,
    in: sectionPath(sections, index),
    words: sections[index].words,
  }))
  return { titled, exact: exact.length > 0 }
}

/**
 * @param {{query: string, path?: string}} args
 * @param {ToolContext} context
 */
export async function executeSearchDocuments(args, context) {
  if (!context?.storyId) return { error: 'No story context available' }
  const { api, sees } = await open(context.storyId, context.chatId)

  const phrase = norm(args.query)
  if (!phrase) return { results: [] }
  let documents = visibleDocuments(api, context.storyId, sees).filter(
    document => document.type !== 'folder'
  )

  // A search can be kept to one folder — a repository, the notes — or to one
  // document, with what it holds when it holds others. The root is the whole
  // project, the same as no path.
  const scopePath = typeof args.path === 'string' ? args.path.trim().replace(/^\/+|\/+$/g, '') : ''
  if (scopePath) {
    const scope = findByPath(api, context.storyId, scopePath, sees)
    if (!scope) {
      return {
        error: `Nothing at "${args.path}" to search in. list_documents shows the folders that exist.`,
      }
    }
    documents = documents.filter(
      document => document.id === scope.id || isUnder(api, document, scope.id)
    )
  }

  /**
   * @typedef {Object} Hit
   * @property {string} id
   * @property {string} title
   * @property {string} path
   * @property {number} matches
   * @property {Array<{text: string, at?: number, page?: number, section?: string, in?: string}>} [passages] - Up
   *   to a few, each with its offset and page in a long document, and its section where it has them
   * @property {Array<{line: number, text: string}>} [hits] - In a source file, the lines
   *   that say it, in place of passages
   * @property {Array<{section: string, in: string, words: number}>} [titled] - Sections named with the words
   * @property {number} [inSections] - How many sections have the words, when more than are shown
   * @property {boolean} [exact] - Whether a section is named exactly that; for ranking, not sent
   * @property {number} [words] - How long the document is, for deciding whether to read it whole
   * @property {number} [pages]
   * @property {number} [lines] - A source file's length, in place of words
   * @property {string} [missing] - The one word of the query it lacks, when no document had them all
   * @property {number} [rank] - How many documents have the word it lacks; for ranking, not sent
   */
  const toHit = (
    /** @type {Document} */ document,
    /** @type {NonNullable<ReturnType<typeof findIn>>} */ found,
    /** @type {string} */ needle
  ) => {
    if (isSourceFile(api.get, document)) {
      return {
        id: document.id,
        title: document.title || '(untitled)',
        path: pathOf(api, document),
        matches: found.matches,
        hits: linesSaying(document.content || '', needle),
        ...sizeOf(document, api.get),
        exact: false,
      }
    }
    const { passages, sections } = passagesOf(document, found.snippets, needle)
    const { titled, exact } = titledSections(document, needle)
    return {
      id: document.id,
      title: document.title || '(untitled)',
      path: pathOf(api, document),
      matches: found.matches,
      ...(titled.length > 0 ? { titled } : {}),
      passages,
      ...(sections !== undefined && sections > passages.length ? { inSections: sections } : {}),
      ...sizeOf(document, api.get),
      exact,
    }
  }

  /** @type {Hit[]} */
  let results = []
  for (const document of documents) {
    const found = findIn(document, phrase)
    if (found) results.push(toHit(document, found, phrase))
  }

  // The same words with other punctuation between them: `k=60` for
  // `k = 60`, `end to end` for `end-to-end`.
  const loose = looseMatch(phrase)
  if (results.length === 0 && loose) {
    for (const document of documents) {
      const found = findLoosely(document, loose)
      if (found) results.push(toHit(document, found, found.spelled))
    }
  }

  // A question rarely appears anywhere as written — "Marcus reranker
  // measured" is three words that a standup has in three places. When no
  // document has the phrase, the ones that have every word of it are the
  // next best answer, and the model is told that is what it is getting. A
  // word keeps its own punctuation, loosely: a date stays one word.
  /** @type {'words'|'most words'|null} */
  let matchedBy = null
  const terms = [
    ...new Set(
      phrase
        .split(/\s+/)
        .map(term => term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter(term => term.length > 1)
    ),
  ]
  if (results.length === 0 && terms.length > 1) {
    const matchers = terms.map(term => looseMatch(term) ?? term)
    const found = documents.map(document => matchers.map(term => findLoosely(document, term)))
    /**
     * A hit on the words a document has, its passages around the scarcest,
     * which is the one that says most about why it matched.
     *
     * @param {number} index
     */
    const hitOn = index => {
      const each = found[index].filter(hit => hit !== null)
      const rarest = each.reduce((best, hit) => (hit.matches < best.matches ? hit : best))
      return toHit(
        documents[index],
        {
          matches: rarest.matches,
          snippets: rarest.snippets,
          inTitle: each.some(hit => hit.inTitle),
        },
        rarest.spelled
      )
    }
    found.forEach((each, index) => {
      if (each.every(Boolean)) results.push(hitOn(index))
    })
    if (results.length > 0) matchedBy = 'words'

    // None has them all: those with all but one, which is often a word the
    // writer's notes never use. The ones lacking a word most documents have
    // first, since that word says least about what was meant; each says
    // which it lacks, so the next search can do without it.
    if (results.length === 0 && terms.length > 2) {
      const holding = terms.map((_, at) => found.filter(each => each[at]).length)
      found.forEach((each, index) => {
        const lacking = each.flatMap((hit, at) => (hit ? [] : [at]))
        if (lacking.length !== 1) return
        results.push({ ...hitOn(index), missing: terms[lacking[0]], rank: holding[lacking[0]] })
      })
      if (results.length > 0) matchedBy = 'most words'
    }
  }

  // A document with a section named exactly that first; then the ones that
  // say it most, so a search for a term the whole project uses still leads
  // with the ones that are about it.
  results.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) || (b.rank ?? 0) - (a.rank ?? 0) || b.matches - a.matches
  )
  const shown = results.slice(0, SEARCH_LIMIT).map(({ exact: _exact, rank: _rank, ...hit }) => hit)
  return {
    results: shown,
    ...(matchedBy === 'words'
      ? {
          matchedBy,
          note: 'No document has that phrase as written; these have every word of it.',
        }
      : {}),
    ...(matchedBy === 'most words'
      ? {
          matchedBy,
          note: 'No document has every word of that; these have all but one, and `missing` says which.',
        }
      : {}),
    ...(results.length > shown.length
      ? {
          more: results.length - shown.length,
          note: 'More documents matched; a more specific phrase would narrow it.',
        }
      : {}),
  }
}
