/**
 * @module ai/tools/web/save
 * @description `save_web_page`: a page or a file from the web kept in the project.
 */

import { defineTool } from '../defined.js'
import { folderToKeepIn, keptFrom, pathInProject } from '../documents/index.js'
import { describeRefusal } from '@/web/answers.js'
import { readingAllowed, serviceInUse } from '@/web/config.js'
import { isLocalAddress, webAddress } from '@/web/addresses.js'
import { fetchToKeep } from '@/web/keep.js'
import { savedPage } from '@/mcp/saved.js'
import { isDesktop } from '@/platform/desktop.js'
import { mimeOf, UNKNOWN_MIME } from '@/files/inspect.js'
import { useCardImport } from '@/composables/useCardImport.js'
import { useDocuments } from '@/composables/useDocuments.js'
import { useDocumentsStore } from '@/stores/documentsStore.js'
import { LOCAL_OFF, SAVE_TIMEOUT_MS, SAVE_WEB_PAGE, whereverAllowed } from './common.js'

export const saveWebPageDefinition = defineTool('tools/web/save', SAVE_WEB_PAGE, {
  type: 'object',
  properties: {
    url: {
      type: 'string',
    },
    folder: {
      type: 'string',
    },
    title: {
      type: 'string',
    },
  },
  required: ['url'],
})

/**
 * Whether an address names a file rather than a page, by its extension: a
 * PDF kept in a browser is kept as its text, and the answer says so.
 *
 * @param {string} url
 * @returns {boolean}
 */
function namesFile(url) {
  const type = mimeOf(new URL(url).pathname, '')
  return type !== UNKNOWN_MIME && !/html/.test(type)
}

/**
 * Keep a page, or a file, in the project.
 *
 * A file goes in as an import would take it: a PDF with its text read out, a
 * Word file as a document, converted on import when the writer has that on.
 * A page goes in as Save to project keeps one, its address and the day in
 * its first line. Both keep the address on the row (`url`), so the same
 * address is not kept twice.
 *
 * Not on the turn's record of changes, so going back past the turn does not
 * take it out: the writer allowed it into the project, or said to allow
 * every one, and it is theirs.
 *
 * @param {{url?: string, folder?: string, title?: string}} args
 * @param {import('../registry.js').ToolContext} [context]
 * @returns {Promise<object>}
 */
export async function executeSaveWebPage(args, context) {
  const url = webAddress(args?.url)
  if (!url) {
    return { error: 'Give the full address of the page or the file, starting http:// or https://.' }
  }
  if (readingAllowed().localOff && isLocalAddress(url)) return LOCAL_OFF
  if (!context?.storyId) return { error: 'No story context available' }
  const already = await keptFrom(context, url)
  if (already !== null) return { path: already, note: 'This is in the project already.' }
  const folder = await folderToKeepIn(context, args?.folder)
  if ('error' in folder) return folder

  const signal = context.signal
  let keepable
  try {
    keepable = await whereverAllowed(context, url, home =>
      fetchToKeep(url, { signal, timeout: SAVE_TIMEOUT_MS, home })
    )
  } catch (error) {
    if (signal?.aborted) throw error
    return { error: describeRefusal(serviceInUse()?.service.name || 'The site', error) }
  }

  const title = typeof args?.title === 'string' ? args.title.trim() : ''
  let id
  try {
    if ('file' in keepable) {
      const importer = useCardImport(context.storyId)
      const found = await importer.inspect(keepable.file, { cards: false })
      if (title) {
        found.title = title
        if (found.shape === 'file') found.value = { ...found.value, title }
      }
      id = (await importer.write(found, { parentId: folder.id })).folderId
      useDocumentsStore().updateDocument(id, { url })
    } else {
      const { page } = keepable
      id = useDocuments(context.storyId).createTextDocument(
        folder.id,
        title || page.title || new URL(url).hostname,
        savedPage(url, page.text),
        { url }
      ).id
    }
  } catch (error) {
    return { error: `${url} couldn’t be kept: ${error instanceof Error ? error.message : error}` }
  }

  const asText = 'page' in keepable && keepable.read && !isDesktop() && namesFile(url)
  return {
    saved: true,
    path: await pathInProject(context, id),
    kept: 'file' in keepable ? 'file' : 'text',
    ...(asText
      ? { note: 'Kept as its text: a browser can’t fetch the file itself. The desktop app can.' }
      : {}),
  }
}
