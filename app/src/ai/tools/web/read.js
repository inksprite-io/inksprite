/**
 * @module ai/tools/web/read
 * @description `read_web_page`: a page read, a slice at a time.
 */

import { defineTool } from '../defined.js'
import { sliceAt } from '../slices.js'
import { describeRefusal } from '@/web/answers.js'
import { readerInUse, readingAllowed } from '@/web/config.js'
import { isLocalAddress, webAddress } from '@/web/addresses.js'
import { readPage } from '@/web/pages.js'
import { LOCAL_OFF, NOT_SET_UP, READ_WEB_PAGE, WEB_TIMEOUT_MS, whereverAllowed } from './common.js'

export const readWebPageDefinition = defineTool('tools/web/read', READ_WEB_PAGE, {
  type: 'object',
  properties: {
    url: { type: 'string' },
    from: {
      type: 'number',
    },
  },
  required: ['url'],
})

/**
 * Read a web page, or the slice of it from `from`.
 *
 * @param {{url?: string, from?: number}} args
 * @param {import('../registry.js').ToolContext} [context]
 * @returns {Promise<object>}
 */
export async function executeReadWebPage(args, context) {
  const url = webAddress(args?.url)
  if (!url) return { error: 'Give the page’s full address, starting http:// or https://.' }
  if (readingAllowed().localOff && isLocalAddress(url)) return LOCAL_OFF
  const service = readerInUse()
  if (!service) return NOT_SET_UP
  const { key } = service
  const signal = context?.signal
  try {
    const page = await whereverAllowed(context, url, home =>
      readPage(service, url, { key, signal, timeout: WEB_TIMEOUT_MS, home })
    )
    if (!page.text.trim()) return { error: `${service.name} found nothing to read at ${url}.` }
    const slice = sliceAt(page.text, Number(args?.from) || 0)
    return {
      url,
      ...(page.title ? { title: page.title } : {}),
      ...(page.published ? { published: page.published } : {}),
      from: slice.from,
      to: slice.to,
      length: slice.length,
      next: slice.next,
      ...(slice.next === null ? { note: 'This is the end of the page.' } : {}),
      content: slice.text,
    }
  } catch (error) {
    if (signal?.aborted) throw error
    return { error: describeRefusal(service.name, error, { limited: service.limited }) }
  }
}
