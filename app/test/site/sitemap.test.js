// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

const DOCS = new URL('../../../docs/', import.meta.url)
const read = path => readFileSync(new URL(path, DOCS), 'utf8')

/** What makes a file under `src/pages/` a page: Astro's own, or Markdown. */
const PAGE = /\.(astro|md|mdx)$/

/**
 * The address of each page under a folder of `src/pages/`, those in its
 * folders among them: `index` is its folder's own address.
 * @param {string} folder - From `src/pages/`, ending in a slash or empty
 * @returns {string[]}
 */
const pagesIn = folder =>
  readdirSync(new URL(`src/pages/${folder}`, DOCS), { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return pagesIn(`${folder}${entry.name}/`)
    if (!PAGE.test(entry.name)) return []
    const name = entry.name.replace(PAGE, '')
    return [name === 'index' ? `/${folder}` : `/${folder}${name}/`]
  })

// inksprite.io's own pages are listed by hand (`docs/public/sitemap-site.xml`),
// the build's sitemap being the guide's, under the guide's address.
describe("inksprite.io's sitemap", () => {
  it('lists each of the site’s own pages, and nothing else', () => {
    const listed = [...read('public/sitemap-site.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      ([, address]) => address
    )
    expect(listed.sort()).toEqual(
      pagesIn('')
        .map(page => `https://inksprite.io${page}`)
        .sort()
    )
  })

  it('is named to crawlers beside the guide’s, at the address the guide is built for', () => {
    const robots = read('public/robots.txt')
    const [, site] = /site: '([^']+)'/.exec(read('astro.config.mjs')) ?? []
    expect(site).toBe('https://docs.inksprite.io')
    expect(robots).toContain('Sitemap: https://inksprite.io/sitemap-site.xml')
    expect(robots).toContain(`Sitemap: ${site}/sitemap-index.xml`)
  })
})
