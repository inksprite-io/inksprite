/**
 * @module files
 * @description Files that are not prose — PDFs, images, whatever the writer
 * drops in — brought into the project as documents.
 *
 * A file is a document with `type: 'file'`. It has a place in the tree, a
 * title, a summary, and `content` like any other; what it also has is a media
 * type, a size, and its bytes, which live in their own table
 * (`stores/filesStore.js`) rather than on the row. Its `content` is the text
 * that could be read out of it when it was imported — a PDF's text, page by
 * page — and that is what lets the model read, search, pin and summarize a
 * paper through the tools it already has, on every model there is.
 *
 * - **pdf** - A PDF's text, page by page, extracted with pdf.js on demand
 * - **pdfFind** - Finding in a PDF's pages: a page's text as it is looked in,
 *   what a query finds there and which runs of the page's text it covers, and
 *   which page a match in the document's text is on
 * - **epub** - An epub's parts and chapters, split where its table of contents
 *   points, as markdown
 * - **html** - A web page's words for the model, and its article as markdown
 *   for the viewer
 * - **docx** - A Word file as markdown, which an import makes a document of,
 *   as it does a Google Doc, once it is known to open into no more than a
 *   Word file could
 * - **pictures** - Pictures that come inside what is imported, written into
 *   markdown as data URIs or held in a Word file: taken out with a marker
 *   where each was, then made the new document's own
 * - **inspect** - A file looked at: what it is, and what text is in it
 * - **icon** - What a document that is not a folder is drawn as wherever documents are
 *   listed: a page, or the kind of file it is
 * - **write** - A file written into the project as a document, bytes and all,
 *   and its text read out again on request
 * - **download** - The file handed back, named as it came in
 * - **exportDocument** - A project, a folder or a document as it would be
 *   published: its files and directories, each text as it stands
 * - **exportStamp** - The front matter on a document exported for another app,
 *   saying which document it came from, and taken off one brought back in
 * - **printPage** - A document as a printed page, in the editor's styles,
 *   which takes the app's place while it prints
 * - **batch** - Many files at once, each with the folders it came in: a
 *   folder chosen whole, or a drop from the desktop
 *
 * The editor panel shows a file as the file (`FileView.vue`: the picture,
 * the PDF, an epub's chapters or a web page's article, or "No preview
 * available") and its text on request, in the plain field, where it can be
 * corrected. A PDF's pages (`PdfView.vue`) have a find of their own, which
 * reads every page, and open where they were left while the app is open.
 *
 * Design: `.llm/files_design.md`.
 *
 * @example
 * import { inspectFile } from '@/files/inspect.js'
 * import { writeFile } from '@/files/write.js'
 *
 * const found = await inspectFile(file)
 * await writeFile(storyId, found, { parentId })
 */

export { extractPdf, pageMarker, pageText, joinPages } from './pdf.js'
export { extractEpub } from './epub.js'
export { inspectFile, mimeOf, titleOf, hasText, isStructured, sizeLabel } from './inspect.js'
export { textOfHtml, markdownOfHtml } from './html.js'
export { docxToMarkdown, isDocx, DOCX_MIME } from './docx.js'
export { takePictures, placePictures, measurePicture, markerFor } from './pictures.js'
export { exportEntries } from './exportDocument.js'
export { printPage } from './printPage.js'
export {
  gatherFiles,
  gatherDropped,
  listFiles,
  listDropped,
  withoutJunk,
  folderOf,
  carriesFiles,
  isJunk,
} from './batch.js'
export { writeFile, reextractFile } from './write.js'
