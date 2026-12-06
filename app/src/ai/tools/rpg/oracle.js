/**
 * @module ai/tools/rpg/oracle
 * @description `oracle`: a yes-or-no question asked of the dice, at a likelihood.
 */

import { defineTool } from '../defined.js'
import { LIKELIHOOD_KEYS, LIKELIHOOD_TARGETS, interpretRoll, rollD100 } from './dice.js'

/** @typedef {import('../registry.js').ToolDefinition} ToolDefinition */

// ----------------------------------------------------------------------------
// oracle
// ----------------------------------------------------------------------------

/** @type {ToolDefinition} */
export const oracleDefinition = defineTool('tools/rpg/oracle', 'oracle', {
  type: 'object',
  properties: {
    question: {
      type: 'string',
    },
    likelihood: {
      type: 'string',
      enum: LIKELIHOOD_KEYS,
    },
  },
  required: ['question', 'likelihood'],
})

/**
 * The answer, and nothing else.
 *
 * A string rather than an object, because there is one thing to say and the
 * fiction can use all four values as written. What it used to return — the
 * question echoed back, the bucket, the target, the raw d100 — was the working
 * rather than the answer, and a model given the working narrates it: the
 * player hears about a 73 against a target of 65.
 *
 * @param {{ question: string, likelihood: string }} args
 * @returns {Promise<'yes'|'no'|'exceptional yes'|'exceptional no'|{error: string}>}
 */
export async function executeOracle(args) {
  const target = LIKELIHOOD_TARGETS[args.likelihood]
  if (target === undefined) {
    return {
      error: `Unknown likelihood "${args.likelihood}". Use one of: ${LIKELIHOOD_KEYS.join(', ')}.`,
    }
  }

  const { result, exceptional } = interpretRoll(rollD100(), target)
  return exceptional ? `exceptional ${result}` : result
}
