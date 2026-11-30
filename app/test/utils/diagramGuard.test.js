/* global crypto, Event, TextEncoder */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const DRAWING = 'inksprite_diagram_drawing:'
const REFUSED = 'inksprite_diagrams_refused'

/** A diagram's mark, as the guard makes it. */
const markOf = async source => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return [...new Uint8Array(digest).slice(0, 12)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** The guard, anew: a window reads what dead ones left once, as it starts. */
const fresh = async () => {
  vi.resetModules()
  return import('../../src/utils/diagramGuard.js')
}

/**
 * The browser's locks, with these held by windows still open. A lock asked
 * for is held from then on, as a window's own is.
 *
 * @param {string[]} [held]
 */
const locksWith = (held = []) => {
  const names = [...held]
  const locks = {
    query: vi.fn(async () => ({ held: names.map(name => ({ name })) })),
    request: vi.fn((name, hold) => {
      names.push(name)
      hold()
      return new Promise(() => {})
    }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return { locks, names }
}

/** The notes windows have left of what they are drawing, by their locks. */
const notes = () =>
  Object.fromEntries(
    Object.keys(localStorage)
      .filter(key => key.startsWith(DRAWING))
      .map(key => [key.slice(DRAWING.length), localStorage.getItem(key)])
  )

beforeEach(() => {
  localStorage.clear()
  locksWith()
})

afterEach(() => {
  localStorage.clear()
  delete navigator.locks
  vi.restoreAllMocks()
})

describe('a diagram being drawn', () => {
  it('is noted under this window’s lock while it is drawn, and not after', async () => {
    const { names } = locksWith()
    const { guarded } = await fresh()
    let during = null

    const drawn = await guarded('flowchart LR', async () => {
      during = notes()
      return { drawing: 'the picture' }
    })

    expect(drawn).toEqual({ drawing: 'the picture' })
    // The lock is the window's own, taken before anything is drawn.
    expect(names).toHaveLength(1)
    expect(during).toEqual({ [names[0]]: await markOf('flowchart LR') })
    expect(notes()).toEqual({})
  })

  it('has its note rubbed out when the drawing fails', async () => {
    const { guarded } = await fresh()

    await expect(
      guarded('flowchart LR', async () => {
        throw new Error('no')
      })
    ).rejects.toThrow('no')

    expect(notes()).toEqual({})
  })

  it('has its note rubbed out when the window is closed in the ordinary way', async () => {
    const { guarded } = await fresh()
    let leave = () => {}
    const closed = guarded('flowchart LR', () => new Promise(done => (leave = done)))
    await vi.waitFor(() => expect(Object.keys(notes())).toHaveLength(1))

    window.dispatchEvent(new Event('pagehide'))

    expect(notes()).toEqual({})
    leave({})
    await closed
  })
})

describe('a diagram a window died drawing', () => {
  it('is not drawn again, and says why', async () => {
    localStorage.setItem(`${DRAWING}a-dead-window`, await markOf('gantt\n  a : 90000000d'))
    const { guarded, STOPPED } = await fresh()
    const draw = vi.fn(async () => ({ drawing: 'the picture' }))

    expect(await guarded('gantt\n  a : 90000000d', draw)).toEqual({ error: STOPPED })

    expect(draw).not.toHaveBeenCalled()
    expect(STOPPED).toBe(
      'This diagram isn’t drawn, because drawing it stopped the app before. Change its text to try again.'
    )
    // The dead window's note is gone, and the diagram is remembered.
    expect(notes()).toEqual({})
    expect(JSON.parse(localStorage.getItem(REFUSED))).toEqual([
      await markOf('gantt\n  a : 90000000d'),
    ])
  })

  it('stays undrawn in every window opened after', async () => {
    localStorage.setItem(REFUSED, JSON.stringify([await markOf('stuck')]))
    const { guarded, STOPPED } = await fresh()

    expect(await guarded('stuck', async () => 'drawn')).toEqual({ error: STOPPED })
  })

  it('is drawn once its text is changed, as any other is', async () => {
    localStorage.setItem(`${DRAWING}a-dead-window`, await markOf('stuck'))
    const { guarded } = await fresh()

    expect(await guarded('stuck, but shorter', async () => 'drawn')).toBe('drawn')
    expect(await guarded('another', async () => 'drawn')).toBe('drawn')
  })

  it('is left to its window while that window is still open, drawing or stuck', async () => {
    locksWith(['a-live-window'])
    localStorage.setItem(`${DRAWING}a-live-window`, await markOf('slow'))
    const { guarded } = await fresh()

    expect(await guarded('slow', async () => 'drawn')).toBe('drawn')

    expect(notes()).toEqual({ 'a-live-window': await markOf('slow') })
    expect(localStorage.getItem(REFUSED)).toBeNull()
  })

  it('is taken for dead where the browser has no locks to ask', async () => {
    delete navigator.locks
    localStorage.setItem(`${DRAWING}some-window`, await markOf('stuck'))
    const { guarded, STOPPED } = await fresh()

    expect(await guarded('stuck', async () => 'drawn')).toEqual({ error: STOPPED })
    expect(await guarded('fine', async () => 'drawn')).toBe('drawn')
  })

  it('pushes out the oldest once fifty are kept', async () => {
    const marks = Array.from({ length: 50 }, (_, i) => `mark-${i}`)
    localStorage.setItem(REFUSED, JSON.stringify(marks))
    localStorage.setItem(`${DRAWING}a-dead-window`, await markOf('one more'))
    const { guarded } = await fresh()

    await guarded('anything', async () => 'drawn')

    const kept = JSON.parse(localStorage.getItem(REFUSED))
    expect(kept).toHaveLength(50)
    expect(kept[0]).toBe('mark-1')
    expect(kept.at(-1)).toBe(await markOf('one more'))
  })
})

describe('where nothing can be written down', () => {
  it('draws all the same', async () => {
    const { guarded } = await fresh()
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await guarded('flowchart LR', async () => 'drawn')).toBe('drawn')
    expect(logged).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('refuses nothing where what was kept can’t be read', async () => {
    localStorage.setItem(REFUSED, 'not json')
    const { guarded } = await fresh()

    expect(await guarded('flowchart LR', async () => 'drawn')).toBe('drawn')
  })
})
