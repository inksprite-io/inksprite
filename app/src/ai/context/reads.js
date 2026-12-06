/**
 * @module ai/context/reads
 * @description What the model has read of the project that is still in the
 * conversation, and which of it has changed since.
 *
 * A turn's calls go back with the conversation on every later turn, where they
 * were made, the document tools' among them (ai/context/build.js). A read is a
 * record of one moment, though: a chapter read and then edited would be quoted
 * as it was. So each read leaves three notes on its result in the stored
 * trajectory (the document, its path, and a hash of the text it read), and two
 * things read them:
 *
 * - the project block, which lists what has changed since its latest read:
 *   edited, moved, or gone;
 * - `read_document`, which answers that a document is unchanged rather than
 *   send a second copy of a read still in view.
 *
 * A document the writer attached to a message is a read as well, of the whole
 * of it, noted on the message (ai/context/attachments.js).
 *
 * A change the model makes to a document itself leaves the same notes on its
 * call's result, and a fourth: a hash of the text from before. The model has
 * the change in the conversation as it has the read, so the block goes on
 * from it and lists only what somebody else changed: a log the model adds to
 * every turn is not one it is told to read again every turn. A change made to
 * a text the model had not seen (the writer's edit, and the model's over it)
 * goes on from nothing, and the document stays listed until it is read.
 *
 * A read a summary stands in for is not in view, and nothing here counts it.
 * A turn written before document calls stayed in the conversation is not
 * marked, and its reads are not in view either: none of them go back. A turn
 * written since carries one of two marks: `documentCallsKept`, from when only
 * the document calls went back, or `callsKept`, from when every call did.
 *
 * Nothing here reaches a store. It is handed messages and hands back what is in
 * them. See .llm/project_context_design.md.
 */

import { applyCompaction } from '../compaction.js'
import { attachmentsOf } from './attachments.js'

/**
 * @typedef {import('../../types/models.js').Message} Message
 *
 * @typedef {Object} Read
 * @property {string} id - The document read
 * @property {string} path - Its path when it was read
 * @property {string} hash - A hash of the text it had then
 * @property {Record<string, any>} args - What the read asked for
 * @property {true} [whole] - The whole document, whatever a read of it asks
 *   for: one the writer attached
 *
 * @typedef {Object} Write
 * @property {string} id - The document the model changed
 * @property {string} path - Its path once changed
 * @property {string} hash - A hash of the text it had then
 * @property {string} from - A hash of the text it had before; empty for a
 *   document the call made
 *
 * @typedef {Object} Located
 * @property {string} path - Where the document is now
 * @property {string} text - What it says now
 */

/**
 * Whether every call a turn made goes back with the conversation: every turn
 * written since they began to, which says so on its metadata.
 *
 * @param {Message} message
 * @returns {boolean}
 */
export function keepsEveryCall(message) {
  return message?.metadata?.callsKept === true
}

/**
 * Whether a turn's document calls go back with the conversation: one that
 * keeps every call, and one written while only the document calls went back.
 *
 * @param {Message} message
 * @returns {boolean}
 */
export function keepsDocumentCalls(message) {
  return keepsEveryCall(message) || message?.metadata?.documentCallsKept === true
}

/**
 * A short hash of a document's text, to tell whether it has changed since a
 * read. FNV-1a: not for security, only for telling two texts apart.
 *
 * @param {string} text
 * @returns {string}
 */
export function textHash(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${text.length.toString(36)}.${(hash >>> 0).toString(36)}`
}

/**
 * @param {string|undefined} text
 * @returns {Record<string, any>}
 */
function parsedArgs(text) {
  try {
    const value = JSON.parse(text || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

/**
 * What these turns have of the project's documents, in order: the results
 * that say which document they read, each with what its call asked for, and
 * those that say which the model changed.
 *
 * @param {Message[]} messages
 * @returns {Array<Read|Write>}
 */
function notesIn(messages) {
  /** @type {Array<Read|Write>} */
  const notes = []
  for (const message of messages) {
    // What the writer attached is a read too, of the whole document.
    for (const { id, path, hash } of attachmentsOf(message)) {
      notes.push({ id, path, hash, args: {}, whole: true })
    }
    if (!keepsDocumentCalls(message)) continue
    const trajectory = message.metadata?.apiTrajectory || []
    /** @type {Map<string, any>} */
    const calls = new Map()
    for (const item of trajectory) {
      for (const call of item?.tool_calls || []) calls.set(call.id, call)
    }
    for (const item of trajectory) {
      if (item?.role !== 'tool' || typeof item._document !== 'string') continue
      const note = { id: item._document, path: item._path || '', hash: item._hash || '' }
      notes.push(
        typeof item._from === 'string'
          ? { ...note, from: item._from }
          : { ...note, args: parsedArgs(calls.get(item.tool_call_id)?.function?.arguments) }
      )
    }
  }
  return notes
}

/**
 * @param {Read|Write} note
 * @returns {note is Write}
 */
const isWrite = note => 'from' in note

/**
 * @param {Read|Write} note
 * @returns {note is Read}
 */
const isRead = note => !isWrite(note)

/**
 * The reads still in the conversation the model is sent: in marked turns that
 * no summary stands in for.
 *
 * @param {Message[]} messages - The chat, in order, before compaction
 * @returns {Read[]}
 */
export function readsInView(messages) {
  return notesIn(applyCompaction(messages || [])).filter(isRead)
}

/**
 * What a read took of a document: the section, offset, page or lines. Two reads of
 * the same text that took the same part read the same thing.
 *
 * @param {Record<string, any>} args
 * @returns {string}
 */
function partOf(args) {
  const section = typeof args?.section === 'string' ? args.section.trim().toLowerCase() : ''
  return JSON.stringify([
    section,
    Number(args?.from) || 0,
    Number(args?.page) || 0,
    // A source file's lines; 1 is the top, the same as not saying.
    Math.max(1, Number(args?.line) || 1),
    Number(args?.until) || 0,
  ])
}

/**
 * Whether a read asked for now would send what a read still in view already
 * did: the same document, the same part of it, and the same text.
 *
 * @param {Message[]} messages - The chat, in order, before compaction
 * @param {string} id - The document
 * @param {Record<string, any>} args - What the read asks for
 * @param {string} hash - A hash of the document's text now
 * @returns {boolean}
 */
export function readInView(messages, id, args, hash) {
  const part = partOf(args)
  /** The reads of it since the model last changed it itself. @type {Read[]} */
  let reads = []
  for (const note of notesIn(applyCompaction(messages || []))) {
    if (note.id !== id) continue
    if (isWrite(note)) reads = []
    else reads.push(note)
  }
  return reads.some(read => read.hash === hash && (read.whole || partOf(read.args) === part))
}

/**
 * The documents read in view that have changed since the model last had each,
 * by the path it had them at: edited, moved, or gone. It last had one at its
 * latest read, or at a change it has made itself since, to the text it had.
 *
 * @param {Message[]} messages - The chat, in order, before compaction
 * @param {(id: string) => Located|null} locate - Where a document is now and
 *   what it says, or null when the chat can no longer see it
 * @returns {Array<{path: string, since: string}>} In the order the model
 *   last had them
 */
export function changedSinceRead(messages, locate) {
  /** @type {Map<string, Read|Write>} */
  const latest = new Map()
  for (const note of notesIn(applyCompaction(messages || []))) {
    // The model's own change goes on from the text it had, which for a
    // document it made is none. Made to any other, somebody's change came
    // between, and the document stays as the model last had it.
    if (isWrite(note) && (latest.get(note.id)?.hash ?? '') !== note.from) continue
    latest.delete(note.id)
    latest.set(note.id, note)
  }

  const changed = []
  for (const had of latest.values()) {
    const now = locate(had.id)
    if (!now) {
      changed.push({ path: had.path, since: 'deleted or hidden' })
      continue
    }
    const edited = textHash(now.text) !== had.hash
    if (now.path !== had.path) {
      changed.push({ path: had.path, since: `moved to ${now.path}${edited ? ' and edited' : ''}` })
    } else if (edited) {
      changed.push({ path: had.path, since: 'edited' })
    }
  }
  return changed
}
