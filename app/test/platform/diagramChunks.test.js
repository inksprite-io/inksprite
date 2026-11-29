// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { onlyForDiagrams } from '../../src/platform/diagramChunks.js'

/**
 * A built chunk, as Rollup describes one.
 *
 * @param {string} fileName
 * @param {{modules?: string[], imports?: string[], later?: string[], entry?: boolean}} [of]
 */
const chunk = (fileName, { modules = [], imports = [], later = [], entry = false } = {}) => ({
  type: 'chunk',
  fileName,
  moduleIds: modules,
  imports,
  dynamicImports: later,
  isEntry: entry,
})

/** A build: the app, what it loads later, and Mermaid with what Mermaid brings. */
const build = () => {
  const files = [
    chunk('assets/index.js', {
      modules: ['/app/src/main.js'],
      imports: ['assets/shared.js'],
      later: ['assets/mermaid.core.js', 'assets/katex.js'],
      entry: true,
    }),
    chunk('assets/shared.js', { modules: ['/app/node_modules/marked/lib/marked.esm.js'] }),
    chunk('assets/katex.js', { modules: ['/app/node_modules/katex/dist/katex.mjs'] }),
    chunk('assets/mermaid.core.js', {
      modules: ['/app/node_modules/mermaid/dist/mermaid.core.mjs'],
      imports: ['assets/shared.js', 'assets/d3.js'],
      later: ['assets/flowDiagram.js', 'assets/katex.js'],
    }),
    chunk('assets/flowDiagram.js', {
      modules: ['/app/node_modules/mermaid/dist/chunks/mermaid.core/flowDiagram.mjs'],
      imports: ['assets/d3.js'],
      later: ['assets/elk.js'],
    }),
    chunk('assets/d3.js', { modules: ['/app/node_modules/d3/src/index.js'] }),
    chunk('assets/elk.js', { modules: ['/app/node_modules/elkjs/lib/elk.bundled.js'] }),
    { type: 'asset', fileName: 'assets/index.css' },
  ]
  return /** @type {any} */ (Object.fromEntries(files.map(file => [file.fileName, file])))
}

describe('the scripts only a diagram needs', () => {
  it('are Mermaid’s own and what only Mermaid brings, now or later', () => {
    expect(onlyForDiagrams(build()).sort()).toEqual([
      'assets/d3.js',
      'assets/elk.js',
      'assets/flowDiagram.js',
      'assets/mermaid.core.js',
    ])
  })

  it('are never a script the app asks for as well', () => {
    const found = onlyForDiagrams(build())
    expect(found).not.toContain('assets/shared.js')
    expect(found).not.toContain('assets/katex.js')
    expect(found).not.toContain('assets/index.js')
  })

  it('are none in a build without Mermaid', () => {
    const bundle = build()
    for (const name of ['assets/mermaid.core.js', 'assets/flowDiagram.js']) delete bundle[name]
    expect(onlyForDiagrams(bundle)).toEqual([])
  })
})
