/* global KeyboardEvent, MouseEvent */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { createEditorState } from '../../src/editor/state.js'
import {
  diagramBeside,
  diagramKey,
  insertDiagram,
  isDiagramNode,
  openDiagram,
} from '../../src/editor/diagrams.js'
import { drawDiagram } from '../../src/utils/diagrams.js'

// Mermaid needs a browser's layout to draw. What it would have drawn is
// handed over here instead.
vi.mock('../../src/utils/diagrams.js', async original => ({
  ...(await original()),
  drawDiagram: vi.fn(),
}))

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

  it('leaves a code block of another language as it always was', () => {
    const editorView = viewOf('```js\nconst a = 1\n```')
    expect(editorView.dom.querySelector('.diagram-block')).toBeNull()
    expect(editorView.dom.innerHTML).toBe('<pre data-params="js"><code>const a = 1</code></pre>')
    expect(draws).not.toHaveBeenCalled()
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

  it('shuts on Escape, selected, and opens again on Enter', async () => {
    const editorView = viewOf(DOC)
    await settled()
    const { pos, node } = blockOf(editorView.state, isDiagramNode)
    editorView.dispatch(
      editorView.state.tr.setSelection(TextSelection.create(editorView.state.doc, pos + 3))
    )

    expect(press(editorView, 'Escape')).toBe(true)
    expect(editorView.state.selection).toBeInstanceOf(NodeSelection)
    expect(editorView.state.selection.from).toBe(pos)
    expect(block(editorView).classList.contains('diagram-open')).toBe(false)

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
})
