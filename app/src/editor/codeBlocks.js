/**
 * @module editor/codeBlocks
 * @description A code block in the editor: how one is drawn, and how the
 * caret gets out of one.
 *
 * It is drawn with a bar across its top (`utils/codeBlocks.js`): its
 * language, a menu here, and its buttons, Wrap lines and Copy. The bar is no
 * part of the text: the caret can't go into it, Tab passes it by, and
 * pressing a button leaves the selection and the focus where they were.
 * Choosing a language writes it after the block's fence, in place of the one
 * there.
 *
 * A block's text takes every key typed in it, Enter among them, so there has
 * to be a line of normal text on either side to go to:
 *
 * - One made by typing three backticks, or from the Insert menu, gets an
 *   empty line before it and one after it, wherever there is no text on that
 *   side to move to (`withLinesBeside` in `editor/edges`), as a table does.
 * - Those lines are nothing Markdown keeps, so a block that begins or ends a
 *   document is met again without them. An arrow key pressed against the end
 *   of such a block makes the line and goes to it (`leaveCode`), and so does
 *   a click in the page above or below it (`edgeLines`).
 * - Backspace or Delete in a block with nothing in it makes it a line of
 *   normal text (`clearEmptyCode`), where they would otherwise do nothing in
 *   a block that begins a document.
 *
 * A diagram is a code block too (`editor/diagrams.js`), drawn its own way,
 * and these keys and clicks are the same for one whose text is open.
 */

/* global Node */
import { InputRule } from 'prosemirror-inputrules'
import {
  LANGUAGES,
  codeButtons,
  languageLabel,
  languageNamed,
  languageOf,
  languageValue,
  withLanguage,
} from '@/utils/codeBlocks.js'
import { isDiagram } from '@/utils/diagrams.js'
import { schema } from './schema.js'
import { lineAt, takesLine, textBeside, withLinesBeside } from './edges.js'

/** @typedef {import('prosemirror-model').Node} ProseNode */
/** @typedef {import('prosemirror-model').ResolvedPos} ResolvedPos */
/** @typedef {import('prosemirror-state').EditorState} EditorState */
/** @typedef {import('prosemirror-state').Transaction} Transaction */
/** @typedef {import('prosemirror-state').Command} Command */
/** @typedef {import('prosemirror-view').EditorView} EditorView */

const { code_block, paragraph } = schema.nodes

/**
 * One of a menu's choices.
 *
 * @param {string} label
 * @param {string} value
 */
function choice(label, value) {
  const option = document.createElement('option')
  option.value = value
  option.textContent = label
  return option
}

/**
 * A code block that is no diagram: its bar, then its text.
 */
export class CodeBlockView {
  /**
   * @param {ProseNode} node
   * @param {EditorView} view
   * @param {() => number|undefined} getPos
   */
  constructor(node, view, getPos) {
    this.node = node
    this.view = view
    this.getPos = getPos
    /** The language the menu was last made for, which decides what it lists. */
    /** @type {string|null} */
    this.listed = null

    this.dom = document.createElement('pre')
    this.bar = this.dom.appendChild(document.createElement('div'))
    this.bar.className = 'code-bar'
    this.bar.contentEditable = 'false'

    // The language's name and a chevron, with the menu itself laid over
    // them unseen: a menu shown is as wide as the longest name it lists.
    const picker = this.bar.appendChild(document.createElement('label'))
    picker.className = 'code-language'
    this.named = picker.appendChild(document.createElement('span'))
    picker.appendChild(document.createElement('i')).className = 'pi pi-chevron-down'
    this.language = picker.appendChild(document.createElement('select'))
    this.language.setAttribute('aria-label', 'Language')
    this.language.tabIndex = -1

    this.bar.insertAdjacentHTML('beforeend', codeButtons())
    for (const button of this.bar.querySelectorAll('button')) button.tabIndex = -1

    // A press on a button is the button's alone. The menu has to be let
    // open, and takes the focus while it is.
    this.bar.addEventListener('mousedown', event => {
      if (event.target !== this.language) event.preventDefault()
    })
    this.language.addEventListener('change', () => this.choose(this.language.value))

    this.contentDOM = this.dom.appendChild(document.createElement('code'))
    this.show(node)
  }

  /**
   * The block as its node now has it: what follows its fence, and its
   * language in the menu.
   *
   * @param {ProseNode} node
   */
  show(node) {
    this.node = node
    if (node.attrs.params) this.dom.setAttribute('data-params', node.attrs.params)
    else this.dom.removeAttribute('data-params')

    const written = languageOf(node.attrs.params)
    const value = languageValue(written)
    if (value !== this.listed) {
      // A language the menu doesn't offer is listed as it was written.
      const own = value && !languageNamed(value) ? [choice(value, value)] : []
      this.language.replaceChildren(
        choice(languageLabel(''), ''),
        ...own,
        ...LANGUAGES.map(({ tag, label }) => choice(label, tag))
      )
      this.listed = value
    }
    this.language.value = value
    this.language.disabled = !this.view.editable
    this.named.textContent = this.language.selectedOptions[0]?.textContent ?? ''
  }

  /**
   * Put the block in the language chosen, and the caret back in the text.
   *
   * @param {string} tag - Empty for no language
   */
  choose(tag) {
    const pos = this.getPos()
    if (pos !== undefined && tag !== this.listed) {
      const params = withLanguage(this.node.attrs.params, tag)
      this.view.dispatch(
        this.view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, params })
      )
    }
    this.view.focus()
  }

  /** @param {ProseNode} node */
  update(node) {
    // One that has become a diagram is drawn anew, as one.
    if (node.type !== code_block || isDiagram(node.attrs.params)) return false
    this.show(node)
    return true
  }

  /** @param {Event} event */
  stopEvent(event) {
    return event.target instanceof Node && this.bar.contains(event.target)
  }

  /**
   * What changes in the bar is the bar's own, and so is the class Wrap lines
   * puts on the block: neither is anything the text is read from again.
   *
   * @param {import('prosemirror-view').ViewMutationRecord} mutation
   */
  ignoreMutation(mutation) {
    if (mutation.type === 'attributes' && mutation.target === this.dom) return true
    return this.bar.contains(mutation.target)
  }
}

/**
 * Where the caret is, if it is a caret in a code block.
 *
 * @param {EditorState} state
 * @returns {ResolvedPos|null}
 */
function caretInCode(state) {
  const { $from, empty } = state.selection
  return empty && $from.parent.type === code_block ? $from : null
}

/**
 * Three backticks on a line of their own make it a code block, with a line
 * to leave it by where there is none.
 *
 * @type {InputRule}
 */
export const codeBlockRule = new InputRule(/^```$/, (state, _match, start, end) => {
  const $start = state.doc.resolve(start)
  const index = $start.index(-1)
  if (!$start.node(-1).canReplaceWith(index, index + 1, code_block)) return null
  const tr = state.tr.delete(start, end).setBlockType(start, start, code_block)
  return withLinesBeside(tr, $start.before())
})

/**
 * Backspace or Delete in a code block with nothing in it: it becomes a line
 * of normal text, as the line it was made from.
 *
 * @type {Command}
 */
export const clearEmptyCode = (state, dispatch) => {
  const $caret = caretInCode(state)
  if (!$caret || $caret.parent.content.size > 0) return false
  if (dispatch) dispatch(state.tr.setNodeMarkup($caret.before(), paragraph).scrollIntoView())
  return true
}

/** The arrow keys, by which way each goes in the document and how the view knows its edge. */
const WAYS = /** @type {const} */ ({
  up: -1,
  left: -1,
  down: 1,
  right: 1,
})

/**
 * Whether an arrow key pressed where the caret is would take it out of its
 * block. The view knows the lines as they are wrapped; without one, they are
 * the lines as written.
 *
 * @param {ResolvedPos} $caret
 * @param {keyof typeof WAYS} way
 * @param {EditorView} [view]
 */
function atEdge($caret, way, view) {
  const offset = $caret.parentOffset
  if (way === 'left') return offset === 0
  if (way === 'right') return offset === $caret.parent.content.size
  if (view) return view.endOfTextblock(way)
  const text = $caret.parent.textContent
  return way === 'up' ? !text.slice(0, offset).includes('\n') : !text.slice(offset).includes('\n')
}

/**
 * An arrow key pressed against the end of a code block that has no text to
 * go to on that side: a line of normal text is made there, and the caret
 * goes to it. Where there is text, the key is the browser's own.
 *
 * @param {keyof typeof WAYS} way
 * @returns {Command}
 */
export const leaveCode = way => (state, dispatch, view) => {
  const $caret = caretInCode(state)
  if (!$caret || !atEdge($caret, way, view)) return false
  const direction = WAYS[way]
  const $edge = state.doc.resolve(direction > 0 ? $caret.after() : $caret.before())
  if (textBeside($edge, direction) || !takesLine($edge)) return false
  if (dispatch) dispatch(lineAt(state, $edge.pos).scrollIntoView())
  return true
}
