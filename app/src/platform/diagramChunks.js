/**
 * @module platform/diagramChunks
 * @description Which of a build's scripts only a diagram needs, for the
 * service worker to leave out of what it keeps up front. Run by the build
 * (`vite.config.js`), never by the app: it is here, under `src/`, because
 * the test server's container is handed this folder and little else.
 */

/**
 * The built scripts that only a diagram needs: what Mermaid's own chunk
 * brings with it, at once or later, that nothing else in the app asks for.
 * A script Mermaid shares with the app is not among them.
 *
 * @param {import('rollup').OutputBundle} bundle
 * @returns {string[]} Their paths in the build
 */
export function onlyForDiagrams(bundle) {
  const chunks = new Map(
    Object.values(bundle)
      .filter(file => file.type === 'chunk')
      .map(chunk => [chunk.fileName, /** @type {import('rollup').OutputChunk} */ (chunk)])
  )
  /**
   * Every chunk reached from some, never going into those barred.
   *
   * @param {Iterable<string>} from
   * @param {Set<string>} barred
   */
  const reached = (from, barred) => {
    const seen = new Set()
    const queue = [...from].filter(name => !barred.has(name))
    for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
      const chunk = chunks.get(name)
      if (!chunk || seen.has(name)) continue
      seen.add(name)
      for (const next of [...chunk.imports, ...chunk.dynamicImports]) {
        if (!barred.has(next)) queue.push(next)
      }
    }
    return seen
  }
  const mermaid = new Set(
    [...chunks.values()]
      .filter(chunk => chunk.moduleIds.some(id => /\/node_modules\/mermaid\/dist\//.test(id)))
      .map(chunk => chunk.fileName)
  )
  const entries = [...chunks.values()].filter(chunk => chunk.isEntry).map(chunk => chunk.fileName)
  const withoutMermaid = reached(entries, mermaid)
  return [...reached(mermaid, new Set())].filter(name => !withoutMermaid.has(name))
}
