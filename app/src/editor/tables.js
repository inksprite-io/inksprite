/**
 * @module editor/tables
 * @description Tables in the editor: making one by typing its header row,
 * moving through it from the keyboard, and the row and column commands its
 * menu offers.
 *
 * A table is made the way the rest of the document is, by typing its
 * markdown: `| Name | Age |` and Enter becomes a table with that header and an
 * empty row under it; or from the editor's menu (`editor/insert`). The keys
 * inside one are Google Docs' where Markdown can have them. Tab and Shift-Tab
 * go from cell to cell, and Tab in the last cell adds a row. The arrow keys
 * go from row to row, into a table from the line beside it and out of it
 * again, and Shift with an arrow takes whole cells once it reaches a cell's
 * edge. A selection that reaches into a table from outside takes the whole
 * table (`tableSelection`), which is how one is deleted from the keyboard;
 * Backspace and Delete stop at a table's edge, as at a cell's. Enter goes
 * down a row, and from the last row leaves the table for a paragraph after
 * it, as Shift-Enter and Mod-Enter do from any cell, and as they leave a
 * code block: a cell holds the one line Markdown gives it. The editor's menu
 * adds rows and columns, with `insertRow` and `insertColumn`, which put the
 * caret in what they add. Rows, columns, and the table itself are taken away
 * from the menu with `prosemirror-tables`' own commands, and a column is
 * aligned with `alignColumn`.
 *
 * The rest is `prosemirror-tables` too: selecting cells with the mouse,
 * emptying selected cells, pasting cells, and keeping every row as wide as
 * the others. Its keys look for a cell around a paragraph, and a cell here
 * holds its text itself, so the arrows are this module's. Anything else
 * pasted into a cell is made to fit its one line (`cellPaste`).
 */

import { Plugin, Selection, TextSelection } from 'prosemirror-state'
import { DOMSerializer, Fragment, Slice } from 'prosemirror-model'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { GapCursor } from 'prosemirror-gapcursor'
import {
  CellSelection,
  TableMap,
  addColumn,
  addRow,
  findTable,
  goToNextCell,
  isInTable,
  nextCell as cellBeside,
  selectedRect,
} from 'prosemirror-tables'
import { schema, tableColumns } from './schema.js'
import { cutAfter, cutBefore } from './cuts.js'
import { keepMarkers } from './comments.js'

/**
 * @typedef {import('prosemirror-state').Command} Command
 * @typedef {import('prosemirror-state').EditorState} EditorState
 * @typedef {import('prosemirror-state').Transaction} Transaction
 * @typedef {import('prosemirror-view').EditorView} EditorView
 * @typedef {import('prosemirror-view').NodeView} NodeView
 * @typedef {import('prosemirror-model').Node} Node
 * @typedef {import('prosemirror-model').ResolvedPos} ResolvedPos
 */

const { paragraph, table, table_row, table_cell } = schema.nodes

/**
 * Put the caret at the end of the cell that starts at `pos`.
 *
 * @param {Transaction} tr
 * @param {number} pos - Directly before the cell
 * @returns {Transaction}
 */
function intoCell(tr, pos) {
  const cell = tr.doc.nodeAt(pos)
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1 + cell.content.size))
}

/**
 * A new paragraph after a table, with the caret in it.
 *
 * @param {Transaction} tr
 * @param {number} after - Directly after the table
 * @returns {Transaction}
 */
function paragraphAfter(tr, after) {
  tr.insert(after, paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, after + 1))
}

/**
 * The cells a typed header row names: what lies between its pipes, trimmed,
 * with its marks. Null when the line is not a row — not all text, or not
 * opened and closed with a pipe.
 *
 * @param {Node} line - A paragraph
 * @returns {Fragment[]|null}
 */
export function cellsOfRow(line) {
  if (!line.content.content.every(child => child.isText)) return null
  const text = line.textContent
  if (!/^\s*\|.*\|\s*$/.test(text)) return null

  const pipes = []
  for (let i = 0; i < text.length; i++) if (text[i] === '|') pipes.push(i)
  if (pipes.length < 2) return null

  const cells = []
  for (let i = 1; i < pipes.length; i++) {
    const from = pipes[i - 1] + 1
    const to = pipes[i]
    const raw = text.slice(from, to)
    const lead = raw.length - raw.trimStart().length
    const trail = raw.length - raw.trimEnd().length
    cells.push(
      lead + trail >= raw.length
        ? line.content.cut(0, 0)
        : line.content.cut(from + lead, to - trail)
    )
  }
  return cells
}

/**
 * Enter at the end of a typed header row, `| Name | Age |`: the row becomes a
 * table, with an empty row under it and the caret there.
 *
 * @type {Command}
 */
export const tableFromRow = (state, dispatch) => {
  const { $from, empty } = state.selection
  const line = $from.parent
  if (!empty || line.type !== paragraph || $from.parentOffset !== line.content.size) return false
  const cells = cellsOfRow(line)
  if (!cells) return false

  const header = table_row.create(
    null,
    cells.map(content => table_cell.create(null, content))
  )
  const body = table_row.create(
    null,
    cells.map(() => table_cell.create())
  )
  const grid = table.create(null, [header, body])
  const index = $from.index(-1)
  if (!$from.node(-1).canReplaceWith(index, index + 1, table)) return false

  if (dispatch) {
    const before = $from.before()
    const tr = state.tr.replaceWith(before, $from.after(), grid)
    // Into the table, past the header row, into the body row's first cell.
    dispatch(intoCell(tr, before + 1 + header.nodeSize + 1).scrollIntoView())
  }
  return true
}

/**
 * Enter in a table: down a row, keeping the column. From the last row it
 * leaves the table for a paragraph after it.
 *
 * @type {Command}
 */
export const nextRow = (state, dispatch) => {
  if (!isInTable(state)) return false
  const rect = selectedRect(state)
  const { map, tableStart } = rect
  if (rect.bottom >= map.height) return exitTable(state, dispatch)
  if (dispatch) {
    const below = tableStart + map.map[rect.bottom * map.width + rect.left]
    dispatch(intoCell(state.tr, below).scrollIntoView())
  }
  return true
}

/**
 * A row added above or below the caret's, with the caret in it, in the same
 * column.
 *
 * @param {'above'|'below'} side
 * @returns {Command}
 */
export const insertRow = side => (state, dispatch) => {
  if (!isInTable(state)) return false
  if (dispatch) {
    const rect = selectedRect(state)
    const row = side === 'above' ? rect.top : rect.bottom
    const tr = addRow(state.tr, rect, row)
    const grown = TableMap.get(tr.doc.nodeAt(rect.tableStart - 1))
    dispatch(
      intoCell(tr, rect.tableStart + grown.map[row * grown.width + rect.left]).scrollIntoView()
    )
  }
  return true
}

/**
 * A column added left or right of the caret's, with the caret in it, in the
 * same row.
 *
 * @param {'left'|'right'} side
 * @returns {Command}
 */
export const insertColumn = side => (state, dispatch) => {
  if (!isInTable(state)) return false
  if (dispatch) {
    const rect = selectedRect(state)
    const column = side === 'left' ? rect.left : rect.right
    const tr = addColumn(state.tr, rect, column)
    const grown = TableMap.get(tr.doc.nodeAt(rect.tableStart - 1))
    dispatch(
      intoCell(tr, rect.tableStart + grown.map[rect.top * grown.width + column]).scrollIntoView()
    )
  }
  return true
}

/**
 * The selection's table rearranged: `arrange` is given its cells, row by row,
 * and the rows and columns the selection takes, and hands back the cells
 * rearranged, or null where they can't be; `moved` says where a cell's row
 * and column went. The caret stays where it was in its cell, and selected
 * cells stay selected, wherever they went. One undo step.
 *
 * @param {(cells: Node[][], rect: import('prosemirror-tables').Rect) => Node[][]|null} arrange
 * @param {(row: number, column: number) => [number, number]} moved
 * @returns {Command}
 */
const rearrange = (arrange, moved) => (state, dispatch) => {
  if (!isInTable(state)) return false
  const rect = selectedRect(state)
  const { map, table: grid, tableStart } = rect
  /** @type {Node[][]} */
  const cells = []
  grid.forEach(row => {
    /** @type {Node[]} */
    const list = []
    row.forEach(cell => list.push(cell))
    cells.push(list)
  })
  const next = arrange(cells, rect)
  if (!next) return false
  if (!dispatch) return true

  const fresh = grid.copy(Fragment.fromArray(next.map(list => table_row.create(null, list))))
  const tr = state.tr.replaceWith(tableStart - 1, tableStart - 1 + grid.nodeSize, fresh)
  const freshMap = TableMap.get(fresh)
  /** Where the cell that started at `pos` starts now. */
  const place = (/** @type {number} */ pos) => {
    const index = map.map.indexOf(pos - tableStart)
    const [row, column] = moved(Math.floor(index / map.width), index % map.width)
    return tableStart + freshMap.map[row * freshMap.width + column]
  }
  const { selection } = state
  if (selection instanceof CellSelection) {
    tr.setSelection(
      CellSelection.create(tr.doc, place(selection.$anchorCell.pos), place(selection.$headCell.pos))
    )
  } else {
    const { $anchor, $head } = selection
    const at = (/** @type {ResolvedPos} */ $pos) => place($pos.before()) + 1 + $pos.parentOffset
    tr.setSelection(TextSelection.create(tr.doc, at($anchor), at($head)))
  }
  dispatch(tr.scrollIntoView())
  return true
}

/**
 * The rows the selection is in moved a row up or down, past the one beside
 * them; the first row is the header, as Markdown has it, whichever row it
 * is.
 *
 * @param {1|-1} dir
 * @returns {Command}
 */
export const moveRow = dir =>
  rearrange(
    (cells, { top, bottom }) => {
      const other = dir < 0 ? top - 1 : bottom
      if (other < 0 || other >= cells.length) return null
      const [row] = cells.splice(other, 1)
      cells.splice(dir < 0 ? bottom - 1 : top, 0, row)
      return cells
    },
    (row, column) => [row + dir, column]
  )

/**
 * The columns the selection is in moved a column left or right, their
 * alignment with them.
 *
 * @param {1|-1} dir
 * @returns {Command}
 */
export const moveColumn = dir =>
  rearrange(
    (cells, { left, right }) => {
      const other = dir < 0 ? left - 1 : right
      if (other < 0 || other >= cells[0].length) return null
      for (const row of cells) {
        const [cell] = row.splice(other, 1)
        row.splice(dir < 0 ? right - 1 : left, 0, cell)
      }
      return cells
    },
    (row, column) => [row, column + dir]
  )

/**
 * A cell's copy, without the comment markers and suggestions it may carry,
 * as every copy is (`keepMarkers`): its words, not their threads.
 *
 * @param {Node} cell
 * @returns {Node}
 */
const copyOf = cell =>
  keepMarkers(new Slice(Fragment.from(cell), 0, 0), () => false).content.firstChild ?? cell

/**
 * The rows the selection is in copied below them, the caret staying in the
 * rows it was in.
 *
 * @type {Command}
 */
export const duplicateRow = rearrange(
  (cells, { top, bottom }) => {
    cells.splice(bottom, 0, ...cells.slice(top, bottom).map(row => row.map(copyOf)))
    return cells
  },
  (row, column) => [row, column]
)

/**
 * The columns the selection is in copied to their right, alignment and all,
 * the caret staying in the columns it was in.
 *
 * @type {Command}
 */
export const duplicateColumn = rearrange(
  (cells, { left, right }) => {
    for (const row of cells) row.splice(right, 0, ...row.slice(left, right).map(copyOf))
    return cells
  },
  (row, column) => [row, column]
)

/**
 * Leave the table for a new paragraph after it.
 *
 * @type {Command}
 */
export const exitTable = (state, dispatch) => {
  const found = isInTable(state) && findTable(state.selection.$head)
  if (!found) return false
  if (dispatch) dispatch(paragraphAfter(state.tr, found.pos + found.node.nodeSize).scrollIntoView())
  return true
}

/**
 * Tab in a table: the next cell, its words selected; from the last, a new
 * row below, with the caret in its first cell.
 *
 * @type {Command}
 */
export const nextCell = (state, dispatch) => {
  if (!isInTable(state)) return false
  if (goToNextCell(1)(state, dispatch)) return true
  if (dispatch) {
    const rect = selectedRect(state)
    const row = rect.map.height
    const tr = addRow(state.tr, rect, row)
    const grown = TableMap.get(tr.doc.nodeAt(rect.tableStart - 1))
    dispatch(intoCell(tr, rect.tableStart + grown.map[row * grown.width]).scrollIntoView())
  }
  return true
}

/**
 * Shift-Tab in a table: the cell before, and nowhere from the first, so that
 * the key does not take the caret out of the editor.
 *
 * @type {Command}
 */
export const previousCell = (state, dispatch) => {
  if (!isInTable(state)) return false
  goToNextCell(-1)(state, dispatch)
  return true
}

/**
 * The cell holding the caret, resolved before it, when the caret is at the
 * cell's edge going `dir` as the view draws it: on its first line going up,
 * its last going down, its start going left, its end going right.
 *
 * @param {EditorView} view
 * @param {'horiz'|'vert'} axis
 * @param {1|-1} dir
 * @returns {ResolvedPos|null}
 */
function cellAtEdge(view, axis, dir) {
  const { selection } = view.state
  if (!(selection instanceof TextSelection)) return null
  const { $head } = selection
  if ($head.parent.type !== table_cell) return null
  const side = axis === 'vert' ? (dir > 0 ? 'down' : 'up') : dir > 0 ? 'right' : 'left'
  return view.endOfTextblock(side) ? $head.doc.resolve($head.before()) : null
}

/**
 * A caret in the textblock whose text runs from `from` to `to`, on its line
 * nearest the way the caret came (its first going down, its last going up),
 * as close to `x` across the page as that line goes. Where the view can't
 * place it, the line's start or end.
 *
 * @param {EditorView} view
 * @param {number} from
 * @param {number} to
 * @param {number} x
 * @param {1|-1} dir
 * @returns {TextSelection}
 */
function caretNear(view, from, to, x, dir) {
  const line = view.coordsAtPos(dir > 0 ? from : to)
  const found = view.posAtCoords({ left: x, top: (line.top + line.bottom) / 2 })
  const pos = found && found.pos >= from && found.pos <= to ? found.pos : dir > 0 ? from : to
  return TextSelection.create(view.state.doc, pos)
}

/**
 * The nearest line from `$edge` going `dir`, the caret placed in it near
 * `x`; where there is none, as where a table begins or ends the document,
 * the gap there.
 *
 * @param {EditorView} view
 * @param {ResolvedPos} $edge
 * @param {number} x
 * @param {1|-1} dir
 * @returns {Selection|null}
 */
function lineBeyond(view, $edge, x, dir) {
  const found = Selection.findFrom($edge, dir, true)
  if (found) return caretNear(view, found.$head.start(), found.$head.end(), x, dir)
  // Where a paragraph could stand, as the gap cursor's own check has it.
  const fits = $edge.parent.contentMatchAt($edge.index()).defaultType?.isTextblock
  return fits ? new GapCursor($edge) : null
}

/**
 * ArrowUp and ArrowDown on a cell's first or last line: the cell above or
 * below, as near the caret's place across the page as it goes; from the
 * first or the last row, the line before or after the table. Left to the
 * browser, the caret went along the row from cell to cell.
 *
 * @param {1|-1} dir
 * @returns {Command}
 */
export const cellArrow = dir => (state, dispatch, view) => {
  if (!view || !state.selection.empty) return false
  const $cell = cellAtEdge(view, 'vert', dir)
  if (!$cell) return false
  const x = view.coordsAtPos(state.selection.head).left
  const $next = cellBeside($cell, 'vert', dir)
  const target = $next
    ? caretNear(view, $next.pos + 1, $next.pos + 1 + $next.nodeAfter.content.size, x, dir)
    : lineBeyond(view, state.doc.resolve(dir > 0 ? $cell.after(-1) : $cell.before(-1)), x, dir)
  if (!target) return false
  if (dispatch) dispatch(state.tr.setSelection(target).scrollIntoView())
  return true
}

/**
 * ArrowDown on the last line before a table, and ArrowUp on the first line
 * after one: into its first or last row, in the cell under the caret's
 * place across the page.
 *
 * @param {1|-1} dir
 * @returns {Command}
 */
export const intoTable = dir => (state, dispatch, view) => {
  if (!view || !state.selection.empty) return false
  const { $head } = state.selection
  if (!$head.parent.isTextblock || $head.parent.type === table_cell) return false
  const $cut = dir > 0 ? cutAfter($head) : cutBefore($head)
  const grid = $cut && (dir > 0 ? $cut.nodeAfter : $cut.nodeBefore)
  if (grid?.type !== table || !view.endOfTextblock(dir > 0 ? 'down' : 'up')) return false

  const tableStart = dir > 0 ? $cut.pos + 1 : $cut.pos - grid.nodeSize + 1
  const map = TableMap.get(grid)
  const row = (dir > 0 ? 0 : map.height - 1) * map.width
  const x = view.coordsAtPos($head.pos).left
  let cellPos = tableStart + map.map[row]
  for (let column = 0; column < map.width; column++) {
    const pos = tableStart + map.map[row + column]
    const box = /** @type {HTMLElement|null} */ (view.nodeDOM(pos))?.getBoundingClientRect?.()
    if (box && x >= box.left && x < box.right) cellPos = pos
  }
  const size = state.doc.nodeAt(cellPos).content.size
  if (dispatch) {
    const target = caretNear(view, cellPos + 1, cellPos + 1 + size, x, dir)
    dispatch(state.tr.setSelection(target).scrollIntoView())
  }
  return true
}

/**
 * Shift and an arrow at a cell's edge: the selection takes whole cells, and
 * from there `prosemirror-tables` takes more of them. Across the row the
 * first press takes the cell the caret is in, as Google Docs does; up or
 * down, the cell above or below joins it at once. From the first or the
 * last row, the selection runs on to the line beyond the table, and so takes
 * the whole table (`tableSelection`).
 *
 * @param {'horiz'|'vert'} axis
 * @param {1|-1} dir
 * @returns {Command}
 */
export const cellShiftArrow = (axis, dir) => (state, dispatch, view) => {
  if (!view) return false
  const { selection } = state
  const $cell =
    selection instanceof CellSelection ? selection.$headCell : cellAtEdge(view, axis, dir)
  if (!$cell) return false
  /** @type {Selection|null} */
  let target = null
  if (selection instanceof CellSelection) {
    // Rows and columns within the table are `prosemirror-tables`'s; past its
    // last column the selection stays, rather than the browser's own taking
    // over from cells it doesn't know.
    if (cellBeside($cell, axis, dir)) return false
    if (axis === 'horiz') return true
  } else if (axis === 'horiz') {
    target = new CellSelection($cell)
  } else {
    const $next = cellBeside($cell, axis, dir)
    if ($next) target = new CellSelection($cell, $next)
  }
  if (!target) {
    const x = view.coordsAtPos(selection.head).left
    const $edge = state.doc.resolve(dir > 0 ? $cell.after(-1) : $cell.before(-1))
    const beyond = lineBeyond(view, $edge, x, dir)
    if (!(beyond instanceof TextSelection)) return false
    const anchor =
      selection instanceof CellSelection ? selection.$anchorCell.pos + 1 : selection.anchor
    target = TextSelection.create(state.doc, outside(state.doc, anchor, beyond.head), beyond.head)
  }
  if (dispatch) dispatch(state.tr.setSelection(target).scrollIntoView())
  return true
}

/**
 * Backspace at the start of a line after a table, and Delete at the end of a
 * line before one: nothing, as Google Docs has it, since the line can't join
 * a cell. An empty line is left to the base keymap, which takes it away and
 * puts the caret in the table's nearest cell.
 *
 * @param {1|-1} dir
 * @returns {Command}
 */
export const tableEdge = dir => state => {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.$cursor) return false
  const { $cursor } = selection
  if ($cursor.parent.content.size === 0) return false
  if ($cursor.parentOffset !== (dir < 0 ? 0 : $cursor.parent.content.size)) return false
  const $cut = dir < 0 ? cutBefore($cursor) : cutAfter($cursor)
  return (dir < 0 ? $cut?.nodeBefore : $cut?.nodeAfter)?.type === table
}

/**
 * Where an end of a text selection at `pos` goes so that the selection takes
 * whole tables: out of every table the other end, at `other`, is not in, to
 * the nearest line beyond it on the side away from `other`. Where there is
 * no line there, as after a table that ends the document, it stays.
 *
 * @param {Node} doc
 * @param {number} pos
 * @param {number} other
 * @returns {number}
 */
export function outside(doc, pos, other) {
  const $pos = doc.resolve(pos)
  for (let depth = 1; depth <= $pos.depth; depth++) {
    if ($pos.node(depth).type !== table) continue
    const start = $pos.before(depth)
    const end = $pos.after(depth)
    if (other >= start && other <= end) continue
    const beyond =
      other < start
        ? Selection.findFrom(doc.resolve(end), 1, true)
        : Selection.findFrom(doc.resolve(start), -1, true)
    return beyond ? beyond.head : pos
  }
  return pos
}

/**
 * The tables a text selection takes whole, each marked `selected-table`, so
 * that their cells are tinted as selected cells are.
 *
 * @param {EditorState} state
 * @returns {DecorationSet|null}
 */
function selectedTables(state) {
  const { selection, doc } = state
  if (!(selection instanceof TextSelection) || selection.empty) return null
  const { from, to } = selection
  /** @type {Decoration[]} */
  const marks = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === table) {
      if (pos >= from && pos + node.nodeSize <= to) {
        marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'selected-table' }))
      }
      return false
    }
    return !node.isTextblock
  })
  return marks.length ? DecorationSet.create(doc, marks) : null
}

/**
 * A text selection that reaches into a table from outside it takes the whole
 * table, as in Google Docs: the end inside goes out past the table, and the
 * table's cells are tinted. Deleting it takes the table away and joins the
 * lines either side; typing replaces it. A selection within one table is
 * `prosemirror-tables`'s, which makes cells of it.
 *
 * @returns {Plugin}
 */
export function tableSelection() {
  return new Plugin({
    props: { decorations: selectedTables },
    appendTransaction(transactions, _old, state) {
      if (!transactions.some(tr => tr.selectionSet)) return null
      const { selection, doc } = state
      if (!(selection instanceof TextSelection) || selection.empty) return null
      const anchor = outside(doc, selection.anchor, selection.head)
      const head = outside(doc, selection.head, selection.anchor)
      if (anchor === selection.anchor && head === selection.head) return null
      return state.tr.setSelection(TextSelection.create(doc, anchor, head))
    },
  })
}

/**
 * The widths a table's columns are given, from the width each `wants` (its
 * widest cell with all its words on one line) and the `room` there is. When
 * every column fits on one line, each takes what it wants or an equal share
 * of the room, the larger: the shares are equal until a column needs more,
 * which it takes from the others. When they don't fit, each takes what it
 * wants or an equal share, the smaller: a column that fits keeps its line,
 * and the rest share what is left and wrap. Either way the widths fill the
 * room.
 *
 * @param {number[]} wants
 * @param {number} room
 * @returns {number[]}
 */
export function columnWidths(wants, room) {
  const fits = wants.reduce((sum, want) => sum + want, 0) <= room
  // The columns that keep what they want, from the one furthest from a
  // share: the widest when they fit, the narrowest when they don't.
  const order = [...wants].sort((a, b) => (fits ? b - a : a - b))
  let left = room
  let count = wants.length
  let share = room / count
  for (const want of order) {
    if (count === 1 || (fits ? want <= share : want >= share)) break
    left -= want
    count -= 1
    share = left / count
  }
  return wants.map(want => (fits ? Math.max(want, share) : Math.min(want, share)))
}

/** @type {Set<TableView>} */
const unfitted = new Set()
let fitting = 0

/**
 * A table with more cells than this is fitted once typing in it pauses for
 * `PAUSE` milliseconds, not at the next frame: laying it out on one line
 * costs about a millisecond for every six rows of three cells.
 */
const MANY_CELLS = 100
const PAUSE = 400

/**
 * Lays out the tables waiting in one go, at the next frame: each measured
 * with every cell on one line (`.measuring`), then its columns set by
 * `columnWidths`. Every table is measured before any is set, so that the
 * page is laid out twice however many there are.
 */
function fitTables() {
  fitting = 0
  const views = [...unfitted].filter(view => view.dom.isConnected)
  unfitted.clear()
  for (const view of views) view.grid.classList.add('measuring')
  const measured = views.map(view => ({
    room: view.dom.clientWidth,
    // A pixel over, so that a column set to what it measured holds its words
    // on one line whatever the browser rounds.
    wants: [...(view.contentDOM.firstElementChild?.children ?? [])].map(
      cell => Math.ceil(cell.getBoundingClientRect().width) + 1
    ),
  }))
  views.forEach((view, index) => {
    view.grid.classList.remove('measuring')
    const { room, wants } = measured[index]
    const measurable = room > 0 && wants.length === view.columns.childElementCount
    view.widths(measurable ? columnWidths(wants, room) : null)
  })
}

/**
 * A table in the editor: the box it scrolls in, and its columns, kept as
 * many as its rows have cells and as wide as `columnWidths` makes them, each
 * time the table changes and each time its box is made wider or narrower.
 * Drawn once from its schema, it would keep the columns it was drawn with,
 * each an equal share (see `tableColumns`), which they still are until the
 * table is first measured, and wherever it can't be.
 *
 * @implements {NodeView}
 */
class TableView {
  /** @param {Node} node */
  constructor(node) {
    this.node = node
    this.dom = document.createElement('div')
    this.dom.className = 'table-scroll'
    this.grid = this.dom.appendChild(document.createElement('table'))
    /** @type {HTMLElement} */
    this.columns = this.grid.appendChild(document.createElement('colgroup'))
    this.contentDOM = this.grid.appendChild(document.createElement('tbody'))
    this.count(node)
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    this.pausing = undefined
    this.room = 0
    this.resizing = globalThis.ResizeObserver
      ? new ResizeObserver(([entry]) => {
          if (entry.contentRect.width === this.room) return
          this.room = entry.contentRect.width
          this.fit()
        })
      : null
    this.resizing?.observe(this.dom)
  }

  /**
   * @param {Node} node
   * @returns {boolean}
   */
  update(node) {
    if (node.type !== table) return false
    if (node === this.node) return true
    this.node = node
    this.count(node)
    this.fit()
    return true
  }

  /**
   * Measured again at the next frame, with the rest waiting; a large table
   * once typing in it pauses.
   */
  fit() {
    if (!globalThis.requestAnimationFrame) return
    clearTimeout(this.pausing)
    const cells = this.node.childCount * (this.node.firstChild?.childCount ?? 0)
    if (cells > MANY_CELLS) this.pausing = setTimeout(() => this.measure(), PAUSE)
    else this.measure()
  }

  /** Measured with the rest waiting, at the next frame. */
  measure() {
    unfitted.add(this)
    fitting ||= requestAnimationFrame(fitTables)
  }

  /**
   * As many columns as the table has, unless it has them already.
   *
   * @param {Node} node
   */
  count(node) {
    if (this.columns.childElementCount === (node.firstChild?.childCount ?? 1)) return
    const fresh = DOMSerializer.renderSpec(document, tableColumns(node)).dom
    this.columns.replaceWith(fresh)
    this.columns = /** @type {HTMLElement} */ (fresh)
  }

  /**
   * The columns' widths, in pixels; or, with none, an equal share each.
   *
   * @param {number[]|null} widths
   */
  widths(widths) {
    const columns = /** @type {HTMLElement[]} */ ([...this.columns.children])
    columns.forEach((column, index) => {
      column.style.width = widths ? `${widths[index]}px` : `${100 / columns.length}%`
    })
  }

  /**
   * The table's own attributes and its columns are the view's; the rows are
   * the editor's.
   *
   * @param {import('prosemirror-view').ViewMutationRecord} record
   * @returns {boolean}
   */
  ignoreMutation(record) {
    if (record.type === 'selection') return false
    const target = /** @type {globalThis.Node} */ (record.target)
    return target === this.grid || this.columns.contains(target)
  }

  destroy() {
    this.resizing?.disconnect()
    clearTimeout(this.pausing)
    unfitted.delete(this)
  }
}

/**
 * Tables drawn with their columns kept (`TableView`).
 *
 * @returns {Plugin}
 */
export function tableViews() {
  return new Plugin({
    props: { nodeViews: { table: node => new TableView(node) } },
  })
}

/**
 * Align the columns the selection is in, or take their alignment away.
 *
 * @param {'left'|'center'|'right'|null} align
 * @returns {Command}
 */
export function alignColumn(align) {
  return (state, dispatch) => {
    if (!isInTable(state)) return false
    if (dispatch) {
      const { map, table: grid, tableStart, left, right } = selectedRect(state)
      const tr = state.tr
      for (let row = 0; row < map.height; row++) {
        for (let col = left; col < right; col++) {
          const pos = map.map[row * map.width + col]
          tr.setNodeMarkup(tableStart + pos, null, { ...grid.nodeAt(pos).attrs, align })
        }
      }
      dispatch(tr)
    }
    return true
  }
}

/**
 * The column alignment the selection is in, as the first row has it.
 *
 * @param {import('prosemirror-state').EditorState} state
 * @returns {string|null}
 */
export function alignmentAt(state) {
  if (!isInTable(state)) return null
  const { map, table: grid, left } = selectedRect(state)
  return grid.nodeAt(map.map[left]).attrs.align
}

/**
 * What a paste puts in a cell: its inline content, when it is one line of
 * text, marks and all; otherwise null, and its words go in instead.
 *
 * @param {Slice} slice
 * @returns {Slice|null}
 */
function lineOf(slice) {
  let { content } = slice
  while (content.childCount === 1 && !content.firstChild.isInline)
    content = content.firstChild.content
  let text = true
  content.forEach(child => {
    text = text && child.isText
  })
  return text ? new Slice(content, 0, 0) : null
}

/**
 * Pasting into a cell. Cells copied from a table are `prosemirror-tables`'s,
 * pasted over the cells from this one on. Anything else goes into the one
 * line this cell has: a line of text as it is, and more than that as its
 * words, a space where each line or block ended. Left to the usual paste,
 * each line would be made a cell of its own, since a cell is the only
 * textblock a row can hold, and laid over the cells beside this one.
 *
 * Ahead of `tableEditing`, which would paste those cells.
 *
 * @returns {Plugin}
 */
export function cellPaste() {
  return new Plugin({
    props: {
      handlePaste(view, event, slice) {
        const { state } = view
        const { selection } = state
        if (!(selection instanceof TextSelection) || selection.$from.parent.type !== table_cell) {
          return false
        }
        if (/<t[dh][\s>]/i.test(event.clipboardData?.getData('text/html') || '')) return false

        const line = lineOf(slice)
        // A code block's lines are in its text.
        const words = () =>
          slice.content.textBetween(0, slice.content.size, ' ', ' ').replace(/\n/g, ' ')
        const tr = line ? state.tr.replaceSelection(line) : state.tr.insertText(words())
        view.dispatch(tr.scrollIntoView())
        return true
      },
    },
  })
}
