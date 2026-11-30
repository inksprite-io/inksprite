// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/** The page's content security policy, as index.html has it, by directive. */
const policy = () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const written = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(page)?.[1] ?? ''
  return Object.fromEntries(
    written.split(';').map(directive => {
      const [name, ...sources] = directive.trim().split(/\s+/)
      return [name, sources]
    })
  )
}

describe('the page’s content security policy', () => {
  it('runs only the app’s own scripts', () => {
    expect(policy()['script-src']).toEqual(["'self'"])
    expect(policy()['object-src']).toEqual(["'none'"])
    expect(policy()['base-uri']).toEqual(["'none'"])
  })

  it('loads pictures, sound and video only from the app and what it made', () => {
    // One from elsewhere is a request that carries whatever its address says:
    // text a model or a shared document wrote can put one in the page.
    expect(policy()['img-src']).toEqual(["'self'", 'data:', 'blob:'])
    expect(policy()['media-src']).toEqual(["'self'", 'data:', 'blob:'])
  })

  it('frames nothing but a terminal', () => {
    expect(policy()['frame-src']).toEqual(['terminal:'])
  })
})
