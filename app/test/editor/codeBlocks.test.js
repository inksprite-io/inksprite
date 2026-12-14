/* global Event, KeyboardEvent, MouseEvent */
import { describe, it, expect, afterEach } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { undoInputRule } from 'prosemirror-inputrules'
import { createEditorState, keys } from '../../src/editor/state.js'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { clearEmptyCode, leaveCode } from '../../src/editor/codeBlocks.js'
import { withLinesBeside } from '../../src/editor/edges.js'
import { insertCodeBlock } from '../../src/editor/insert.js'
import { schema } from '../../src/editor/schema.js'
import { showWrapping } from '../../src/utils/codeBlocks.js'

const { code_block } = schema.nodes

/** The kinds of block the document holds, in order. */
const blocks = state => state.doc.content.content.map(node => node.type.name)

/** What the caret is in, and how far into it. */
const caret = state => [state.selection.$head.parent.type.name, state.selection.$head.parentOffset]

/** Where the first code block is. */
const codeIn = state => {
  let found = -1
  state.doc.descendants((node, pos) => {
    if (found < 0 && node.type === code_block) found = pos
    return found < 0
  })
  if (found < 0) throw new Error('no code block')
  return found
}

/** The state with the caret in the first code block, `offset` into its text (from its end, if negative). */
const inCode = (markdown, offset = 0) => {
  const state = createEditorState(markdown)
  const pos = codeIn(state)
  const size = state.doc.nodeAt(pos).content.size
  const at = pos + 1 + (offset < 0 ? size + 1 + offset : offset)
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)))
}

/** Run a command, and hand back the state after it, or null where it declined. */
const run = (state, command) => {
  let next = null
  command(state, tr => {
    next = state.apply(tr)
  })
  return next
}

/** Type `text` a character at a time through the editor's own input rules. */
const typeInto = (start, text) => {
  let state = start
  const view = {
    get state() {
      return state
    },
    dispatch: tr => {
      state = state.apply(tr)
    },
    composing: false,
  }
  const plugin = state.plugins.find(each => each.props.handleTextInput)
  for (const char of text) {
    const { from, to } = state.selection
    const handled = plugin.props.handleTextInput(view, from, to, char, () => state.tr)
    if (!handled) view.dispatch(state.tr.insertText(char, from, to))
  }
  return state
}

describe('a code block made in the editor', () => {
  it('gets a line before it and a line after it in a document with nothing else in it', () => {
    const state = typeInto(createEditorState(''), '```')

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(caret(state)).toEqual(['code_block', 0])
  })

  it('gets no line where there is text to move to already', () => {
    const start = createEditorState('Before\n\nx\n\nAfter')
    const line = start.doc.child(0).nodeSize + 1
    const cut = start.tr.delete(line, line + 1)
    const emptied = start.apply(cut.setSelection(TextSelection.create(cut.doc, line)))

    const state = typeInto(emptied, '```')

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(serializeMarkdown(state.doc)).toBe('Before\n\n```\n\n```\n\nAfter')
  })

  it('gets the one line it has none of: after it, at the end of a document', () => {
    const start = createEditorState('Before')
    const split = start.apply(start.tr.split(start.selection.head))

    const state = typeInto(split, '```')

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(state.doc.lastChild.content.size).toBe(0)
    expect(caret(state)).toEqual(['code_block', 0])
  })

  it('is taken back whole by Backspace, its lines with it', () => {
    const typed = typeInto(createEditorState(''), '```')

    const state = run(typed, undoInputRule)

    expect(blocks(state)).toEqual(['paragraph'])
    expect(state.doc.textContent).toBe('```')
  })

  it('gets its lines from the Insert menu too', () => {
    const state = run(createEditorState(''), insertCodeBlock)

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(caret(state)).toEqual(['code_block', 0])
  })

  it('counts another code block as text to move to, and a rule as none', () => {
    const between = createEditorState('```\na\n```\n\n```\nb\n```\n\n```\nc\n```')
    const middle = between.doc.child(0).nodeSize
    expect(blocks({ doc: withLinesBeside(between.tr, middle).doc })).toEqual([
      'code_block',
      'code_block',
      'code_block',
    ])

    const ruled = createEditorState('---\n\n```\nb\n```\n\n---')
    const pos = ruled.doc.child(0).nodeSize
    expect(blocks({ doc: withLinesBeside(ruled.tr, pos).doc })).toEqual([
      'horizontal_rule',
      'paragraph',
      'code_block',
      'paragraph',
      'horizontal_rule',
    ])
  })

  it('keeps the caret where it was as its lines go in', () => {
    const state = inCode('```\nab\n```', 1)

    const tr = withLinesBeside(state.tr, 0)

    expect(caret({ selection: tr.selection })).toEqual(['code_block', 1])
  })

  it('gets its line inside the quote it is in', () => {
    const state = inCode('> ```\n> a\n> ```')

    const next = state.apply(withLinesBeside(state.tr, codeIn(state)))

    expect(blocks(next)).toEqual(['blockquote'])
    expect(next.doc.firstChild.content.content.map(node => node.type.name)).toEqual([
      'paragraph',
      'code_block',
      'paragraph',
    ])
  })
})

describe('Backspace and Delete in a code block', () => {
  it('make a line of normal text of one with nothing in it, where it stands', () => {
    const state = run(inCode('Before\n\n```js\n\n```\n\nAfter'), clearEmptyCode)

    expect(blocks(state)).toEqual(['paragraph', 'paragraph', 'paragraph'])
    expect(caret(state)).toEqual(['paragraph', 0])
    expect(state.selection.$head.parent).toBe(state.doc.child(1))
  })

  it('do so in a block that begins the document, where nothing else would happen', () => {
    const state = run(inCode('```\n\n```'), clearEmptyCode)

    expect(blocks(state)).toEqual(['paragraph'])
    expect(caret(state)).toEqual(['paragraph', 0])
  })

  it('leave a block with anything in it to the keys’ own work', () => {
    expect(run(inCode('```\na\n```'), clearEmptyCode)).toBeNull()
    expect(run(inCode('```\n \n```'), clearEmptyCode)).toBeNull()
  })

  it('leave a selection, and a line of normal text, alone', () => {
    const state = createEditorState('')
    expect(run(state, clearEmptyCode)).toBeNull()

    const code = inCode('```\nab\n```')
    const pos = codeIn(code)
    const selected = code.apply(
      code.tr.setSelection(TextSelection.create(code.doc, pos + 1, pos + 3))
    )
    expect(run(selected, clearEmptyCode)).toBeNull()
  })

  it('are bound to the keys, Backspace after a typed shortcut is taken back', () => {
    for (const key of ['Backspace', 'Mod-Backspace', 'Delete', 'Mod-Delete']) {
      const state = run(inCode('```\n\n```'), keys[key])
      expect(blocks(state)).toEqual(['paragraph'])
    }

    const typed = typeInto(createEditorState(''), '```')
    expect(run(typed, keys.Backspace).doc.textContent).toBe('```')
  })

  it('make a line of a diagram with nothing left in it', () => {
    const state = run(inCode('Before\n\n```mermaid\n\n```'), clearEmptyCode)

    expect(blocks(state)).toEqual(['paragraph', 'paragraph'])
  })
})

describe('an arrow key in a code block', () => {
  it('makes a line after a block that ends the document, and goes to it', () => {
    const state = run(inCode('Before\n\n```\na\nb\n```', -1), leaveCode('down'))

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(state.selection.$head.parent).toBe(state.doc.lastChild)
    expect(state.doc.lastChild.content.size).toBe(0)
  })

  it('makes a line before a block that begins the document, and goes to it', () => {
    const state = run(inCode('```\na\nb\n```\n\nAfter', 0), leaveCode('up'))

    expect(blocks(state)).toEqual(['paragraph', 'code_block', 'paragraph'])
    expect(state.selection.$head.parent).toBe(state.doc.firstChild)
    expect(state.doc.firstChild.content.size).toBe(0)
  })

  it('makes none from a line inside the block', () => {
    expect(run(inCode('```\na\nb\n```', 1), leaveCode('down'))).toBeNull()
    expect(run(inCode('```\na\nb\n```', -1), leaveCode('up'))).toBeNull()
  })

  it('goes sideways out of the block only from its very ends', () => {
    expect(run(inCode('```\nab\n```', 1), leaveCode('right'))).toBeNull()
    expect(run(inCode('```\nab\n```', 1), leaveCode('left'))).toBeNull()

    const right = run(inCode('```\nab\n```', -1), leaveCode('right'))
    expect(blocks(right)).toEqual(['code_block', 'paragraph'])
    expect(right.selection.$head.parent).toBe(right.doc.lastChild)

    const left = run(inCode('```\nab\n```', 0), leaveCode('left'))
    expect(blocks(left)).toEqual(['paragraph', 'code_block'])
    expect(left.selection.$head.parent).toBe(left.doc.firstChild)
  })

  it('is the browser’s own where there is text to go to', () => {
    expect(run(inCode('Before\n\n```\na\n```\n\nAfter', -1), leaveCode('down'))).toBeNull()
    expect(run(inCode('Before\n\n```\na\n```\n\nAfter', 0), leaveCode('up'))).toBeNull()
    // A table's cell is text to go to.
    expect(
      run(inCode('```\na\n```\n\n| a | b |\n| --- | --- |\n| c | d |', -1), leaveCode('down'))
    ).toBeNull()
  })

  it('makes a line past a rule, which is nothing to put a caret in', () => {
    const state = run(inCode('```\na\n```\n\n---', -1), leaveCode('down'))

    expect(blocks(state)).toEqual(['code_block', 'paragraph', 'horizontal_rule'])
    expect(state.selection.$head.parent).toBe(state.doc.child(1))
  })

  it('leaves a selection, and a line of normal text, alone', () => {
    expect(run(createEditorState('Only'), leaveCode('down'))).toBeNull()

    const code = inCode('```\nab\n```')
    const pos = codeIn(code)
    const selected = code.apply(
      code.tr.setSelection(TextSelection.create(code.doc, pos + 1, pos + 3))
    )
    expect(run(selected, leaveCode('down'))).toBeNull()
  })

  it('asks the view for the block’s edge, where lines wrap', () => {
    const state = inCode('```\na\n```', -1)
    const asked = []
    const view = way => ({ endOfTextblock: dir => (asked.push(dir), way) })

    expect(leaveCode('down')(state, undefined, /** @type {any} */ (view(false)))).toBe(false)
    expect(leaveCode('down')(state, undefined, /** @type {any} */ (view(true)))).toBe(true)
    expect(asked).toEqual(['down', 'down'])
  })

  it('is bound to the four keys', () => {
    const state = inCode('```\na\n```', -1)
    expect(blocks(run(state, keys.ArrowDown))).toEqual(['code_block', 'paragraph'])
    expect(blocks(run(state, keys.ArrowRight))).toEqual(['code_block', 'paragraph'])
    expect(blocks(run(inCode('```\na\n```', 0), keys.ArrowUp))).toEqual(['paragraph', 'code_block'])
    expect(blocks(run(inCode('```\na\n```', 0), keys.ArrowLeft))).toEqual([
      'paragraph',
      'code_block',
    ])
  })
})

describe('a code block drawn in the editor', () => {
  /** @type {EditorView|null} */
  let view = null

  afterEach(() => {
    view?.destroy()
    view?.dom.remove()
    view = null
  })

  /** A view of `markdown`, editable or not, in the page. */
  const viewOf = (markdown, editable = true) => {
    const place = document.createElement('div')
    document.body.append(place)
    view = new EditorView(place, { state: createEditorState(markdown), editable: () => editable })
    return view
  }

  const pre = editorView => /** @type {HTMLElement} */ (editorView.dom.querySelector('pre'))
  const menu = editorView =>
    /** @type {HTMLSelectElement} */ (editorView.dom.querySelector('pre select'))

  it('has its bar ahead of its text: its language, Wrap lines and Copy', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')

    expect([...pre(editorView).children].map(child => child.tagName)).toEqual(['DIV', 'CODE'])
    expect(pre(editorView).getAttribute('data-params')).toBe('js')
    expect(pre(editorView).querySelector('code').textContent).toBe('const a = 1')
    expect(
      [...pre(editorView).querySelectorAll('.code-bar button')].map(button =>
        button.getAttribute('aria-label')
      )
    ).toEqual(['Wrap lines', 'Copy'])
  })

  it('keeps the bar out of the text: no caret in it, no Tab stop, and a press that moves nothing', () => {
    const editorView = viewOf('```js\nconst a = 1\n```\n\nAfter.')
    const bar = /** @type {HTMLElement} */ (pre(editorView).querySelector('.code-bar'))
    const before = editorView.state.selection

    expect(bar.contentEditable).toBe('false')
    expect([...bar.querySelectorAll('button, select')].map(each => each.tabIndex)).toEqual([
      -1, -1, -1,
    ])

    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    bar.querySelector('.code-copy').dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
    expect(editorView.state.selection.eq(before)).toBe(true)

    // The menu is let open.
    const open = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    menu(editorView).dispatchEvent(open)
    expect(open.defaultPrevented).toBe(false)
  })

  it('shows the language it is in, by whatever name that was written', () => {
    expect(menu(viewOf('```js\na\n```')).value).toBe('javascript')
    view.destroy()
    expect(menu(viewOf('```Python\na\n```')).value).toBe('python')
    view.destroy()
    expect(menu(viewOf('```\na\n```')).value).toBe('')
    expect(menu(view).selectedOptions[0].textContent).toBe('Text')
  })

  it('lists a language it doesn’t know as it was written', () => {
    const select = menu(viewOf('```brainfuck\n+\n```'))

    expect(select.value).toBe('brainfuck')
    expect([...select.options].slice(0, 3).map(option => option.textContent)).toEqual([
      'Text',
      'brainfuck',
      'Bash',
    ])
  })

  it('lists a block written as text once, as Text', () => {
    const select = menu(viewOf('```text\n+--+\n```'))

    expect(select.value).toBe('')
    expect(
      [...select.options].filter(option => /^text$/i.test(option.textContent ?? ''))
    ).toHaveLength(1)
  })

  it('writes the language chosen after the fence, and keeps what else was there', () => {
    const editorView = viewOf('```js title="a.js"\nconst a = 1\n```')
    const select = menu(editorView)

    select.value = 'python'
    select.dispatchEvent(new Event('change', { bubbles: true }))

    expect(serializeMarkdown(editorView.state.doc)).toBe('```python title="a.js"\nconst a = 1\n```')
    // The same view, drawn again: nothing of the block was made anew.
    expect(menu(editorView)).toBe(select)
    expect(select.value).toBe('python')
  })

  it('takes the language away for Text', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')

    menu(editorView).value = ''
    menu(editorView).dispatchEvent(new Event('change', { bubbles: true }))

    expect(serializeMarkdown(editorView.state.doc)).toBe('```\nconst a = 1\n```')
  })

  it('follows a language changed under it', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')
    const select = menu(editorView)

    editorView.dispatch(editorView.state.tr.setNodeMarkup(0, null, { params: 'rb' }))

    expect(menu(editorView)).toBe(select)
    expect(select.value).toBe('ruby')
  })

  it('offers no change in a document that can’t be changed', () => {
    expect(menu(viewOf('```js\nconst a = 1\n```', false)).disabled).toBe(true)
  })

  it('has its Wrap lines say whether blocks wrap as it is drawn', () => {
    const wrap = editorView => pre(editorView).querySelector('.code-wrap')

    expect(wrap(viewOf('```js\nconst a = 1\n```')).getAttribute('aria-pressed')).toBe('true')
    showWrapping(false)
    try {
      expect(wrap(viewOf('```js\nconst a = 1\n```')).getAttribute('aria-pressed')).toBe('false')
    } finally {
      showWrapping(true)
    }
  })

  it('leaves the keys of the editor alone', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')
    const key = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })

    pre(editorView).querySelector('code').dispatchEvent(key)

    expect(key.defaultPrevented).toBe(false)
  })
})
