/**
 * @module editor/edges
 * @description Where blocks meet, and the lines put beside a block the caret
 * can't otherwise leave.
 *
 * Where the block holding a position meets the block before or after it is
 * found as ProseMirror's joins find it: up through every ancestor the block
 * is the first or the last of (`cutBefore`, `cutAfter`). The keys at the
 * edges of lists and tables ask what is on the other side.
 *
 * A code block takes every key typed in it, and a table moves the caret
 * from cell to cell, so neither has a way out where no line of text is
 * beside it, as where one begins or ends a document. One just made gets an
 * empty line on each side that has none (`withLinesBeside`), as Google Docs
 * keeps a line on each side of a table. Markdown keeps no empty line, so a
 * document opened again meets the block without them: an arrow key pressed
 * against its edge makes the line (`lineAt`, in `editor/codeBlocks` and
 * `editor/tables`), and so does a click in the page beyond it (`edgeLines`).
 */

/* global HTMLElement */
import { Plugin, Selection, TextSelection } from 'prosemirror-state'
import { schema } from './schema.js'

/**
 * @typedef {import('prosemirror-model').ResolvedPos} ResolvedPos
 * @typedef {import('prosemirror-state').EditorState} EditorState
 * @typedef {import('prosemirror-state').Transaction} Transaction
 * @typedef {import('prosemirror-view').EditorView} EditorView
 */

const { code_block, paragraph, table } = schema.nodes

/**
 * Where the block holding `$pos` meets the block before it.
 *
 * @param {ResolvedPos} $pos
 * @returns {ResolvedPos | null}
 */
export function cutBefore($pos) {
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
export function cutAfter($pos) {
  for (let depth = $pos.depth - 1; depth >= 0; depth--) {
    const parent = $pos.node(depth)
    if ($pos.index(depth) < parent.childCount - 1) return $pos.doc.resolve($pos.after(depth + 1))
    if (parent.type.spec.isolating) break
  }
  return null
}

/**
 * Whether there is text to put the caret in on a side of a position, anywhere
 * in the document.
 *
 * @param {ResolvedPos} $pos
 * @param {1|-1} direction - After, or before
 */
export const textBeside = ($pos, direction) => !!Selection.findFrom($pos, direction, true)

/**
 * Whether a line of normal text may be put at a position.
 *
 * @param {ResolvedPos} $pos
 */
export const takesLine = $pos => $pos.parent.canReplaceWith($pos.index(), $pos.index(), paragraph)

/**
 * A block just made gets an empty line on each side where there is no text
 * to move to on that side: the caret would have no way out of it there but a
 * key nobody guesses. Nothing where there is text already, which is where
 * the caret goes.
 *
 * @param {Transaction} tr - With the block in it; its selection is kept
 * @param {number} pos - Where the block is
 * @returns {Transaction}
 */
export function withLinesBeside(tr, pos) {
  const block = tr.doc.nodeAt(pos)
  if (!block) return tr
  // The one after first, which leaves the block where it was.
  const $after = tr.doc.resolve(pos + block.nodeSize)
  if (!textBeside($after, 1) && takesLine($after)) tr.insert($after.pos, paragraph.create())
  const $before = tr.doc.resolve(pos)
  if (!textBeside($before, -1) && takesLine($before)) tr.insert(pos, paragraph.create())
  return tr
}

/**
 * An empty line of normal text at a position, with the caret in it.
 *
 * @param {EditorState} state
 * @param {number} pos
 * @returns {Transaction}
 */
export function lineAt(state, pos) {
  const tr = state.tr.insert(pos, paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1))
}

/**
 * The line a click makes: one in the page below a code block or a table that
 * ends the document, or above one that begins it, where there is nothing
 * else to click on.
 *
 * @param {EditorView} view
 * @param {MouseEvent} event
 * @returns {Transaction|null}
 */
function lineClicked(view, event) {
  const { doc } = view.state
  const ends = /** @type {const} */ ([
    [doc.lastChild, doc.content.size, 1],
    [doc.firstChild, 0, -1],
  ])
  for (const [block, pos, direction] of ends) {
    if (block?.type !== code_block && block?.type !== table) continue
    const drawn = view.nodeDOM(direction > 0 ? pos - block.nodeSize : pos)
    if (!(drawn instanceof HTMLElement)) continue
    const box = drawn.getBoundingClientRect()
    if (direction > 0 ? event.clientY > box.bottom : event.clientY < box.top) {
      return lineAt(view.state, pos)
    }
  }
  return null
}

/**
 * A click in the page beyond a code block or a table at either end of the
 * document makes a line there.
 *
 * @returns {Plugin}
 */
export function edgeLines() {
  return new Plugin({
    props: {
      handleClick(view, _pos, event) {
        if (!view.editable) return false
        const tr = lineClicked(view, event)
        if (!tr) return false
        view.dispatch(tr.scrollIntoView())
        return true
      },
    },
  })
}
