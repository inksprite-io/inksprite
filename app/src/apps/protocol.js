/**
 * @module apps/protocol
 * @description What a connected app asks, answered: MCP's requests, as far
 * as tools go. The desktop app's native side is the door
 * (`app/electron/src/appServer.js`): it knows who is asking, and hands the
 * request here whole, as the app sent it.
 *
 * There are four to answer: `initialize`, `ping`, `tools/list` and
 * `tools/call`. No resources, prompts or sampling, no stream and no session:
 * a connection is told apart by its token alone, which the door has checked.
 * And one the door asks of its own, which it refuses an app: a file an app
 * sent, to take (`IMPORT_METHOD`, `./imports.js`).
 */

import { forConnection, promptText } from '@/ai/prompts/text.js'
import { receivedFor } from './imports.js'
import { callTool, toolsFor } from './tools.js'

/** @typedef {import('@/platform/apps.js').AskingApp} AskingApp */
/** @typedef {import('@/platform/apps.js').AppAnswer} AppAnswer */

/**
 * The versions of the protocol spoken, the newest first: those that have
 * HTTP as it is served here.
 */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']

/**
 * What the door asks as a file an app sent comes: take it, and say what it
 * became. The door's own, as `IMPORT_METHOD` in `electron/src/appServer.js`.
 */
export const IMPORT_METHOD = 'inksprite/import'

/** JSON-RPC's codes. */
const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602

/**
 * What an app's model is told as it connects: what a chat's model would have
 * from the project block and its prompt, as far as the connection goes. And
 * that what it reads here is text, some of it kept from the web, and not
 * what its user asks of it: the app's model has a shell, which inksprite
 * cannot fence.
 *
 * @param {AskingApp} app
 * @returns {string}
 */
export function instructionsFor(app) {
  return forConnection(promptText('apps/instructions'), !app.readOnly)
}

/**
 * @param {unknown} id
 * @param {object} result
 */
const result = (id, result) => ({ response: { jsonrpc: '2.0', id, result } })

/**
 * @param {unknown} id
 * @param {number} code
 * @param {string} message
 */
const failure = (id, code, message) => ({
  response: { jsonrpc: '2.0', id, error: { code, message } },
})

/**
 * Answer a request an app made.
 *
 * @param {any} message - The request: a method, an id, and what it asks
 * @param {{app: AskingApp, signal: AbortSignal}} asking
 * @returns {Promise<AppAnswer>} The answer to send back, or that another
 *   window is to be asked: the one that has the project the call is in
 */
export async function answerRequest(message, { app, signal }) {
  const { id, method, params } = message
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion
      return result(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'inksprite', version: import.meta.env.VITE_APP_VERSION || 'dev' },
        instructions: instructionsFor(app),
      })
    }
    case 'ping':
      return result(id, {})
    case 'tools/list':
      return result(id, { tools: toolsFor(app) })
    case 'tools/call': {
      const name = params?.name
      if (typeof name !== 'string' || !toolsFor(app).some(tool => tool.name === name)) {
        return failure(id, INVALID_PARAMS, `Unknown tool: ${String(name)}`)
      }
      const args = params?.arguments
      const called = await callTool(
        app,
        name,
        args && typeof args === 'object' && !Array.isArray(args) ? args : {},
        signal
      )
      return 'pass' in called ? called : result(id, called.result)
    }
    case IMPORT_METHOD: {
      const taken = await receivedFor(app, params ?? {}, signal)
      return 'pass' in taken ? taken : result(id, taken.answer)
    }
    default:
      return failure(id, METHOD_NOT_FOUND, `Method not found: ${String(method)}`)
  }
}
