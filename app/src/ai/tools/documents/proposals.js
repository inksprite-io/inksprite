/**
 * @module ai/tools/documents/proposals
 * @description What the writer's Accept runs, for a change a chat that asks first proposed.
 */

import { keepsAsWritten } from '@/source/language.js'
import { moveTo, placeToMoveTo, plainIf } from './common.js'
import { noDocument, open, pairOf, pathOf, resolveNewPath } from './project.js'

/** @typedef {import('@/types/models.js').DocumentEdit} DocumentEdit */

// ============================================================================
// applyProposal — what the writer's Accept runs
// ============================================================================

/**
 * Make a change that was proposed, now that the writer has accepted it.
 *
 * Applied through the document API like the tool would have, and recorded
 * the same way: what comes back is the pair as applied, cut small, which is
 * what rewinding past the turn will undo. A passage that has changed since
 * it was proposed is refused — the writer's version stands, and they are
 * told.
 *
 * @param {string} storyId
 * @param {DocumentEdit} edit - As proposed
 * @returns {Promise<{documentId: string, path: string, old: string, new: string}|{error: string}>}
 */
export async function applyProposal(storyId, edit) {
  const { api, store, sees } = await open(storyId)

  if (edit.tool === 'create_document') {
    const target = resolveNewPath(api, storyId, edit.path, sees)
    if ('error' in target) return target
    const document = api.createTextDocument(
      target.parentId,
      target.title,
      edit.new,
      plainIf(keepsAsWritten(target.title))
    )
    if (typeof edit.summary === 'string')
      store.updateDocument(document.id, { summary: edit.summary })
    return { documentId: document.id, path: target.path, old: '', new: document.content || '' }
  }

  if (edit.tool === 'delete_document') {
    const going = api.get(edit.documentId)
    if (!going) return noDocument(edit.path)
    const path = pathOf(api, going)
    api.trash(going.id)
    return { documentId: going.id, path, old: '', new: '' }
  }

  if (edit.tool === 'move_document') {
    const moving = api.get(edit.documentId)
    if (!moving) return noDocument(edit.old)
    // From wherever it is by now, to where the model asked: the writer
    // accepted where it goes, and may have moved it since.
    const from = pathOf(api, moving)
    const target = placeToMoveTo(api, storyId, moving, edit.new, sees)
    if ('error' in target) return target
    moveTo(api, moving, target)
    const path = pathOf(api, api.get(moving.id))
    return { documentId: moving.id, path, old: from, new: path }
  }

  const document = api.get(edit.documentId)
  if (!document || document.type !== 'text') return noDocument(edit.path)

  const before = api.currentContent(document.id)
  // The threads first, so the text's save finds a comment it places; taken
  // back if the text cannot be changed.
  const comments = edit.comments || []
  if (comments.length) api.changeThreads(document.id, comments, false)
  const applied = api.fromOutside(document.id, 'model', () => {
    if (edit.tool === 'edit_document')
      return api.replaceText(document.id, edit.old, edit.new).applied
    if (edit.tool === 'append_document') api.appendContent(document.id, edit.new)
    else api.setContent(document.id, edit.new)
    return true
  })
  if (!applied) {
    if (comments.length) api.changeThreads(document.id, comments, true)
    return { error: 'The passage has changed since this was proposed.' }
  }

  const pair = pairOf(edit.tool, before, api.currentContent(document.id)) || { old: '', new: '' }
  return { documentId: document.id, path: pathOf(api, document), ...pair }
}
