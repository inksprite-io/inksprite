/**
 * @module ai/tools/web
 * @description The model's way to the web: a search, a page read, and a page
 * kept, through whichever service the writer set up (see web/).
 *
 * The same tools whatever the service, so they are described once and tuned
 * once, and switching service does not rename them in the middle of a chat.
 * A page reads like a document: markdown, capped as a document read is, and
 * read on from `next`. Both stay in the conversation, as every call does, so
 * a page read is there for the follow-up question.
 *
 * A page or a file worth more than the conversation is kept in the project by
 * `save_web_page`, as an import would keep it: a PDF as the PDF, where the
 * app can fetch it (web/keep.js). The writer is asked first, unless they said
 * not to be (`savesWithoutAsking`).
 */

export {
  WEB_GROUP,
  WEB_SEARCH,
  READ_WEB_PAGE,
  SAVE_WEB_PAGE,
  WEB_TIMEOUT_MS,
  SAVE_TIMEOUT_MS,
  webSearchOffered,
  webToolOffered,
} from './common.js'
export { webSearchDefinition, executeWebSearch } from './search.js'
export { readWebPageDefinition, executeReadWebPage } from './read.js'
export { saveWebPageDefinition, executeSaveWebPage } from './save.js'
