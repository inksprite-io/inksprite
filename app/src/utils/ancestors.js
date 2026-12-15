/**
 * @module utils/ancestors
 * @description The documents above a document, nearest first, by a walk up
 * the tree that always comes to an end. Two devices' moves merged can leave
 * a loop, two folders each in the other, until sync puts the tree right
 * (`cloud/tree.js`), and a member of a shared project can write one on
 * purpose: a walk that went on while there was a parent would never stop.
 */

/**
 * @typedef {Object} TreeRow
 * @property {string} id
 * @property {string} [parentId]
 */

/**
 * Each document above this one, nearest first, up to the top or to a parent
 * that isn't there, and none twice: in a loop, the walk stops where it would
 * come round again.
 *
 * @template {TreeRow} T
 * @param {(id: string) => T|null|undefined} get - Documents by id
 * @param {T|null|undefined} document
 * @returns {Generator<T>}
 */
export function* ancestorsOf(get, document) {
  if (!document) return
  const passed = new Set([document.id])
  let at = document.parentId ? get(document.parentId) : null
  while (at && !passed.has(at.id)) {
    passed.add(at.id)
    yield at
    at = at.parentId ? get(at.parentId) : null
  }
}
