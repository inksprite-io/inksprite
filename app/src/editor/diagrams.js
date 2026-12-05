/**
 * @module editor/diagrams
 * @description Diagrams in the editor: a code block whose language is
 * `mermaid`, drawn where it stands, and opened as it is written to be
 * changed.
 *
 * Nothing new is kept: the document holds a code block, with its language as
 * any code block has one, so the markdown, a sync and an older app all have
 * the diagram's text and nothing else. Drawing it is this view's alone
 * (`utils/diagrams.js`).
 *
 * Shut, a diagram is its picture, and its text is out of sight. With the
 * caret in it, it is open: the picture, and its text under it, drawn again a
 * moment after the typing stops. A click on the picture opens it; so does an
 * arrow key from the line beside it, and Enter on one that is selected.
 * Escape shuts it with the caret in the text after it, as it leaves a
 * formula: selected, the next letter typed would take the diagram's place.
 * One with no text after it gets a paragraph there to go on in.
 *
 * Backspace from the line after a diagram, or Delete from the line before,
 * selects it, and the same key again deletes it: joined as two blocks of
 * text are, the line would go into text that is out of sight. The editor's
 * menu, opened on a diagram, is for that diagram (`diagramUnder`,
 * `diagramAt`): its text opened, its picture copied, the diagram deleted.
 *
 * A diagram with nothing drawn yet, or whose text Mermaid can't read, shows
 * its text whether or not it is open, with what is wrong under it; the last
 * picture that could be drawn stays above, faded.
 */

/* global Element, Node */
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { Fragment } from 'prosemirror-model'
import { watch } from 'vue'
import { copyButton } from '@/utils/codeCopy.js'
import { darkTheme, diagramsBack, drawDiagram, isDiagram } from '@/utils/diagrams.js'
import { placeFor } from './insert.js'
import { schema } from './schema.js'

/** @typedef {import('prosemirror-model').Node} ProseNode */
/** @typedef {import('prosemirror-state').EditorState} EditorState */
/** @typedef {import('prosemirror-state').Command} Command */
/** @typedef {import('prosemirror-view').EditorView} EditorView */

const { code_block } = schema.nodes

export const diagramKey = new PluginKey('diagrams')

/** How long after the last keystroke an open diagram is drawn again. */
const PAUSE_MS = 400

/** What a new diagram starts as: enough to draw, and to show how one is written. */
const STARTER = 'flowchart LR\n  A[First] --> B[Second]'

/**
 * Whether a node is a diagram: a code block whose language says so.
 *
 * @param {ProseNode|null|undefined} node
 * @returns {boolean}
 */
export const isDiagramNode = node =>
  !!node && node.type === code_block && isDiagram(node.attrs.params)

/**
 * The diagram the caret is in, which is the one that is open.
 *
 * @param {EditorState} state
 * @returns {{from: number, to: number}|null} Where its node is
 */
export function openDiagram(state) {
  const { selection } = state
  if (selection instanceof NodeSelection) return null
  const { $from, $to } = selection
  if (!$from.sameParent($to) || !isDiagramNode($from.parent)) return null
  return { from: $from.before(), to: $from.after() }
}

/**
 * The diagram a menu is for: the one selected, or the one the caret is in.
 *
 * @param {EditorState} state
 * @returns {{pos: number, node: ProseNode, open: boolean}|null}
 */
export function diagramAt(state) {
  const { selection } = state
  if (selection instanceof NodeSelection) {
    if (!isDiagramNode(selection.node)) return null
    return { pos: selection.from, node: selection.node, open: false }
  }
  const open = openDiagram(state)
  return open ? { pos: open.from, node: selection.$from.parent, open: true } : null
}

/**
 * The diagram something in the page belongs to, where it is not the
 * diagram's text: its picture, or the room around it. A click in its text is
 * a click in text.
 *
 * @param {EditorView} view
 * @param {EventTarget|null} target - What was clicked
 * @returns {number|null} Where the diagram's node is
 */
export function diagramUnder(view, target) {
  if (!(target instanceof Element)) return null
  const block = target.closest('.diagram-block')
  if (!block || !view.dom.contains(block)) return null
  const text = block.querySelector('pre > code')
  if (!text || text.parentElement?.contains(target)) return null
  const pos = view.posAtDOM(text, 0) - 1
  return pos >= 0 && isDiagramNode(view.state.doc.nodeAt(pos)) ? pos : null
}

/**
 * The diagram that is the block before or after the one the caret is in.
 *
 * @param {EditorState} state
 * @param {1|-1} direction - After, or before
 * @returns {{pos: number, node: ProseNode}|null}
 */
export function diagramBeside(state, direction) {
  const { $head, empty } = state.selection
  if (!empty || !$head.parent.isTextblock || $head.depth === 0) return null
  const edge = state.doc.resolve(direction > 0 ? $head.after() : $head.before())
  const node = direction > 0 ? edge.nodeAfter : edge.nodeBefore
  if (!node || !isDiagramNode(node)) return null
  return { pos: direction > 0 ? edge.pos : edge.pos - node.nodeSize, node }
}

/**
 * The selection with the caret in a diagram, at its start or its end.
 *
 * @param {EditorState} state
 * @param {number} pos - Where the diagram's node is
 * @param {ProseNode} node
 * @param {'start'|'end'} side
 */
const caretIn = (state, pos, node, side) =>
  TextSelection.create(state.doc, side === 'start' ? pos + 1 : pos + 1 + node.content.size)

/**
 * A diagram at the caret, with the caret at the end of its text.
 *
 * @type {Command}
 */
export const insertDiagram = (state, dispatch) => {
  const block = code_block.create({ params: 'mermaid' }, schema.text(STARTER))
  const place = placeFor(state, Fragment.from(block))
  if (!place) return false
  if (dispatch) {
    const tr = state.tr.replaceWith(place.from, place.to, block)
    tr.setSelection(TextSelection.create(tr.doc, place.from + 1 + STARTER.length))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/**
 * Open the diagram that is selected: the caret at the end of its text.
 *
 * @type {Command}
 */
export const editDiagram = (state, dispatch) => {
  const found = diagramAt(state)
  if (!found || found.open) return false
  if (dispatch) {
    dispatch(state.tr.setSelection(caretIn(state, found.pos, found.node, 'end')).scrollIntoView())
  }
  return true
}

/**
 * Delete the diagram that is selected, or that the caret is in.
 *
 * @type {Command}
 */
export const deleteDiagram = (state, dispatch) => {
  const found = diagramAt(state)
  if (!found) return false
  if (dispatch) {
    const tr = state.tr.setSelection(NodeSelection.create(state.doc, found.pos))
    dispatch(tr.deleteSelection().scrollIntoView())
  }
  return true
}

/**
 * A code block that is no diagram, drawn as the schema draws one, with a Copy
 * button after its text (`utils/codeCopy.js`). Every code block's view is
 * asked for here, since a view is chosen by a node's type.
 *
 * The button is no part of the text: the caret can't go into it, Tab passes
 * it by, and pressing it leaves the selection and the focus where they were.
 */
class CodeView {
  /** @param {ProseNode} node */
  constructor(node) {
    this.dom = document.createElement('pre')
    this.contentDOM = this.dom.appendChild(document.createElement('code'))
    this.copy = this.dom.appendChild(copyButton())
    this.copy.contentEditable = 'false'
    this.copy.tabIndex = -1
    this.copy.addEventListener('mousedown', event => event.preventDefault())
    this.label(node)
  }

  /** @param {ProseNode} node */
  label(node) {
    if (node.attrs.params) this.dom.setAttribute('data-params', node.attrs.params)
    else this.dom.removeAttribute('data-params')
  }

  /** @param {ProseNode} node */
  update(node) {
    // One that has become a diagram is drawn anew, as one.
    if (node.type !== code_block || isDiagram(node.attrs.params)) return false
    this.label(node)
    return true
  }

  /** @param {Event} event */
  stopEvent(event) {
    return event.target instanceof Node && this.copy.contains(event.target)
  }

  /**
   * The button's tick is the button's own, and nothing the text is read
   * from again.
   *
   * @param {import('prosemirror-view').ViewMutationRecord} mutation
   */
  ignoreMutation(mutation) {
    return this.copy.contains(mutation.target)
  }
}

/** A diagram: its picture, and its text under it while it is open. */
class DiagramView {
  /**
   * @param {ProseNode} node
   * @param {EditorView} view
   * @param {() => number|undefined} getPos
   */
  constructor(node, view, getPos) {
    this.node = node
    this.view = view
    this.getPos = getPos
    /** The drawing asked for last: an earlier one that comes back late is dropped. */
    this.asked = 0
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    this.timer = undefined
    this.gone = false

    this.dom = document.createElement('div')
    this.dom.className = 'diagram-block diagram-waiting'
    this.shown = this.dom.appendChild(document.createElement('div'))
    this.shown.className = 'diagram-shown'
    this.shown.contentEditable = 'false'
    this.source = this.dom.appendChild(document.createElement('pre'))
    this.source.setAttribute('data-params', node.attrs.params)
    this.contentDOM = this.source.appendChild(document.createElement('code'))
    this.note = this.dom.appendChild(document.createElement('div'))
    this.note.className = 'diagram-note'
    this.note.contentEditable = 'false'

    this.shown.addEventListener('mousedown', event => this.open(event))
    // Drawn again in the other theme's colours, and when Mermaid, which
    // couldn't be loaded, may be asked for again.
    this.unwatch = watch([darkTheme, diagramsBack], () => this.draw(0))
    this.draw(0)
  }

  /**
   * Put the caret at the end of the diagram's text, which opens it.
   *
   * @param {MouseEvent} event
   */
  open(event) {
    if (event.button !== 0 || !this.view.editable) return
    const pos = this.getPos()
    if (pos === undefined) return
    event.preventDefault()
    const { state } = this.view
    this.view.dispatch(state.tr.setSelection(caretIn(state, pos, this.node, 'end')))
    this.view.focus()
  }

  /**
   * Draw the diagram's text as it now stands, at once or after a pause.
   *
   * @param {number} wait - In milliseconds
   */
  draw(wait) {
    clearTimeout(this.timer)
    const run = () => {
      const asked = ++this.asked
      drawDiagram(this.node.textContent).then(drawn => {
        if (!this.gone && asked === this.asked) this.show(drawn)
      })
    }
    if (wait > 0) this.timer = setTimeout(run, wait)
    else run()
  }

  /** @param {import('@/utils/diagrams.js').Drawn} drawn */
  show(drawn) {
    this.dom.classList.remove('diagram-waiting')
    if (drawn.drawing) {
      const image = document.createElement('img')
      image.className = 'diagram'
      image.src = drawn.drawing.src
      image.width = drawn.drawing.width
      image.height = drawn.drawing.height
      image.alt = 'Diagram'
      image.draggable = false
      this.shown.replaceChildren(image)
      this.dom.classList.remove('diagram-error')
      this.note.textContent = ''
      return
    }
    // The picture there was stays, faded: half-typed text has nothing to draw.
    this.dom.classList.add('diagram-error')
    this.note.textContent = drawn.error ?? ''
  }

  /**
   * @param {ProseNode} node
   * @param {readonly Decoration[]} decorations
   */
  update(node, decorations) {
    // One that is no longer a diagram is drawn anew, as a code block.
    if (!isDiagramNode(node)) return false
    const changed = node.textContent !== this.node.textContent
    this.node = node
    this.source.setAttribute('data-params', node.attrs.params)
    if (changed) this.draw(decorations.some(one => one.spec.diagramOpen) ? PAUSE_MS : 0)
    return true
  }

  /** @param {Event} event */
  stopEvent(event) {
    return event.target instanceof Node && this.shown.contains(event.target)
  }

  /** @param {import('prosemirror-view').ViewMutationRecord} mutation */
  ignoreMutation(mutation) {
    if (mutation.type === 'selection') return false
    return !this.contentDOM.contains(mutation.target)
  }

  destroy() {
    this.gone = true
    clearTimeout(this.timer)
    this.unwatch()
  }
}

/** The arrow keys, by which way each goes and how the view knows its edge. */
const ARROWS = /** @type {const} */ ({
  ArrowDown: [1, 'down'],
  ArrowRight: [1, 'forward'],
  ArrowUp: [-1, 'up'],
  ArrowLeft: [-1, 'backward'],
})

/**
 * The caret in the text after a diagram, as a formula leaves it on Escape.
 * With nothing after it, or another diagram, whose text is out of sight,
 * there is a paragraph made to go on in.
 *
 * @param {EditorState} state
 * @param {number} after - Where the diagram ends
 * @returns {import('prosemirror-state').Transaction}
 */
function caretAfter(state, after) {
  const tr = state.tr
  const $after = state.doc.resolve(after)
  const next = $after.nodeAfter
  const found = next && !isDiagramNode(next) ? Selection.findFrom($after, 1, true) : null
  if (found) return tr.setSelection(found)
  tr.insert(after, schema.nodes.paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, after + 1))
}

/**
 * What a key does to a diagram, as a transaction, or null where it does
 * nothing to one.
 *
 * @param {EditorView} view
 * @param {KeyboardEvent} event
 */
function keyed(view, event) {
  const { state } = view
  const { selection } = state

  // With a modifier or without: each deletes more, and would join as much.
  if (event.key === 'Backspace' || event.key === 'Delete') {
    const direction = event.key === 'Delete' ? 1 : -1
    const { $head, empty } = selection
    const edge = direction > 0 ? $head.parent.content.size : 0
    if (!empty || $head.parentOffset !== edge) return null
    const beside = diagramBeside(state, direction)
    return beside ? state.tr.setSelection(NodeSelection.create(state.doc, beside.pos)) : null
  }
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return null

  if (event.key === 'Escape') {
    const open = openDiagram(state)
    return open ? caretAfter(state, open.to) : null
  }
  if (event.key === 'Enter') {
    if (!(selection instanceof NodeSelection) || !isDiagramNode(selection.node)) return null
    return state.tr.setSelection(caretIn(state, selection.from, selection.node, 'end'))
  }
  if (!(event.key in ARROWS)) return null
  const [direction, way] = ARROWS[/** @type {keyof typeof ARROWS} */ (event.key)]
  // Only from the edge of the line beside it: the browser can't put the
  // caret in text that is out of sight, and would pass the diagram over.
  if (!selection.empty || !view.endOfTextblock(way)) return null
  const beside = diagramBeside(state, direction)
  if (!beside) return null
  return state.tr.setSelection(
    caretIn(state, beside.pos, beside.node, direction > 0 ? 'start' : 'end')
  )
}

/**
 * Diagrams drawn, opened and shut.
 *
 * @returns {Plugin}
 */
export function diagramsPlugin() {
  return new Plugin({
    key: diagramKey,
    props: {
      nodeViews: {
        code_block: (node, view, getPos) =>
          isDiagramNode(node) ? new DiagramView(node, view, getPos) : new CodeView(node),
      },
      decorations(state) {
        const open = openDiagram(state)
        if (!open) return null
        return DecorationSet.create(state.doc, [
          Decoration.node(open.from, open.to, { class: 'diagram-open' }, { diagramOpen: true }),
        ])
      },
      handleKeyDown(view, event) {
        if (!view.editable) return false
        const tr = keyed(view, event)
        if (!tr) return false
        view.dispatch(tr.scrollIntoView())
        return true
      },
    },
  })
}
