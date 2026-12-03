// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

const DOCS = new URL('../../../docs/', import.meta.url)
const read = path => readFileSync(new URL(path, DOCS), 'utf8')

// inksprite.io's own pages are listed by hand (`docs/public/sitemap-site.xml`),
// the build's sitemap being the guide's, under the guide's address.
describe("inksprite.io's sitemap", () => {
  it('lists each of the site’s own pages, and nothing else', () => {
    const pages = readdirSync(new URL('src/pages/', DOCS))
      .filter(name => name.endsWith('.astro'))
      .map(name => (name === 'index.astro' ? '/' : `/${name.replace(/\.astro$/, '')}/`))
    const listed = [...read('public/sitemap-site.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      ([, address]) => address
    )
    expect(listed.sort()).toEqual(pages.map(page => `https://inksprite.io${page}`).sort())
  })

  it('is named to crawlers beside the guide’s, at the address the guide is built for', () => {
    const robots = read('public/robots.txt')
    const [, site] = /site: '([^']+)'/.exec(read('astro.config.mjs')) ?? []
    expect(site).toBe('https://docs.inksprite.io')
    expect(robots).toContain('Sitemap: https://inksprite.io/sitemap-site.xml')
    expect(robots).toContain(`Sitemap: ${site}/sitemap-index.xml`)
  })
})
