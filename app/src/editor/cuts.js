/**
 * @module editor/cuts
 * @description Where the block holding a position meets the block before or
 * after it, as ProseMirror's joins find it: up through every ancestor the
 * block is the first or the last of. The keys at the edges of lists and
 * tables ask what is on the other side.
 */

/**
 * @typedef {import('prosemirror-model').ResolvedPos} ResolvedPos
 */

/**
 * Where the block holding `$pos` meets the block before it.
 *
 * @param {ResolvedPos} $pos
 * @returns {ResolvedPos | null}
 */
export function cutBefore($pos) {
  for (let depth = $pos.depth - 1; depth >= 0; depth--) {
    if ($pos.index(depth) > 0) return $pos.doc.resolve($pos.before(depth + 1))
    if ($pos.node(depth).type.spec.isolating) break
  }
  return null
}

/**
 * Where the block holding `$pos` meets the block after it.
 *
 * @param {ResolvedPos} $pos
 * @returns {ResolvedPos | null}
 */
export function cutAfter($pos) {
  for (let depth = $pos.depth - 1; depth >= 0; depth--) {
    const parent = $pos.node(depth)
    if ($pos.index(depth) < parent.childCount - 1) return $pos.doc.resolve($pos.after(depth + 1))
    if (parent.type.spec.isolating) break
  }
  return null
}
