/**
 * @module editor/headings
 * @description A document's headings, in order: what its contents list, and
 * what a link to a heading is made from (`useDocumentLinks`).
 */

/**
 * A heading in a document.
 *
 * @typedef {Object} DocHeading
 * @property {string} title - Its words
 * @property {number} level - 1 to 6
 * @property {number} pos - Where its node starts; its text starts one further
 */

/**
 * Each document's headings, read once: a document is a value, and a new one
 * is made by every change.
 *
 * @type {WeakMap<import('prosemirror-model').Node, DocHeading[]>}
 */
const read = new WeakMap()

/**
 * The headings of a document, in order. One with no words is left out: there
 * is nothing to call it.
 *
 * @param {import('prosemirror-model').Node} doc
 * @returns {DocHeading[]}
 */
export function headingsIn(doc) {
  const known = read.get(doc)
  if (known) return known
  /** @type {DocHeading[]} */
  const found = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const title = node.textContent.trim()
      if (title) found.push({ title, level: node.attrs.level, pos })
    }
    return !node.isTextblock
  })
  read.set(doc, found)
  return found
}
