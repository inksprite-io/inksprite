/**
 * @module utils
 * @description Utility functions and helpers for the inksprite application.
 *
 * ## Utilities Overview
 *
 * ### Text Processing
 * - **formatters** - Text formatting utilities
 * - **markdown** - Markdown parsing and rendering
 * - **codeBlocks** - A code block's bar wherever one is drawn, the editor or rendered Markdown: the languages, Wrap lines for every block at once, and Copy
 * - **math** - TeX in markdown typeset with KaTeX, loaded the first time a formula needs it
 * - **tex** - Where a formula is in markdown, by the delimiters the chat and a document read
 * - **diagrams** - A code block in Mermaid drawn as a picture: Mermaid loaded the first time one is asked for, one drawing at a time, kept by its text and theme
 * - **diagramTheme** - How a diagram looks: its colours worked out from the page's ground and its words, in either theme
 * - **diagramSvg** - A drawing as Mermaid makes it, finished to be shown: its lines cut under the words on them, its size written on it
 * - **diagramGuard** - A diagram that stopped the app noted, and not drawn again
 * - **callouts** - A quote whose first line names a kind, `> [!note]`: its kinds, icons and titles, and whether it folds
 * - **diceTags** - The `<dice>` tag a reply writes for a term's dice, read strictly, written for `roll_dice`, and said aloud
 * - **diceDrawing** - Dice drawn as HTML: each die in its shape, a d6 with pips, any other a round token, only whole numbers
 * - **contents** - A document's contents as a list: headings or bookmarks set in under what holds them, no more of somebody else's file than is drawn, and which of them the reader is in as a view scrolls
 * - **partialJson** - The strings in JSON that has not finished arriving
 * - **plainCopy** - A deep copy of a row, as JSON would have it, without writing it out as JSON
 * - **wordCount** - Words in a document's markdown
 * - **lineDiff** - What changed between two texts line by line, as a patch's hunks, for a model that has the first
 * - **compareNames** - Names in the order a person expects, numbers by value
 * - **projectList** - The projects as listed for picking one: found by name, and in an order
 * - **documentList** - A project's documents as listed for opening one: by path, found by words of it, and in an order
 * - **siblingOrder** - The order a folder's children are shown in
 * - **trash** - How long the trash keeps what is in it, and which of a project's documents are there
 * - **versions** - When a document's version is due, and which go as they age
 * - **wordDiff** - Two texts as one, word by word: what both have and what only one has,
 *   for a plain document's versions
 *
 * ### AI Integration
 * - **oauth** - Signing in with OAuth (PKCE): the address the writer is sent to, and the code that comes back exchanged for a key
 *
 * ### Chat
 * - **turns** - Fold a chat's messages into the turns they were sent as
 * - **obfuscate** - A chat export with its words taken out, for sharing its shape (the Export obfuscated menu item, with Debug on)
 * - **focus** - Whether the writer is typing somewhere already
 * - **documentPath** - How a document is addressed: by its titles from the root down
 * - **ancestors** - The documents above a document, by a walk up the tree that stops where a loop would come round again
 * - **times** - Whether a value is a time a row can keep, up to the end of the year 9999, as a file's front matter can hold it
 * - **documentLinks** - Links from one document to another, written as Markdown files link to
 *   the files beside them, and followed back
 * - **linkUpdates** - The links a rename or a move would break, written again to where their
 *   documents are
 * - **pictures** - A document's own pictures as its text refers to them, `.images/<id>/<name>`,
 *   and where their bytes are kept
 * - **dataUrl** - What a `data:` address holds, as bytes
 * - **visibility** - What one chat sees of the project: hidden outright, and each chat's shows and hides
 * - **chatTitle** - What a chat is called before it has a name, and a title the model wrote, made plain
 *
 * ### Editor
 * - **tabs** - A panel's tabs, the editor's or the chat's: open, close, reopen the one closed last, put
 *   one at another place, the next one and the one at a place, and what a project remembers of them
 *
 * ### Browser
 * - **webkit** - Whether the page is running in WebKit, for what only WebKit does
 * - **touch** - Whether the writer is typing on a touch screen's keyboard, where Enter starts a new line
 *
 * ### Storage
 * - **localStorage** - LocalStorage wrapper with quota management
 * - **backup** - Build and validate backup files: the whole database, a chat, settings, and a project or a selection saved before
 * - **backupArchive** - A backup as a zip, its rows as JSON and each file's bytes an entry of its own
 * - **zipWriter** - A zip written a piece at a time, a backup's and an export's
 * - **tarWriter** - A tar written a piece at a time, an export handed to another app
 * - **settingsFile** - What a settings file holds, which of it the writer picked, and what importing one changes
 * - **settingsTree** - What Export settings offers, as a tree of boxes, and what the boxes ticked choose
 *
 * ## Usage Examples
 *
 * @example
 * // Word counting
 * import { countWords } from '@/utils/wordCount'
 * const wordCount = countWords(storyContent)
 *
 * @example
 * // Markdown rendering
 * import { renderMarkdown } from '@/utils/markdown'
 * const html = renderMarkdown(markdownText)
 */

// Re-export all utilities
export * from './formatters.js'
export * from './backup.js'
export * from './localStorage.js'
export * from './sessionStorage.js'
export * from './markdown.js'
export * from './wordCount.js'
export * from './turns.js'
export * from './focus.js'
export * from './documentPath.js'
export * from './ancestors.js'
export * from './times.js'
export * from './compareNames.js'
export * from './projectList.js'
export * from './siblingOrder.js'
export {
  isDocumentHref,
  fileNameOf,
  resolveLink,
  documentNamed,
  readableHref,
  hrefFor,
} from './documentLinks.js'
export { linkTargets, relinked } from './linkUpdates.js'
export * from './pictures.js'
export * from './dataUrl.js'
export * from './visibility.js'
