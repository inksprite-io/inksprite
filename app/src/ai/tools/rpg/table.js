/**
 * @module ai/tools/rpg/table
 * @description `roll_table`: one of a list of options, picked at random.
 */

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */

// ----------------------------------------------------------------------------
// roll_table
// ----------------------------------------------------------------------------

/**
 * Guard against a table so long it is obviously a mistake — a model looping on
 * generation, say — rather than a real one a GM would write.
 */
export const MAX_TABLE_OPTIONS = 100

/** @type {ToolDefinition} */
export const rollTableDefinition = defineTool('tools/rpg/table', 'roll_table', {
  type: 'object',
  properties: {
    options: {
      type: 'array',
      items: { type: 'string' },
    },
    table_name: {
      type: 'string',
    },
  },
  required: ['options'],
})

/**
 * @param {{ options?: string[], table_name?: string }} args
 * @returns {Promise<{table_name?: string, options_count?: number, roll?: number, result?: string, error?: string}>}
 */
export async function executeRollTable(args) {
  const options = Array.isArray(args?.options)
    ? args.options.filter(o => typeof o === 'string' && o.trim()).map(o => o.trim())
    : []

  if (options.length === 0) {
    return { error: 'roll_table needs a non-empty list of string options.' }
  }
  if (options.length > MAX_TABLE_OPTIONS) {
    return { error: `roll_table accepts at most ${MAX_TABLE_OPTIONS} options.` }
  }

  const index = Math.floor(Math.random() * options.length)

  return {
    ...(args.table_name ? { table_name: args.table_name } : {}),
    options_count: options.length,
    // 1-based so it reads like a table roll rather than an array index.
    roll: index + 1,
    result: options[index],
  }
}
import { defineTool } from '../defined.js'
