/**
 * @module editor
 * @description The document model and the editor's state: a closed schema,
 * the markdown that is its file format, and the `EditorState` a document
 * becomes while it is open.
 *
 * - **schema** - The nodes and marks a document can hold
 * - **markdown** - `parseMarkdown` and `serializeMarkdown`, the two directions
 *   of the file format; `settleMarkdown` for text from outside; `appendBlocks`
 *   for joining markdown to markdown
 * - **comments** - A comment on a passage: the markup, the helpers, the parser rules, and
 *   the entries a list shows. Its thread says whether it is open; a resolved
 *   one's marker stays in the text, and which markers show is `shownIn`
 * - **suggestions** - A suggested change: its markup and parser rules, a change
 *   laid out as one suggestion for each change in it, folded into the model's
 *   own where it touches them, where each is, and one accepted or rejected
 * - **suggestionText** - The same in markdown: whether a text holds any, the
 *   text as one reader sees it, and a model's text with its markup read as meant
 * - **comparison** - A version against the text now, laid out as a suggestion
 *   is, for the Versions dialog to show: what a restore would take out and
 *   bring back, and the version's own text to copy out of it
 * - **streaming** - Text the model is still writing into an append, drawn at
 *   the end of the document as it arrives by a widget, and written only when
 *   the call runs
 * - **commentDraft** - The passage a new comment is being written on in the
 *   Comments tab: a range in the state, mapped through every change and tinted
 * - **state** - `createEditorState`, the keys and typed shortcuts, and the
 *   `replaceContent` and `appendContent` transactions an outside writer asks for
 * - **search** - Find and replace: the matches as a plugin's state, drawn as
 *   decorations, and the commands that move between and replace them; and
 *   the pattern every find looks through, which a straight quote, a hyphen
 *   or a letter without its accent finds the others by (`patternFor`)
 * - **spelling** - What the spelling checker found, drawn under the text, and
 *   the commands its menu runs; see `spelling/`
 * - **clipboard** - The selection as markdown, markdown pasted as what it
 *   stands for, the clipboard read for a Paste from the editor's menu, and
 *   what a copy writes: comments and suggestions as spans that show nothing
 *   anywhere else (`clipboardSerializer`)
 * - **insert** - A table, a horizontal rule or a code block put in from the
 *   editor's menu, where it is otherwise only typed
 * - **plainSearch** - The same for a plain document, in the CodeMirror view it
 *   is shown in; loaded with that view, so not exported here
 * - **projectSearch** - Find across a project: every document with the query,
 *   each match on its line, counted as the document's own find counts them
 * - **plainMacros** - A card's `{{char}}`, `{{user}}` and the rest picked out
 *   in that view; loaded with it too
 * - **size** - `laysOut`, whether a document is short enough for the editor
 *   to lay out, which decides how a long import comes in
 * - **tables** - A table made by typing its header row, the keys in and
 *   around one as Google Docs has them, a selection that takes a table whole,
 *   rows and columns added, moved, copied, deleted and aligned from the menu,
 *   columns as wide as their words need (a node view that measures them),
 *   and pasting into a cell
 * - **lists** - Backspace and Delete at a list's edges, as Google Docs has
 *   them: a bullet taken out of its lists to the margin, and the lines either
 *   side of a list's edge joined
 * - **edges** - Where blocks meet, for the keys at the edges of lists and
 *   tables, and the line put beside a code block or a table that has none
 * - **links** - Making, changing, removing and opening links: the commands,
 *   and a view plugin for Mod-K, Mod-click and a pasted link
 * - **linkPicker** - `[[` and a name in a paragraph, for a link to another document or a
 *   heading: the list under the caret, narrowed as the name is typed, Enter putting the link in
 *   and Tab filling in the name
 * - **pictures** - Pictures in the text: a node view that draws one from
 *   what the editor component says its path is, a picture from the web as a
 *   placeholder that fetches nothing, figures, and the object URLs the bytes
 *   are shown on
 * - **formulas** - TeX typeset where it stands, opened as it is written in a
 *   field in its place, typed as `$x^2$` or `$$`, and put in from the menu
 * - **codeBlocks** - A code block's view: the bar across its top (its
 *   language a menu, Wrap lines and Copy; see `utils/codeBlocks`), three
 *   backticks that make one with a line beside it, and the arrow keys,
 *   Backspace and Delete that leave one or make it a line of text
 * - **diagrams** - A code block in Mermaid drawn where it stands, its text
 *   under it while the caret is in it, and the keys and commands that open,
 *   select and delete one
 * - **headings** - A document's headings in order, for its contents and
 *   for a link to one
 * - **format** - What the formatting buttons over a selection offer: its
 *   marks, its blocks' style, quoted or listed, and the commands that change
 *   them
 * - **marks** - `markAround`, the run of a mark around a position, for the
 *   link or the comment the caret is in
 * - **shortcuts** - The keys and typed shortcuts as the writer is shown them,
 *   on Mod-/, spelled for their keyboard
 *
 * `Document.content` is markdown. While a document is open — in a tab, with
 * or without a view over it — its `EditorState` is the truth and the store's
 * copy is a projection of it, serialized on a debounce (see
 * `composables/useEditor`); closed, the store's markdown is the truth. A
 * plain document (`Document.plain`) never becomes an `EditorState`: its text
 * is the truth while open and is stored as typed, so a prompt keeps whatever
 * the schema could not hold, and an import too long to lay out comes in as
 * one. The AI tools read and write it as it is; the v13 migration produced
 * it from the HTML that came before. Design: `.llm/markdown_library_design.md`.
 *
 * @example
 * import { parseMarkdown, serializeMarkdown } from '@/editor/markdown'
 * const doc = parseMarkdown('# Chapter One\n\nIt was a dark night.')
 * serializeMarkdown(doc) // '# Chapter One\n\nIt was a dark night.'
 */

export { schema, NODE_NAMES, MARK_NAMES } from './schema.js'
export { parseMarkdown, serializeMarkdown, settleMarkdown, appendBlocks } from './markdown.js'
export {
  createEditorState,
  replaceContent,
  replaceChanged,
  editsTo,
  appendContent,
  isEmptyDocument,
} from './state.js'
export { find, findAt, findNext, replaceCurrent, replaceAll, searchOf } from './search.js'
export { searchProject } from './projectSearch.js'
export { spellingKey, lintAt, replaceWith, forgetWord } from './spelling.js'
export {
  selectionMarkdown,
  clipboardSerializer,
  markdownSlice,
  pasteMarkdown,
  readClipboard,
} from './clipboard.js'
export { insertTable, insertRule, insertCodeBlock } from './insert.js'
export { LAYOUT_LIMIT, laysOut } from './size.js'
export {
  pictures,
  figuresPlugin,
  insertPictures,
  takePictureUrl,
  givePictureUrl,
} from './pictures.js'
