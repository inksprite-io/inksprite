/**
 * @module ai/tools/web/search
 * @description `web_search`: the web searched through the service the writer set up.
 */

import { defineTool } from '../defined.js'
import { describeRefusal } from '@/web/answers.js'
import { serviceInUse } from '@/web/config.js'
import { NOT_SET_UP, WEB_SEARCH, WEB_TIMEOUT_MS } from './common.js'

export const webSearchDefinition = defineTool('tools/web/search', WEB_SEARCH, {
  type: 'object',
  properties: {
    query: {
      type: 'string',
    },
  },
  required: ['query'],
})

/**
 * Search the web.
 *
 * @param {{query?: string}} args
 * @param {import('../registry.js').ToolContext} [context]
 * @returns {Promise<object>}
 */
export async function executeWebSearch(args, context) {
  const query = String(args?.query || '').trim()
  if (!query) return { error: 'Say what to search for: `query`.' }
  const using = serviceInUse()
  if (!using) return NOT_SET_UP
  const { service, key } = using
  const signal = context?.signal
  try {
    const answer = await service.search(query, { key, signal, timeout: WEB_TIMEOUT_MS })
    if ('results' in answer && answer.results.length === 0) {
      return { query, results: [], note: 'Nothing found. Try other words.' }
    }
    return { query, ...answer }
  } catch (error) {
    if (signal?.aborted) throw error
    return { error: describeRefusal(service.name, error, { limited: service.limited }) }
  }
}
