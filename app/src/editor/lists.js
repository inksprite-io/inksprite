/**
 * @module editor/lists
 * @description Backspace and Delete at the edges of a list, as Google Docs
 * has them. Backspace at the start of a bullet takes its line out of the list
 * to the margin, and Backspace or Delete across a list's edge joins the two
 * lines, as between any two paragraphs. ProseMirror's own joins put the line
 * into the list item beside it instead: a paragraph under that bullet, or a
 * bullet of its own.
 *
 * Docs takes a bullet off in two steps, the bullet and then the indent;
 * Markdown has no indented line without a bullet, so here it is one.
 */

import { TextSelection } from 'prosemirror-state'
import { joinTextblockBackward, joinTextblockForward } from 'prosemirror-commands'
import { liftListItem } from 'prosemirror-schema-list'
import { schema } from './schema.js'

/**
 * @typedef {import('prosemirror-state').Command} Command
 * @typedef {import('prosemirror-state').EditorState} EditorState
 * @typedef {import('prosemirror-state').Transaction} Transaction
 * @typedef {import('prosemirror-model').Node} Node
 * @typedef {import('prosemirror-model').ResolvedPos} ResolvedPos
 */

const { bullet_list, ordered_list, list_item } = schema.nodes

/**
 * @param {Node | null | undefined} node
 * @returns {boolean}
 */
const isList = node => node?.type === bullet_list || node?.type === ordered_list

/**
 * The caret, when nothing is selected and it is at the start or the end of
 * its textblock.
 *
 * @param {EditorState} state
 * @param {'start' | 'end'} edge
 * @returns {ResolvedPos | null}
 */
function caretAt(state, edge) {
  const $cursor = state.selection instanceof TextSelection ? state.selection.$cursor : null
  if (!$cursor) return null
  const offset = edge === 'start' ? 0 : $cursor.parent.content.size
  return $cursor.parentOffset === offset ? $cursor : null
}

/**
 * Where the block holding `$pos` meets the block before it, as ProseMirror's
 * joins find it: up through every ancestor it is the first of.
 *
 * @param {ResolvedPos} $pos
 * @returns {ResolvedPos | null}
 */
function cutBefore($pos) {
  for (let depth = $pos.depth - 1; depth >= 0; depth--) {
    if ($pos.index(depth) > 0) return $pos.doc.resolve($pos.before(depth + 1))
    if ($pos.node(depth).type.spec.isolating) break
  }
  return null
}

/**
 * Where the block holding `$pos` meets the block after it.
 *
 * @param {ResolvedPos} $pos
 * @returns {ResolvedPos | null}
 */
function cutAfter($pos) {
  for (let depth = $pos.depth - 1; depth >= 0; depth--) {
    const parent = $pos.node(depth)
    if ($pos.index(depth) < parent.childCount - 1) return $pos.doc.resolve($pos.after(depth + 1))
    if (parent.type.spec.isolating) break
  }
  return null
}

/**
 * Backspace at the start of a bullet's first line: the bullet leaves every
 * list it is in, as one undo step, and its line is a paragraph at the margin.
 * What the bullet held under its line, and the bullets after it in a nested
 * list, come out a level for each level it lifts, so a list that was nested
 * under it starts at the margin's level.
 *
 * @type {Command}
 */
export const leaveList = (state, dispatch) => {
  const $cursor = caretAt(state, 'start')
  if (!$cursor || $cursor.depth < 2) return false
  if ($cursor.node(-1).type !== list_item || $cursor.index(-1) !== 0) return false
  if (!dispatch) return true

  const tr = state.tr
  let current = state
  while (current.selection.$from.node(-1).type === list_item) {
    /** @type {Transaction | null} */
    let lifted = null
    liftListItem(list_item)(current, next => {
      lifted = next
    })
    if (!lifted) break
    for (const step of /** @type {Transaction} */ (lifted).steps) tr.step(step)
    current = current.apply(lifted)
  }
  tr.setSelection(TextSelection.create(tr.doc, current.selection.from))
  dispatch(tr.scrollIntoView())
  return true
}

/**
 * Joins two lines across a list's edge with `join`, then makes one list of
 * the two that the joined line stood between, which the line had split.
 *
 * @param {EditorState} state
 * @param {((tr: Transaction) => void) | undefined} dispatch
 * @param {import('prosemirror-view').EditorView | undefined} view
 * @param {Command} join
 * @param {number} depth The cut's depth: the list the caret ends in is its child.
 * @returns {boolean}
 */
function joinAcross(state, dispatch, view, join, depth) {
  if (!dispatch) return join(state, undefined, view)
  /** @type {Transaction | null} */
  let joined = null
  if (
    !join(
      state,
      tr => {
        joined = tr
      },
      view
    )
  ) {
    return false
  }
  const tr = /** @type {Transaction} */ (/** @type {unknown} */ (joined))
  const $caret = tr.selection.$from
  if ($caret.depth > depth) {
    const $end = tr.doc.resolve($caret.after(depth + 1))
    if (isList($end.nodeBefore) && $end.nodeAfter?.type === $end.nodeBefore?.type) tr.join($end.pos)
  }
  dispatch(tr.scrollIntoView())
  return true
}

/**
 * Backspace at the start of a line that follows a list: the line joins the
 * end of the list's last line, and an empty one goes.
 *
 * @type {Command}
 */
export const joinListBackward = (state, dispatch, view) => {
  const $cursor = caretAt(state, 'start')
  const $cut = $cursor && cutBefore($cursor)
  if (!$cut || !isList($cut.nodeBefore)) return false
  return joinAcross(state, dispatch, view, joinTextblockBackward, $cut.depth)
}

/**
 * Delete at the end of a line before a list, a bullet, or the end of a list:
 * the next line joins this one, and an empty one goes.
 *
 * @type {Command}
 */
export const joinListForward = (state, dispatch, view) => {
  const $cursor = caretAt(state, 'end')
  const $cut = $cursor && cutAfter($cursor)
  if (!$cut) return false
  const edge = [$cut.nodeBefore, $cut.nodeAfter].some(
    node => isList(node) || node?.type === list_item
  )
  if (!edge) return false
  return joinAcross(state, dispatch, view, joinTextblockForward, $cut.depth)
}
