/* global KeyboardEvent, MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick } from 'vue'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { createEditorState } from '../../src/editor/state.js'
import {
  deleteDiagram,
  diagramAt,
  diagramBeside,
  diagramKey,
  diagramUnder,
  editDiagram,
  insertDiagram,
  isDiagramNode,
  openDiagram,
} from '../../src/editor/diagrams.js'
import { drawDiagram } from '../../src/utils/diagrams.js'

// Mermaid needs a browser's layout to draw. What it would have drawn is
// handed over here instead.
/** Counts up each time Mermaid, which couldn't be loaded, may be asked for again. */
const back = vi.hoisted(() => ({ ref: /** @type {any} */ (null) }))

vi.mock('../../src/utils/diagrams.js', async original => {
  const { shallowRef } = await import('vue')
  back.ref = shallowRef(0)
  return {
    ...(await original()),
    drawDiagram: vi.fn(),
    diagramsBack: () => back.ref.value,
  }
})

const draws = /** @type {import('vitest').Mock} */ (drawDiagram)

/** A drawing of a size, as `drawDiagram` gives one. */
const picture = (width = 120, height = 80) => ({
  drawing: {
    src: `data:image/svg+xml;charset=utf-8,%3Csvg%20w%3D%22${width}%22%3E`,
    width,
    height,
  },
})

const FLOW = 'flowchart LR\n  A --> B'
const DOC = `Before.\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n\nAfter.`

/** Where the first block of a kind is, and the node. */
const blockOf = (state, test) => {
  let found = null
  state.doc.descendants((node, pos) => {
    if (!found && test(node)) found = { pos, node }
    return !found
  })
  if (!found) throw new Error('no such block')
  return found
}

/** The state with the caret at a position. */
const caretAt = (state, pos) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)))

/** The position at the end of the textblock reading `text`. */
const endOf = (state, text) => {
  const { pos, node } = blockOf(state, each => each.isTextblock && each.textContent === text)
  return pos + 1 + node.content.size
}

describe('what the editor takes for a diagram', () => {
  it('is a code block whose language is mermaid', () => {
    const state = createEditorState(`${DOC}\n\n\`\`\`js\nconst a = 1\n\`\`\``)
    const blocks = []
    state.doc.forEach(node => blocks.push([node.type.name, isDiagramNode(node)]))
    expect(blocks).toEqual([
      ['paragraph', false],
      ['code_block', true],
      ['paragraph', false],
      ['code_block', false],
    ])
  })

  it('goes back to markdown as the fenced block it came as', () => {
    expect(serializeMarkdown(createEditorState(DOC).doc)).toBe(DOC)
  })
})

describe('which diagram is open', () => {
  const state = createEditorState(DOC)
  const { pos, node } = blockOf(state, isDiagramNode)

  it('is the one the caret is in', () => {
    expect(openDiagram(caretAt(state, pos + 3))).toEqual({ from: pos, to: pos + node.nodeSize })
  })

  it('is none with the caret elsewhere, or the diagram selected whole', () => {
    expect(openDiagram(caretAt(state, 2))).toBeNull()
    const selected = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)))
    expect(openDiagram(selected)).toBeNull()
  })

  it('is none for a selection that runs out of it', () => {
    const across = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2, pos + 3)))
    expect(openDiagram(across)).toBeNull()
  })

  it('is none in a code block of another language', () => {
    const code = createEditorState('```js\nconst a = 1\n```')
    expect(openDiagram(caretAt(code, 3))).toBeNull()
  })

  it('is marked for the view, and only while it is open', () => {
    const marks = each => diagramKey.get(each).props.decorations(each)
    const open = caretAt(state, pos + 3)
    const [mark] = marks(open).find()
    expect([mark.from, mark.to, mark.spec.diagramOpen]).toEqual([pos, pos + node.nodeSize, true])
    expect(marks(caretAt(state, 2))).toBeNull()
  })
})

describe('the diagram beside the caret’s line', () => {
  const state = createEditorState(DOC)
  const { pos } = blockOf(state, isDiagramNode)

  it('is the block after it, or before it', () => {
    expect(diagramBeside(caretAt(state, endOf(state, 'Before.')), 1)?.pos).toBe(pos)
    expect(diagramBeside(caretAt(state, endOf(state, 'After.')), -1)?.pos).toBe(pos)
  })

  it('is none where the block that way is no diagram, or there is none', () => {
    expect(diagramBeside(caretAt(state, endOf(state, 'Before.')), -1)).toBeNull()
    expect(diagramBeside(caretAt(state, endOf(state, 'After.')), 1)).toBeNull()
  })
})

describe('Insert › Diagram', () => {
  it('puts in a small diagram to start from, with the caret at the end of its text', () => {
    const start = caretAt(createEditorState('Before.'), 8)
    let state = start
    expect(insertDiagram(start, tr => (state = start.apply(tr)))).toBe(true)

    const { pos, node } = blockOf(state, isDiagramNode)
    expect(node.attrs.params).toBe('mermaid')
    expect(node.textContent.startsWith('flowchart')).toBe(true)
    expect(state.selection.head).toBe(pos + 1 + node.content.size)
    expect(serializeMarkdown(state.doc)).toBe(
      `Before.\n\n\`\`\`mermaid\n${node.textContent}\n\`\`\``
    )
  })
})

describe('a diagram in the editor', () => {
  /** @type {EditorView|null} */
  let view = null

  beforeEach(() => {
    draws.mockReset()
    draws.mockResolvedValue(picture())
  })

  afterEach(() => {
    vi.useRealTimers()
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

  /** What has been drawn has been shown. */
  const settled = () => new Promise(resolve => setTimeout(resolve, 0))

  const block = editorView =>
    /** @type {HTMLElement} */ (editorView.dom.querySelector('.diagram-block'))

  /** @param {EditorView} editorView @param {string} key */
  const press = (editorView, key) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    return editorView.someProp('handleKeyDown', handle => handle(editorView, event)) ?? false
  }

  it('is its picture, at the size it was drawn, with its text kept beneath', async () => {
    const editorView = viewOf(DOC)
    expect(block(editorView).classList.contains('diagram-waiting')).toBe(true)
    expect(draws).toHaveBeenCalledWith(FLOW)

    await settled()

    const image = /** @type {HTMLImageElement} */ (block(editorView).querySelector('img.diagram'))
    expect([image.width, image.height, image.alt]).toEqual([120, 80, 'Diagram'])
    expect(image.getAttribute('src')).toBe(picture().drawing.src)
    expect(block(editorView).className).toBe('diagram-block')
    expect(block(editorView).querySelector('pre[data-params="mermaid"] > code')?.textContent).toBe(
      FLOW
    )
  })

  it('draws a code block of another language as a code block, its Copy button after its text', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')
    expect(editorView.dom.querySelector('.diagram-block')).toBeNull()
    const pre = /** @type {HTMLElement} */ (editorView.dom.querySelector('pre[data-params="js"]'))
    expect([...pre.children].map(child => child.tagName)).toEqual(['CODE', 'BUTTON'])
    expect(pre.textContent).toBe('const a = 1')
    expect(draws).not.toHaveBeenCalled()
  })

  it('keeps a code block’s Copy button out of its text', () => {
    const editorView = viewOf('```js\nconst a = 1\n```\n\nAfter.')
    const button = /** @type {HTMLButtonElement} */ (
      editorView.dom.querySelector('pre > button.code-copy')
    )
    const before = editorView.state.selection

    // No caret goes into it, and Tab passes it by.
    expect([button.contentEditable, button.tabIndex]).toEqual(['false', -1])

    // A press on it is the button's alone: the selection and the focus stay.
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    button.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
    expect(editorView.state.selection.eq(before)).toBe(true)
    expect(serializeMarkdown(editorView.state.doc)).toBe('```js\nconst a = 1\n```\n\nAfter.')
  })

  it('says what is wrong with text that can’t be drawn, and keeps the picture it had', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    draws.mockResolvedValue({ error: 'Line 2 can’t be read as a diagram.' })

    editorView.dispatch(editorView.state.tr.insertText(' -->', pos + 1 + node.content.size))
    await settled()

    expect(block(editorView).classList.contains('diagram-error')).toBe(true)
    expect(block(editorView).querySelector('.diagram-note')?.textContent).toBe(
      'Line 2 can’t be read as a diagram.'
    )
    expect(block(editorView).querySelector('img.diagram')).not.toBeNull()
  })

  it('is drawn again at once when its text changes from elsewhere', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    draws.mockResolvedValue(picture(300, 200))

    editorView.dispatch(editorView.state.tr.insertText('\n  B --> C', pos + 1 + node.content.size))
    expect(draws).toHaveBeenLastCalledWith(`${FLOW}\n  B --> C`)
    await settled()

    expect(block(editorView).querySelector('img.diagram')?.getAttribute('width')).toBe('300')
    expect(block(editorView).classList.contains('diagram-error')).toBe(false)
  })

  it('waits for a pause in the typing while it is open', async () => {
    const editorView = viewOf(DOC)
    await settled()
    vi.useFakeTimers()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    const end = pos + 1 + node.content.size
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, end))
    )
    expect(block(editorView).classList.contains('diagram-open')).toBe(true)
    draws.mockClear()

    editorView.dispatch(editorView.state.tr.insertText('\n'))
    editorView.dispatch(editorView.state.tr.insertText('  B --> C'))
    expect(draws).not.toHaveBeenCalled()

    vi.advanceTimersByTime(400)
    expect(draws).toHaveBeenCalledTimes(1)
    expect(draws).toHaveBeenCalledWith(`${FLOW}\n  B --> C`)
  })

  it('is drawn again when Mermaid, which couldn’t be loaded, may be asked for again', async () => {
    draws.mockResolvedValue({ error: 'Diagrams couldn’t be loaded.' })
    const editorView = viewOf(DOC)
    await settled()
    expect(block(editorView).querySelector('.diagram-note')?.textContent).toBe(
      'Diagrams couldn’t be loaded.'
    )
    draws.mockClear()
    draws.mockResolvedValue(picture())

    back.ref.value++
    await nextTick()
    await settled()

    expect(draws).toHaveBeenCalledWith(FLOW)
    expect(block(editorView).querySelector('img.diagram')).not.toBeNull()
    expect(block(editorView).classList.contains('diagram-error')).toBe(false)
  })

  it('never shows a drawing that comes back after a later one was asked for', async () => {
    /** @type {Array<(drawn: object) => void>} */
    const waiting = []
    draws.mockImplementation(() => new Promise(resolve => waiting.push(resolve)))
    const editorView = viewOf(DOC)
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(editorView.state.tr.insertText('\n  B --> C', pos + 1 + node.content.size))

    waiting[1](picture(300, 200))
    waiting[0](picture(120, 80))
    await settled()

    expect(block(editorView).querySelector('img.diagram')?.getAttribute('width')).toBe('300')
  })

  it('is drawn anew as a code block when its language is changed, and back', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos } = blockOf(editorView.state, isDiagramNode)

    editorView.dispatch(editorView.state.tr.setNodeAttribute(pos, 'params', 'text'))
    expect(editorView.dom.querySelector('.diagram-block')).toBeNull()
    expect(editorView.dom.querySelector('pre[data-params="text"]')).not.toBeNull()

    editorView.dispatch(editorView.state.tr.setNodeAttribute(pos, 'params', 'mermaid'))
    expect(editorView.dom.querySelector('.diagram-block')).not.toBeNull()
  })

  it('opens at the end of its text on a click on its picture', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)

    block(editorView)
      .querySelector('.diagram-shown')
      ?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }))

    expect(editorView.state.selection.head).toBe(pos + 1 + node.content.size)
    expect(block(editorView).classList.contains('diagram-open')).toBe(true)
  })

  it('stays shut on a click where nothing can be written', async () => {
    const editorView = viewOf(DOC, false)
    await settled()
    const before = editorView.state.selection

    block(editorView)
      .querySelector('.diagram-shown')
      ?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }))

    expect(editorView.state.selection.eq(before)).toBe(true)
  })

  it('shuts on Escape, the caret in the text after it, as a formula’s goes', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    const whole = editorView.state.doc
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, pos + 3))
    )

    expect(press(editorView, 'Escape')).toBe(true)
    // Not selected: the next letter typed would take its place.
    const { selection } = editorView.state
    expect(selection).toBeInstanceOf(TextSelection)
    expect(selection.empty).toBe(true)
    expect(selection.from).toBe(pos + node.nodeSize + 1)
    expect(selection.$from.parent.type.name).not.toBe('code_block')
    expect(block(editorView).classList.contains('diagram-open')).toBe(false)
    // Nothing was made: there was text after it to go to.
    expect(editorView.state.doc.eq(whole)).toBe(true)
  })

  it('makes a paragraph to go on in, after one with nothing after it', async () => {
    const editorView = viewOf('Before.\n\n```mermaid\nflowchart TD\n  A --> B\n```')
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, pos + 3))
    )

    expect(press(editorView, 'Escape')).toBe(true)
    const { selection, doc } = editorView.state
    expect(doc.lastChild.type.name).toBe('paragraph')
    expect(doc.lastChild.content.size).toBe(0)
    expect(selection.from).toBe(pos + node.nodeSize + 1)
    expect(selection.$from.parent).toBe(doc.lastChild)
    // The diagram is as it was.
    expect(doc.nodeAt(pos).eq(node)).toBe(true)
  })

  it('makes one between two diagrams, and doesn’t open the second', async () => {
    const two =
      '```mermaid\nflowchart TD\n  A --> B\n```\n\n```mermaid\nflowchart TD\n  C --> D\n```'
    const editorView = viewOf(two)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, pos + 3))
    )

    expect(press(editorView, 'Escape')).toBe(true)
    const { selection, doc } = editorView.state
    expect(doc.childCount).toBe(3)
    expect(doc.child(1).type.name).toBe('paragraph')
    expect(selection.$from.parent).toBe(doc.child(1))
    expect(selection.from).toBe(pos + node.nodeSize + 1)
  })

  it('opens on Enter when it is selected', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(
      editorView.state.tr.setSelection(NodeSelection.create(editorView.state.doc, pos))
    )

    expect(press(editorView, 'Enter')).toBe(true)
    expect(editorView.state.selection.head).toBe(pos + 1 + node.content.size)
  })

  it('is stepped into from the line beside it, at the end nearest that line', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    const put = at =>
      editorView.dispatch(
        editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, at))
      )

    put(endOf(editorView.state, 'Before.'))
    expect(press(editorView, 'ArrowRight')).toBe(true)
    expect(editorView.state.selection.head).toBe(pos + 1)

    put(endOf(editorView.state, 'After.') - 'After.'.length)
    expect(press(editorView, 'ArrowLeft')).toBe(true)
    expect(editorView.state.selection.head).toBe(pos + 1 + node.content.size)
  })

  it('leaves the keys alone anywhere else', async () => {
    const editorView = viewOf(DOC)
    await settled()
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, 3))
    )

    expect(press(editorView, 'ArrowRight')).toBe(false)
    expect(press(editorView, 'Escape')).toBe(false)
  })

  it('draws nothing more once it has gone', async () => {
    const editorView = viewOf(DOC)
    await settled()
    vi.useFakeTimers()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(
      editorView.state.tr.setSelection(
        TextSelection.create(editorView.state.doc, pos + 1 + node.content.size)
      )
    )
    editorView.dispatch(editorView.state.tr.insertText('\n  B --> C'))
    draws.mockClear()

    editorView.dispatch(
      editorView.state.tr.delete(pos, pos + editorView.state.doc.nodeAt(pos).nodeSize)
    )
    vi.advanceTimersByTime(1000)

    expect(draws).not.toHaveBeenCalled()
  })

  it('is selected by Backspace from the line after it, and Delete from the line before', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos } = blockOf(editorView.state, isDiagramNode)
    const put = at =>
      editorView.dispatch(
        editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, at))
      )

    put(endOf(editorView.state, 'After.') - 'After.'.length)
    expect(press(editorView, 'Backspace')).toBe(true)
    expect(editorView.state.selection).toBeInstanceOf(NodeSelection)
    expect(editorView.state.selection.from).toBe(pos)

    put(endOf(editorView.state, 'Before.'))
    expect(press(editorView, 'Delete')).toBe(true)
    expect(editorView.state.selection.from).toBe(pos)
    // Nothing went into its text.
    expect(serializeMarkdown(editorView.state.doc)).toBe(DOC)
  })

  it('leaves Backspace and Delete alone inside a line, and beside anything else', async () => {
    const editorView = viewOf(`${DOC}\n\nLast.`)
    await settled()
    const put = at =>
      editorView.dispatch(
        editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, at))
      )

    // What the diagrams' own handler makes of a key: the editor's others delete as ever.
    const ours = key =>
      diagramKey
        .get(editorView.state)
        .props.handleKeyDown(
          editorView,
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        )

    put(endOf(editorView.state, 'After.'))
    expect(ours('Backspace')).toBe(false)
    expect(ours('Delete')).toBe(false)
    put(endOf(editorView.state, 'Before.') - 2)
    expect(ours('Delete')).toBe(false)
    expect(serializeMarkdown(editorView.state.doc)).toBe(`${DOC}\n\nLast.`)
  })

  it('is found from its picture, and not from its text', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos } = blockOf(editorView.state, isDiagramNode)

    expect(diagramUnder(editorView, block(editorView).querySelector('img'))).toBe(pos)
    expect(diagramUnder(editorView, block(editorView))).toBe(pos)
    expect(diagramUnder(editorView, block(editorView).querySelector('code'))).toBeNull()
    expect(diagramUnder(editorView, editorView.dom.querySelector('p'))).toBeNull()
    expect(diagramUnder(editorView, null)).toBeNull()
  })
})

describe('the diagram a menu is for', () => {
  const state = createEditorState(DOC)
  const { pos, node } = blockOf(state, isDiagramNode)
  const selected = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, pos)))

  /** Run a command, and hand back the state after it. */
  const run = (from, command) => {
    let next = null
    const ran = command(from, tr => (next = from.apply(tr)))
    return { ran, next }
  }

  it('is the one selected, or the one the caret is in', () => {
    expect(diagramAt(selected)).toEqual({ pos, node, open: false })
    expect(diagramAt(caretAt(state, pos + 3))).toEqual({ pos, node, open: true })
  })

  it('is none anywhere else, a rule selected among them', () => {
    expect(diagramAt(caretAt(state, 2))).toBeNull()
    const ruled = createEditorState('One.\n\n---\n\nTwo.')
    const rule = blockOf(ruled, each => each.type.name === 'horizontal_rule')
    const onRule = ruled.apply(ruled.tr.setSelection(NodeSelection.create(ruled.doc, rule.pos)))
    expect(diagramAt(onRule)).toBeNull()
  })

  it('is opened from where it is selected, the caret at the end of its text', () => {
    const { ran, next } = run(selected, editDiagram)
    expect(ran).toBe(true)
    expect(next.selection.head).toBe(pos + 1 + node.content.size)
    expect(openDiagram(next)).not.toBeNull()
  })

  it('is not opened where it is open, or where there is none', () => {
    expect(editDiagram(caretAt(state, pos + 3))).toBe(false)
    expect(editDiagram(caretAt(state, 2))).toBe(false)
  })

  it('is deleted whole, selected or with the caret in it', () => {
    for (const from of [selected, caretAt(state, pos + 3)]) {
      const { ran, next } = run(from, deleteDiagram)
      expect(ran).toBe(true)
      expect(serializeMarkdown(next.doc)).toBe('Before.\n\nAfter.')
    }
    expect(deleteDiagram(caretAt(state, 2))).toBe(false)
  })

  it('leaves an empty line where it was all there was', () => {
    const alone = createEditorState(`\`\`\`mermaid\n${FLOW}\n\`\`\``)
    const { next } = run(alone, deleteDiagram)
    expect(serializeMarkdown(next.doc)).toBe('')
    expect(next.doc.firstChild.type.name).toBe('paragraph')
  })
})
