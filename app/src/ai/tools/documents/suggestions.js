/**
 * @module ai/tools/documents/suggestions
 * @description Suggestions: a change made to a document's text as the chat sees it, laid out in the text for the writer to accept or reject.
 */

import { commentsGone, withoutComments } from '@/editor/comments.js'
import { parseMarkdown, serializeMarkdown } from '@/editor/markdown.js'
import {
  acceptSuggestion,
  changeOf,
  newSuggestionId,
  seeing,
  suggestChange,
  suggestionsIn,
} from '@/editor/suggestions.js'
import { holdsSuggestions } from '@/editor/suggestionText.js'
import { ownSuggestions } from '../commentReads.js'
import { resolvedNote, resolving } from '../comments/common.js'
import { allDocuments, open, pathOf, recording } from './project.js'

/** @typedef {import('prosemirror-model').Node} Node */
/** @typedef {import('../registry.js').ToolContext} ToolContext */
/** @typedef {import('@/types/models.js').Document} Document */
/** @typedef {import('./project.js').DocumentsApi} DocumentsApi */
/** @typedef {import('@/utils/visibility.js').ChatMarks} ChatMarks */
/** @typedef {import('@/types/models.js').CommentThread} CommentThread */
/** @typedef {import('@/types/models.js').CommentSuggestion} CommentSuggestion */
/** @typedef {import('@/types/models.js').CommentChange} CommentChange */

// ============================================================================
// Suggestions — a change made to the text as the chat sees it
// ============================================================================

/** What the model is told when its change waits on the writer in the text. */
export const SUGGESTED_NOTE =
  'Suggested to the writer, who accepts or rejects each change on its own in the document. To say why, reply_comment on its id. Until they decide, you read the document with your suggestions made, and a later change that touches one goes into it.'

/**
 * Whether a chat's change to a document's text is suggested in it: in a chat
 * that asks first, in a document that can hold the marks.
 * A plain one is stored as typed and holds none, so a change to it is
 * proposed in the chat.
 *
 * @param {ToolContext} context
 * @param {Document} document
 * @returns {boolean}
 */
const suggests = (context, document) => !!context.propose && !document.plain

/**
 * Whether a change to a document's text is made to it as the chat sees it:
 * one suggested, and one made at once to a document that holds suggestions,
 * which the chat reads with them settled, so its words are not the stored
 * text's.
 *
 * @param {ToolContext} context
 * @param {DocumentsApi} api
 * @param {Document} document
 * @returns {boolean}
 */
export const changesSeen = (context, api, document) =>
  suggests(context, document) ||
  (!context.propose && !document.plain && holdsSuggestions(api.currentContent(document.id)))

/**
 * A document's text as the chat's model sees it, to change: as stored,
 * read; the chat's own pending suggestions in it; and the text with those
 * made and every other not, without the comments' markup.
 *
 * @typedef {{before: Node, own: string[], text: string}} SeenText
 */

/**
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {string|undefined} chatId
 * @returns {SeenText}
 */
export function seenToChange(api, document, chatId) {
  const stored = api.currentContent(document.id)
  const before = parseMarkdown(stored)
  const own = ownSuggestions(api.threadsOf(document.id), chatId)
  const seen = seeing(before, own)
  return {
    before,
    own,
    text: withoutComments(seen.docChanged ? serializeMarkdown(seen.doc) : stored),
  }
}

/**
 * What a change to the text as the chat sees it came to.
 *
 * @typedef {Object} SeenChange
 * @property {boolean} changed - False when the text already read so
 * @property {boolean} suggesting
 * @property {string[]} suggested - The suggestions it made or went into
 * @property {Array<{id: string, into: string}>} joined - Those of the chat's
 *   own it joined to an older one
 * @property {string[]} withdrawn - Those of the chat's own it took back
 * @property {CommentChange[]} resolved - The comments whose passages a
 *   change made at once took
 */

/**
 * Make a change to a document as the chat's model sees it, `written` being
 * that text as the model means it to read. Suggested where the chat
 * suggests: laid out against the text as it stands, and folded into the
 * chat's own pending suggestions where it touches them. Made at once
 * otherwise, over the suggestions there: what touches the chat's own goes
 * into them, which wait on the writer, and the rest is accepted. Recorded
 * with the turn, threads and all, so rewinding takes it back.
 *
 * @param {ToolContext} context
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {string} tool
 * @param {SeenText} seen
 * @param {string} written
 * @returns {SeenChange|{error: string}}
 */
export function changeSeen(context, api, document, tool, { before, own }, written) {
  const suggesting = suggests(context, document)
  const threads = api.threadsOf(document.id) || {}
  // A new id, not one of the document's threads.
  const fresh = () => {
    let id = newSuggestionId()
    while (threads[id]) id = newSuggestionId()
    return id
  }
  const made = suggestChange(before, parseMarkdown(written), fresh(), own, fresh)
  if (!made) return { error: 'That change could not be laid out in the document.' }
  const doc = suggesting
    ? made.doc
    : made.ids.reduce((each, id) => acceptSuggestion(each, id), made.doc)
  const done = { suggesting, suggested: [], joined: [], withdrawn: [], resolved: [] }
  if (doc.eq(before)) return { changed: false, ...done }

  // Only those in the text: one whose marks the writer typed over is not
  // the change's to take back.
  const pending = new Set(suggestionsIn(before))
  const mine = own.filter(each => pending.has(each))
  const { changes, ...touched } = suggestionThreads(threads, doc, made.into, mine, made.ids, {
    suggesting,
    chat: context.chatId,
    name: context.postsAs,
  })
  // Made at once, the change resolves the comments whose passages it took.
  const resolved = suggesting
    ? []
    : resolving(api, document.id, commentsGone(before, doc), { gone: true })
  const comments = [...changes, ...resolved]
  recording(
    context,
    api,
    document,
    tool,
    () => {
      // The threads first, as a comment's go before the text that places it.
      if (comments.length) api.changeThreads(document.id, comments, false)
      api.setContent(document.id, serializeMarkdown(doc))
    },
    comments,
    suggesting
  )
  return { ...done, changed: true, ...touched, resolved }
}

/**
 * The threads a change brings up to date: a new one for each suggestion it
 * made, with nothing said on it yet; each of the chat's own it went into,
 * with what it changes now; one it joined to an older, its posts gone to
 * that one's thread and itself gone; and one it took back, closed.
 *
 * @param {Record<string, CommentThread>} threads
 * @param {Node} doc - With the change made
 * @param {Record<string, string>} into
 * @param {string[]} own - Oldest first
 * @param {string[]} ids - Those the change made, in the text's order
 * @param {{suggesting: boolean, chat?: string, name?: string}} by - Whose
 *   they are: the chat's, or a connected app's under its connection's name
 * @returns {{changes: CommentChange[], suggested: string[], joined: Array<{id: string, into: string}>, withdrawn: string[]}}
 */
function suggestionThreads(threads, doc, into, own, ids, { suggesting, chat, name }) {
  const present = new Set(suggestionsIn(doc))
  /** @type {Map<string, CommentThread|null>} */
  const next = new Map()
  /**
   * @param {CommentThread} thread
   * @param {string} each
   * @returns {CommentThread}
   */
  const saying = (thread, each) => {
    const { out, in: put } = changeOf(doc, each)
    const suggestion = /** @type {CommentSuggestion} */ (thread.suggestion)
    return { ...thread, quote: out, suggestion: { ...suggestion, text: put } }
  }

  const created = Date.now()
  for (const id of suggesting ? ids : []) {
    if (!present.has(id)) continue
    const made = { text: '', created, ...(chat ? { chat } : {}), ...(name ? { name } : {}) }
    next.set(id, saying({ status: 'open', quote: '', posts: [], suggestion: made }, id))
  }
  /** @type {Array<{id: string, into: string}>} */
  const joined = []
  /** @type {string[]} */
  const withdrawn = []
  for (const each of own) {
    const thread = threads[each]
    const target = into[each]
    if (target && threads[target]) {
      const kept = next.get(target) ?? threads[target]
      const posts = [...kept.posts, ...thread.posts].sort((a, b) => a.created - b.created)
      next.set(target, { ...kept, posts })
      next.set(each, null)
      joined.push({ id: each, into: target })
    } else if (!present.has(each)) {
      const suggestion = /** @type {CommentSuggestion} */ (thread.suggestion)
      next.set(each, {
        ...thread,
        status: 'resolved',
        suggestion: { ...suggestion, settled: 'withdrawn' },
      })
      withdrawn.push(each)
    }
  }
  /** @type {string[]} */
  const suggested = ids.filter(id => next.has(id))
  for (const each of own) {
    if (!present.has(each) || next.get(each) === null) continue
    const thread = threads[each]
    const now = saying(next.get(each) ?? thread, each)
    if (
      next.has(each) ||
      now.quote !== thread.quote ||
      now.suggestion?.text !== thread.suggestion?.text
    ) {
      next.set(each, now)
      suggested.push(each)
    }
  }
  const changes = [...next].map(([each, after]) => ({
    id: each,
    before: threads[each] ?? null,
    after,
  }))
  return { changes, suggested, joined, withdrawn }
}

/**
 * What the model is told of a change it made to the text as it sees it.
 *
 * @param {DocumentsApi} api
 * @param {Document} document
 * @param {SeenChange} change
 * @param {import('@/cards/macros.js').Names|null} names
 * @param {Record<string, number>} counts - What a write made at once says it wrote
 * @returns {Record<string, any>}
 */
export function answerSeen(api, document, change, names, counts) {
  const path = pathOf(api, document)
  const where = { id: document.id, title: document.title, path }
  const { suggested, joined, withdrawn } = change
  const ids =
    suggested.length === 1
      ? { suggestion: suggested[0] }
      : suggested.length > 1
        ? { suggestions: suggested }
        : {}
  const folds = {
    ...(joined.length ? { joined } : {}),
    ...(withdrawn.length ? { withdrawn } : {}),
  }
  if (!change.changed) {
    return {
      success: true,
      document: where,
      unchanged: change.suggesting
        ? 'It already reads that way to you, so nothing was suggested.'
        : 'It already reads that way, so nothing changed.',
    }
  }
  if (change.suggesting) {
    return {
      suggested: true,
      document: { path },
      ...ids,
      ...folds,
      note:
        suggested.length > 0
          ? SUGGESTED_NOTE
          : 'That puts back what you had suggested, so the suggestion is gone.',
    }
  }
  return {
    success: true,
    document: where,
    ...counts,
    ...(suggested.length
      ? {
          ...ids,
          note: 'Where the change touched your suggestions waiting on the writer, it went into them.',
        }
      : {}),
    ...folds,
    ...resolvedNote(change.resolved, names),
  }
}

/**
 * A chat's suggestions the writer has accepted or rejected, for the model to
 * be told on its next turn: each with the document it was in, and when.
 *
 * @param {string} storyId
 * @param {ChatMarks & {id?: string}|null} chat
 * @returns {Promise<Array<{suggestion: string, path: string, accepted: boolean, at: number}>>}
 */
export async function settledSuggestions(storyId, chat) {
  if (!chat?.id) return []
  const { api, sees } = await open(storyId, chat)
  return allDocuments(api, storyId).flatMap(document => {
    if (document.type !== 'text' || !sees(document)) return []
    return Object.entries(document.comments || {}).flatMap(([id, thread]) => {
      const { chat: by, settled, settledAt } = thread.suggestion || {}
      if (by !== chat.id || (settled !== 'accepted' && settled !== 'rejected')) return []
      return [
        {
          suggestion: id,
          path: pathOf(api, document),
          accepted: settled === 'accepted',
          at: settledAt ?? 0,
        },
      ]
    })
  })
}
