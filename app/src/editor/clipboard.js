/**
 * @module editor/clipboard
 * @description The clipboard as the editor's menu reaches it, beside the keys:
 * the selection as markdown, markdown pasted as what it stands for, and the
 * clipboard read for a Paste chosen from the menu.
 *
 * Cut, Copy and the keys' Paste are the editor's own: the view writes and
 * reads the clipboard in its copy and paste events, with the document's
 * formatting as HTML, but for its comments and suggestions, which go as
 * spans that show nothing in another app (`clipboardSerializer`). A paste
 * chosen from a menu has no paste event, so the clipboard is read instead,
 * which a browser may ask the writer to allow.
 */

import { DOMSerializer, Slice } from 'prosemirror-model'
import { keepMarkers } from './comments.js'
import { parseMarkdown, serializeMarkdown } from './markdown.js'

/**
 * @typedef {import('prosemirror-state').EditorState} EditorState
 * @typedef {import('prosemirror-state').Command} Command
 */

/**
 * The selection as markdown, as Copy as Markdown puts it on the clipboard.
 * What markdown can't hold alone, such as a few cells of a table, is its text.
 * Without its comments and suggestions, as every copy is: their markup
 * means nothing anywhere else. The words stay as they are shown, both what
 * a suggestion would take out and what it would put in.
 *
 * @param {EditorState} state
 * @returns {string}
 */
export function selectionMarkdown(state) {
  const { from, to } = state.selection
  const { content } = keepMarkers(state.selection.content(), () => false)
  const doc = state.schema.topNodeType.createAndFill(null, content)
  return doc ? serializeMarkdown(doc).trim() : state.doc.textBetween(from, to, '\n\n')
}

/**
 * What a copy, a cut or a drag puts on the clipboard: the document's own
 * HTML, but for a comment's mark and a suggestion's two halves, each
 * written as a span that names it and shows nothing. Pasted into anything
 * else, the words come plain, where a `mark`, an `ins` or a `del` would
 * come highlighted, underlined or struck through. Pasted here they are its
 * marks still (`schema.js` reads them), for the paste to keep or take off
 * by its own rule: a cut and paste moves a comment with its words.
 *
 * A block a suggestion puts in or takes out whole is a `div` either way.
 *
 * @param {import('prosemirror-model').Schema} schema
 * @returns {DOMSerializer}
 */
export function clipboardSerializer(schema) {
  const own = DOMSerializer.fromSchema(schema)
  /**
   * @param {'insertion'|'deletion'} name
   * @param {'ins'|'del'} half
   * @returns {(mark: import('prosemirror-model').Mark, inline: boolean) => import('prosemirror-model').DOMOutputSpec}
   */
  const half = (name, half) => (mark, inline) =>
    inline
      ? ['span', { 'data-suggestion-id': mark.attrs.id, 'data-suggestion': half }, 0]
      : own.marks[name](mark, inline)
  return new DOMSerializer(own.nodes, {
    ...own.marks,
    comment: mark => ['span', { 'data-comment-id': mark.attrs.id }, 0],
    insertion: half('insertion', 'ins'),
    deletion: half('deletion', 'del'),
  })
}

/**
 * Markdown as a slice to paste. Its first and last blocks are open, so one
 * paragraph of it joins the line it lands in, as pasted text would.
 *
 * @param {string} markdown
 * @returns {Slice}
 */
export const markdownSlice = markdown => Slice.maxOpen(parseMarkdown(markdown).content)

/**
 * Put markdown in place of the selection, as what it stands for.
 *
 * @param {string} markdown
 * @returns {Command}
 */
export const pasteMarkdown = markdown => (state, dispatch) => {
  if (!markdown.trim()) return false
  if (dispatch) dispatch(state.tr.replaceSelection(markdownSlice(markdown)).scrollIntoView())
  return true
}

/**
 * What the clipboard holds: its HTML, if any, its text, and its pictures, a
 * screenshot's say.
 *
 * @typedef {Object} ClipboardContents
 * @property {string} html
 * @property {string} text
 * @property {Blob[]} pictures
 */

/**
 * Read the clipboard, HTML, text and pictures. Chrome cleans HTML read this
 * way unless asked not to, which would take the marks the editor reads its
 * own copies by; a browser that doesn't know the option ignores it.
 *
 * @param {{ read: (options?: { unsanitized?: string[] }) => Promise<ClipboardItem[]> }} [clipboard]
 * @returns {Promise<ClipboardContents>}
 */
export async function readClipboard(clipboard = navigator.clipboard) {
  const items = await clipboard.read({ unsanitized: ['text/html'] })
  /** @param {string} type */
  const read = async type => {
    const item = items.find(one => one.types.includes(type))
    return item ? (await item.getType(type)).text() : ''
  }
  /** @type {Blob[]} */
  const pictures = []
  for (const item of items) {
    const type = item.types.find(one => one.startsWith('image/'))
    if (type) pictures.push(await item.getType(type))
  }
  return { html: await read('text/html'), text: await read('text/plain'), pictures }
}
