/**
 * @module utils/tagAttributes
 * @description The attributes of a tag a model writes in a reply, `<dice>`
 * or `<spoiler>`, read forgivingly: either quote or none, any case, the first
 * of a name standing. Only what is between a tag's name and its end is read;
 * what any attribute says is the caller's to check.
 */

/** One attribute: its name, and its value in either quote or none. */
const ATTRIBUTE = /([a-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`/]+))/gi

/**
 * A tag's attributes by name, in lower case; the first of a name stands.
 *
 * @param {string} written - What is between the tag's name and its end
 * @returns {Map<string, string>}
 */
export function attributesOf(written) {
  /** @type {Map<string, string>} */
  const found = new Map()
  for (const [, name, double, single, bare] of written.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase()
    if (!found.has(key)) found.set(key, double ?? single ?? bare ?? '')
  }
  return found
}
