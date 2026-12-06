/**
 * @module scripts/prompts
 * @description Every tool a chat's model or a connected app is offered, as
 * the model is told of it, in one Markdown document: what the tools' prompt
 * files (`src/ai/prompts/`) come to once the code has put them together with
 * what each tool takes, and how much each costs on every request.
 *
 * The prompt files are what to edit; this is what to read to see what came of
 * it, all in one place and in the order a model meets it. It is the "Tool
 * reference" in the writer's design project.
 *
 * @example
 * npm run prompts                      # to the terminal
 * npm run prompts -- --out reference.md
 * npm run prompts -- --json            # the definitions as they are sent
 */

import { writeFileSync } from 'node:fs'
import { getToolDefinitions, groupOfTool } from '@/ai/tools/index.js'
import { DOCUMENT_ROWS } from '@/ai/tools/choice.js'
import { useSkillDefinition } from '@/ai/tools/skills/use_skill.js'
import { HANDS_OVER_REPLY } from '@/ai/skills/format.js'
import { promptText } from '@/ai/prompts/text.js'
import { toolsFor } from '@/apps/tools.js'
import { instructionsFor } from '@/apps/protocol.js'

const args = process.argv.slice(2).filter(arg => arg !== '--')
const outAt = args.indexOf('--out')
const out = outAt >= 0 ? args[outAt + 1] : null

const chat = getToolDefinitions().map(definition => definition.function)
const WRITER = {
  id: 'app',
  name: 'An app',
  projects: [],
  readOnly: false,
  address: 'http://127.0.0.1:4657',
}
const outside = toolsFor(WRITER)

if (args.includes('--json')) {
  const json = JSON.stringify(
    { chat, app: outside, instructions: instructionsFor(WRITER) },
    null,
    2
  )
  if (out) writeFileSync(out, json)
  else console.log(json)
  process.exit(0)
}

/**
 * Characters of description the model reads: the tool's and its parameters'.
 * @param {string} description
 * @param {Record<string, any>} parameters
 */
function sizeOf(description, parameters) {
  let size = description.length
  /** @param {Record<string, any>} schema */
  const walk = schema => {
    for (const property of Object.values(schema?.properties ?? {})) {
      size += (property.description || '').length
      if (property.items) walk(property.items)
    }
  }
  walk(parameters)
  return size
}

/** @param {number} n */
const counted = n => n.toLocaleString('en-US')

/** @param {Record<string, any>} property */
const typeOf = property => {
  if (property.enum) return property.enum.map(value => `\`${value}\``).join(' / ')
  if (property.type === 'array') return `list of ${property.items?.type ?? 'values'}`
  return property.type ?? 'any'
}

/**
 * The parameters, a line each.
 * @param {Record<string, any>} parameters
 * @param {number} [depth]
 * @returns {string[]}
 */
function parameterLines(parameters, depth = 0) {
  const required = new Set(parameters?.required ?? [])
  const lines = []
  for (const [name, property] of Object.entries(parameters?.properties ?? {})) {
    const pad = '  '.repeat(depth)
    const need = required.has(name) ? ', required' : ''
    lines.push(`${pad}- \`${name}\` (${typeOf(property)}${need}): ${property.description ?? ''}`)
    if (property.items?.properties) lines.push(...parameterLines(property.items, depth + 1))
  }
  return lines.length > 0 ? lines : ['- None.']
}

const GROUP_LABELS = { rpg: 'RPG tools', web: 'Web tools', python: 'Python' }

/** @param {string} name */
function offeredIn(name) {
  const row = DOCUMENT_ROWS.find(one => one.tools.includes(name))
  const app = outside.some(tool => tool.name === name) ? ', and a connected app' : ''
  if (row) return `a chat with the documents' ${row.label} switch on${app}`
  return `a chat with the ${GROUP_LABELS[groupOfTool(name)] ?? groupOfTool(name)} on${app}`
}

const lines = []
const say = (/** @type {string[]} */ ...more) => lines.push(...more)

say(
  '# Tools as the model sees them',
  '',
  "Every tool a chat's model or a connected app is offered, as the model is told of it: its description and its parameters, put together from the prompt files in `app/src/ai/prompts/` and what the code says each tool takes. Made by `npm run prompts`.",
  '',
  '## Sizes',
  '',
  "Characters of description the model reads on every request while the tool is on: the description and every parameter's, without the JSON around them.",
  '',
  '| Tool | Group | Description | With parameters |',
  '| --- | --- | --- | --- |'
)
let total = 0
for (const tool of chat) {
  const size = sizeOf(tool.description, tool.parameters)
  total += size
  say(
    `| \`${tool.name}\` | ${groupOfTool(tool.name)} | ${counted(tool.description.length)} | ${counted(size)} |`
  )
}
say(`| **All ${chat.length}** | | | **${counted(total)}** |`, '')

for (const tool of chat) {
  say(`## ${tool.name}`, '')
  say(
    `*Offered in ${offeredIn(tool.name)}. ${counted(sizeOf(tool.description, tool.parameters))} characters.*`,
    ''
  )
  say(tool.description, '', '**Parameters**', '', ...parameterLines(tool.parameters), '')
}

const example = useSkillDefinition([
  { name: 'house-style', description: 'The house style for headings, numbers and names.' },
  { name: 'interview', description: 'Interview the user to fill in a character sheet.' },
]).function
say(
  '## use_skill',
  '',
  '*Offered while there is a skill the model loads into the conversation, listing each. Here with two made-up ones.*',
  '',
  example.description,
  '',
  '**Parameters**',
  '',
  ...parameterLines(example.parameters),
  '',
  `A skill that runs on its own is a tool under its name, described by its SKILL.md's \`description\`, with "${HANDS_OVER_REPLY}" after it where its answer is the reply.`,
  ''
)

say(
  '## Connected apps',
  '',
  'An app is offered the document tools, without `explore_documents`, each with a `project` parameter, and `suggest` on those that change text; the tools only an app has; and these instructions as it connects (`apps/instructions.md`, here for a connection that writes):',
  '',
  instructionsFor(WRITER),
  ''
)
const chatByName = new Map(chat.map(tool => [tool.name, tool]))
for (const tool of outside) {
  const own = chatByName.get(tool.name)
  if (own && own.description === tool.description) continue
  say(
    `### ${tool.name}`,
    '',
    own ? '*Told otherwise than a chat.*' : '*Only a connected app has it.*',
    ''
  )
  say(tool.description, '', '**Parameters**', '', ...parameterLines(tool.inputSchema), '')
}

say(
  '## Where the words are',
  '',
  '- A chat tool: `ai/prompts/tools/<group>/<tool>.md`, beside its code at `ai/tools/<group>/<tool>.js`.',
  '- What a connected app is told: `ai/prompts/apps/`.',
  "- A profile's prompt: `ai/prompts/profiles/`. A job's: `ai/prompts/jobs/`.",
  "- What a tool's result says, and its errors, are in its code.",
  ''
)
// Read so a missing file fails here, and not only in the app.
promptText('apps/instructions')

const text = lines.join('\n')
if (out) {
  writeFileSync(out, text)
  console.log(`wrote ${out}: ${counted(text.length)} characters`)
} else console.log(text)
