/**
 * @module ai/tools
 * @description The tools the model can call in a chat, registered here by
 * group, and what the rest of the app asks of them.
 *
 * ## The files, by group
 *
 * A tool is a file of its own in its group's folder, `<group>/<tool>.js`:
 * what it takes and what it does. What the model is told of it, its
 * description and each parameter's, is a Markdown file of the same name under
 * `ai/prompts/tools/<group>/`, and `defineTool` (./defined.js) puts the two
 * together, refusing a parameter that one has and the other doesn't.
 *
 * - `documents/`: the project's documents. `read_document`,
 *   `describe_document`, `list_documents`, `search_documents`,
 *   `create_document`, `create_folder` (folder.js), `update_document`,
 *   `edit_document`, `append_document`, `move_document`, `delete_document`
 *   and `explore_documents`, a file each; and what they share: the project
 *   as a chat sees it and a write recorded (project.js, common.js), a change
 *   suggested in the text (suggestions.js), the writer's Accept for one
 *   proposed (proposals.js), and where a page kept from the web goes
 *   (kept.js). Its index.js says how they see the project.
 * - `comments/`: `list_comments`, `add_comment`, `reply_comment` and
 *   `resolve_comment`, in the documents group and exported with them.
 * - `web/`: `web_search` (search.js), `read_web_page` (read.js) and
 *   `save_web_page` (save.js).
 * - `python/run.js`: `run_python`.
 * - `skills/use_skill.js`: `use_skill`. The skills the model calls by name
 *   have no file here; they are made from their SKILL.md (../skills).
 * - `rpg/`: `roll_dice` (roll.js, over dice.js, the roll `/roll` makes too),
 *   `oracle`, `roll_table` (table.js), `draw_tarot` (tarot.js) and
 *   `generate_names` (names.js), with the deck and the names they draw from
 *   in `data/`.
 *
 * Beside them: the registry (./registry.js), which tools a chat has on
 * (./choice.js) and which are off for the whole app (./everywhere.js), a long
 * document read a slice at a time (./slices.js), and the comments a read lists
 * (./commentReads.js).
 *
 * A tool more is its file, exporting its definition, made with
 * `defineTool('tools/<group>/<tool>', name, parameters)`, and what it runs;
 * its prompt file; and a line below registering it in its group.
 * `npm run prompts` shows it as the model will see it. A connected app is
 * offered the document tools too, worded for an app where they need to be
 * (`ai/prompts/apps/`, apps/tools.js).
 *
 * ## Skills
 *
 * A skill is a tool whose work is another inference — a role the model hands
 * the turn to and gets an answer back from. They live in ../skills and are
 * registered here like anything else, because to the model that is all they
 * are: a tool it calls. Every skill the model may call is registered, from the
 * registry rather than by name; see ../skills/index.js.
 *
 * A skill can have tools of its own, drawn from the ones registered here —
 * another skill among them, up to SKILL_MAX_DEPTH. It names them and
 * getToolDefinitionsFor hands back the definitions.
 *
 * A skill that joins the conversation rather than running on its own is not a
 * tool of its own. The model loads every one of those through `use_skill`
 * (./skills/use_skill.js), which is in the skills group too, so the group's switch
 * covers it; each skill it offers keeps a switch of its own, by its name, as
 * if it were a tool.
 *
 * ## Which are offered
 *
 * Every group is switched the same way, on a profile and on a chat started
 * from it: on unless switched off, so something added later is on wherever
 * nothing said otherwise, except in a profile written to offer only some
 * (Blank and Roleplay). See ./choice.js. A group that can't be offered here
 * isn't, whatever the switches say: the web without a service set up, and
 * Python outside the desktop app or without its extension.
 *
 * ## Tools from MCP servers
 *
 * Each server the writer connected is a group of its own, its tools named
 * `<prefix>__<tool>` (see ../../mcp/names.js) and registered from what the
 * server offered when it was last listed. See ../../mcp/servers.js.
 *
 * ## Explore
 *
 * `explore_documents` (./documents/explore.js) is a document tool, in the documents
 * group. It is the one that runs a
 * job, and the turn waits on it; see jobs/explore.js.
 *
 * ## The web
 *
 * `web_search` and `read_web_page` (./web/) are a group of their own,
 * offered while a service is set up to search. See ../../web/config.js.
 *
 * ## Python
 *
 * `run_python` (./python/run.js) runs the model's code, or a script kept in the
 * project, in the desktop app, in a session for each chat, with the project
 * read-only at `/project`. A group of its own, offered while the Python
 * extension is on.
 *
 * ## Calls still being written
 *
 * A call's arguments stream in a token at a time. `./progress.js` says what
 * one in flight is doing, for the chat to show the prose growing, and
 * `./streamedAppends.js` shows an `append_document` call's text at the end of
 * its document while the editor has it open (../../editor/streaming.js). The
 * text is written only when the call runs.
 */

import { toolRegistry } from './registry.js'
import { diceToolDefinition, executeDiceTool } from './rpg/roll.js'
import { generateNamesDefinition, executeGenerateNames } from './rpg/names.js'
import {
  readDocumentDefinition,
  executeReadDocument,
  describeDocumentDefinition,
  executeDescribeDocument,
  searchDocumentsDefinition,
  executeSearchDocuments,
  createDocumentDefinition,
  executeCreateDocument,
  createFolderDefinition,
  executeCreateFolder,
  updateDocumentDefinition,
  executeUpdateDocument,
  editDocumentDefinition,
  executeEditDocument,
  moveDocumentDefinition,
  deleteDocumentDefinition,
  executeDeleteDocument,
  executeMoveDocument,
  listDocumentsDefinition,
  executeListDocuments,
  listCommentsDefinition,
  executeListComments,
  addCommentDefinition,
  executeAddComment,
  replyCommentDefinition,
  executeReplyComment,
  resolveCommentDefinition,
  executeResolveComment,
  appendDocumentDefinition,
  executeAppendDocument,
} from './documents/index.js'
import {
  SKILL_MAX_ROUNDS,
  SKILL_MAX_DEPTH,
  builtInSkills,
  getSkill,
  librarySkills,
  onSkillsChanged,
  toolDefinitionFor,
} from '../skills/index.js'
import {
  oracleDefinition,
  executeOracle,
  rollTableDefinition,
  executeRollTable,
  drawTarotDefinition,
  executeDrawTarot,
} from './rpg/index.js'
import {
  USE_SKILL,
  executeUseSkill,
  loadableSkills,
  useSkillDefinition,
} from './skills/use_skill.js'
import {
  EXPLORE_DOCUMENTS,
  EXPLORE_TIMEOUT_MS,
  executeExploreDocuments,
  exploreDocumentsDefinition,
} from './documents/explore.js'
import { allServers, getServer, onServersChanged, reachable } from '../../mcp/servers.js'
import { SKILLS_GROUP } from './choice.js'
import { offEverywhere } from './everywhere.js'
import { serverGroup } from '../../mcp/names.js'
import { callServerTool, describeFailure, resultForModel, withinLimit } from '../../mcp/client.js'
import {
  SAVE_TIMEOUT_MS,
  SAVE_WEB_PAGE,
  WEB_GROUP,
  WEB_TIMEOUT_MS,
  executeReadWebPage,
  executeSaveWebPage,
  executeWebSearch,
  readWebPageDefinition,
  saveWebPageDefinition,
  webSearchDefinition,
  webSearchOffered,
  webToolOffered,
} from './web/index.js'
import {
  PYTHON_GROUP,
  RUN_PYTHON,
  executeRunPython,
  pythonCallTimeout,
  pythonOffered,
  runPythonDefinition,
} from './python/run.js'

/**
 * The group skills are registered in.
 *
 * Named, because it is the one group that gets treated differently: a skill
 * never goes into another skill's tool set. See getToolDefinitionsFor.
 */
export { SKILLS_GROUP }

/**
 * The app's own tool groups, in the order they are listed, a server's coming
 * after Python. The keys are stored on chats and profiles that switch a group
 * off, so renaming one orphans that setting — change the label, not the key.
 *
 * @type {Record<string, string>}
 */
export const TOOL_GROUP_LABELS = {
  documents: 'Documents',
  [WEB_GROUP]: 'Web',
  [PYTHON_GROUP]: 'Python',
  [SKILLS_GROUP]: 'Skills',
  rpg: 'RPG Tools',
}

/**
 * How long a skill may take. It runs whole inferences rather than a lookup, and
 * with tools of its own it runs up to SKILL_MAX_ROUNDS of them, so the limit
 * that suits a document read would cut off every call on a slow model.
 */
const SKILL_TIMEOUT_MS = SKILL_MAX_ROUNDS * 60000

// Register tools. Nothing about the story reaches the model except through
// these, so switching the group off is also how a prompt gets tested with no
// project behind it.
toolRegistry.register('read_document', readDocumentDefinition, executeReadDocument, 'documents')
toolRegistry.register(
  'describe_document',
  describeDocumentDefinition,
  executeDescribeDocument,
  'documents'
)
toolRegistry.register('list_documents', listDocumentsDefinition, executeListDocuments, 'documents')
toolRegistry.register(
  'search_documents',
  searchDocumentsDefinition,
  executeSearchDocuments,
  'documents'
)
toolRegistry.register(
  'create_document',
  createDocumentDefinition,
  executeCreateDocument,
  'documents'
)
toolRegistry.register('create_folder', createFolderDefinition, executeCreateFolder, 'documents')
toolRegistry.register(
  'update_document',
  updateDocumentDefinition,
  executeUpdateDocument,
  'documents'
)
toolRegistry.register('edit_document', editDocumentDefinition, executeEditDocument, 'documents')
toolRegistry.register('move_document', moveDocumentDefinition, executeMoveDocument, 'documents')
// With a trash to restore from, the model may delete.
toolRegistry.register(
  'delete_document',
  deleteDocumentDefinition,
  executeDeleteDocument,
  'documents'
)
toolRegistry.register(
  'append_document',
  appendDocumentDefinition,
  executeAppendDocument,
  'documents'
)
toolRegistry.register('list_comments', listCommentsDefinition, executeListComments, 'documents')
toolRegistry.register('add_comment', addCommentDefinition, executeAddComment, 'documents')
toolRegistry.register('reply_comment', replyCommentDefinition, executeReplyComment, 'documents')
toolRegistry.register(
  'resolve_comment',
  resolveCommentDefinition,
  executeResolveComment,
  'documents'
)

toolRegistry.register(
  EXPLORE_DOCUMENTS,
  exploreDocumentsDefinition,
  executeExploreDocuments,
  'documents',
  EXPLORE_TIMEOUT_MS
)

toolRegistry.register('roll_dice', diceToolDefinition, executeDiceTool, 'rpg')
toolRegistry.register('oracle', oracleDefinition, executeOracle, 'rpg')
toolRegistry.register('roll_table', rollTableDefinition, executeRollTable, 'rpg')
toolRegistry.register('draw_tarot', drawTarotDefinition, executeDrawTarot, 'rpg')
toolRegistry.register('generate_names', generateNamesDefinition, executeGenerateNames, 'rpg')

// Opted into rather than withheld, as a server's tools are: a search sends
// words out of the app, so no chat searches that was not asked to. See
// getEnabledToolDefinitions and web/config.js.
toolRegistry.register(
  'web_search',
  webSearchDefinition,
  executeWebSearch,
  WEB_GROUP,
  WEB_TIMEOUT_MS
)
toolRegistry.register(
  'read_web_page',
  readWebPageDefinition,
  executeReadWebPage,
  WEB_GROUP,
  WEB_TIMEOUT_MS
)
toolRegistry.register(
  SAVE_WEB_PAGE,
  saveWebPageDefinition,
  executeSaveWebPage,
  WEB_GROUP,
  SAVE_TIMEOUT_MS
)

// Opted into as the web is: a group added now would otherwise turn up in
// every chat there is. See python.js.
toolRegistry.register(
  RUN_PYTHON,
  runPythonDefinition,
  executeRunPython,
  PYTHON_GROUP,
  pythonCallTimeout
)

/** The built-in skills registered as tools, as last made. */
let builtInTools = /** @type {string[]} */ ([])

/**
 * Register every built-in skill the model may call, as the tool its SKILL.md
 * describes, and the harness's while it runs (`setTrialSkills` in
 * ../skills). None of the app's own is one yet: Compact is the writer's.
 *
 * One already registered is left where it is, so a change to the library does
 * not move the built-ins in the list the model is offered.
 */
function registerBuiltInTools() {
  const callable = builtInSkills().filter(skill => skill.model && skill.execute)
  for (const name of builtInTools) {
    if (!callable.some(skill => skill.name === name)) toolRegistry.unregister(name)
  }
  builtInTools = []
  for (const skill of callable) {
    builtInTools.push(skill.name)
    if (toolRegistry.has(skill.name)) continue
    toolRegistry.register(
      skill.name,
      toolDefinitionFor(skill),
      skill.execute,
      SKILLS_GROUP,
      SKILL_TIMEOUT_MS
    )
  }
}

registerBuiltInTools()
onSkillsChanged(registerBuiltInTools)

/** The tools the writer's own skills are registered under, as last made. */
let libraryTools = /** @type {string[]} */ ([])

/**
 * Register the writer's own skills the model may call, in place of whatever
 * was registered for them before: their library changes while the app runs.
 * One that would take a name another tool already answers to is left out
 * rather than allowed to replace it.
 *
 * And `use_skill`, when there is a skill to load with it, listing them all.
 */
function registerLibraryTools() {
  for (const name of libraryTools) toolRegistry.unregister(name)
  libraryTools = []
  toolRegistry.unregister(USE_SKILL)

  const loadable = loadableSkills()
  if (loadable.length > 0) {
    toolRegistry.register(USE_SKILL, useSkillDefinition(loadable), executeUseSkill, SKILLS_GROUP)
  }

  for (const skill of librarySkills()) {
    if (!skill.execute || toolRegistry.has(skill.name)) continue
    toolRegistry.register(
      skill.name,
      toolDefinitionFor(skill),
      skill.execute,
      SKILLS_GROUP,
      SKILL_TIMEOUT_MS
    )
    libraryTools.push(skill.name)
  }
}

registerLibraryTools()
onSkillsChanged(registerLibraryTools)

/**
 * How long a server's tool may take. It is someone else's service, doing who
 * knows what — a search, a page fetched and summarised — and the limit that
 * suits a document read would cut most of them off.
 */
const SERVER_TOOL_TIMEOUT_MS = 120000

/** The tools the servers are registered under, as last made. */
let serverTools = /** @type {string[]} */ ([])

/**
 * A server's tool as the model is told of it: the description the server
 * gave, which is what the writer was shown when they added it, and its input
 * schema as the parameters.
 *
 * @param {import('../../types/models.js').McpTool} tool
 * @returns {import('./registry.js').ToolDefinition}
 */
function serverToolDefinition(tool) {
  // A `$schema` line says which draft the schema was written to, and some
  // providers refuse a key they do not know.
  // eslint-disable-next-line no-unused-vars
  const { $schema, ...schema } = /** @type {Record<string, any>} */ (tool.inputSchema || {})
  return {
    type: /** @type {const} */ ('function'),
    function: {
      name: tool.exposed,
      description: tool.description || tool.title || '',
      parameters: { type: 'object', properties: {}, ...schema },
    },
  }
}

/**
 * Run a server's tool: its answer as the model reads it, or what went wrong,
 * said the way the writer would be told.
 *
 * @param {string} serverId
 * @param {string} name - The server's name for the tool
 * @param {Record<string, any>} args
 * @param {AbortSignal} [signal] - The call's, which the server is told of
 * @returns {Promise<string|{error: string}>}
 */
async function runServerTool(serverId, name, args, signal) {
  const server = getServer(serverId)
  if (!server) return { error: 'That server is no longer connected.' }
  try {
    // Waited for as long as the chat waits, not the SDK's minute.
    const options = { signal, timeout: SERVER_TOOL_TIMEOUT_MS }
    return withinLimit(resultForModel(await callServerTool(server, name, args, options)))
  } catch (error) {
    return { error: describeFailure(error) }
  }
}

/**
 * Register every connected server's tools, in place of whatever was
 * registered for them before. A tool whose name another tool already answers
 * to is left out rather than allowed to replace it.
 */
function registerServerTools() {
  for (const name of serverTools) toolRegistry.unregister(name)
  serverTools = []

  for (const server of allServers()) {
    if (!reachable(server)) continue
    for (const tool of server.tools || []) {
      if (toolRegistry.has(tool.exposed)) continue
      toolRegistry.register(
        tool.exposed,
        serverToolDefinition(tool),
        (args, context) => runServerTool(server.id, tool.name, args, context?.signal),
        serverGroup(server.id),
        SERVER_TOOL_TIMEOUT_MS
      )
      serverTools.push(tool.exposed)
    }
  }
}

registerServerTools()
onServersChanged(registerServerTools)

/**
 * The group whose calls went back with the conversation before every call
 * did. A turn written then still sends these, and only these; one written
 * since sends every call it made. See ai/context/build.js.
 */
const KEPT_GROUP = 'documents'

/**
 * Whether a call to this tool goes back from a turn written while only the
 * document calls did, until a summary stands in for it.
 * @param {string} name - Tool name
 * @returns {boolean}
 */
export function keptInConversation(name) {
  return toolRegistry.groupOf(name) === KEPT_GROUP
}

/**
 * Whether a chat is offered any of the document tools, by its own switches.
 * One that is reaches the project, and every turn of it carries the project
 * block; see composables/useAIContext.js.
 *
 * @param {import('./choice.js').ToolChoice|null} [choice] - The chat's
 * @returns {boolean}
 */
export function offersDocuments(choice) {
  return toolRegistry
    .getEnabledDefinitions(choice ?? {})
    .some(definition => toolRegistry.groupOf(definition.function.name) === 'documents')
}

/**
 * The time limit a tool has asked for, if it has asked for one.
 * @param {string} name - Tool name
 * @returns {number|undefined} Milliseconds, Infinity for none, or undefined to
 *   use the caller's default
 */
export function getToolTimeout(name) {
  return toolRegistry.timeoutFor(name)
}

/**
 * Get tool definitions for API requests
 * @returns {import('./registry.js').ToolDefinition[]} Array of tool definitions
 */
export function getToolDefinitions() {
  return toolRegistry.getDefinitions()
}

/**
 * The group a tool is registered in: undefined for what is no tool here.
 *
 * @param {string} name
 * @returns {string|undefined}
 */
export function groupOfTool(name) {
  return toolRegistry.groupOf(name)
}

/**
 * Whether a group can be offered here at all, whatever a chat's switches
 * say: the web while its extension is on and a service is set up to search,
 * Python while its extension is on in the desktop app. A server's tools are registered only
 * while it can be reached, and every other group always can be.
 *
 * @param {string|undefined} group
 * @returns {boolean}
 */
export function groupAvailable(group) {
  if (group === WEB_GROUP) return webSearchOffered()
  if (group === PYTHON_GROUP) return pythonOffered()
  return true
}

/**
 * Tool definitions minus whatever a chat has switched off (./choice.js),
 * whatever is off for the whole app (./everywhere.js), and any group that
 * can't be offered here.
 *
 * A skill the model loads is switched off by its name, like any tool, and
 * that takes it out of `use_skill`'s list; with none left, `use_skill` goes.
 *
 * @param {import('./choice.js').ToolChoice|null} [choice] - The chat's
 * @returns {import('./registry.js').ToolDefinition[]}
 */
export function getEnabledToolDefinitions(choice) {
  const off = new Set(choice?.disabledTools || [])
  return toolRegistry.getEnabledDefinitions(choice ?? {}).flatMap(definition => {
    const name = definition.function.name
    if (!groupAvailable(toolRegistry.groupOf(name)) || offEverywhere(name)) return []
    if (!webToolOffered(name)) return []
    if (name !== USE_SKILL) return [definition]
    const offered = loadableSkills().filter(skill => !off.has(skill.name))
    return offered.length > 0 ? [useSkillDefinition(offered)] : []
  })
}

/**
 * Definitions for a named set of tools — what a skill gets to work with.
 *
 * A skill's tools belong to its role, the way its prompt does, so this takes
 * the names as given. The chat's own selection is deliberately not consulted:
 * those switches say what the assistant the writer is talking to may do, and
 * the Director is not that assistant. Reading them here would mean switching
 * off RPG Tools quietly put the Director back to guessing at the outcomes
 * its advice turns on, with nothing to say it had.
 *
 * Skills are the exception, and only because of how deep they already are.
 * Every skill runs inside the turn that called it, sharing its budget and its
 * clock, so a skill reaching a skill is a nesting a model would be choosing the
 * depth of. SKILL_MAX_DEPTH is where that stops: at the last permitted depth
 * the skills are dropped from the names and everything else is offered as
 * asked. A role naming a skill it cannot have loses that one tool, not its
 * turn.
 *
 * @param {string[]} names - Tool names the skill's role needs
 * @param {number} [depth] - How many skills deep the caller already is. The
 *   turn itself is 0, so a skill's own tools resolve at 1 by default.
 * @returns {import('./registry.js').ToolDefinition[]}
 */
export function getToolDefinitionsFor(names, depth = 1) {
  const asked = names || []
  const allowed = depth < SKILL_MAX_DEPTH ? asked : asked.filter(name => !isSkill(name))
  return toolRegistry.getDefinitionsFor(allowed)
}

/**
 * Whether this name belongs to a skill — a tool whose work is another
 * inference, rather than a lookup or a roll.
 *
 * getToolDefinitionsFor asks, because a skill is the one kind of tool whose
 * cost is another turn of the loop it is already inside. See SKILL_MAX_DEPTH.
 * `use_skill` is in the skills group and is not one: it hands back text, and
 * runs nothing.
 *
 * @param {string} name - Tool name
 * @returns {boolean}
 */
export function isSkill(name) {
  return name !== USE_SKILL && toolRegistry.groupOf(name) === SKILLS_GROUP
}

/**
 * Whether a call to this tool is a draw: dice, the oracle, a table, tarot or
 * names, every tool in the RPG group. Asked for twice in one round, such a
 * call is two draws rather than a repeat. See ai/rounds.js.
 *
 * @param {string} name - Tool name
 * @returns {boolean}
 */
export function drawsByChance(name) {
  return toolRegistry.groupOf(name) === 'rpg'
}

/**
 * The group a tool is in: for the switch over a skill, which is its group's.
 *
 * @param {string} name - Tool name
 * @returns {string|undefined} Undefined if no tool has that name
 */
export function toolGroupOf(name) {
  return toolRegistry.groupOf(name)
}

/**
 * Whether calling this tool hands the turn's reply to it: a skill whose answer
 * is the reply. The turn runs it, puts what it writes in front of the writer
 * as the answer, and ends there — the model that called it does not get the
 * text back to rewrite. See runCompletionLoop in composables/useAIChat.js.
 *
 * @param {string} name - Tool name
 * @returns {boolean}
 */
export function handsOverReply(name) {
  return isSkill(name) && getSkill(name)?.output === 'reply'
}

/**
 * Registered tools arranged into groups, for the settings UI: where each
 * comes from, the documents first, then the web, Python and each server, then
 * the skills and the RPG tools. Only the groups that can be offered here.
 *
 * @returns {import('./registry.js').ToolGroup[]}
 */
export function getToolGroups() {
  const { documents, [WEB_GROUP]: web, [PYTHON_GROUP]: python, ...rest } = TOOL_GROUP_LABELS
  /** @type {Record<string, string>} */
  const labels = { documents, [WEB_GROUP]: web, [PYTHON_GROUP]: python }
  for (const server of allServers()) {
    if (reachable(server)) labels[serverGroup(server.id)] = server.name
  }
  return toolRegistry
    .getGroups({ ...labels, ...rest })
    .filter(group => groupAvailable(group.id))
    .map(group => ({
      ...group,
      definitions: group.definitions.filter(definition => webToolOffered(definition.function.name)),
    }))
}

/**
 * Whether the model has a tool by this name: for keeping a skill of the
 * writer's from taking one.
 *
 * @param {string} name
 * @returns {boolean}
 */
export function hasTool(name) {
  return toolRegistry.has(name)
}

/**
 * Execute a tool call
 * @param {import('./registry.js').ToolCall} toolCall - The tool call to execute
 * @param {import('./registry.js').ToolContext} [context] - Execution context
 * @returns {Promise<import('./registry.js').ToolResult>} Tool result
 */
export async function executeTool(toolCall, context) {
  return toolRegistry.execute(toolCall, context)
}

/**
 * Check if any tools are available
 * @returns {boolean} True if tools are registered
 */
export function hasTools() {
  return toolRegistry.hasTools()
}

export { toolRegistry }
