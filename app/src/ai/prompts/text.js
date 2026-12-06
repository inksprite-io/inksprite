/**
 * @module ai/prompts/text
 * @description The words a model is sent, read from the Markdown files
 * beside this one: a profile's prompt, a job's, a tool's description and its
 * parameters', and what a connected app is told. The code says what a tool
 * takes and what it does; these files say what the model is told of it.
 *
 * A file is sent as it is written, trimmed. Two forms are read out of one:
 *
 * - **Parts.** A tool's file is its description, then a `## name` heading for
 *   each parameter with that parameter's description under it. A parameter of
 *   a list's items is `## list.name`.
 * - **Values.** `{{name}}` in a file is filled in from the code, for a number
 *   the code also uses: a limit, a default.
 *
 * A connected app's instructions mark a line that is only for a connection
 * that writes with `<!-- writes -->` at its end, and one only for a
 * connection that reads with `<!-- reads -->`.
 */

/** Every prompt file, by its path from this folder, as written. */
const FILES = /** @type {Record<string, string>} */ (
  import.meta.glob('./**/*.md', { query: '?raw', import: 'default', eager: true })
)

/**
 * A prompt file's text, trimmed.
 *
 * @param {string} path - From this folder, without `.md`: `tools/documents/read`
 * @returns {string}
 * @throws {Error} When there is no such file
 */
export function promptText(path) {
  const text = FILES[`./${path}.md`]
  if (typeof text !== 'string') throw new Error(`No prompt file ${path}.md`)
  return text.trim()
}

/**
 * Whether there is a prompt file at a path.
 *
 * @param {string} path - From this folder, without `.md`
 * @returns {boolean}
 */
export const hasPromptText = path => typeof FILES[`./${path}.md`] === 'string'

/**
 * A text with its `{{name}}`s filled in.
 *
 * @param {string} text
 * @param {Record<string, string|number>} values
 * @returns {string}
 * @throws {Error} When the text names a value it wasn't given
 */
export function filled(text, values) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`No value for {{${name}}}`)
    return String(values[name])
  })
}

/**
 * A file read as its parts: what comes before the first `## ` heading, and
 * the text under each heading, by the heading.
 *
 * @param {string} text
 * @returns {{body: string, parts: Map<string, string>}}
 */
export function partsOf(text) {
  const [body, ...rest] = text.split(/^## (.+)$/m)
  /** @type {Map<string, string>} */
  const parts = new Map()
  for (let at = 0; at < rest.length; at += 2) parts.set(rest[at].trim(), rest[at + 1].trim())
  return { body: body.trim(), parts }
}

/**
 * The lines of a text for a connection that writes or one that only reads:
 * a line marked for the other is left out, and the marks go.
 *
 * @param {string} text
 * @param {boolean} writes
 * @returns {string}
 */
export function forConnection(text, writes) {
  const leftOut = writes ? '<!-- reads -->' : '<!-- writes -->'
  return text
    .split('\n')
    .filter(line => !line.trimEnd().endsWith(leftOut))
    .map(line => line.replace(/\s*<!-- (writes|reads) -->\s*$/, ''))
    .join('\n')
}
