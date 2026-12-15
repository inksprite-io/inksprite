/**
 * @module stores/documentsStore
 * @description Store for a story's document tree — the single source of truth
 * for what used to live in `parts` and `scenes`.
 *
 * A document is either a folder (children, no content) or text (content, no
 * children). The story is the root of its own tree: a document sitting at the
 * top level is parented to its `storyId`, which keeps `parentId` a non-null
 * indexable string and lets one children index answer both "what is in this
 * story" and "what is in this folder".
 *
 * `partsStore` and `scenesStore` are thin projections over this store while the
 * UI still speaks in acts and chapters.
 *
 * @example
 * const store = useDocumentsStore()
 * await store.loadStory('story_123')
 * const chapters = store.getChildrenOrdered('part_456')
 */

import { defineStore } from 'pinia'
import { shallowRef, triggerRef } from 'vue'
import { nanoid } from 'nanoid'
import { useSyncStore } from './syncStore'
import { useVersionsStore } from './versionsStore'
import { rootNode, rootIdFor } from './migrations/projectTree.js'
import { storage } from '@/storage/index.js'
import { countWords } from '@/utils/wordCount.js'
import { settleThreads } from '@/editor/comments.js'
import { orderSiblings } from '@/utils/siblingOrder.js'
import { pictureKey, picturesIn, unreferencedPictures } from '@/utils/pictures.js'
import { expired, trashedIds } from '@/utils/trash.js'
import { ancestorsOf } from '@/utils/ancestors.js'
import { sharing } from '@/cloud/people.js'
import { forgetReadsOf } from '@/platform/apps.js'

/** @typedef {import('../types/models.js').Document} Document */
/** @typedef {import('../types/models.js').RepositorySource} RepositorySource */

/**
 * Generate a unique document ID
 * @returns {string} Document ID in format doc_xxx
 */
export function generateDocumentId() {
  return `doc_${nanoid()}`
}

/**
 * The projects whose pictures have been looked over this session. Once, as a
 * project first loads, before any editor has an undo history that could put
 * back a picture taken out of the text.
 *
 * @type {Set<string>}
 */
const swept = new Set()

/** How finely a project's last edit is kept: a minute, in milliseconds. */
const EDITED_GRAIN = 60_000

export const useDocumentsStore = defineStore('documents', () => {
  /**
   * Documents by id, those in the trash aside: what the tree, the tools and
   * everything else read. A deleted document is dropped from here as its row
   * is queued for removal.
   * @type {import('vue').ShallowRef<Map<string, Document>>}
   */
  const documents = shallowRef(new Map())

  /**
   * Documents in the trash by id: each one trashed, and everything under a
   * trashed folder. Kept out of `documents`, so that nothing reading the tree
   * meets them; see `utils/trash.js`.
   * @type {import('vue').ShallowRef<Map<string, Document>>}
   */
  const trash = shallowRef(new Map())

  /**
   * parentId -> set of child document ids, in the tree and in the trash
   * alike. Only `documents` answers for them, so the trash's stay out of
   * every listing.
   * @type {import('vue').ShallowRef<Map<string, Set<string>>>}
   */
  const childrenByParent = shallowRef(new Map())

  /**
   * storyId -> in-flight load promise
   * @type {import('vue').ShallowRef<Map<string, Promise<void>>>}
   */
  const _loadingByStory = shallowRef(new Map())

  const syncStore = useSyncStore()
  const versionsStore = useVersionsStore()

  /**
   * Add a document id to its parent's child set.
   * @param {string} parentId
   * @param {string} id
   */
  function indexChild(parentId, id) {
    // Replace the Set rather than mutating it so shallow reactivity sees it.
    const ids = new Set(childrenByParent.value.get(parentId) ?? [])
    ids.add(id)
    childrenByParent.value.set(parentId, ids)
  }

  /**
   * Remove a document id from its parent's child set.
   * @param {string} parentId
   * @param {string} id
   */
  function unindexChild(parentId, id) {
    const ids = new Set(childrenByParent.value.get(parentId) ?? [])
    ids.delete(id)
    childrenByParent.value.set(parentId, ids)
  }

  /**
   * Get a live document by id
   * @param {string} documentId
   * @returns {Document|null}
   */
  function getDocument(documentId) {
    return documents.value.get(documentId) || null
  }

  /**
   * A document wherever it is, in the tree or in the trash.
   * @param {string} documentId
   * @returns {Document|undefined}
   */
  const stored = documentId => documents.value.get(documentId) ?? trash.value.get(documentId)

  /**
   * Keep a document's row in whichever map holds it.
   * @param {Document} row
   */
  function keepRow(row) {
    ;(trash.value.has(row.id) ? trash.value : documents.value).set(row.id, row)
  }

  /**
   * Put a document, and everything under it, where it belongs: in the trash
   * when it or a folder above it was trashed, in the tree otherwise.
   *
   * @param {string} documentId
   */
  function settle(documentId) {
    const row = stored(documentId)
    if (!row) return
    /** @type {Set<string>} */
    const seen = new Set()
    const visit = (/** @type {Document} */ document, /** @type {boolean} */ above) => {
      if (seen.has(document.id)) return
      seen.add(document.id)
      const inTrash = above || Boolean(document.trashed)
      ;(inTrash ? documents : trash).value.delete(document.id)
      ;(inTrash ? trash : documents).value.set(document.id, document)
      for (const childId of childrenByParent.value.get(document.id) ?? []) {
        const child = stored(childId)
        if (child) visit(child, inTrash)
      }
    }
    visit(row, trash.value.has(row.parentId))
    triggerRef(documents)
    triggerRef(trash)
  }

  /**
   * A document in the trash, by id: one trashed, or one under it.
   * @param {string} documentId
   * @returns {Document|null}
   */
  function getTrashedDocument(documentId) {
    return trash.value.get(documentId) || null
  }

  /**
   * What a project's trash holds of its documents: each one deleted, the
   * most recent first. What is under a trashed folder goes with the folder,
   * and isn't among them.
   *
   * @param {string} storyId
   * @returns {Document[]}
   */
  function trashedOf(storyId) {
    return [...trash.value.values()]
      .filter(doc => doc.storyId === storyId && doc.trashed && !trash.value.has(doc.parentId))
      .sort((a, b) => (b.trashed ?? 0) - (a.trashed ?? 0))
  }

  /**
   * Everything under a document in the trash, its folders' folders included.
   *
   * @param {string} documentId
   * @returns {Document[]}
   */
  function trashedUnder(documentId) {
    /** @type {Document[]} */
    const out = []
    /** @type {Set<string>} */
    const seen = new Set([documentId])
    const visit = (/** @type {string} */ id) => {
      for (const childId of childrenByParent.value.get(id) ?? []) {
        const child = trash.value.get(childId)
        if (!child || seen.has(childId)) continue
        seen.add(childId)
        out.push(child)
        visit(childId)
      }
    }
    visit(documentId)
    return out
  }

  /**
   * Get the children of a parent, unsorted
   * @param {string} parentId - A document's id: a root is never anyone's child
   * @returns {Document[]}
   */
  function getChildren(parentId) {
    const ids = childrenByParent.value.get(parentId)
    if (!ids) return []

    const out = []
    for (const id of ids) {
      const doc = documents.value.get(id)
      // Never a root, whatever a row from elsewhere says its parent is: the
      // tree drawn from it would come round to it again.
      if (doc && doc.id !== rootIdFor(doc.storyId)) out.push(doc)
    }
    return out
  }

  /**
   * Get the children of a parent in display order: see `orderSiblings`. A
   * folder switched to names keeps the order it had in `handOrder`; see
   * `setOrdered` in `useDocuments`.
   *
   * @param {string} parentId
   * @returns {Document[]}
   */
  function getChildrenOrdered(parentId) {
    return orderSiblings(getChildren(parentId).slice(), documents.value.get(parentId)?.ordered)
  }

  /**
   * Whether `candidateId` is `documentId` or sits somewhere beneath it.
   *
   * Reparenting a folder into its own subtree would detach that whole branch
   * from the story and loop forever on render, and a drag-and-drop tree makes
   * that a two-finger gesture rather than a hypothetical.
   *
   * @param {string} documentId
   * @param {string} candidateId
   * @returns {boolean}
   */
  function containsDocument(documentId, candidateId) {
    const candidate = documents.value.get(candidateId)
    if (candidate?.id === documentId) return true
    const get = (/** @type {string} */ id) => documents.value.get(id)
    for (const at of ancestorsOf(get, candidate)) if (at.id === documentId) return true
    return false
  }

  /**
   * Create a document.
   *
   * @param {object} opts
   * @param {string} opts.storyId - Owning story
   * @param {string} opts.parentId - Parent document id, or the storyId for a root document
   * @param {'folder'|'text'|'file'} opts.type
   * @param {string} opts.title
   * @param {string} [opts.id] - Explicit id, for callers that mint their own
   * @param {number} [opts.order] - Defaults to appending after existing siblings
   * @param {string} [opts.content] - Text documents and files only: markdown,
   *   or the text read out of the file
   * @param {boolean} [opts.ordered] - Whether what it holds is kept in order: a folder's,
   *   or a document's an import puts under it; unordered by default
   * @param {string} [opts.summary] - A short description, for the listing the model reads
   * @param {string} [opts.kind] - What this document is, for an importer and its exporter
   * @param {boolean} [opts.hidden] - Kept from the model, and so is anything under it
   * @param {boolean} [opts.plain] - Edited as plain text and stored as typed
   * @param {string} [opts.mime] - Files only: the media type
   * @param {number} [opts.size] - Files only: bytes
   * @param {number} [opts.pages] - Files only: how many pages, when the format has them
   * @param {RepositorySource} [opts.source] - Repository folders only: where its code was read from
   * @param {import('../types/models.js').DriveLink} [opts.drive] - Text documents only: the
   *   Google Doc it was imported from
   * @param {string} [opts.url] - Not folders: the address on the web it was kept from
   * @param {Record<string, import('../types/models.js').CommentThread>} [opts.comments] - Text
   *   documents only: the threads its comments' markers name
   * @param {Record<string, import('../types/models.js').PictureInfo>} [opts.pictures] - Text
   *   documents only: its own pictures, whose bytes the caller keeps
   * @returns {Document}
   * @throws {Error} If storyId or parentId is missing
   */
  function createDocument({
    storyId,
    parentId,
    type,
    title,
    id,
    order,
    content = '',
    ordered = false,
    summary = '',
    kind,
    hidden,
    plain,
    mime,
    size,
    pages,
    source,
    drive,
    url,
    comments,
    pictures,
  }) {
    if (!storyId) throw new Error('Story ID is required to create a document')
    if (!parentId) throw new Error('Parent ID is required to create a document')

    const isFolder = type === 'folder'
    const isFile = type === 'file'
    const now = Date.now()
    /** @type {Document} */
    const document = {
      id: id || generateDocumentId(),
      storyId,
      parentId,
      order: order ?? getChildren(parentId).length,
      type,
      ordered,
      title,
      content: isFolder ? '' : content,
      summary,
      wordCount: isFolder ? 0 : countWords(content),
      // Absent rather than false: every reader of these treats a missing flag
      // as the default, and an import writing a thousand documents should not
      // write a thousand copies of "no" into the database.
      ...(kind ? { kind } : {}),
      ...(hidden ? { hidden: true } : {}),
      // A file's text is what was read out of it, and it stays as read.
      ...(plain || isFile ? { plain: true } : {}),
      ...(isFile && mime ? { mime } : {}),
      ...(isFile && typeof size === 'number' ? { size } : {}),
      ...(isFile && typeof pages === 'number' ? { pages } : {}),
      ...(isFolder && source ? { source } : {}),
      ...(type === 'text' && drive ? { drive } : {}),
      ...(!isFolder && url ? { url } : {}),
      ...(type === 'text' && comments && Object.keys(comments).length > 0
        ? { comments: settleThreads(content, comments) }
        : {}),
      ...(type === 'text' && pictures && Object.keys(pictures).length > 0 ? { pictures } : {}),
      // In a project this account shares with only some of its documents, as
      // its folder is. Sync gives one made before it has heard the same.
      ...(sharing.value.selective.includes(storyId)
        ? { unshared: Boolean(documents.value.get(parentId)?.unshared) }
        : {}),
      version: 1,
      created: now,
      updated: now,
      ...(isFolder ? {} : { edited: now }),
    }

    documents.value.set(document.id, document)
    indexChild(parentId, document.id)
    // Made in a folder in the trash, by sync, it is in the trash with it.
    if (trash.value.has(parentId)) settle(document.id)

    triggerRef(documents)
    triggerRef(childrenByParent)

    syncStore.trackChange('documents', document.id, document)
    markEdited(storyId)

    return document
  }

  /**
   * Update a document. Handles reparenting and keeps word count in step with
   * content.
   *
   * @param {string} documentId
   * @param {Partial<Document>} updates
   * @returns {Document}
   * @throws {Error} If the document is not found
   */
  function updateDocument(documentId, updates) {
    const previous = documents.value.get(documentId)
    if (!previous) {
      throw new Error(`Failed to update document, '${documentId}' not found`)
    }

    const parentId = updates.parentId || previous.parentId
    if (parentId !== previous.parentId && containsDocument(documentId, parentId)) {
      throw new Error(`Cannot move '${documentId}' into its own subtree`)
    }
    const hasBody = (updates.type || previous.type) !== 'folder'

    /** @type {Document} */
    const next = {
      ...previous,
      ...updates,
      // Preserve system fields
      id: previous.id,
      parentId,
      // A document follows its parent's story. Where the new parent isn't
      // loaded there is nothing better to go on than what it had.
      storyId: documents.value.get(parentId)?.storyId || previous.storyId,
      created: previous.created,
      // Version only increments at persist time.
      version: previous.version,
      updated: Date.now(),
    }
    if (hasBody) {
      // Only a change to its text is an edit. One that has no time of its
      // own yet, from before it was kept, keeps the time it had until now.
      if ('content' in updates && next.content !== previous.content) next.edited = next.updated
      else if (next.edited === undefined && previous.updated) next.edited = previous.updated
    }
    if ('content' in updates && hasBody) {
      // The text it had may be due to be kept as a version first.
      if (next.content !== previous.content) versionsStore.changing(previous)
      next.wordCount = countWords(next.content)
      // Each placed thread keeps its passage as it reads now, so that one
      // whose passage goes knows what it was on.
      if (next.comments) next.comments = settleThreads(next.content, next.comments)
    }

    documents.value.set(documentId, next)

    if (parentId !== previous.parentId) {
      unindexChild(previous.parentId, documentId)
      indexChild(parentId, documentId)
      triggerRef(childrenByParent)
    }

    triggerRef(documents)
    syncStore.trackChange('documents', documentId, next)
    markEdited(next.storyId)

    // Moved into a folder held back from the people a project is shared
    // with, a document is held back with everything in it, as one made
    // there is. A move never shares more than there was.
    if (
      parentId !== previous.parentId &&
      sharing.value.selective.includes(next.storyId) &&
      documents.value.get(parentId)?.unshared
    ) {
      setShared(new Map([...subtreeOf(documentId)].map(id => [id, false])))
    }

    return next
  }

  /**
   * A document and everything under it, by id.
   * @param {string} documentId
   * @returns {Set<string>}
   */
  function subtreeOf(documentId) {
    const ids = new Set([documentId])
    for (const id of ids) {
      for (const child of childrenByParent.value.get(id) ?? []) ids.add(child)
    }
    return ids
  }

  /**
   * Give each document of a project that has no say of its own in what is
   * shared its folder's, as it would have had if it had been made while the
   * project was shared with only some: a document made in a held-back folder
   * while the project was shared whole is held back, as the folder's
   * contents are. Done as its owner stops sharing it whole.
   *
   * @param {string} storyId
   */
  function settleShared(storyId) {
    /** @type {Map<string, boolean>} */
    const shared = new Map()
    /** Whether a document is held back, as said or as its folder is. @param {string} id */
    const heldBack = id => {
      const document = documents.value.get(id)
      if (!document) return false
      if (shared.has(id)) return !shared.get(id)
      if (document.unshared !== undefined) return document.unshared
      return heldBack(document.parentId)
    }
    for (const document of documents.value.values()) {
      if (document.storyId !== storyId || document.unshared !== undefined) continue
      if (document.parentId && heldBack(document.parentId)) shared.set(document.id, false)
    }
    setShared(shared)
  }

  /**
   * Share documents of a project its owner shares with only some of them, or
   * stop sharing them: each with whether it is shared now, said either way,
   * so that sync never takes one for a document made since. Not an edit of
   * any of them. See `utils/sharedDocuments.js`.
   *
   * @param {Map<string, boolean>} shared - By id
   */
  function setShared(shared) {
    for (const [id, now] of shared) {
      const previous = documents.value.get(id)
      if (!previous || !previous.unshared === now) continue
      /** @type {Document} */
      const next = { ...previous, unshared: !now }
      documents.value.set(id, next)
      syncStore.trackChange('documents', id, next)
    }
    triggerRef(documents)
  }

  /**
   * Move a document to the trash, and everything under it with it. Its row
   * keeps everything it had, and only says when it went.
   *
   * @param {string} documentId
   * @param {number} [at] - When, if not now
   * @returns {Document}
   * @throws {Error} If the document is not in the tree, or is a project's root
   */
  function trashDocument(documentId, at = Date.now()) {
    const previous = documents.value.get(documentId)
    if (!previous) {
      throw new Error(`Failed to trash document, '${documentId}' not found`)
    }
    if (previous.id === rootIdFor(previous.storyId)) {
      throw new Error('A project goes to the trash whole, not by its root')
    }
    /** @type {Document} */
    const next = { ...previous, trashed: at }
    documents.value.set(documentId, next)
    settle(documentId)
    syncStore.trackChange('documents', documentId, next)
    markEdited(next.storyId)
    return next
  }

  /**
   * Bring a document back from the trash, and what went with it. Where it
   * goes is the caller's to say when the folder it was in is gone, and what
   * it is called when its name has been taken since.
   *
   * @param {string} documentId - One trashed, not one under it
   * @param {{parentId?: string, title?: string, order?: number}} [changes]
   * @returns {Document}
   * @throws {Error} If the document was not trashed
   */
  function restoreDocument(documentId, changes = {}) {
    const previous = trash.value.get(documentId)
    if (!previous?.trashed) {
      throw new Error(`Failed to restore document, '${documentId}' is not in the trash`)
    }
    /** @type {Document} */
    const next = { ...previous, ...changes }
    delete next.trashed
    if (next.parentId !== previous.parentId) {
      unindexChild(previous.parentId, documentId)
      indexChild(next.parentId, documentId)
      triggerRef(childrenByParent)
    }
    trash.value.set(documentId, next)
    settle(documentId)
    syncStore.trackChange('documents', documentId, next)
    markEdited(next.storyId)
    return next
  }

  /**
   * Delete a document, in the tree or in the trash. Children are left alone —
   * cascading is the caller's decision, as it was with parts and scenes.
   *
   * @param {string} documentId
   * @throws {Error} If the document is not found
   */
  function deleteDocument(documentId) {
    const document = stored(documentId)
    if (!document) {
      throw new Error(`Failed to delete document, '${documentId}' not found`)
    }

    unindexChild(document.parentId, documentId)
    triggerRef(childrenByParent)

    // The row goes, and a file's bytes with it, or a text's pictures. Queued
    // behind any edit still waiting to be written, so nothing puts the row
    // back after.
    syncStore.trackDelete('documents', documentId)
    if (document.type === 'file') syncStore.trackDelete('files', documentId)
    if (document.type === 'text') versionsStore.dropFor(documentId)
    // And the copy of its text a connected app's reads left, in the desktop app.
    if (document.type !== 'folder') forgetReadsOf({ document: documentId })
    for (const name of Object.keys(document.pictures || {})) {
      syncStore.trackDelete('files', pictureKey(documentId, name))
    }

    documents.value.delete(documentId)
    trash.value.delete(documentId)
    triggerRef(documents)
    triggerRef(trash)
    markEdited(document.storyId)
  }

  /**
   * Delete a document in the trash for good, and everything under it.
   *
   * @param {string} documentId
   * @returns {number} How many went
   */
  function deleteTrashed(documentId) {
    if (!trash.value.has(documentId)) return 0
    const ids = [...trashedUnder(documentId).map(doc => doc.id), documentId]
    for (const id of ids) deleteDocument(id)
    return ids.length
  }

  /**
   * Note on a project's root that something in it changed, for the project
   * picker's "last edited". To the minute, which is as finely as the picker
   * tells time, so that typing does not rewrite the root on every save. Written
   * to the root directly: through `updateDocument` it would note itself.
   *
   * @param {string} storyId
   * @param {number} [at] - When, if not now: worked out after the fact
   */
  function markEdited(storyId, at = Date.now()) {
    const root = documents.value.get(rootIdFor(storyId))
    if (!root || at - (root.edited || 0) < EDITED_GRAIN) return

    const next = { ...root, edited: at }
    documents.value.set(root.id, next)
    triggerRef(documents)
    syncStore.trackChange('documents', root.id, next)
  }

  /**
   * Keep what explore made of a document, or let it go. Not an edit: the
   * document's time and the project's "last edited" stay as they were, since
   * nothing the writer wrote changed.
   *
   * @param {string} documentId
   * @param {import('../types/models.js').Digest|null} digest
   */
  function setDigest(documentId, digest) {
    const previous = documents.value.get(documentId)
    if (!previous) return
    /** @type {Document} */
    const next = { ...previous }
    if (digest) next.digest = digest
    else delete next.digest
    documents.value.set(documentId, next)
    triggerRef(documents)
    syncStore.trackChange('documents', documentId, next)
  }

  /**
   * Delete every child of a parent, optionally of one type only.
   *
   * @param {string} parentId
   * @param {'folder'|'text'|'file'} [type] - Restrict to one kind of child
   * @returns {number} How many were deleted
   */
  function deleteChildren(parentId, type) {
    const targets = getChildren(parentId).filter(doc => !type || doc.type === type)

    let deleted = 0
    for (const doc of targets) {
      try {
        deleteDocument(doc.id)
        deleted++
      } catch (error) {
        console.warn(`Failed to delete document ${doc.id}: ${error.message}`)
      }
    }
    return deleted
  }

  /**
   * Reorder children of a parent. Ids from another parent are moved in, which
   * is how a drag between folders lands.
   *
   * @param {string} parentId
   * @param {string[]} documentIds - Child ids in their new order
   * @returns {Document[]} The reordered children
   * @throws {Error} If parentId is missing or an id is unknown
   */
  function reorderChildren(parentId, documentIds) {
    if (!parentId) throw new Error('Parent ID is required to reorder documents')

    for (const id of documentIds) {
      const doc = documents.value.get(id)
      if (!doc) throw new Error(`Document '${id}' not found`)
    }

    documentIds.forEach((id, index) => {
      const doc = documents.value.get(id)
      if (!doc) return

      /** @type {Partial<Document>} */
      const updates = { order: index }
      if (doc.parentId !== parentId) updates.parentId = parentId
      updateDocument(id, updates)
    })

    return getChildrenOrdered(parentId)
  }

  /**
   * Take a document as another device left it, synced (`cloud/`): kept as it
   * came, its times and all, and saved; null removes it. Not a change of
   * the writer's here, so the project's last edit stays as the row says.
   *
   * @param {string} id
   * @param {Document|null} row
   */
  function receive(id, row) {
    const previous = stored(id)
    if (previous) unindexChild(previous.parentId, id)
    if (row) {
      keepRow(row)
      indexChild(row.parentId, id)
      settle(id)
      syncStore.trackChange('documents', id, row)
    } else if (previous) {
      documents.value.delete(id)
      trash.value.delete(id)
      syncStore.trackDelete('documents', id)
    }
    triggerRef(documents)
    triggerRef(trash)
    triggerRef(childrenByParent)
  }

  /**
   * Load a story's whole tree in one query.
   *
   * Parts and scenes needed a query per part; a story is on the order of a
   * hundred documents, so one read covers it.
   *
   * @param {string} storyId
   * @returns {Promise<void>}
   * @throws {Error} If storyId is missing or the read fails
   */
  async function loadStory(storyId) {
    if (!storyId) throw new Error('Story ID is required to load documents')
    if (isStoryLoaded(storyId)) return Promise.resolve()

    const inFlight = _loadingByStory.value.get(storyId)
    if (inFlight) return inFlight

    const promise = (async () => {
      try {
        const rows = await storage.documents(storyId)
        const inTrash = trashedIds(rows)

        for (const row of rows) {
          ;(inTrash.has(row.id) ? trash : documents).value.set(row.id, row)
          indexChild(row.parentId, row.id)
        }
        // A story with no documents still counts as loaded, so make sure the
        // root has an entry — otherwise every read re-queries an empty story.
        if (!childrenByParent.value.has(storyId)) {
          childrenByParent.value.set(storyId, new Set())
        }

        triggerRef(documents)
        triggerRef(trash)
        triggerRef(childrenByParent)
        if (!swept.has(storyId)) {
          swept.add(storyId)
          emptyExpired(storyId)
          await sweepPictures(rows.filter(row => stored(row.id)))
        }

        console.log(`Loaded ${rows.length} documents for story ${storyId}`)
      } catch (error) {
        console.error(`Failed to load documents for story ${storyId}:`, error)
        throw new Error(`Failed to load documents: ${error.message}`)
      } finally {
        _loadingByStory.value.delete(storyId)
      }
    })()

    _loadingByStory.value.set(storyId, promise)
    return promise
  }

  /**
   * Let go of the pictures that no document's text refers to any more, taken
   * out of the text since the project was last opened. A picture another
   * document refers to stays, whoever's it is, and so does one a version
   * refers to. Housekeeping, so the documents keep their last-edited times.
   *
   * @param {Document[]} rows - A project's, as they were read
   * @returns {Promise<void>}
   */
  async function sweepPictures(rows) {
    if (!rows.some(row => row.pictures)) return
    /** @type {Set<string>} */
    const referred = new Set()
    for (const row of rows) for (const key of picturesIn(row.content)) referred.add(key)
    for (const row of rows) {
      if (unreferencedPictures(row.id, row.pictures, referred).length === 0) continue
      // A picture one of its versions refers to stays, so that the version
      // restored has it; when they can't be read, every one does.
      const inVersions = await versionsStore.picturesOf(row.id)
      const current = stored(row.id)
      if (!inVersions || !current) continue
      const gone = unreferencedPictures(row.id, current.pictures, referred).filter(
        name => !inVersions.has(pictureKey(row.id, name))
      )
      if (gone.length === 0) continue
      const pictures = { ...current.pictures }
      for (const name of gone) delete pictures[name]
      /** @type {Document} */
      const next = { ...current }
      if (Object.keys(pictures).length > 0) next.pictures = pictures
      else delete next.pictures
      keepRow(next)
      syncStore.trackChange('documents', row.id, next)
      for (const name of gone) syncStore.trackDelete('files', pictureKey(row.id, name))
    }
    triggerRef(documents)
    triggerRef(trash)
  }

  /**
   * Let go of what has been in a project's trash for 30 days, for good.
   *
   * @param {string} storyId
   * @param {number} [now]
   * @returns {number} How many documents went
   */
  function emptyExpired(storyId, now = Date.now()) {
    let gone = 0
    for (const document of trashedOf(storyId)) {
      if (expired(document, now)) gone += deleteTrashed(document.id)
    }
    return gone
  }

  /**
   * Make sure a story has its root node.
   *
   * Idempotent, and safe to call on every load: a story migrated from the flat
   * structure already has one, and a brand new one needs it before anything
   * can be created inside it.
   *
   * The root only. It carries the project's name, `"/"` resolves to it, and
   * every path is relative to it, so a project without one is not a project.
   * The folders inside it are content — laid down once by a template, and the
   * writer's to rename, move, or delete from then on. Re-asserting those on
   * every open was necessary while the outline resolved acts through
   * `manuscript`; the outline is gone, and a folder that comes back from the
   * dead on the next reload is nothing but a bug.
   *
   * @param {string} storyId
   * @param {string} [storyTitle] - Seeds the root node's title; it is its own from then on
   * @returns {Document} The root, created or already present
   */
  function ensureRoot(storyId, storyTitle) {
    const existing = documents.value.get(rootIdFor(storyId))
    // A root is under its project. One a device took from a member's row
    // under a document of its own goes back as soon as its tree is read,
    // as sync would put it back once another device writes (`cloud/tree.js`).
    if (existing && existing.parentId !== storyId) {
      return updateDocument(existing.id, { parentId: storyId })
    }
    if (existing) return existing

    const root = rootNode(storyId, storyTitle)
    return createDocument({
      id: root.id,
      storyId: root.storyId,
      parentId: root.parentId,
      type: 'folder',
      title: root.title,
      order: root.order,
      ordered: root.ordered,
    })
  }

  /**
   * Let go of a project's root, as the project not saved yet is let go of
   * (`storiesStore.dropFresh`): its removal is held back with its making, and
   * goes with it.
   * @param {string} storyId
   */
  function forgetRoot(storyId) {
    receive(rootIdFor(storyId), null)
    childrenByParent.value.delete(storyId)
    triggerRef(childrenByParent)
  }

  /**
   * Delete every document in a story.
   *
   * Deleting a story used to walk parts and their scenes, which reached only
   * the manuscript. Now that notes and lore live in the same tree, the whole
   * tree has to go.
   *
   * @param {string} storyId
   * @returns {Promise<number>} How many were deleted
   */
  async function deleteStoryDocuments(storyId) {
    await loadStory(storyId)

    // Snapshot first: deleteDocument drops entries from the maps it iterates.
    const ids = []
    for (const document of [...documents.value.values(), ...trash.value.values()]) {
      if (document.storyId === storyId) ids.push(document.id)
    }

    let deleted = 0
    for (const id of ids) {
      try {
        deleteDocument(id)
        deleted++
      } catch (error) {
        console.warn(`Failed to delete document ${id}: ${error.message}`)
      }
    }
    return deleted
  }

  /**
   * A story's root node — the project itself, which carries its name.
   * @param {string} storyId
   * @returns {Document|null}
   */
  function getRoot(storyId) {
    return getDocument(rootIdFor(storyId))
  }

  /**
   * Load just the root nodes for a set of stories.
   *
   * The bookshelf needs project names without pulling in whole trees, and root
   * ids are derived from the story id, so this is one keyed read.
   *
   * Deliberately does not index the roots as children of their stories: that
   * index is what `isStoryLoaded` consults, and marking a story loaded from a
   * root-only read would make `loadStory` skip the rest of the tree.
   *
   * @param {string[]} storyIds
   * @returns {Promise<void>}
   */
  async function loadRoots(storyIds) {
    const missing = storyIds.filter(storyId => !documents.value.has(rootIdFor(storyId)))
    if (missing.length === 0) return

    try {
      for (const row of await storage.roots(missing)) documents.value.set(row.id, row)
      triggerRef(documents)
    } catch (error) {
      console.error('Failed to load project roots:', error)
    }
  }

  /**
   * Read these projects' roots again, as another window left them: their
   * names, and when each was last edited.
   *
   * @param {string[]} storyIds
   * @returns {Promise<void>}
   */
  async function refreshRoots(storyIds) {
    if (storyIds.length === 0) return
    try {
      for (const row of await storage.roots(storyIds)) documents.value.set(row.id, row)
      triggerRef(documents)
    } catch (error) {
      console.error('Failed to read project roots again:', error)
    }
  }

  /**
   * Rename a project.
   *
   * The name lives on the root node, which the caller may not have loaded —
   * the bookshelf renames stories it has only the records for.
   *
   * @param {string} storyId
   * @param {string} title
   * @returns {Promise<Document>}
   * @throws {Error} If the story has no root node
   */
  async function renameProject(storyId, title) {
    await loadRoots([storyId])

    const root = getRoot(storyId)
    if (!root) throw new Error(`Story '${storyId}' has no root document to rename`)

    return updateDocument(root.id, { title })
  }

  /**
   * Whether a story's tree is already in memory.
   * @param {string} storyId
   * @returns {boolean}
   */
  function isStoryLoaded(storyId) {
    return childrenByParent.value.has(storyId)
  }

  return {
    // State
    documents,
    trash,
    childrenByParent,

    // Actions
    getDocument,
    getTrashedDocument,
    trashedOf,
    trashedUnder,
    containsDocument,
    getChildren,
    getChildrenOrdered,
    createDocument,
    updateDocument,
    setShared,
    settleShared,
    trashDocument,
    restoreDocument,
    deleteDocument,
    deleteTrashed,
    emptyExpired,
    deleteChildren,
    deleteStoryDocuments,
    reorderChildren,
    markEdited,
    setDigest,
    receive,
    loadStory,
    refreshRoots,
    loadRoots,
    getRoot,
    renameProject,
    isStoryLoaded,
    ensureRoot,
    forgetRoot,
  }
})
