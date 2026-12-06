/**
 * @module ai/tools/defined
 * @description A tool's definition, as the model is sent it: what it takes,
 * from the code, and what it is told of it, from the tool's prompt file
 * (`ai/prompts/tools/<group>/<tool>.md`; see ai/prompts/text.js).
 *
 * The code gives each parameter its type, and which are required; the file
 * gives the tool's description, and a description for every parameter. A
 * parameter the file doesn't describe, or one it describes that the code
 * doesn't take, is refused as the module loads, so neither goes unnoticed.
 */

import { filled, partsOf, promptText } from '@/ai/prompts/text.js'

/** @typedef {import('./registry.js').ToolDefinition} ToolDefinition */

/**
 * A schema with each of its parameters' descriptions put in from the parts of
 * a file, a list's items' as `list.name`.
 *
 * @param {Record<string, any>} schema - An object's schema, without descriptions
 * @param {Map<string, string>} parts - The file's, by heading
 * @param {string} file - Its path, to name in what goes wrong
 * @param {string} [prefix] - For a list's items: the list's name and a dot
 * @param {Set<string>} [used] - The headings taken, to say which were not
 * @returns {Record<string, any>}
 */
export function describedSchema(schema, parts, file, prefix = '', used = new Set()) {
  const properties = Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([name, property]) => {
      const key = `${prefix}${name}`
      // A list's item that its own file says nothing of is what the
      // parameter of its name is: `edits.old` is `old`.
      const said = parts.get(key) ?? (prefix ? parts.get(name) : undefined)
      if (said === undefined) throw new Error(`${file}.md says nothing of the parameter ${key}`)
      used.add(parts.has(key) ? key : name)
      const items = property.items?.properties
        ? describedSchema(property.items, parts, file, `${key}.`, used)
        : property.items
      return [name, { ...property, description: said, ...(items ? { items } : {}) }]
    })
  )
  return { ...schema, properties }
}

/**
 * A tool's definition: its name, its description and its parameters, each
 * described as its prompt file says.
 *
 * @param {string} file - The tool's prompt file, from ai/prompts without
 *   `.md`: `tools/documents/read`
 * @param {string} name - What the model calls it
 * @param {Record<string, any>} parameters - Its parameters' schema, without
 *   descriptions
 * @param {Record<string, string|number>} [values] - What the file's
 *   `{{name}}`s are filled in with
 * @param {Map<string, string>} [shared] - Parameters described elsewhere,
 *   for those the file says nothing of: what every tool of a connected app
 *   takes
 * @returns {ToolDefinition}
 * @throws {Error} When the file and the parameters don't agree
 */
export function defineTool(file, name, parameters, values = {}, shared = new Map()) {
  const { body, parts } = partsOf(filled(promptText(file), values))
  /** @type {Set<string>} */
  const used = new Set()
  const described = describedSchema(parameters, new Map([...shared, ...parts]), file, '', used)
  const unknown = [...parts.keys()].filter(key => !used.has(key))
  if (unknown.length > 0) {
    throw new Error(`${file}.md describes what ${name} doesn't take: ${unknown.join(', ')}`)
  }
  return {
    type: /** @type {const} */ ('function'),
    function: { name, description: body, parameters: described },
  }
}
