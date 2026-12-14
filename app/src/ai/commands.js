/**
 * @module ai/commands
 * @description Slash commands: a tool the writer runs themselves.
 *
 * The oracle answers a question about the fiction, and until now only the model
 * could ask it. But the writer is at the table too, and half of what they want
 * settled is settled before there is anything to say — is the door locked, does
 * the guard hear it, does the rope hold — three rolls that shape the turn they
 * are about to type. Asking the model to ask on their behalf costs a whole turn
 * of narration to get one word back.
 *
 * So a command runs the tool here, with no inference at all, and what comes
 * back is written into the conversation as something already established. The
 * model reads it under the tag of whatever answered — `<oracle>` around the
 * question and the answer — and nothing about how the answer was reached. The
 * message itself holds only the answer; the tag goes on in ai/context/build.js,
 * which is what lets a command that does consult stream into its message the
 * way any other turn does.
 *
 * The working stays out: not the die, not the target. That is the same rule
 * `executeOracle` already follows for the model's own calls, and for the same
 * reason — a model handed the working narrates the working, and the writer
 * hears about a 73 against a target of 65.
 *
 * The likelihood is the exception, and only because it is not working. It is
 * what the writer thought of the odds before they rolled: a judgement about the
 * world, and one that changes what the answer means. A door that was unlikely
 * to be unlocked and is reads as a piece of luck; the same answer at even odds
 * reads as nothing at all. So it goes, when they named one — the default says
 * they had no opinion, and there is nothing in that worth passing on.
 *
 * ## How they are typed
 *
 * A command is a line, and everything after its name is the one thing it is
 * about:
 *
 *     /director This scene needs more tension.
 *     /roll 3d6+2
 *     /roll 2d6 How does the monster react?
 *     /oracle(likely) Is the door locked?
 *     /compact(20) Keep the heist, drop the tavern.
 *     /name(female, 3)
 *     /tarot(1, full) Will she forgive him?
 *
 * No quoting. The first argument of every command worth having is a sentence,
 * and a grammar that makes the writer quote the sentence charges them for the
 * common case to leave room for a second argument that most commands do not
 * have. The few that do take it in parentheses, up against the name, where it
 * reads as a setting on the command rather than as part of the question.
 *
 * The one exception is a list, because a list of phrases has to say where each
 * phrase ends, and quotes are how everybody already says it:
 *
 *     /roll-table "a knife" "a letter" "nothing at all"
 *
 * And one is a whole message rather than a line: `/fork`, which goes on in a
 * copy of the chat, and whose message runs to the end of what was typed. It
 * took the place of `/aside`, a question asked on the side (ai/asides.js),
 * which is retired: the asides already in chats still read as they did.
 *
 * A slash at the start of a line opens a menu of them in the message field,
 * each with its usage and a line saying what it does. The menu only finishes
 * the name: everything after it is typed the same way with the menu or
 * without. See `commandAtCaret` and composables/useCommandMenu.js.
 *
 * ## Whose turn they are
 *
 * The writer's, for the ones that settle something — they chose to ask, and the
 * answer is fact by the time anyone reads it. The assistant's for the ones that
 * consult, because an interpretation is prose a model wrote and pretending
 * otherwise costs the thing that makes a generated answer bearable to wait for:
 * watching it arrive. See `commandWritesProse`.
 *
 * ## Everyone in the scene
 *
 * `@` at the start of a line was a person, and what followed was what they
 * said or did: `@cody I quickly hide in the closet.` went to the model as
 * `<cody>` around it. `@` attaches a document now
 * (ai/context/attachments.js), and a line that opens with one is prose. The
 * lines a chat already holds are still records of a character, shown and sent
 * as they were; written again, one is the prose the model read. See
 * CHARACTER.
 *
 * This module runs commands; it does not know they end up in a chat. What to do
 * with the record is composables/useChatCommands.js.
 */

import {
  executeOracle,
  executeRollTable,
  executeDrawTarot,
  parseDice,
  rollDice,
  rollFrom,
  sameThrow,
  workingOf,
  workingText,
  diceOf,
  totalIsOneDie,
  throwsOneDie,
  DEFAULT_TAROT_DECK,
  LIKELIHOOD_TARGETS,
  MAX_TABLE_OPTIONS,
  MAX_TAROT_CARDS,
  TAROT_DECKS,
  TAROT_SPREAD,
} from './tools/rpg/index.js'
import { executeGenerateNames, GENDERS, MAX_NAMES } from './tools/rpg/names.js'
import { allSkills, onSkillsChanged } from './skills/index.js'
import { fillArgument, loadedByModel } from './skills/runner.js'
import { parseKeep } from './compaction.js'
import { getServer, onServersChanged, promptCommands } from '../mcp/servers.js'
import { describeFailure, getServerPrompt, promptText } from '../mcp/client.js'
import { confirmExploring } from '../composables/useExplore.js'
import { exploreFor, exploredText } from './tools/documents/explore.js'

/** @typedef {import('../types/models.js').ChatCommand} ChatCommand */
/** @typedef {import('./tools/registry.js').ToolContext} ToolContext */
/** @typedef {import('./tools/rpg/index.js').DiceRoll} DiceRoll */

/**
 * A command as the writer asked it: which one, what they said, and the setting
 * they put in parentheses if it takes one.
 *
 * @typedef {Object} CommandInput
 * @property {string} name
 * @property {string} input - Everything after the name, verbatim
 * @property {true} [character] - On a record from when `@name` at the start
 *   of a line was somebody speaking: this is somebody rather than something.
 *   Nothing typed now is read as one.
 * @property {string} [param] - The parenthesised setting, resolved to its
 *   default by `inspectCommand` when the writer left it out
 */

/** The likelihoods `/oracle` accepts, for anything that wants to list them. */
export const LIKELIHOODS = Object.keys(LIKELIHOOD_TARGETS)

/** What `/oracle` assumes when the writer does not say. */
const DEFAULT_LIKELIHOOD = 'fifty_fifty'

/**
 * A likelihood as the writer would say it out loud, and type it.
 *
 * Derived rather than listed, so a bucket added to LIKELIHOOD_TARGETS cannot
 * arrive without a name here. Only the even odds need saying differently: every
 * other bucket already reads as English once the underscore is a space.
 *
 * @param {string} value
 * @returns {string}
 */
function likelihoodSaid(value) {
  if (value === 'fifty_fifty') return '50/50'
  return value.replace(/_/g, ' ')
}

/**
 * A likelihood as it reads beside the question.
 *
 * @param {string} value
 * @returns {string}
 */
function likelihoodLabel(value) {
  const said = likelihoodSaid(value)
  return said.charAt(0).toUpperCase() + said.slice(1)
}

/**
 * @typedef {Object} CommandParameter
 * @property {string} name - What it is, for the error when it is wrong
 * @property {readonly string[]} [values] - What it accepts, when it is a choice
 * @property {string} [default] - What it means when it is left out
 * @property {(value: string) => string} [label] - What to call a value in front
 *   of the writer. The values themselves are written for the model — an enum it
 *   picks from, in the spelling the tool expects — and `fifty_fifty` is a fine
 *   thing to send and a poor thing to read.
 * @property {(value: string) => string} [said] - How the writer types a value,
 *   which is how an edit writes it back. A choice is read in any case and with
 *   spaces, hyphens or underscores between its words, so `very unlikely` and
 *   `very_unlikely` are the one value; what is stored is the value itself.
 * @property {boolean} [send] - Whether the model should be told what it was
 *   asked under. For a parameter that is a judgement about the fiction rather
 *   than a setting on a tool: how surprising an answer is changes how it should
 *   be narrated. Only when the writer chose one — the default is the absence of
 *   a judgement, and there is nothing in that to pass on.
 */

/**
 * @typedef {Object} CommandDefinition
 * @property {string} usage - How to type it, for the error when it is typed wrong
 * @property {string} description - What it does, in a line, for the menu the
 *   writer picks it from. Written for the writer, in any kind of chat: most of
 *   these came from the table, and none of them is only for it.
 * @property {CommandParameter} [param] - What goes in the parentheses, for the
 *   commands that have a second thing to say. Validated here rather than in
 *   `check`, so every command spells its choices the same way.
 * @property {boolean} [consults] - Whether running it costs a model call. One
 *   that does cannot be run before its record is written — the writer would
 *   watch an empty box — so it is written pending and filled in.
 * @property {boolean} [ownTurn] - Whether its record is a message of its own
 *   rather than a piece of the writer's turn. Almost nothing is: an answer the
 *   writer asked for is theirs to bring to the turn, whatever answered, and a
 *   voice that is not the Game Master's in the slot the Game Master narrates
 *   from is the one thing a model reliably copies. `/compact` is the exception
 *   because a summary is not a turn at all — it stands in for the conversation
 *   the turns were part of.
 * @property {boolean} [speaks] - Whether its record is the writer saying
 *   something, which asks for a reply the way a character's line does and a
 *   roll does not. A saved prompt.
 * @property {boolean} [derived] - Whether its answer follows from what it was
 *   given and nothing else, so the turn written out for an edit carries no
 *   answer under it and the edit fills it in again. `/director`'s answer is
 *   the sentence itself and needs no saying; a saved prompt's is its skill's
 *   instructions with the sentence put in.
 * @property {boolean} [repeatable] - Whether asking again could answer
 *   differently: a draw, or an inference. Those are the ones worth a retry, and
 *   the ones an edit must not quietly re-ask — a writer fixing a typo in a
 *   question is not asking for new dice. `/director` is neither: its answer is
 *   the sentence it was given, so editing it simply runs it again.
 * @property {(asked: CommandInput) => string|undefined} [check] - What can be
 *   known to be wrong without running it. Every command answers this, because
 *   it is also what an edit is judged by: an edit that keeps its answer never
 *   reaches `run`, and nothing else would catch an emptied question.
 * @property {string} [tag] - The tag its record renders under, when the name
 *   the writer types is the wrong word for the thing it produced. `/compact`
 *   is an instruction; what lands in the conversation is a summary.
 * @property {(asked: CommandInput) => {label?: string, detail?: string, keep?: number}} [preview] -
 *   Everything about the record that follows from the question alone. It is
 *   what the writer sees while a consulting command runs — a box that does not
 *   say what it is asking is a worse wait than one that does — and what an
 *   edited command is rebuilt from.
 * @property {(asked: CommandInput, context?: ToolContext) => Promise<{label?: string, detail?: string, keep?: number, roll?: DiceRoll, result: string}|{error: string, declined?: true}>} run -
 *   Its answer, or why there is none: `declined` when the writer said no to
 *   something it asked them, which needs no usage under it
 * @property {(command: ChatCommand) => {detail: string, label: string, result?: string}} [shown] -
 *   How its record reads in the chat, when that is not its label, detail and
 *   result as stored: a roll's notation is its detail and its question its
 *   label, the oracle's answer starts with a capital, a table shows its
 *   options without their quotes, a draw its cards a line each. The model
 *   still reads the record.
 * @property {{write: (command: ChatCommand) => string, read: (asked: CommandInput, written: string, before?: ChatCommand) => {result: string, roll?: DiceRoll}}} [answer] -
 *   How its answer is written under its line for the writer to edit, and read
 *   back, when there is more to it than the result: a roll's dice. Given the
 *   record the line had before the edit, when there was one, so a change can be
 *   told from what it changed.
 * @property {boolean} [whole] - Whether it is a message of its own: the whole of
 *   it after the name, lines and all, is its input
 * @property {boolean} [aside] - Whether it is asked on the side, which the model
 *   answers and then forgets along with the answer. See ai/asides.js.
 * @property {boolean} [forks] - Whether it goes on in a copy of the chat: the
 *   chat makes the fork and sends its message there, so it is never run here
 * @property {string} [retired] - Why it no longer runs, for one taken out
 *   whose records still read. See `commandSwitchedOff`.
 */

/**
 * The writer's own note about a compaction: what they asked for. Shown beside
 * the summary and never sent — the model is reading the record.
 *
 * The count comes back with it, because it is the one part of a preview that is
 * not only for reading: it is how far above the end of the conversation the
 * summary sits. An edited count therefore moves the summary without
 * re-summarising anything. See composables/useChatCommands.js.
 *
 * @param {string} instructions - What the writer asked this one to favour, if anything
 * @param {number} kept
 * @returns {{detail: string, keep: number}}
 */
function compactNote(instructions, kept) {
  return { detail: (instructions || '').trim(), keep: kept }
}

/**
 * What a `/name` was asked for: who, and how many.
 *
 * Two values in the parentheses rather than one, positional and comma
 * separated, because this is the one command with nothing to say after its
 * name — there is no sentence to put a second argument beside, so both of them
 * live where the setting lives.
 *
 * @param {string} [param] - What the writer put in the parentheses
 * @returns {{gender: string, count: number}|{error: string}}
 */
function parseNameAsk(param) {
  const [gender = '', count] = (param || '').split(',').map(part => part.trim())

  if (!GENDERS.includes(gender)) {
    return { error: `Name whom? Say ${GENDERS.join(' or ')}.` }
  }

  const wanted = count === undefined || count === '' ? 1 : Number(count)
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_NAMES) {
    return { error: `How many? A whole number from 1 to ${MAX_NAMES}, and "${count}" is not one.` }
  }

  return { gender, count: wanted }
}

/**
 * A term `parseDice` reads: dice with any advantage or burden they carry,
 * `min(…)` or `max(…)` of them, or a number. Anything up to the bracket in
 * `min(…)`, and any run of those letters, so what is wrong there is what
 * `parseDice` says.
 */
const DICE_TERM = String.raw`(?:(?:min|max)\s*\([^)]*\)|\d*d\d+(?:[ab]\d*)*|\d+)`

/** A term with any signs in front of it and brackets around it. */
const DICE_OPERAND = String.raw`(?:[+-]\s*)*(?:\(\s*(?:[+-]\s*)*)*${DICE_TERM}(?:\s*\))*`

/**
 * Dice at the start of a line, and whatever follows them after a space: the
 * terms `parseDice` reads, joined by the signs it reads.
 */
const DICE_THEN_QUESTION = new RegExp(
  String.raw`^(${DICE_OPERAND}(?:\s*(?:[-+*/×÷]|x)\s*${DICE_OPERAND})*)(?:\s+(.*))?$`,
  'is'
)

/**
 * What a question doesn't start with: a sign and a number, as in `2d6 ^ 4`,
 * which is arithmetic the dice don't do rather than something to ask.
 */
const ARITHMETIC = /^(?:[+*/×÷^%=]|-\s*(?:[\d(]|d\d))/i

/**
 * What a `/roll` was asked for: the dice, and the question they answer if the
 * writer gave one — `2d6 How does the monster react?`.
 *
 * The whole line is tried as dice first, so spaced-out notation (`3d6 + 2`)
 * reads as it always did. A line that is no dice at all reports what is wrong
 * with it as a whole, and so does one whose question would start with
 * arithmetic.
 *
 * @param {string} input
 * @returns {{notation: string, question: string}|{error: string}}
 */
function parseRoll(input) {
  const written = (input || '').trim()
  const whole = parseDice(written)
  if (!('error' in whole)) return { notation: written, question: '' }

  const split = DICE_THEN_QUESTION.exec(written)
  if (!split) return whole
  const question = (split[2] || '').trim()
  if (ARITHMETIC.test(question)) return whole

  const dice = parseDice(split[1])
  if ('error' in dice) return dice
  return { notation: split[1], question }
}

/**
 * A line of dice by kind, as rolls were written before their working was, and
 * as a writer might still type them: `d6: 3, 6, 5`, with `(kept 3, 6)` after
 * them where some were dropped. What it says was kept is not read: that is
 * worked out again from the dice.
 */
const DICE_LINE = /^(d\d+):\s*(\d+(?:\s*,\s*\d+)*)(?:\s*\(kept\b[^)]*\))?$/i

/**
 * A line of a term's dice as the writer edits it: the term it is, if it says,
 * its dice, the dropped ones between strikes, and what they come to. Only the
 * dice are read.
 */
const TERM_LINE = /^(?:[^:]*:)?\s*([\d\s,~]+?)\s*(?:(?:→|->)\s*-?\d+)?$/

/**
 * The dice the writer wrote above a roll's total, by kind, or null where what
 * they wrote is not dice.
 *
 * A line for each of the notation's dice terms, in the order written, each with
 * as many dice as the term throws, or every die on one line in that order. What
 * a line is named and what it says its dice come to are not read, nor what was
 * struck through: the notation says which term it is, and the dice what counts.
 * Or a line for each kind, as rolls were written before. Dice that are not as
 * many as the notation's are dice it doesn't throw, and come back as none.
 *
 * @param {string[]} lines
 * @param {import('./tools/rpg/index.js').DiceNotation|null} notation
 * @returns {Record<string, number[]>|null}
 */
function thrownIn(lines, notation) {
  /** @type {Record<string, number[]>} */
  const thrown = {}
  if (lines.every(line => DICE_LINE.test(line))) {
    for (const line of lines) {
      const [, kind, faces] = /** @type {RegExpExecArray} */ (DICE_LINE.exec(line))
      const key = kind.toLowerCase()
      thrown[key] = [...(thrown[key] ?? []), ...faces.split(',').map(Number)]
    }
    return thrown
  }
  const read = lines.map(line => TERM_LINE.exec(line))
  if (!notation || read.some(found => !found)) return null

  const written = read.map(found => (found?.[1].match(/\d+/g) ?? []).map(Number))
  const terms = notation.dice
  /** @type {number[][]} */
  let byTerm = written
  if (written.length === 1 && terms.length > 1) {
    const all = written[0]
    byTerm = terms.map(term => all.splice(0, term.count))
    if (all.length) return {}
  }
  if (byTerm.length !== terms.length) return {}
  if (byTerm.some((faces, at) => faces.length !== terms[at].count)) return {}

  terms.forEach((term, at) => {
    const kind = `d${term.sides}`
    thrown[kind] = [...(thrown[kind] ?? []), ...byTerm[at]]
  })
  return thrown
}

/**
 * What the writer wrote under a `/roll`, read back: the dice, and the total
 * they make.
 *
 * Dice the writer changed make a new total, worked out again whatever the
 * total line says. A total changed under the same dice is a fudge: the
 * writer's number stands, and the dice, which no longer make it, go. The same
 * dice in another order are the same dice, kept as they fell: the working
 * shows the dropped ones first. Dice that are not the ones the notation throws
 * go too, leaving the total. A total left off is worked out from the dice.
 * A total alone under one die, `d20`, is that die, as the working leaves it.
 * Anything that is not dice and a total is taken as written.
 *
 * @param {string} input - What followed `/roll`
 * @param {string} written - The answer under it, out of its quotes
 * @param {ChatCommand} [before] - The record the line had before this edit
 * @returns {{result: string, roll?: DiceRoll}}
 */
function readRoll(input, written, before) {
  const lines = written
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  const total = /^-?\d+$/.test(lines.at(-1) ?? '') ? Number(lines.pop()) : undefined

  const asked = parseRoll(input)
  const parsed = 'error' in asked ? null : parseDice(asked.notation)
  const notation = parsed && !('error' in parsed) ? parsed : null
  if (notation && throwsOneDie(notation) && !lines.length && total !== undefined) {
    lines.push(String(total))
  }
  const thrown = thrownIn(lines, notation)
  if (!thrown) return { result: written.trim() }

  const dice = notation ? diceAsThrown(notation, thrown) : null
  if (!dice || !notation) return { result: total === undefined ? written.trim() : String(total) }

  const was = before ? rollOf(before) : null
  const same = Boolean(was && sameThrow(notation, was.dice, dice))
  const made = rollFrom(notation, same && was ? was.dice : dice)
  if (same && total !== undefined && total !== made.total) return { result: String(total) }

  return { result: String(made.total), roll: made }
}

/**
 * The dice the writer wrote, if they are the ones the notation throws: as many
 * of each kind, each a face that kind has. In the notation's order, so the
 * record reads the same as one rolled.
 *
 * @param {{dice: import('./tools/rpg/index.js').DiceTerm[]}} notation
 * @param {Record<string, number[]>} thrown
 * @returns {Record<string, number[]>|null}
 */
function diceAsThrown(notation, thrown) {
  /** @type {Record<string, number>} */
  const sides = {}
  /** @type {Record<string, number>} */
  const counts = {}
  for (const { count, sides: faces } of notation.dice) {
    sides[`d${faces}`] = faces
    counts[`d${faces}`] = (counts[`d${faces}`] || 0) + count
  }

  const kinds = Object.keys(counts)
  if (Object.keys(thrown).some(kind => !(kind in counts))) return null

  /** @type {Record<string, number[]>} */
  const dice = {}
  for (const kind of kinds) {
    const faces = thrown[kind] || []
    if (faces.length !== counts[kind]) return null
    if (faces.some(face => !Number.isInteger(face) || face < 1 || face > sides[kind])) return null
    dice[kind] = faces
  }
  return dice
}

/** The decks `/tarot` can draw from, for the error when it is asked for another. */
const TAROT_DECK_NAMES = Object.keys(TAROT_DECKS)

/**
 * What a `/tarot` was asked for: how many cards, and from which deck.
 *
 * Two settings in the parentheses, in either order, because a number and a
 * deck are never mistaken for each other and there is nothing to be gained by
 * making the writer remember which comes first. Either can be left out.
 *
 * @param {string} [param] - What the writer put in the parentheses
 * @returns {{count: number, deck: string}|{error: string}}
 */
function parseTarotAsk(param) {
  let count = TAROT_SPREAD
  let deck = DEFAULT_TAROT_DECK

  for (const part of (param || '').split(',').map(each => each.trim())) {
    if (!part) continue

    if (/^\d+$/.test(part)) {
      count = Number(part)
      if (count < 1 || count > MAX_TAROT_CARDS) {
        return { error: `Draw between 1 and ${MAX_TAROT_CARDS} cards, not ${part}.` }
      }
      continue
    }

    if (TAROT_DECK_NAMES.includes(part)) {
      deck = part
      continue
    }

    return {
      error: `"${part}" is neither how many cards nor a deck. The decks are ${TAROT_DECK_NAMES.join(' and ')}.`,
    }
  }

  return { count, deck }
}

/**
 * The cards a draw came to, out of their quotes. A result that is anything
 * but quoted names, as the writer may have written it, is shown as it
 * stands.
 *
 * @param {string} result
 * @returns {string[]}
 */
function cardsIn(result) {
  if (!/^\s*("[^"]*"\s*)+$/.test(result || '')) return [result || '']
  const cards = [...result.matchAll(/"([^"]*)"/g)].map(found => found[1].trim())
  return cards.filter(Boolean)
}

/**
 * The pieces of a table as typed: an option in straight or curly quotes, the
 * space or comma between two of them, or something outside the quotes that
 * should not be.
 */
const TABLE_TOKEN = /"([^"]*)"|“([^”]*)”|[\s,]+|(\S+)/g

/**
 * The options of a table, read out of their quotes.
 *
 * Quoted because they are phrases, and a phrase has to say where it ends.
 * Between them, a space or a comma, whichever the writer reached for. Anything
 * else outside the quotes is a mistake — an option that lost its quotes, most
 * often — and it is named rather than dropped, because dropping it would
 * change the odds the writer wrote.
 *
 * @param {string} input - What the writer typed after the name
 * @returns {{options: string[]}|{error: string}}
 */
function parseTable(input) {
  /** @type {string[]} */
  const options = []

  for (const [, straight, curly, stray] of (input || '').matchAll(TABLE_TOKEN)) {
    if (stray !== undefined)
      return { error: `Put each option in quotes: ${stray} is outside them.` }

    const option = straight ?? curly
    if (option === undefined) continue
    if (!option.trim()) return { error: 'An option has to say something.' }
    options.push(option.trim())
  }

  if (options.length < 2) return { error: 'A table needs at least two options.' }
  if (options.length > MAX_TABLE_OPTIONS) {
    return { error: `A table holds at most ${MAX_TABLE_OPTIONS} options.` }
  }

  return { options }
}

/**
 * The table, for the record: the options as a quoted list, however they were
 * separated when typed. Falls back to what was typed when it does not parse,
 * because a label is not the place a mistake gets reported.
 *
 * @param {string} input
 * @returns {string}
 */
function tableLabel(input) {
  const table = parseTable(input)
  if ('error' in table) return input

  return table.options.map(option => `"${option}"`).join(' ')
}

/**
 * `/explore`, `/explore Research`, `/explore Research/Field guide`: the
 * writer exploring a folder, a document, or the whole project from the
 * chat, as the model's `explore_documents` does. Written into their turn as
 * it runs, saying how far it has got, and filled with what came of it: the
 * paragraph, and what a folder holds with each document's line, which the
 * model reads too. One that reads a lot asks first, in a dialog, since there
 * is no call to ask beside.
 *
 * @type {CommandDefinition}
 */
const EXPLORE = {
  usage: '/explore [path]',
  description:
    'Say what a folder, a document, or the whole project holds, and what each document in it is about.',
  consults: true,
  repeatable: true,
  preview: ({ input }) => ({ label: input.trim() || 'The whole project' }),
  async run({ input }, context = {}) {
    const outcome = await exploreFor(input, { ...context, approve: confirmExploring })
    if ('declined' in outcome) return { error: 'Not explored.', declined: true }
    if ('error' in outcome) return outcome
    return {
      label: outcome.path === '/' ? 'The whole project' : outcome.path,
      result: exploredText(outcome),
    }
  },
}

/**
 * The commands written here: everything the writer can type that is not a
 * skill — the ones that run a tool and no model, and `/director`, which runs
 * nothing at all. The skills' commands are made from the skills; see
 * `skillCommand`.
 *
 * @type {Record<string, CommandDefinition>}
 */
const WRITTEN = {
  aside: {
    usage: '/aside <question>',
    description: 'Ask something the model forgets once it has answered.',
    whole: true,
    aside: true,
    retired: '/aside is now /fork, which asks in a copy of the chat that you can reply in.',
    // Asked like anything else the writer says. What it is about is theirs to
    // say in it; see ai/asides.js.
    speaks: true,
    check({ input }) {
      if (!input) return 'Ask something: /aside What should happen next?'
    },
    async run({ input }) {
      return { result: input }
    },
  },

  // Made and sent by the chat, which opens the fork beside it, before
  // anything is submitted here; see `forkAsked`. One that reaches a
  // submission was not at the start of a message of its own.
  fork: {
    usage: '/fork <message>',
    description: 'Go on in a copy of the chat, in a tab of its own.',
    whole: true,
    forks: true,
    async run({ input }) {
      return { result: input }
    },
  },

  director: {
    usage: '/director <direction>',
    description: 'Say what the next reply needs, as a direction to follow.',
    check({ input }) {
      if (!input) return 'Say what the turn needs: /director Wrap this scene up'
    },
    async run({ input }) {
      // Nothing was asked and nothing rolled — the writer simply said it. It
      // renders under the same tag the Director skill answers in, because from
      // the Game Master's side it is the same thing: what this turn needs,
      // decided by whoever was better placed to decide it.
      return { result: input }
    },
  },

  name: {
    usage: '/name(<gender>[, <how many>])',
    description: 'Make up names for someone new.',
    tag: 'names',
    repeatable: true,
    param: { name: 'gender and count' },
    check({ input, param }) {
      if (!param) return 'Say who to name: /name(female) or /name(male, 3)'

      const asked = parseNameAsk(param)
      if ('error' in asked) return asked.error

      // The only command with nothing to say after its name. A sentence typed
      // here was meant for the turn, and dropping it silently would lose it.
      if (input) return 'It takes no words of its own. Put them on a line of their own.'
    },
    async run({ param }) {
      const asked = parseNameAsk(param)
      if ('error' in asked) return asked

      const outcome = await executeGenerateNames(asked)
      if (outcome.error) return { error: outcome.error }

      // One per line, because a list is a list. What was asked for is in the
      // parameter, so the record does not repeat it back.
      return { result: outcome.names.map(name => name.full).join('\n') }
    },
    // Whose names they are, as the box's title. How many is the list under it.
    shown: command => {
      const gender = (command.param || '').split(',')[0].trim().toLowerCase()
      const label = GENDERS.includes(gender)
        ? `${gender.charAt(0).toUpperCase()}${gender.slice(1)} names`
        : ''
      return { detail: '', label }
    },
  },

  oracle: {
    usage: '/oracle(<likelihood>) <question>',
    description: 'Ask a yes-or-no question, at the odds you give it.',
    repeatable: true,
    param: {
      name: 'likelihood',
      values: LIKELIHOODS,
      default: DEFAULT_LIKELIHOOD,
      label: likelihoodLabel,
      said: likelihoodSaid,
      send: true,
    },
    check({ input }) {
      if (!input) return 'Ask a question: /oracle(likely) Is the door locked?'
    },
    // No detail of its own: the odds it was asked at are in `param`, and one
    // copy of a fact is easier to keep true than two.
    preview: ({ input }) => ({ label: input }),
    // The answer read as the start of a sentence. The odds are its detail,
    // as the parameter names them.
    shown: command => ({
      detail: likelihoodLabel(command.param || DEFAULT_LIKELIHOOD),
      label: command.label || command.input,
      result: (command.result || '').charAt(0).toUpperCase() + (command.result || '').slice(1),
    }),
    async run({ input, param }) {
      const answer = await executeOracle({ question: input, likelihood: param })
      if (typeof answer !== 'string') return answer

      return { label: input, result: answer }
    },
  },

  roll: {
    usage: '/roll <dice> [question]',
    description: 'Roll dice, like 3d6+2, with a question if you have one.',
    repeatable: true,
    check({ input }) {
      const asked = parseRoll(input)
      if ('error' in asked) return asked.error
    },
    preview: ({ input }) => ({ label: input.trim() }),
    // The notation up beside the name and the question under it, so the dice
    // and their total read as the body of the box.
    shown(command) {
      const asked = parseRoll(command.input)
      if ('error' in asked) return { detail: '', label: command.label || '' }
      return { detail: asked.notation, label: asked.question }
    },
    answer: {
      write: command => {
        const roll = rollOf(command)
        const working = roll ? workingText(workingOf(roll)) : ''
        return [working, command.result].filter(Boolean).join('\n')
      },
      read: (asked, written, before) => readRoll(asked.input, written, before),
    },
    async run({ input }) {
      const asked = parseRoll(input)
      if ('error' in asked) return asked

      const rolled = rollDice(asked.notation)
      if ('error' in rolled) return rolled

      // The total is the answer, as the writer would say it, and the dice go
      // with it to the model as well as the writer: a model that is only told
      // "22" cannot tell disadvantage from a good throw. See DiceRoll.
      const label = [rolled.roll, asked.question].filter(Boolean).join(' ')
      return { label, roll: rolled, result: String(rolled.total) }
    },
  },

  'roll-table': {
    usage: '/roll-table "<option>" "<option>" ...',
    description: 'Pick one of the options you list, at random.',
    repeatable: true,
    check({ input }) {
      const table = parseTable(input)
      if ('error' in table) return table.error
    },
    preview: ({ input }) => ({ label: tableLabel(input) }),
    // The options as a list to read, without the quotes that say where each
    // ends.
    shown(command) {
      const table = parseTable(command.input)
      const label = 'error' in table ? command.label || '' : table.options.join(' · ')
      return { detail: command.detail || '', label }
    },
    async run({ input }) {
      const table = parseTable(input)
      if ('error' in table) return table

      // The same roll the model makes on a table it improvises, and the same
      // split as the dice: the table is the question and the entry is the
      // answer. Which entry it was, counted down the table, is the working,
      // and the writer can see that for themselves.
      const rolled = await executeRollTable({ options: table.options })
      if (typeof rolled.result !== 'string') {
        return { error: rolled.error || 'Nothing came up.' }
      }

      return { label: tableLabel(input), result: rolled.result }
    },
  },

  tarot: {
    usage: '/tarot(<how many>, <deck>) [question]',
    description: 'Draw tarot cards, with or without a question.',
    repeatable: true,
    param: { name: 'cards and deck' },
    check({ param }) {
      const asked = parseTarotAsk(param)
      if ('error' in asked) return asked.error
    },
    preview: ({ input }) => (input ? { label: input } : {}),
    // The cards a line each, without the quotes that keep a name of several
    // words one card for the model.
    shown: command => ({
      detail: command.detail || '',
      label: command.label || '',
      result: cardsIn(command.result).join('\n'),
    }),
    async run({ input, param }) {
      const asked = parseTarotAsk(param)
      if ('error' in asked) return asked

      // The same draw the model makes with `draw_tarot`. The question is
      // optional: a draw with nothing asked is a reading of the scene as it
      // stands. The cards go where the oracle's answer goes — what the writer
      // drew is a fact about the turn they are taking — and they are quoted so
      // a name with spaces in it stays one card.
      const cards = await executeDrawTarot(asked)
      if (!Array.isArray(cards)) return cards

      return {
        ...(input ? { label: input } : {}),
        result: cards.map(card => `"${card}"`).join(' '),
      }
    },
  },
  explore: EXPLORE,
}

/**
 * The command a skill the writer can call is typed as: `/interpret`, `/write`,
 * `/compact`. Everything about it follows from the skill — where its answer
 * goes most of all — so a skill gets its command by being in the registry.
 *
 * Whatever the skill is, running it is the skill itself, not a second copy of
 * it: `/interpret` makes the same draw the model's call does, and reads it
 * against the same story. What differs is only who asked, and where the answer
 * lands.
 *
 * - **result**: a record in the writer's turn, labelled with what they asked,
 *   the way the oracle's answer is. An answer the writer asked for is theirs
 *   to bring to the turn, whatever answered it.
 * - **reply**: a message of its own, because a scene is not a piece of the
 *   writer's turn. What was asked sits beside it for the writer and is never
 *   sent: the model reads a draft the writer asked for, the way it reads a
 *   summary, and what was asked is in their next line if it matters. Write's
 *   record is tagged `draft`, which is its word for what it makes; a skill of
 *   the writer's is tagged with its own name, since not everything written as
 *   the reply is a draft.
 * - **summary**: a message of its own, standing in for the conversation above
 *   it, with the count of turns it sits above in its parentheses.
 *
 * A skill that joins the conversation rather than running on its own is a
 * saved prompt when the writer calls it; see `savedPrompt`. One whose answer
 * is an edit has no command: its answer belongs in a document, not in a turn.
 *
 * @param {import('./skills/index.js').Skill} skill - One the writer can call
 * @returns {CommandDefinition|null}
 */
function skillCommand(skill) {
  if (!skill.fork) return savedPrompt(skill)

  const ask = skill.ask
  if (!ask) return null

  const summary = skill.output === 'summary'
  const hint = skill.argumentHint ? ` ${skill.argumentHint}` : ''
  const needs = needsItsArgument(skill)

  const shared = {
    usage: `/${skill.name}${summary ? '(<turns to keep>)' : ''}${hint}`,
    description: skill.summary,
    consults: true,
    repeatable: true,
  }

  if (summary) {
    return {
      ...shared,
      tag: 'summary',
      ownTurn: true,
      param: { name: 'turns to keep' },
      check(asked) {
        const { param } = asked
        if (parseKeep(param) === null) {
          return `Turns to keep has to be a whole number, and "${param}" is not one.`
        }
        return needs(asked)
      },
      preview: ({ input, param }) => compactNote(input, parseKeep(param)),
      async run({ input, param }, context = {}) {
        const kept = parseKeep(param)
        const outcome = await ask(input, context, { past: kept ?? undefined })
        if ('error' in outcome) return outcome

        return { ...compactNote(input, kept), result: outcome.answer }
      },
    }
  }

  if (skill.output === 'reply') {
    return {
      ...shared,
      ...(skill.builtIn ? { tag: 'draft' } : {}),
      ownTurn: true,
      check: needs,
      preview: ({ input }) => ({ detail: input }),
      async run({ input }, context = {}) {
        const outcome = await ask(input, context)
        if ('error' in outcome) return outcome

        return { detail: input, result: outcome.answer }
      },
    }
  }

  if (skill.output === 'result') {
    return {
      ...shared,
      check: needs,
      preview: ({ input }) => ({ label: input }),
      async run({ input }, context = {}) {
        const outcome = await ask(input, context)
        if ('error' in outcome) return outcome

        return { label: input, result: outcome.answer }
      },
    }
  }

  return null
}

/**
 * What a skill with a named argument says when it is called with nothing after
 * its name. A named argument is required.
 *
 * @param {import('./skills/index.js').Skill} skill
 * @returns {(asked: CommandInput) => string|undefined}
 */
function needsItsArgument(skill) {
  return ({ input }) => {
    if (skill.argument && !input) return `/${skill.name} needs something to go on.`
  }
}

/**
 * A skill the writer calls that joins the conversation rather than running on
 * its own: `/tighten the fight scene`. A prompt they saved.
 *
 * Nothing runs. Its instructions — a profile's rewording, when there is one —
 * with what they typed put in, are the record's answer, which is what the
 * model reads, under the skill's name. What they typed sits beside it for them.
 *
 * It asks for a reply, where a roll does not: it is the writer saying
 * something, the way a character's line is. It is never asked again, because
 * nothing about it was drawn, and an edit fills it in again from the skill as
 * it is now rather than keeping the old text — the rule `/director` follows
 * for the same reason.
 *
 * One the model could load too is loaded by this, the same as if the model
 * had: `load` on the record says so, and the chat keeps it the way it keeps
 * the model's loads — under a summary, in the list of what is loaded, until
 * the writer drops it. See ai/skills/loads.js.
 *
 * @param {import('./skills/index.js').Skill} skill
 * @returns {CommandDefinition}
 */
function savedPrompt(skill) {
  return {
    usage: `/${skill.name}${skill.argumentHint ? ` ${skill.argumentHint}` : ''}`,
    description: skill.summary,
    speaks: true,
    derived: true,
    check: needsItsArgument(skill),
    preview: ({ input }) => (input ? { detail: input } : {}),
    async run({ input }, context = {}) {
      const base = context.promptFor?.(skill.name) || skill.body
      return {
        prompt: /** @type {const} */ (true),
        ...(loadedByModel(skill) ? { load: /** @type {const} */ (true) } : {}),
        ...(input ? { detail: input } : {}),
        result: fillArgument(base, skill.argument, input),
      }
    },
  }
}

/**
 * Every command there is: the ones written here, and one for each skill the
 * writer can call. A written command keeps its name if a skill has the same
 * one — `/director` is the writer's own direction, and the Director skill is
 * the model's to ask.
 *
 * The skills' part is made again whenever the writer's library changes, in
 * place, so everything holding this table sees the change.
 *
 * @type {Record<string, CommandDefinition>}
 */
export const COMMANDS = { ...WRITTEN }

/** The commands the skills gave, as last made. */
let fromSkills = /** @type {string[]} */ ([])

function makeSkillCommands() {
  for (const name of fromSkills) delete COMMANDS[name]
  fromSkills = []

  for (const skill of allSkills()) {
    if (!skill.user || skill.name in COMMANDS) continue
    const command = skillCommand(skill)
    if (!command) continue
    COMMANDS[skill.name] = command
    fromSkills.push(skill.name)
  }
}

makeSkillCommands()
onSkillsChanged(makeSkillCommands)

/**
 * A prompt a connected server offers, as a command: `/glossary:outline the
 * Watch`. Like a saved prompt, its text goes into the writer's turn
 * under its name, and the model answers it. Unlike one, the server writes the
 * text when it is asked, and can put its own things in it — an issue's
 * description, a template it keeps — so it is fetched afresh every time, an
 * edit included.
 *
 * What was typed after the name fills the argument the prompt needs; a
 * prompt that takes none gets it after its text, as a saved prompt does.
 *
 * @param {import('../mcp/servers.js').PromptCommand} made
 * @returns {CommandDefinition}
 */
function serverPromptCommand({ name, server, prompt, argument }) {
  const required = argument?.required === true
  return {
    usage: `/${name}${argument ? ` <${argument.name}>` : ''}`,
    description: prompt.description || prompt.title || `A prompt from ${server.name}.`,
    speaks: true,
    derived: true,
    check: ({ input }) =>
      required && !input ? `/${name} needs its ${argument?.name}.` : undefined,
    preview: ({ input }) => (input ? { detail: input } : {}),
    async run({ input }) {
      const live = getServer(server.id)
      if (!live) return { error: `${server.name} is no longer connected.` }
      const said = (input || '').trim()
      try {
        const answer = await getServerPrompt(
          live,
          prompt.name,
          argument && said ? { [argument.name]: said } : {}
        )
        const text = promptText(answer)
        if (!text) return { error: `${server.name} sent the prompt back empty.` }
        return {
          prompt: /** @type {const} */ (true),
          ...(said ? { detail: said } : {}),
          result: argument || !said ? text : `${text}\n\nARGUMENTS: ${said}`,
        }
      } catch (error) {
        return { error: describeFailure(error) }
      }
    },
  }
}

/** The commands the servers' prompts gave, as last made. */
let fromServers = /** @type {string[]} */ ([])

function makeServerCommands() {
  for (const name of fromServers) delete COMMANDS[name]
  fromServers = []

  for (const made of promptCommands()) {
    if (made.name in COMMANDS) continue
    COMMANDS[made.name] = serverPromptCommand(made)
    fromServers.push(made.name)
  }
}

makeServerCommands()
onServersChanged(makeServerCommands)

/**
 * Everyone else at the table, in the chats that have them.
 *
 * `@emily` at the start of a line was a character, with no list of them to
 * check against: the writer said who was speaking and that was who was
 * speaking. Nothing was inferred and nothing rolled. It was the writer's turn,
 * said in somebody's voice: `<cody>` around what they did, the same way
 * everything else here is tagged with whatever it came from.
 *
 * No line typed now is one, since `@` attaches a document. This is what the
 * records already in a chat answer to, so they are shown and sent as they
 * were.
 *
 * @type {CommandDefinition}
 */
const CHARACTER = {
  usage: '@<name> <what they say or do>',
  description: 'Say what somebody in the scene says or does.',
  check({ name, input }) {
    if (!input) return `Say what ${name} says or does.`
  },
  async run({ input }) {
    return { result: input }
  },
}

/** What there is, for the error when the writer asks for something else. */
function unknownCommand(name) {
  const known = listCommands()
    .map(each => `/${each.name}`)
    .join(', ')
  return `No command called /${name}. There is ${known}.`
}

/**
 * A command as the `/` menu lists it.
 *
 * @typedef {Object} CommandEntry
 * @property {string} name - What follows the slash
 * @property {string} usage - How to type it, name and all
 * @property {string} description - What it does, in a line
 * @property {boolean} consults - Whether it calls the model, and so takes
 *   seconds where the rest take none
 * @property {boolean} takesParam - Whether it has a setting in parentheses.
 *   Completing one stops at the name, so the writer can open them or not.
 */

/**
 * Every command the writer can type, in alphabetical order, for the menu.
 *
 * Only the `/` ones. `@` has no list to offer, for the reason there is none to
 * check a name against: most of the cast never gets a note.
 *
 * @returns {CommandEntry[]}
 */
export function listCommands() {
  return Object.entries(COMMANDS)
    .filter(([name]) => !commandSwitchedOff({ name }))
    .map(([name, command]) => ({
      name,
      usage: command.usage,
      description: command.description,
      consults: Boolean(command.consults),
      takesParam: Boolean(command.param),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The commands a partly typed name could be finishing: those that start with
 * it, then those with a later word that does, so `table` still finds
 * `/roll-table`. Only the start of a word, because a letter found anywhere is
 * found in most of them. Matched however it is capitalised, as the commands
 * are.
 *
 * @param {string} typed - The name so far, without its slash
 * @returns {CommandEntry[]}
 */
export function matchCommands(typed) {
  const query = (typed || '').toLowerCase()
  const all = listCommands()
  const starts = all.filter(entry => entry.name.startsWith(query))
  // A server's prompt is a later word too: `outline` finds `glossary:outline`.
  const later = all.filter(
    entry =>
      !entry.name.startsWith(query) &&
      (entry.name.includes(`-${query}`) || entry.name.includes(`:${query}`))
  )
  return [...starts, ...later]
}

/**
 * A line typed so far, up to the caret, that is still the name of a command:
 * a slash at the start of it, perhaps after some space, and the name's own
 * characters since. The name's characters are `COMMAND_LINE`'s.
 */
const TYPING_NAME = /^(\s*)\/([A-Za-z][\w'-]*(?::[\w'-]*)?)?$/

/**
 * The command name the caret is in, if it is in one.
 *
 * A command is a line, so only a slash at the start of one counts: a slash in
 * the middle of a sentence is punctuation. `start` is the slash, and `end` is
 * where the name stops, which can be past the caret — completing a name the
 * caret is inside replaces all of it rather than leaving its tail.
 *
 * @param {string} text - The whole draft
 * @param {number} caret - Where the caret is in it
 * @returns {{start: number, end: number, typed: string}|null}
 */
export function commandAtCaret(text, caret) {
  const draft = text || ''
  if (caret < 0 || caret > draft.length) return null

  const lineStart = draft.lastIndexOf('\n', caret - 1) + 1
  const match = TYPING_NAME.exec(draft.slice(lineStart, caret))
  if (!match) return null

  const rest = /^[\w':-]*/.exec(draft.slice(caret))?.[0] || ''
  return {
    start: lineStart + match[1].length,
    end: caret + rest.length,
    typed: match[2] || '',
  }
}

/**
 * What answers to this, or null if nothing does.
 *
 * The record decides, not the name. A command is matched however it was
 * capitalised, because there is one `/oracle` and shouting at it should still
 * roll; a record of a character called Oracle is somebody, which is a
 * perfectly good name for somebody in the kind of story that has an oracle in
 * it.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {CommandDefinition|null}
 */
function definitionFor(command) {
  if (command.character) return CHARACTER
  return COMMANDS[command.name.toLowerCase()] || null
}

/**
 * A slash, a name, an optional parenthesised setting, and the rest of the line.
 *
 * Apostrophes and hyphens are in the name because a skill's or a server's
 * may have them. A colon joins a server to one of its prompts
 * (`/glossary:outline`).
 */
const COMMAND_LINE = /^\/([A-Za-z][\w'-]*(?::[A-Za-z][\w'-]*)?)(?:\(([^)]*)\))?\s*([\s\S]*)$/

/**
 * Split a typed line into a command and what it was given.
 *
 * The input is taken whole and unquoted, newlines included — `splitInput` hands
 * this one line at a time, but an edited command is one command and can be a
 * paragraph. Anything not a command is not this module's business and comes
 * back null, so the caller can send it as the message it is.
 *
 * @param {string} input - What the writer typed
 * @returns {CommandInput|null}
 */
export function parseCommand(input) {
  const match = COMMAND_LINE.exec((input || '').trim())
  if (!match) return null

  const [, name, param, said] = match
  return {
    // As typed. A command's name is canonicalised where it is looked up.
    name,
    ...(param?.trim() ? { param: param.trim() } : {}),
    input: said.trim(),
  }
}

/**
 * The line that would ask this again.
 *
 * The inverse of `parseCommand`, for putting a command back in front of the
 * writer to edit. A record holds what was asked rather than the keystrokes that
 * asked it, so this is what a stored command looks like written down.
 *
 * A character's line, from when `@name` gave one, has no line that asks it
 * again. It is written as the model reads it, their name around what they
 * said, so a turn written again holds it as the prose it then is and the
 * model is sent the same words.
 *
 * @param {CommandInput} asked
 * @returns {string}
 */
export function formatCommand({ name, param, input, character }) {
  if (character) return renderCommand({ name, input, result: input, character })
  const spec = definitionFor({ name })?.param
  const written = param && spec ? sayValue(spec, param) : param
  return `/${name}${written ? `(${written})` : ''}${input ? ` ${input}` : ''}`
}

/** An answer written under the command it answers. */
const ANSWER_LINE = /^>[ \t]?(.*)$/

/**
 * Write a piece of a turn as the writer would type it.
 *
 * A command, and beneath it the answer it got — which is what makes the text
 * form of a turn lossless enough to edit. Two identical questions are told
 * apart by the answers written under them, which no amount of matching them up
 * afterwards could manage.
 *
 * Nothing is written under a command whose answer is the thing it was given:
 * a direction and a character's line would only be saying it twice.
 *
 * @param {import('../types/models.js').MessageSegment} segment
 * @returns {string}
 */
export function formatSegment(segment) {
  if (segment.type !== 'command') return segment.content

  const { command } = segment
  const line = formatCommand(command)
  if (!command.result || command.result === command.input) return line
  // Nor under one whose answer is only ever what it was given, filled in: an
  // edit fills it in again from what the line says now.
  if (!command.character && definitionFor(command)?.derived) return line

  return [
    line,
    ...answerText(command)
      .split('\n')
      .map(said => `> ${said}`),
  ].join('\n')
}

/**
 * A command's answer as it is written under its line, out of its quotes: the
 * result, and for a roll the dice above it.
 *
 * Also what an edit compares against to tell whether an answer came through
 * untouched, so a die changed and the total left alone is still a change.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function answerText(command) {
  return definitionFor(command)?.answer?.write(command) ?? (command.result || '')
}

/**
 * A command the writer answered themselves, from what they wrote under it.
 *
 * The answer as written, or as the command reads it back: a roll's dice and
 * the total they make.
 *
 * @param {CommandInput & {result: string}} parsed
 * @param {ChatCommand} [before] - The record the line had before an edit
 * @returns {ChatCommand}
 */
export function answeredCommand(parsed, before) {
  const asked = askedCommand(parsed)
  const read = definitionFor(parsed)?.answer?.read
  return { ...asked, ...(read ? read(asked, parsed.result, before) : { result: parsed.result }) }
}

/**
 * A whole turn as the writer would type it, for putting it back in front of
 * them to change.
 *
 * @param {import('../types/models.js').MessageSegment[]} segments
 * @returns {string}
 */
export function formatTurn(segments) {
  return (segments || []).map(formatSegment).join('\n')
}

/**
 * A message that is one command and its answer, as the writer would type it:
 * the command on its first line, and the answer under it as it reads.
 *
 * Not quoted, as a piece of a turn's answer is. A turn mixes commands with
 * prose, and the quotes are what say which lines answer which command; a
 * summary or a draft is one command and nothing else, so everything under it
 * is its answer. And it is the one answer a writer rewrites whole — a summary
 * put right in another window and pasted back — which a `> ` on every line
 * would make them write out again.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function formatAnswered(command) {
  const line = formatCommand(command)
  const answer = formatSegment({ type: 'command', command }) === line ? '' : command.result
  return answer ? `${line}\n\n${answer}` : line
}

/**
 * Read back what `formatAnswered` wrote, once the writer has been at it.
 *
 * The first line is the command and everything under it is the answer, as
 * written. An answer quoted the way a turn's are, line by line, is taken out
 * of its quotes, because that is how these were written before and how a
 * writer used to them may still write one. Nothing under the command is no
 * answer, which asks it again.
 *
 * @param {string} text
 * @returns {Array<{type: 'text', content: string}|({type: 'command'} & CommandInput & {result?: string})>}
 *   The command alone, or what `splitInput` makes of text that does not open
 *   with one, for the caller to refuse
 */
export function splitAnswered(text) {
  const [first, ...rest] = (text || '').trim().split('\n')
  const parsed = parseCommand(first)
  if (!parsed) return splitInput(text)

  let lines = rest
  const written = lines.filter(line => line.trim())
  if (written.length > 0 && written.every(line => ANSWER_LINE.test(line))) {
    lines = lines.map(line => ANSWER_LINE.exec(line)?.[1] ?? line)
  }

  const answer = lines.join('\n').trim()
  return [{ type: 'command', ...parsed, ...(answer ? { result: answer } : {}) }]
}

/**
 * Break a submission into the things it is, in the order they were written.
 *
 * A turn is a sequence the writer orders, and the order carries meaning: the
 * character opens the fridge, the oracle says whether there is anything in it,
 * and the Director is told to narrate her disappointment — each about what came
 * before. A whole-message test for a leading slash can only put one command
 * first, so every line is judged on its own, and runs of ordinary lines stay
 * together as the paragraphs they are. Order is the whole point and is
 * preserved.
 *
 * A command may be written with its answer under it, which is how an edited
 * turn keeps the answers it already had — and how the writer overrules one.
 *
 * @param {string} input - Everything the writer submitted
 * @returns {Array<{type: 'text', content: string}|({type: 'command'} & CommandInput & {result?: string})>}
 */
export function splitInput(input) {
  /** @type {Array<{type: 'text', content: string}|({type: 'command'} & CommandInput & {result?: string})>} */
  const segments = []
  /** @type {string[]} */
  let said = []

  const flush = () => {
    const content = said.join('\n').trim()
    if (content) segments.push({ type: /** @type {const} */ ('text'), content })
    said = []
  }

  const lines = (input || '').split('\n')
  for (const [at, line] of lines.entries()) {
    // An answer belongs to the command directly above it. Anywhere else a line
    // opening with `>` is a blockquote, which is prose.
    const answer = ANSWER_LINE.exec(line)
    const open = segments[segments.length - 1]
    if (answer && said.length === 0 && open?.type === 'command') {
      open.result = open.result === undefined ? answer[1] : `${open.result}\n${answer[1]}`
      continue
    }

    const parsed = parseCommand(line)
    if (!parsed) {
      said.push(line)
      continue
    }
    flush()

    // One that is the whole of its message runs to the end of it, lines and
    // all.
    if (commandIsWhole(parsed)) {
      const rest = lines.slice(at + 1).join('\n')
      segments.push({
        type: /** @type {const} */ ('command'),
        ...parsed,
        input: [parsed.input, rest].join('\n').trim(),
      })
      return segments
    }

    segments.push({ type: /** @type {const} */ ('command'), ...parsed })
  }

  flush()
  return segments
}

/**
 * The command as it will actually run: what the writer put in the parentheses,
 * or what the command means when they leave them off.
 *
 * @param {CommandDefinition} command
 * @param {CommandInput} parsed
 * @returns {CommandInput}
 */
function withParam(command, { name, input, param, character }) {
  const value = param ? storedParam(command.param, param) : command.param?.default
  return {
    name,
    input,
    ...(character ? { character: /** @type {const} */ (true) } : {}),
    ...(value ? { param: value } : {}),
  }
}

/**
 * The parentheses as stored: a choice as the value it names, however the writer
 * spelled it, and anything else as typed. A choice it names none of is left as
 * typed too, for `checkParam` to say so.
 *
 * @param {CommandParameter|undefined} spec
 * @param {string} written
 * @returns {string}
 */
function storedParam(spec, written) {
  if (!spec?.values) return written
  const words = wordsOf(written)
  const named = spec.values.find(
    value => wordsOf(value) === words || wordsOf(sayValue(spec, value)) === words
  )
  return named ?? written
}

/**
 * A choice's words, the one way: `Very-Unlikely` and `very_unlikely` are both
 * `very unlikely`.
 *
 * @param {string} text
 * @returns {string}
 */
function wordsOf(text) {
  return text
    .trim()
    .toLowerCase()
    .split(/[\s_-]+/)
    .join(' ')
}

/**
 * A value as the writer types it.
 *
 * @param {CommandParameter} spec
 * @param {string} value
 * @returns {string}
 */
function sayValue(spec, value) {
  return spec.said && spec.values?.includes(value) ? spec.said(value) : value
}

/**
 * What is wrong with the parentheses, if anything.
 *
 * @param {CommandDefinition} command
 * @param {CommandInput} parsed
 * @returns {string|undefined}
 */
function checkParam(command, { name, param }) {
  if (!param) return
  if (!command.param) return `/${name} takes nothing in parentheses.`

  const spec = command.param
  if (spec.values && !spec.values.includes(storedParam(spec, param))) {
    const choices = spec.values.map(value => sayValue(spec, value))
    return `Unknown ${spec.name} "${param}". Use one of: ${choices.join(', ')}.`
  }
}

/**
 * Why a command can't run now, though the records it left still read: it is
 * retired, as `/aside` is. Nothing when it can.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {string}
 */
export function commandSwitchedOff(command) {
  return definitionFor(command)?.retired || ''
}

/**
 * Run a parsed command and return the record of it.
 *
 * What was asked is kept as the writer put it rather than as the command made
 * use of it, because a rerun has to ask the same question — and because what
 * the writer typed is the only thing that is still true if a command's
 * arguments change shape later.
 *
 * @param {CommandInput} parsed
 * @param {ToolContext} [context] - What a consulting command needs to
 *   reach a model. Supplied by whoever is running the chat, the same way a
 *   skill's is — see ai/tools/registry.js.
 * @returns {Promise<ChatCommand|{error: string}>}
 */
export async function runCommand(parsed, context = {}) {
  const { asked, error } = inspectCommand(parsed)
  if (error) return { error }
  const off = commandSwitchedOff(parsed)
  if (off) return { error: off }

  const command = definitionFor(asked)
  const outcome = await command.run(asked, context)
  // How to type it is no help to a writer who said no to what it asked.
  if ('error' in outcome) {
    return { error: outcome.declined ? outcome.error : `${outcome.error}\n${command.usage}` }
  }

  return { ...asked, ...outcome }
}

/**
 * The command as the model should read it: what was asked, and what came back.
 *
 * Tagged with the command's own name, so a run of them reads as a run of
 * answers rather than as the writer saying several things at once — and so the
 * model can tell which words are the fiction's and which are the writer's.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function renderCommand(command) {
  // The answer as the writer reads and edits it, a roll's dice and all: this
  // is also the turn's text for its preview, a copy and reading it aloud.
  const body = [command.label, answerText(command)].filter(Boolean).join('\n')
  const tag = commandTag(command)
  return `<${tag}${saidUnder(command)}>\n${body}\n</${tag}>`
}

/**
 * The dice behind a roll's answer, while they are still behind it.
 *
 * A total the writer changed is their number, not the dice's: a fudged roll
 * keeps what they wrote and loses the dice, which no longer add up to it. An
 * edit drops them as it is saved; this holds wherever a record is read.
 *
 * @param {ChatCommand} command
 * @returns {DiceRoll|null}
 */
export function rollOf(command) {
  const roll = command.roll
  if (!roll || String(roll.total) !== command.result) return null
  return roll
}

/**
 * A roll's working as the writer reads it, above the total: a row of dice for
 * each term, the dropped ones among them. See `diceOf`, and
 * `utils/diceDrawing.js`, which draws them.
 *
 * A roll from before the dice were kept has its working written out instead,
 * and that is what it shows.
 *
 * @param {ChatCommand} command
 * @returns {{dice: import('./tools/rpg/index.js').DiceRow[], written: string, oneDie: boolean}}
 *   The dice, or the working written out, both empty where there is nothing
 *   to show; and whether the total is one of the dice as it came up, which
 *   the die shows already (`totalIsOneDie`)
 */
export function rollWorking(command) {
  if (definitionFor(command) !== COMMANDS.roll) return { dice: [], written: '', oneDie: false }

  const roll = rollOf(command)
  if (roll) return { dice: diceOf(roll), written: '', oneDie: totalIsOneDie(roll) }
  return { dice: [], written: command.detail || '', oneDie: false }
}

/**
 * What the tag says about the question besides asking it.
 *
 * The likelihood, and only when the writer named one. It is not the working —
 * the die and the target are, and they stay out — it is what the writer thought
 * of the odds before they rolled, which is a fact about the world and changes
 * what the answer means. A door that was unlikely to be unlocked and is reads
 * as a piece of luck; the same answer at even odds reads as nothing at all.
 *
 * The values are an enum the parameter checked, so there is nothing here that
 * needs escaping.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
function saidUnder(command) {
  const spec = definitionFor(command)?.param
  if (!spec?.send || !command.param || command.param === spec.default) return ''
  return ` ${spec.name}="${command.param}"`
}

/**
 * What a command's answer is called, which is not always the command's name.
 *
 * `/compact` is an instruction; what lands in the conversation is a summary,
 * and that is what both the model and the reader should see it as. A character
 * is only ever called what they are called.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {string}
 */
export function commandTag(command) {
  const named = command.character ? null : COMMANDS[command.name.toLowerCase()]?.tag
  return named || command.name
}

/**
 * The working, as the writer should read it.
 *
 * A parameter that says how to name its values is the truth about what was
 * asked — the record keeps the value the tool wanted, and this is what to put
 * on screen. A compaction shows what it was told to favour, and a roll its
 * notation. Everything else has already written its own note.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function commandDetail(command) {
  const definition = definitionFor(command)
  // What it was told to favour, and nothing about how much it kept: records
  // from before say that in their detail too.
  if (definition?.tag === 'summary') return (command.input || '').trim()
  if (definition?.shown) return definition.shown(command).detail
  const spec = definition?.param
  if (spec?.label && command.param) return spec.label(command.param)
  return command.detail || ''
}

/**
 * What a record shows under its name: what it was asked, which is its label,
 * less what `commandDetail` already put up beside the name.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function commandLabel(command) {
  const shown = definitionFor(command)?.shown
  return shown ? shown(command).label : command.label || ''
}

/**
 * What a record shows as its answer: the result, as `shown` reads it where
 * it does, the oracle's from a capital and a draw's a card to a line.
 *
 * @param {ChatCommand} command
 * @returns {string}
 */
export function commandResult(command) {
  return definitionFor(command)?.shown?.(command).result ?? command.result ?? ''
}

/**
 * Whether this record is somebody rather than something.
 *
 * Read off the record rather than worked out from the name, because the name is
 * not enough to work it out from: `@oracle` is a character, and a command added
 * later must not turn a record written today into something it never was.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandIsCharacter(command) {
  return command.character === true
}

/**
 * Whether this record is the writer saying something, and so asks for a reply:
 * a character's line, or a saved prompt. A roll, an oracle, a direction settle
 * something before there is a turn to take, and ask for nothing.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandSpeaks(command) {
  return (
    commandIsCharacter(command) ||
    commandIsPrompt(command) ||
    definitionFor(command)?.speaks === true
  )
}

/**
 * Whether this record is a saved prompt: a skill's instructions, filled in,
 * as the writer's words. Read off the record, like a character, so it still
 * is one after its skill has gone.
 *
 * @param {{name: string, prompt?: boolean}} command
 * @returns {boolean}
 */
export function commandIsPrompt(command) {
  return command.prompt === true
}

/**
 * Whether this is asked on the side, and left out of the conversation once it
 * is answered. See ai/asides.js.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandIsAside(command) {
  return definitionFor(command)?.aside === true
}

/**
 * Whether it is a message of its own, its input everything after its name.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandIsWhole(command) {
  return definitionFor(command)?.whole === true
}

/**
 * Whether it goes on in a copy of the chat. See `forkAsked`.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandForks(command) {
  return definitionFor(command)?.forks === true
}

/**
 * What a submission asks the chat to fork with, when it is `/fork` and
 * nothing before it: the message to send in the fork, as typed, commands and
 * all, or '' to fork and say nothing yet. Null for any other submission,
 * including a `/fork` with something before it, which the submission
 * refuses.
 *
 * @param {string} text - Everything the writer submitted
 * @returns {{message: string}|null}
 */
export function forkAsked(text) {
  const segments = splitInput(text)
  const [first] = segments
  if (segments.length !== 1 || first.type !== 'command' || !commandForks(first)) return null
  return { message: first.input }
}

/**
 * Whether running this costs a model call, and so whose turn it lands in.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandConsults(command) {
  return definitionFor(command)?.consults === true
}

/**
 * Whether this answer is a message rather than a piece of the writer's turn.
 *
 * See `ownTurn`. Nearly everything answers into the turn that asked, including
 * the one command that reaches a model to do it — where the answer came from is
 * not the same question as whose turn it is.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandTakesTurn(command) {
  return definitionFor(command)?.ownTurn === true
}

/**
 * A turn's segments as the one message they are.
 *
 * The joining `mergeAdjacentTurns` used to do on the wire, done once when the
 * turn is written instead — which is what lets a message hold the pieces the
 * writer made it out of and still be the single thing the model reads. A
 * command that answered nothing and asked nothing contributes nothing, the same
 * rule expandMessage follows.
 *
 * @param {import('../types/models.js').MessageSegment[]} segments
 * @returns {string}
 */
export function assembleTurn(segments) {
  return (segments || [])
    .map(segment => {
      if (segment.type !== 'command') return segment.content
      const { label, result } = segment.command
      return label || result ? renderCommand(segment.command) : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

/**
 * What can be said about a command before running it.
 *
 * For the caller that has to decide whether a message can be written yet. A
 * command that consults is written before it has an answer, so this is the
 * last point at which refusing it costs nothing.
 *
 * @param {CommandInput} parsed
 * @returns {{consults: boolean, repeatable: boolean, asked: CommandInput, label?: string, detail?: string, keep?: number, error?: string}}
 */
export function inspectCommand(parsed) {
  const command = definitionFor(parsed)
  if (!command) {
    return {
      consults: false,
      repeatable: false,
      asked: parsed,
      error: unknownCommand(parsed.name),
    }
  }

  // A command's name is stored the one way it is spelled, so a record of one
  // reads back the same however it was typed. A character keeps their own.
  const asked = withParam(command, {
    ...parsed,
    name: parsed.character ? parsed.name : parsed.name.toLowerCase(),
  })
  const shape = {
    consults: command.consults === true,
    repeatable: command.repeatable === true,
    asked,
  }

  const wrong = checkParam(command, parsed) || command.check?.(asked)
  if (wrong) return { ...shape, error: `${wrong}\n${command.usage}` }

  return { ...shape, ...command.preview?.(asked) }
}

/**
 * A command with its question and no answer: what it was, asked.
 *
 * The state a consulting command is in twice — while it runs, and if it fails.
 * The question is what both have to keep, since it is the part the writer wrote
 * and the part they would have to retype.
 *
 * @param {CommandInput} parsed
 * @returns {ChatCommand}
 */
export function askedCommand(parsed) {
  const { asked, label, detail, keep } = inspectCommand(parsed)
  return {
    ...asked,
    ...(label ? { label } : {}),
    ...(detail ? { detail } : {}),
    ...(keep === undefined ? {} : { keep }),
    result: '',
  }
}

/**
 * A command that is still being answered.
 *
 * @param {CommandInput} parsed
 * @returns {ChatCommand}
 */
export function pendingCommand(parsed) {
  return { ...askedCommand(parsed), pending: true }
}

/**
 * Whether this answer wants the room a paragraph needs.
 *
 * The oracle's answer is one of four words and a direction is a sentence, and
 * both read as what they are on a line of their own. An interpretation and a
 * character's turn are prose, and prose wants the shape a message has.
 *
 * For the ones that consult it goes further: they are stored as the assistant
 * turns they are, holding the answer as their content and nothing else,
 * streamed in as the model writes it and tagged only on the way to the wire.
 * What that buys is everything an assistant turn already had — the text
 * arriving as it is written rather than landing whole after a wait with no sign
 * of progress. See composables/useChatCommands.js.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandWritesProse(command) {
  return commandIsCharacter(command) || commandConsults(command)
}

/**
 * What a piece of a turn reads as, in the chat: a text piece's words, or the
 * prose a command answered with. A die or a table answers in a box of its own,
 * not in prose, and reads as nothing here.
 *
 * @param {import('../types/models.js').MessageSegment} segment
 * @returns {string}
 */
export function segmentProse(segment) {
  if (segment.type === 'text') return segment.content
  return commandWritesProse(segment.command) ? segment.command.result || '' : ''
}

/**
 * What the record of an answer that has not arrived yet looks like, on its way
 * into a turn: the question, and room for the rest.
 *
 * @param {CommandInput} parsed
 * @returns {import('../types/models.js').MessageSegment}
 */
export function pendingSegment(parsed) {
  return { type: 'command', command: pendingCommand(parsed) }
}

/**
 * Whether asking this again could answer differently.
 *
 * Dice and inference: the commands worth offering a retry on, and the ones an
 * edit leaves answered rather than quietly asking again. See the `repeatable`
 * flag above.
 *
 * @param {{name: string, character?: boolean}} command
 * @returns {boolean}
 */
export function commandRepeatable(command) {
  return definitionFor(command)?.repeatable === true
}
