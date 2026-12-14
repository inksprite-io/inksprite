import { describe, it, expect } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { baseKeymap, chainCommands } from 'prosemirror-commands'
import { undo } from 'prosemirror-history'
import { schema } from '../../src/editor/schema.js'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { createEditorState, keys } from '../../src/editor/state.js'
import { leaveList, joinListBackward, joinListForward } from '../../src/editor/lists.js'

const { paragraph, bullet_list, ordered_list, list_item } = schema.nodes

/** @param {string} text */
const p = text => paragraph.create(null, text ? [schema.text(text)] : [])
/** @param {...import('prosemirror-model').Node} items */
const ul = (...items) => bullet_list.create(null, items)
/** @param {...import('prosemirror-model').Node} items */
const ol = (...items) => ordered_list.create(null, items)
/** @param {...import('prosemirror-model').Node} blocks */
const li = (...blocks) => list_item.create(null, blocks)

/**
 * The document in one line, `|` where the caret is: `ul[li[p(Foo|)]] p()`.
 *
 * @param {import('prosemirror-state').EditorState} state
 */
function show(state) {
  const caret = state.selection.from
  const names = { bullet_list: 'ul', ordered_list: 'ol', list_item: 'li' }
  /** @type {(node: import('prosemirror-model').Node, pos: number) => string} */
  const walk = (node, pos) => {
    if (node.isTextblock) {
      const text = node.textContent
      const at = caret - pos - 1
      return `p(${at >= 0 && at <= text.length ? text.slice(0, at) + '|' + text.slice(at) : text})`
    }
    const parts = []
    node.forEach((child, offset) => parts.push(walk(child, pos + 1 + offset)))
    return `${names[node.type.name]}[${parts.join(' ')}]`
  }
  const parts = []
  state.doc.forEach((child, offset) => parts.push(walk(child, offset)))
  return parts.join(' ')
}

/**
 * The editor holding `blocks`, the caret at the start or the end of the
 * `n`th textblock.
 */
function at(blocks, n, edge) {
  const empty = createEditorState('')
  const filled = empty.tr.replaceWith(0, empty.doc.content.size, blocks)
  const state = empty.apply(filled.setMeta('addToHistory', false))
  let i = 0
  let pos = 0
  state.doc.descendants((node, nodePos) => {
    if (node.isTextblock && i++ === n) {
      pos = nodePos + 1 + (edge === 'start' ? 0 : node.content.size)
    }
  })
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)))
}

/** The keys as the editor has them, its own in front of the base keymap. */
const pressable = {
  Enter: chainCommands(keys.Enter, baseKeymap.Enter),
  Backspace: chainCommands(keys.Backspace, baseKeymap.Backspace),
  Delete: chainCommands(keys.Delete, baseKeymap.Delete),
}

/** Presses each key in turn, giving the document after each. */
function press(state, ...names) {
  const shown = []
  let current = state
  for (const name of names) {
    pressable[name](current, tr => {
      current = current.apply(tr)
    })
    shown.push(show(current))
  }
  return { state: current, shown }
}

const fooBar = (...after) => [ul(li(p('Foo'), ul(li(p('Bar'))))), ...after]

describe('Backspace at the start of a bullet', () => {
  it('takes an empty bullet out of the list, then goes back to the line above', () => {
    const { shown } = press(at(fooBar(), 1, 'end'), 'Enter', 'Enter', 'Backspace', 'Backspace')
    expect(shown).toEqual([
      'ul[li[p(Foo) ul[li[p(Bar)] li[p(|)]]]]',
      'ul[li[p(Foo) ul[li[p(Bar)]]] li[p(|)]]',
      'ul[li[p(Foo) ul[li[p(Bar)]]]] p(|)',
      'ul[li[p(Foo) ul[li[p(Bar|)]]]]',
    ])
  })

  it('takes a nested bullet to the margin in one step', () => {
    const { shown } = press(at(fooBar(), 1, 'start'), 'Backspace', 'Backspace')
    expect(shown).toEqual(['ul[li[p(Foo)]] p(|Bar)', 'ul[li[p(Foo|Bar)]]'])
  })

  it('splits the list at a bullet in the middle, and mends it when the line joins the bullet above', () => {
    const start = at([ul(li(p('Ant')), li(p('Bee')), li(p('Cat')))], 1, 'start')
    const { shown } = press(start, 'Backspace', 'Backspace')
    expect(shown).toEqual([
      'ul[li[p(Ant)]] p(|Bee) ul[li[p(Cat)]]',
      'ul[li[p(Ant|Bee)] li[p(Cat)]]',
    ])
  })

  it('brings the bullets under it and after it out with it, at the margin’s level', () => {
    const nested = at([ul(li(p('Foo'), ul(li(p('Bar')), li(p('Bee')), li(p('Baz')))))], 2, 'start')
    expect(press(nested, 'Backspace').shown).toEqual([
      'ul[li[p(Foo) ul[li[p(Bar)]]]] p(|Bee) ul[li[p(Baz)]]',
    ])

    const parent = at([ul(li(p('Foo')), li(p('Bar'), ul(li(p('Baz')))))], 1, 'start')
    expect(press(parent, 'Backspace', 'Backspace').shown).toEqual([
      'ul[li[p(Foo)]] p(|Bar) ul[li[p(Baz)]]',
      'ul[li[p(Foo|Bar)] li[p(Baz)]]',
    ])
  })

  it('takes a numbered item out as a bullet is', () => {
    const start = at([ol(li(p('One')), li(p('Two')))], 1, 'start')
    expect(press(start, 'Backspace').shown).toEqual(['ol[li[p(One)]] p(|Two)'])
  })

  it('is one step to undo, however deep the bullet was', () => {
    const start = at(fooBar(), 1, 'start')
    const left = press(start, 'Backspace').state
    let undone = left
    undo(left, tr => {
      undone = left.apply(tr)
    })
    expect(show(undone)).toBe('ul[li[p(Foo) ul[li[p(|Bar)]]]]')
  })

  it('leaves a line of a bullet other than its first to join the line above', () => {
    const start = at([ul(li(p('Ant'), p('More')))], 1, 'start')
    expect(leaveList(start, () => {})).toBe(false)
    expect(press(start, 'Backspace').shown).toEqual(['ul[li[p(Ant|More)]]'])
  })

  it('does nothing of its own away from the line’s start or with a selection', () => {
    const end = at(fooBar(), 1, 'end')
    expect(leaveList(end, () => {})).toBe(false)
    const selected = end.apply(
      end.tr.setSelection(TextSelection.create(end.doc, end.selection.from - 3, end.selection.from))
    )
    expect(leaveList(selected, () => {})).toBe(false)
  })
})

describe('Backspace after a list', () => {
  it('joins the line to the end of the list’s last line', () => {
    const start = at(fooBar(p('After')), 2, 'start')
    expect(press(start, 'Backspace').shown).toEqual(['ul[li[p(Foo) ul[li[p(Bar|After)]]]]'])
  })

  it('takes an empty line away rather than making it a bullet', () => {
    const { shown } = press(at(fooBar(), 1, 'end'), 'Enter', 'Enter', 'Enter', 'Backspace')
    expect(shown.at(-2)).toBe('ul[li[p(Foo) ul[li[p(Bar)]]]] p(|)')
    expect(shown.at(-1)).toBe('ul[li[p(Foo) ul[li[p(Bar|)]]]]')
  })

  it('joins a line under a bullet’s own list to that list’s last line', () => {
    const start = at([ul(li(p('Foo'), ul(li(p('Bar'))), p('More')))], 2, 'start')
    expect(press(start, 'Backspace').shown).toEqual(['ul[li[p(Foo) ul[li[p(Bar|More)]]]]'])
  })

  it("stops at a list that ends in a table, whose cell the line can't join", () => {
    const { table, table_row, table_cell } = schema.nodes
    const grid = table.create(null, [
      table_row.create(null, [table_cell.create(null, schema.text('a'))]),
    ])
    const start = at([ul(li(p('Foo'), grid)), p('After')], 2, 'start')
    const { state } = press(start, 'Backspace')
    expect(state.doc.eq(start.doc)).toBe(true)
  })

  it('leaves lines that follow no list to the base keymap', () => {
    const start = at([p('One'), p('Two')], 1, 'start')
    expect(joinListBackward(start, () => {})).toBe(false)
  })
})

describe('Delete at a list’s edge', () => {
  it('joins the line after the list to the list’s last line', () => {
    const start = at(fooBar(p('After')), 1, 'end')
    expect(press(start, 'Delete').shown).toEqual(['ul[li[p(Foo) ul[li[p(Bar|After)]]]]'])
  })

  it('takes away an empty line after the list', () => {
    const start = at(fooBar(p('')), 1, 'end')
    expect(press(start, 'Delete').shown).toEqual(['ul[li[p(Foo) ul[li[p(Bar|)]]]]'])
  })

  it('joins the next bullet to this one, its own bullets kept under it', () => {
    const start = at([ul(li(p('Ant')), li(p('Bee'), ul(li(p('Cat')))))], 0, 'end')
    expect(press(start, 'Delete').shown).toEqual(['ul[li[p(Ant|Bee) ul[li[p(Cat)]]]]'])
  })

  it('joins a bullet’s first nested bullet to its line', () => {
    const start = at(fooBar(), 0, 'end')
    expect(press(start, 'Delete').shown).toEqual(['ul[li[p(Foo|Bar)]]'])
  })

  it('joins the first bullet to the line before the list', () => {
    const start = at([p('Intro'), ul(li(p('Ant')), li(p('Bee')))], 0, 'end')
    expect(press(start, 'Delete').shown).toEqual(['p(Intro|Ant) ul[li[p(Bee)]]'])
  })

  it('mends a list the line had split', () => {
    const start = at([ul(li(p('Ant'))), p('Bee'), ul(li(p('Cat')))], 0, 'end')
    expect(press(start, 'Delete').shown).toEqual(['ul[li[p(Ant|Bee)] li[p(Cat)]]'])
  })

  it('leaves lines away from a list to the base keymap', () => {
    const start = at([p('One'), p('Two')], 0, 'end')
    expect(joinListForward(start, () => {})).toBe(false)
  })
})

describe('the Markdown after a bullet is taken off', () => {
  it('writes the line as a paragraph after the list', () => {
    const { state } = press(at(fooBar(), 1, 'start'), 'Backspace')
    expect(serializeMarkdown(state.doc)).toBe('- Foo\n\nBar')
  })
})
