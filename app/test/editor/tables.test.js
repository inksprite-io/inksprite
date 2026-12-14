import { describe, it, expect, afterEach } from 'vitest'
import { AllSelection, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { GapCursor } from 'prosemirror-gapcursor'
import { baseKeymap, chainCommands } from 'prosemirror-commands'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { createEditorState, keys } from '../../src/editor/state.js'
import { CellSelection, deleteColumn } from 'prosemirror-tables'
import { DOMSerializer } from 'prosemirror-model'
import {
  acrossTable,
  alignColumn,
  alignmentAt,
  cellArrow,
  cellShiftArrow,
  cellsOfRow,
  columnWidths,
  deleteColumns,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  exitTable,
  insertColumn,
  insertRow,
  intoTable,
  moveColumn,
  moveRow,
  nextCell,
  nextRow,
  outside,
  previousCell,
  tableEdge,
  tableFromRow,
  tableSelection,
} from '../../src/editor/tables.js'

/** A document the writer has typed `text` into, so it is text and not markdown. */
const typed = text => {
  const state = createEditorState('')
  return state.apply(state.tr.insertText(text))
}

/** The state with the caret at the end of the first textblock reading `text`. */
const at = (state, text) => {
  let pos = null
  state.doc.descendants((node, offset) => {
    if (pos !== null) return false
    if (node.isTextblock && node.textContent === text) pos = offset + 1 + node.content.size
    return pos === null
  })
  if (pos === null) throw new Error(`no block reads ${JSON.stringify(text)}`)
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)))
}

/** Run a command, and hand back the state after it, or null if it declined. */
const run = (state, command) => {
  let next = null
  const done = command(state, tr => {
    next = state.apply(tr)
  })
  return done ? next : null
}

/** The text of the textblock the caret is in. */
const caretIn = state => state.selection.$head.parent.textContent

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |'

describe('a typed header row', () => {
  it('is cut into its cells at the pipes, trimmed', () => {
    const line = typed('| Name |  Age | |').doc.firstChild
    expect(cellsOfRow(line).map(cell => cell.textBetween(0, cell.size))).toEqual([
      'Name',
      'Age',
      '',
    ])
  })

  it('is not a row without a pipe at each end', () => {
    expect(cellsOfRow(typed('| a | b').doc.firstChild)).toBeNull()
    expect(cellsOfRow(typed('a | b |').doc.firstChild)).toBeNull()
    expect(cellsOfRow(typed('|').doc.firstChild)).toBeNull()
  })

  it('becomes a table on Enter, with an empty row to type into', () => {
    const state = run(typed('| Name | Age |'), tableFromRow)
    expect(serializeMarkdown(state.doc).trim()).toBe('| Name | Age |\n| --- | --- |\n|  |  |')
    expect(state.selection.$head.parent.type.name).toBe('table_cell')
    expect(state.selection.$head.node(-1)).toBe(state.doc.child(1).child(1))
  })

  it('gets a line on each side that has none, as a code block does', () => {
    const alone = run(typed('| a |'), tableFromRow)
    expect(alone.doc.content.content.map(node => node.type.name)).toEqual([
      'paragraph',
      'table',
      'paragraph',
    ])
    const between = run(at(createEditorState('Before\n\n| a |\n\nAfter'), '| a |'), tableFromRow)
    expect(between.doc.content.content.map(node => node.type.name)).toEqual([
      'paragraph',
      'table',
      'paragraph',
    ])
  })

  it('keeps its marks', () => {
    const state = createEditorState('| **Name** |')
    expect(serializeMarkdown(run(state, tableFromRow).doc).trim()).toBe(
      '| **Name** |\n| --- |\n|  |'
    )
  })

  it('stays a line when the caret is not at its end', () => {
    const state = typed('| a | b |')
    const inside = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)))
    expect(run(inside, tableFromRow)).toBeNull()
  })

  it('stays a line in a list item, which a table cannot start', () => {
    expect(run(at(createEditorState('- | a |'), '| a |'), tableFromRow)).toBeNull()
  })

  it('is what Enter does first', () => {
    expect(serializeMarkdown(run(typed('| a |'), keys.Enter).doc).trim()).toBe(
      '| a |\n| --- |\n|  |'
    )
  })
})

describe('Enter in a table', () => {
  it('goes down a row, keeping the column', () => {
    const state = run(at(createEditorState(TABLE), 'b'), nextRow)
    expect(caretIn(state)).toBe('2')
    expect(serializeMarkdown(state.doc)).toBe(TABLE)
  })

  it('leaves the table from the last row, adding none, for a paragraph after', () => {
    const state = run(at(createEditorState(TABLE), '2'), nextRow)
    expect(serializeMarkdown(state.doc)).toBe(TABLE)
    expect(state.doc.lastChild.type.name).toBe('paragraph')
    expect(state.selection.$head.parent).toBe(state.doc.lastChild)
  })

  it('leaves a table that is only its header the same way', () => {
    const state = run(createEditorState('| a |\n| --- |'), nextRow)
    expect(state.doc.firstChild.childCount).toBe(1)
    expect(state.selection.$head.parent).toBe(state.doc.lastChild)
  })

  it('is left alone outside a table', () => {
    expect(run(createEditorState('Text'), nextRow)).toBeNull()
  })
})

describe('leaving a table', () => {
  it('goes to the empty line after it, rather than making another', () => {
    const left = run(at(createEditorState(TABLE), '2'), exitTable)
    const back = run(at(left, '2'), exitTable)
    expect(back.doc.content.content.map(n => n.type.name)).toEqual(['table', 'paragraph'])
    expect(back.selection.$head.parent).toBe(back.doc.lastChild)
  })

  it('puts a paragraph after it, from any cell', () => {
    const state = run(at(createEditorState(`${TABLE}\n\nAfter`), 'a'), exitTable)
    expect(state.doc.content.content.map(n => n.type.name)).toEqual([
      'table',
      'paragraph',
      'paragraph',
    ])
    expect(state.doc.child(1).type.name).toBe('paragraph')
    expect(state.doc.child(1).content.size).toBe(0)
    expect(state.selection.$head.parent).toBe(state.doc.child(1))
  })

  it('is what Shift-Enter does in a cell, which has no line to break', () => {
    const state = run(at(createEditorState(TABLE), '1'), keys['Shift-Enter'])
    expect(state.doc.lastChild.type.name).toBe('paragraph')
    expect(serializeMarkdown(state.doc)).toBe(TABLE)
  })
})

describe('Tab in a table', () => {
  it('goes to the next cell, and the previous with Shift', () => {
    expect(caretIn(run(at(createEditorState(TABLE), 'a'), nextCell))).toBe('b')
    expect(caretIn(run(at(createEditorState(TABLE), '1'), previousCell))).toBe('b')
  })

  it('adds a row from the last cell, with the caret in its first cell', () => {
    const state = run(at(createEditorState(TABLE), '2'), nextCell)
    expect(serializeMarkdown(state.doc)).toBe(`${TABLE}\n|  |  |`)
    const $head = state.selection.$head
    expect($head.parent.type.name).toBe('table_cell')
    expect($head.index(-1)).toBe(0)
    expect($head.node(-1)).toBe(state.doc.firstChild.lastChild)
  })

  it('stays in the table from the first cell with Shift', () => {
    const state = at(createEditorState(TABLE), 'a')
    expect(previousCell(state)).toBe(true)
  })
})

describe('a row added', () => {
  const ALIGNED = '| a | b |\n| :---: | ---: |\n| 1 | 2 |'

  it("takes its columns' alignment, by Tab or from the menu", () => {
    const tabbed = run(at(createEditorState(ALIGNED), '2'), nextCell)
    const aligns = tabbed.doc.firstChild.lastChild.content.content.map(cell => cell.attrs.align)
    expect(aligns).toEqual(['center', 'right'])
  })

  it('keeps the alignment when it is added above the header', () => {
    const above = run(at(createEditorState(ALIGNED), 'a'), insertRow('above'))
    expect(serializeMarkdown(above.doc)).toBe('|  |  |\n| :---: | ---: |\n| a | b |\n| 1 | 2 |')
  })
})

describe('deleting rows and columns', () => {
  const GRID = '| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |'

  it("puts the caret in the row or column that takes the deleted one's place", () => {
    const middle = run(at(createEditorState(GRID), '2'), deleteRows)
    expect(caretIn(middle)).toBe('5')
    const last = run(at(createEditorState(GRID), '5'), deleteRows)
    expect(caretIn(last)).toBe('2')
    const column = run(at(createEditorState(GRID), 'c'), deleteColumns)
    expect(caretIn(column)).toBe('b')
    expect(serializeMarkdown(column.doc)).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 4 | 5 |')
  })

  it("deletes no table's every row or every column, which Delete table is for", () => {
    expect(deleteRows(at(createEditorState('| a | b |\n| --- | --- |'), 'a'))).toBe(false)
    expect(deleteColumns(at(createEditorState('| a |\n| --- |\n| 1 |'), '1'))).toBe(false)
  })
})

describe('inserting rows and columns', () => {
  /** Which row and column the caret is in. */
  const cellOf = state => [state.selection.$head.index(-2), state.selection.$head.index(-1)]

  it('adds a row below or above, with the caret in it, in the same column', () => {
    const below = run(at(createEditorState(TABLE), 'b'), insertRow('below'))
    expect(serializeMarkdown(below.doc)).toBe('| a | b |\n| --- | --- |\n|  |  |\n| 1 | 2 |')
    expect(cellOf(below)).toEqual([1, 1])
    const above = run(at(createEditorState(TABLE), '2'), insertRow('above'))
    expect(serializeMarkdown(above.doc)).toBe('| a | b |\n| --- | --- |\n|  |  |\n| 1 | 2 |')
    expect(cellOf(above)).toEqual([1, 1])
  })

  it('adds a column right or left, with the caret in it, in the same row', () => {
    const right = run(at(createEditorState(TABLE), '1'), insertColumn('right'))
    expect(serializeMarkdown(right.doc)).toBe('| a |  | b |\n| --- | --- | --- |\n| 1 |  | 2 |')
    expect(cellOf(right)).toEqual([1, 1])
    const left = run(at(createEditorState(TABLE), 'a'), insertColumn('left'))
    expect(serializeMarkdown(left.doc)).toBe('|  | a | b |\n| --- | --- | --- |\n|  | 1 | 2 |')
    expect(cellOf(left)).toEqual([0, 0])
  })

  it('is left alone outside a table', () => {
    expect(run(createEditorState('Text'), insertRow('below'))).toBeNull()
    expect(run(createEditorState('Text'), insertColumn('left'))).toBeNull()
  })
})

describe('moving and copying rows and columns', () => {
  const GRID = '| a | b | c |\n| --- | :---: | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |'

  it('moves a row up and down, the caret going with it', () => {
    const up = run(at(createEditorState(GRID), '5'), moveRow(-1))
    expect(serializeMarkdown(up.doc)).toBe(
      '| a | b | c |\n| --- | :---: | --- |\n| 4 | 5 | 6 |\n| 1 | 2 | 3 |'
    )
    expect(caretIn(up)).toBe('5')
    expect(up.selection.$head.parentOffset).toBe(1)

    const down = run(at(createEditorState(GRID), 'b'), moveRow(1))
    expect(serializeMarkdown(down.doc)).toBe(
      '| 1 | 2 | 3 |\n| --- | :---: | --- |\n| a | b | c |\n| 4 | 5 | 6 |'
    )
    expect(caretIn(down)).toBe('b')
  })

  it('moves no row past the first or the last', () => {
    expect(moveRow(-1)(at(createEditorState(GRID), 'a'))).toBe(false)
    expect(moveRow(1)(at(createEditorState(GRID), '6'))).toBe(false)
  })

  it('moves a column left and right, its alignment with it', () => {
    const left = run(at(createEditorState(GRID), '2'), moveColumn(-1))
    expect(serializeMarkdown(left.doc)).toBe(
      '| b | a | c |\n| :---: | --- | --- |\n| 2 | 1 | 3 |\n| 5 | 4 | 6 |'
    )
    expect(caretIn(left)).toBe('2')
    expect(moveColumn(1)(at(createEditorState(GRID), 'c'))).toBe(false)
    expect(moveColumn(-1)(at(createEditorState(GRID), '4'))).toBe(false)
  })

  it('keeps selected cells selected as they move', () => {
    const state = createEditorState(GRID)
    const before = text => at(state, text).selection.$head.before()
    const cells = state.apply(
      state.tr.setSelection(CellSelection.create(state.doc, before('1'), before('2')))
    )
    const next = run(cells, moveRow(1))
    expect(next.selection).toBeInstanceOf(CellSelection)
    expect(next.selection.ranges.map(r => r.$from.parent.textContent).sort()).toEqual(['1', '2'])
    expect(serializeMarkdown(next.doc)).toBe(
      '| a | b | c |\n| --- | :---: | --- |\n| 4 | 5 | 6 |\n| 1 | 2 | 3 |'
    )
  })

  it('copies a row below it and a column to its right, the caret staying put', () => {
    const row = run(at(createEditorState(GRID), '2'), duplicateRow)
    expect(serializeMarkdown(row.doc)).toBe(
      '| a | b | c |\n| --- | :---: | --- |\n| 1 | 2 | 3 |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |'
    )
    expect(row.selection.$head.node(-1)).toBe(row.doc.firstChild.child(1))

    const column = run(at(createEditorState(GRID), 'b'), duplicateColumn)
    expect(serializeMarkdown(column.doc)).toBe(
      '| a | b | b | c |\n| --- | :---: | :---: | --- |\n| 1 | 2 | 2 | 3 |\n| 4 | 5 | 5 | 6 |'
    )
    expect(column.selection.$head.index(-1)).toBe(1)
  })

  it('copies the words of a commented cell, not its comment', () => {
    const state = createEditorState('| a | {==commented==}{>>c7k2m1<<} |\n| --- | --- |\n| 1 | 2 |')
    const copied = run(at(state, '2'), duplicateColumn)
    const marked = []
    copied.doc.descendants(node => {
      if (node.marks.some(mark => mark.type.name === 'comment')) marked.push(node.text)
    })
    expect(marked).toEqual(['commented'])
    expect(copied.doc.firstChild.firstChild.textContent).toBe('acommentedcommented')
  })
})

describe('alignColumn', () => {
  it("sets the alignment of the caret's column, header and all", () => {
    const state = run(at(createEditorState(TABLE), '2'), alignColumn('right'))
    expect(serializeMarkdown(state.doc)).toBe('| a | b |\n| --- | ---: |\n| 1 | 2 |')
    expect(alignmentAt(state)).toBe('right')
    expect(state.doc.firstChild.child(1).child(1).attrs.align).toBe('right')
  })

  it('takes it away again', () => {
    const aligned = createEditorState('| a |\n| :-: |\n| 1 |')
    expect(serializeMarkdown(run(at(aligned, 'a'), alignColumn(null)).doc)).toBe(
      '| a |\n| --- |\n| 1 |'
    )
  })
})

/** A start or an end of the first textblock reading `text`. */
const edgeOf = (state, text, side) => {
  const end = at(state, text).selection.head
  return side === 'end' ? end : end - text.length
}

/** The state with the caret at `pos`, or a selection from `anchor` to `head`. */
const select = (state, anchor, head = anchor) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, anchor, head)))

/**
 * A view that can't measure anything: the caret is always on a line's edge,
 * and no place on the page is found, so each command takes its fallback.
 */
const unmeasured = state => ({
  state,
  endOfTextblock: () => true,
  coordsAtPos: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
  posAtCoords: () => null,
  domAtPos: () => ({ node: document.createElement('p'), offset: 0 }),
  nodeDOM: () => null,
})

/** Run a command that needs a view, over one that can't measure. */
const runWithView = (state, command) => {
  let next = null
  const done = command(
    state,
    tr => {
      next = state.apply(tr)
    },
    /** @type {any} */ (unmeasured(state))
  )
  return done ? next : null
}

const SANDWICH = `Before\n\n${TABLE}\n\nAfter`

describe('the arrow keys in a table', () => {
  it('never stop between two cells, where typing would make a cell', () => {
    const state = createEditorState(TABLE)
    const row = at(state, 'a').selection.$head.before()
    // The gap cursor's own check, which its types leave out.
    expect(/** @type {any} */ (GapCursor).valid(state.doc.resolve(row))).toBe(false)
  })

  it('go down and up a row in the same column', () => {
    expect(caretIn(runWithView(at(createEditorState(TABLE), 'b'), cellArrow(1)))).toBe('2')
    expect(caretIn(runWithView(at(createEditorState(TABLE), '1'), cellArrow(-1)))).toBe('a')
  })

  it('leave the table from its first and last rows for the line beyond', () => {
    const state = createEditorState(SANDWICH)
    expect(caretIn(runWithView(at(state, 'a'), cellArrow(-1)))).toBe('Before')
    const below = runWithView(at(state, '2'), cellArrow(1))
    expect(caretIn(below)).toBe('After')
    expect(below.selection.$head.parentOffset).toBe(0)
  })

  it('make a line beyond a table that begins or ends the document, and go to it', () => {
    const above = runWithView(at(createEditorState(TABLE), 'a'), cellArrow(-1))
    expect(above.doc.firstChild.type.name).toBe('paragraph')
    expect(above.selection.head).toBe(1)
    const below = runWithView(at(createEditorState(TABLE), '2'), cellArrow(1))
    expect(below.doc.lastChild.type.name).toBe('paragraph')
    expect(below.selection.$head.parent).toBe(below.doc.lastChild)
  })

  it('go into a table from the line before and after it', () => {
    const state = createEditorState(SANDWICH)
    expect(caretIn(runWithView(at(state, 'Before'), intoTable(1)))).toBe('a')
    expect(caretIn(runWithView(at(state, 'After'), intoTable(-1)))).toBe('1')
  })

  it('leave the rest to the browser', () => {
    const state = createEditorState(`Before\n\nMiddle\n\n${TABLE}`)
    expect(runWithView(at(state, 'Before'), intoTable(1))).toBeNull()
    expect(runWithView(at(state, 'Before'), cellArrow(1))).toBeNull()
  })
})

describe('Shift and an arrow in a table', () => {
  it('takes the whole cell across the row, and the cell below with it down', () => {
    const across = runWithView(at(createEditorState(TABLE), 'a'), cellShiftArrow('horiz', 1))
    expect(across.selection).toBeInstanceOf(CellSelection)
    expect(across.selection.ranges).toHaveLength(1)
    expect(across.selection.$anchorCell.nodeAfter.textContent).toBe('a')

    const down = runWithView(at(createEditorState(TABLE), 'a'), cellShiftArrow('vert', 1))
    expect(down.selection.ranges.map(r => r.$from.parent.textContent).sort()).toEqual(['1', 'a'])
  })

  it('runs out of the table from its last row, taking all of it', () => {
    const state = createEditorState(SANDWICH)
    const next = runWithView(at(state, '2'), cellShiftArrow('vert', 1))
    expect(next.selection.from).toBe(edgeOf(state, 'Before', 'end'))
    expect(next.selection.to).toBe(edgeOf(state, 'After', 'start'))
  })

  it('takes the next row with selected cells, from where they started', () => {
    const state = createEditorState(TABLE)
    const before = text => at(state, text).selection.$head.before()
    const cells = state.apply(
      state.tr.setSelection(CellSelection.create(state.doc, before('a'), before('b')))
    )
    const next = runWithView(cells, cellShiftArrow('vert', 1))
    expect(next.selection.ranges.map(r => r.$from.parent.textContent).sort()).toEqual([
      '1',
      '2',
      'a',
      'b',
    ])
  })

  it('takes a whole table from the line beside it, to the edge of the line beyond', () => {
    const state = createEditorState(SANDWICH)
    const before = edgeOf(state, 'Before', 'end')
    const after = edgeOf(state, 'After', 'start')
    const right = runWithView(select(state, before), acrossTable('horiz', 1))
    expect([right.selection.anchor, right.selection.head]).toEqual([before, after])
    const up = runWithView(select(state, after), acrossTable('vert', -1))
    expect([up.selection.anchor, up.selection.head]).toEqual([after, before])
    expect(runWithView(select(state, before - 1), acrossTable('horiz', 1))).toBeNull()
  })

  it('runs out of a table that ends the document to a line it makes', () => {
    const state = createEditorState(`Before\n\n${TABLE}`)
    const next = runWithView(at(state, '2'), cellShiftArrow('vert', 1))
    expect(next.doc.lastChild.type.name).toBe('paragraph')
    expect(next.selection.from).toBe(edgeOf(state, 'Before', 'end'))
    expect(next.selection.$to.parent).toBe(next.doc.lastChild)
  })
})

describe('the edge of a table', () => {
  it('stops Backspace after a table and Delete before it', () => {
    const state = createEditorState(SANDWICH)
    expect(tableEdge(-1)(select(state, edgeOf(state, 'After', 'start')))).toBe(true)
    expect(tableEdge(1)(select(state, edgeOf(state, 'Before', 'end')))).toBe(true)
  })

  it('leaves an empty line beside it to the base keymap, which takes it away', () => {
    const state = run(at(createEditorState(TABLE), '2'), exitTable)
    expect(tableEdge(-1)(state)).toBe(false)
    const next = run(state, chainCommands(keys.Backspace, baseKeymap.Backspace))
    expect(serializeMarkdown(next.doc)).toBe(TABLE)
    expect(next.doc.childCount).toBe(1)
    expect(caretIn(next)).toBe('2')
  })

  it('stops them at a table that ends a quote, as at one on its own', () => {
    const state = createEditorState(`> ${TABLE.replaceAll('\n', '\n> ')}\n\nAfter`)
    expect(state.doc.firstChild.type.name).toBe('blockquote')
    expect(tableEdge(-1)(select(state, edgeOf(state, 'After', 'start')))).toBe(true)
  })

  it('leaves the keys alone away from a table', () => {
    const state = createEditorState('Before\n\nAfter')
    expect(tableEdge(-1)(select(state, edgeOf(state, 'After', 'start')))).toBe(false)
    expect(tableEdge(1)(select(state, edgeOf(state, 'Before', 'end')))).toBe(false)
  })
})

describe('a selection reaching into a table', () => {
  it('takes the whole table, the end inside it going out past it', () => {
    const state = createEditorState(SANDWICH)
    const before = edgeOf(state, 'Before', 'end')
    const after = edgeOf(state, 'After', 'start')
    expect(outside(state.tr, edgeOf(state, 'a', 'end'), before)).toBe(after)
    expect(outside(state.tr, edgeOf(state, '2', 'end'), after + 3)).toBe(before)
  })

  it('stays as it is within one table', () => {
    const state = createEditorState(SANDWICH)
    const inside = edgeOf(state, 'a', 'end')
    expect(outside(state.tr, inside, edgeOf(state, '2', 'end'))).toBe(inside)
  })

  it('makes a line beyond a table that ends the document, and goes to it', () => {
    const state = createEditorState(`Before\n\n${TABLE}`)
    const tr = state.tr
    const end = outside(tr, edgeOf(state, 'a', 'end'), edgeOf(state, 'Before', 'end'))
    expect(tr.doc.lastChild.type.name).toBe('paragraph')
    expect(tr.doc.resolve(end).parent).toBe(tr.doc.lastChild)
  })

  it('takes the table when the selection ends at the start of a cell or a line', () => {
    const state = createEditorState(SANDWICH)
    const before = edgeOf(state, 'Before', 'end')
    const after = edgeOf(state, 'After', 'start')
    // prosemirror-tables would make each of these the line it began in.
    const down = select(state, before, edgeOf(state, 'a', 'start'))
    expect([down.selection.from, down.selection.to]).toEqual([before, after])
    const up = select(state, after, edgeOf(state, '2', 'end'))
    expect([up.selection.from, up.selection.to]).toEqual([before, after])
  })

  it('tints every table when all of the document is selected', () => {
    const state = createEditorState(SANDWICH)
    const all = state.apply(state.tr.setSelection(new AllSelection(state.doc)))
    expect(tableSelection().props.decorations.call(null, all).find()).toHaveLength(1)
  })

  it('tints the tables it takes whole', () => {
    const state = createEditorState(`${SANDWICH}\n\n${TABLE}`)
    const decorations = s => tableSelection().props.decorations.call(null, s)
    const caret = at(state, 'Before')
    expect(decorations(caret)).toBeNull()
    const first = select(state, edgeOf(state, 'Before', 'end'), edgeOf(state, 'After', 'end'))
    const found = decorations(first).find()
    expect(found).toHaveLength(1)
    // The first table, which starts where the line before it ends.
    expect(found[0].from).toBe(state.doc.firstChild.nodeSize)
  })

  it('is made so as the selection is set, and Backspace takes the table and joins the lines', () => {
    const state = createEditorState(SANDWICH)
    const selected = select(state, edgeOf(state, 'Before', 'end'), edgeOf(state, 'a', 'end'))
    expect(selected.selection.head).toBe(edgeOf(state, 'After', 'start'))
    const backspace = chainCommands(keys.Backspace, baseKeymap.Backspace)
    expect(serializeMarkdown(run(selected, backspace).doc)).toBe('BeforeAfter')
  })
})

describe('columnWidths', () => {
  it('gives each column an equal share while what each wants fits in it', () => {
    expect(columnWidths([100, 50], 600)).toEqual([300, 300])
    expect(columnWidths([199, 169, 27], 600)).toEqual([200, 200, 200])
  })

  it('lets a column that wants more take it from the others, before it wraps', () => {
    expect(columnWidths([350, 50], 600)).toEqual([350, 250])
    expect(columnWidths([250, 240, 20], 600)).toEqual([250, 240, 110])
  })

  it("keeps the columns that fit on one line when they all can't, and shares the rest", () => {
    expect(columnWidths([900, 60, 40], 600)).toEqual([500, 60, 40])
    expect(columnWidths([800, 700, 50], 600)).toEqual([275, 275, 50])
  })

  it('fills the room either way', () => {
    for (const wants of [[100, 50], [350, 50], [900, 60, 40], [600], [700]]) {
      const sum = columnWidths(wants, 600).reduce((a, b) => a + b, 0)
      expect(sum).toBeCloseTo(600)
    }
  })
})

describe('columns', () => {
  /** The widths a table's columns are drawn at. */
  const widths = dom => [...dom.querySelectorAll('col')].map(col => col.style.width)

  it('are drawn an equal share of the width each, in print and in a copy', () => {
    const state = createEditorState('| hello world! | hello | x |\n| --- | --- | --- |')
    const dom = DOMSerializer.fromSchema(state.schema).serializeNode(state.doc.firstChild)
    expect(widths(dom)).toHaveLength(3)
    expect(new Set(widths(dom)).size).toBe(1)
    expect(dom.querySelector('colgroup + tbody')).not.toBeNull()
  })

  it('stay as many as the table has in the editor, as columns come and go', () => {
    const view = new EditorView(document.createElement('div'), {
      state: at(createEditorState(TABLE), 'a'),
    })
    expect(widths(view.dom)).toEqual(['50%', '50%'])
    insertColumn('right')(view.state, view.dispatch)
    expect(widths(view.dom)).toHaveLength(3)
    expect(serializeMarkdown(view.state.doc)).toBe(
      '| a |  | b |\n| --- | --- | --- |\n| 1 |  | 2 |'
    )
    deleteColumn(view.state, view.dispatch)
    expect(widths(view.dom)).toEqual(['50%', '50%'])
    view.destroy()
  })
})

describe('pasting', () => {
  /** @type {EditorView|null} */
  let view = null
  afterEach(() => {
    view?.destroy()
    view = null
  })

  /** A view over `state`. */
  const viewOf = state => {
    view = new EditorView(document.createElement('div'), { state })
    return view
  }

  /** A paste event whose clipboard holds this HTML, as the browser's would. */
  const clipboard = html => ({
    clipboardData: { getData: type => (type === 'text/html' ? html : '') },
  })

  it('keeps lines pasted into a cell in that cell, and leaves the cells beside it alone', () => {
    const view = viewOf(
      at(createEditorState('| a | b | c |\n| --- | --- | --- |\n| x | y | z |'), 'y')
    )
    view.pasteText('one\ntwo\n\nthree')
    expect(serializeMarkdown(view.state.doc)).toBe(
      '| a | b | c |\n| --- | --- | --- |\n| x | yone two three | z |'
    )
  })

  it('keeps the marks of one pasted line', () => {
    const view = viewOf(at(createEditorState(TABLE), '1'))
    view.pasteHTML('<p>very <strong>bold</strong></p>')
    expect(serializeMarkdown(view.state.doc)).toBe(
      '| a | b |\n| --- | --- |\n| 1very **bold** | 2 |'
    )
  })

  it('pastes cells copied from a table over the cells from this one on', () => {
    const view = viewOf(at(createEditorState(TABLE), '1'))
    const html = '<table><tr><td>p</td><td>q</td></tr></table>'
    view.pasteHTML(html, /** @type {any} */ (clipboard(html)))
    expect(serializeMarkdown(view.state.doc)).toBe('| a | b |\n| --- | --- |\n| p | q |')
  })

  it("reads a pasted table's cells as one line each, blocks and all", () => {
    const view = viewOf(createEditorState(''))
    view.pasteHTML(
      '<table><tbody><tr><th>Head</th><th style="text-align: right">Count</th></tr>' +
        '<tr><td><p>one</p><p><b>more</b></p></td><td><ul><li>item</li></ul>line<br>after</td></tr>' +
        '</tbody></table>'
    )
    expect(serializeMarkdown(view.state.doc)).toBe(
      '| Head | Count |\n| --- | ---: |\n| one **more** | item line after |'
    )
  })
})
