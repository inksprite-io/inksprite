/**
 * @module ai/tools/dice
 * @description The model's dice: `roll_dice`, the same roll as the writer's
 * `/roll`, read the same way. It answers with the roll itself — its working,
 * the dice by kind, those that count if any were dropped, and the total — where
 * `/roll` writes the same working as lines in the writer's turn. See
 * `DiceRoll` and `workingOf` in ./dice.js.
 *
 * `min()` and `max()` still roll, but the description leaves them out, so the
 * model has one way to write advantage.
 */

import { defineTool } from '../defined.js'
import { writeDiceTag } from '@/utils/diceTags.js'
import { diceOf, rollDice, workingOf, workingText } from './dice.js'

/**
 * Tool definition in OpenAI format
 * @type {import('../registry.js').ToolDefinition}
 */
export const diceToolDefinition = defineTool('tools/rpg/roll', 'roll_dice', {
  type: 'object',
  properties: {
    dice: {
      type: 'string',
    },
  },
  required: ['dice'],
})

/**
 * Execute the dice roll tool
 *
 * The working goes in beside the dice, for what the dice by kind can't say:
 * which term threw which. And a tag for each term, which the chat draws as
 * its dice wherever a reply puts it (`utils/diceTags.js`), so that a model
 * showing its roll copies no number by hand.
 *
 * @param {{dice: string}} args - Tool arguments
 * @returns {Promise<import('./index.js').DiceRoll & {working?: string, tags: string[]}|{error: string}>}
 */
export async function executeDiceTool(args) {
  const rolled = rollDice(args.dice)
  if ('error' in rolled) return rolled

  const { total, ...rest } = rolled
  const working = workingText(workingOf(rolled))
  const tags = diceOf(rolled).map(writeDiceTag)
  return { ...rest, ...(working && { working }), tags, total }
}
