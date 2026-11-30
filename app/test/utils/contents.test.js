import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  DEEPEST,
  MOST_ENTRIES,
  MOST_TITLE,
  contentsOf,
  placeAmong,
  placeFollower,
  placeIn,
  readingLine,
  sameContents,
} from '@/utils/contents.js'

describe('contentsOf', () => {
  it('sets each entry in under the one that holds it', () => {
    const entries = contentsOf([
      { title: 'The vault', level: 1 },
      { title: 'Getting in', level: 2 },
      { title: 'The guard', level: 2 },
      { title: 'His dog', level: 3 },
      { title: 'Aftermath', level: 1 },
    ])
    expect(entries).toEqual([
      { title: 'The vault', depth: 0 },
      { title: 'Getting in', depth: 1 },
      { title: 'The guard', depth: 1 },
      { title: 'His dog', depth: 2 },
      { title: 'Aftermath', depth: 0 },
    ])
  })

  it('starts at the edge whatever the first level is', () => {
    const entries = contentsOf([
      { title: 'Morning', level: 2 },
      { title: 'Evening', level: 2 },
    ])
    expect(entries.map(entry => entry.depth)).toEqual([0, 0])
  })

  it('sets a level skipped one step in, not two', () => {
    const entries = contentsOf([
      { title: 'Plan', level: 1 },
      { title: 'A detail', level: 4 },
      { title: 'A part', level: 2 },
    ])
    expect(entries.map(entry => entry.depth)).toEqual([0, 1, 1])
  })

  it('brings a higher level than the first back to the edge', () => {
    const entries = contentsOf([
      { title: 'A part', level: 3 },
      { title: 'The whole', level: 1 },
      { title: 'Another part', level: 3 },
    ])
    expect(entries.map(entry => entry.depth)).toEqual([0, 0, 1])
  })

  it('is empty for no headings', () => {
    expect(contentsOf([])).toEqual([])
  })
})

describe('sameContents', () => {
  const list = [
    { title: 'One', depth: 0 },
    { title: 'Two', depth: 1 },
  ]

  it('is true of lists that read the same', () => {
    expect(sameContents(list, [...list.map(entry => ({ ...entry }))])).toBe(true)
  })

  it('is false when a title, a depth or the length differs', () => {
    expect(sameContents(list, [list[0], { title: 'Too', depth: 1 }])).toBe(false)
    expect(sameContents(list, [list[0], { title: 'Two', depth: 0 }])).toBe(false)
    expect(sameContents(list, [list[0]])).toBe(false)
  })
})

describe('placeIn', () => {
  it('is the last place at or above the reader', () => {
    expect(placeIn([1, 2.5, 4], 3)).toBe(1)
    expect(placeIn([1, 2.5, 4], 2.5)).toBe(1)
    expect(placeIn([1, 2.5, 4], 9)).toBe(2)
  })

  it('is none above the first', () => {
    expect(placeIn([2, 3], 1.9)).toBe(-1)
    expect(placeIn([], 5)).toBe(-1)
  })

  it('reads places that are out of order', () => {
    // The third entry is listed last and printed first.
    expect(placeIn([3, 5, 1], 2)).toBe(2)
    expect(placeIn([3, 5, 1], 4)).toBe(0)
  })

  it('takes the later of two entries at one place', () => {
    expect(placeIn([2, 2, 6], 3)).toBe(1)
  })
})

describe('readingLine', () => {
  /** A document 5000 pixels long in a panel of 800. */
  const at = scrollTop => ({ scrollTop, clientHeight: 800, scrollHeight: 5000 })

  it('is near the top away from the end', () => {
    expect(readingLine(at(0), 24)).toBe(24)
    expect(readingLine(at(3400), 24)).toBe(24)
  })

  it('goes down to the foot over the last screen', () => {
    expect(readingLine(at(3800), 24)).toBe(24 + 400)
    expect(readingLine(at(4200), 24)).toBe(24 + 800)
  })

  it('stays at the top of a document that does not scroll', () => {
    expect(readingLine({ scrollTop: 0, clientHeight: 800, scrollHeight: 800 }, 24)).toBe(24)
    expect(readingLine({ scrollTop: 0, clientHeight: 800, scrollHeight: 300 }, 24)).toBe(24)
  })

  it('goes down over what scroll there is, when that is less than a screen', () => {
    const short = scrollTop => ({ scrollTop, clientHeight: 800, scrollHeight: 1000 })
    expect(readingLine(short(0), 24)).toBe(24)
    expect(readingLine(short(100), 24)).toBe(24 + 400)
    expect(readingLine(short(200), 24)).toBe(24 + 800)
  })
})

describe('placeAmong', () => {
  const tops = [10, 40, 90, 200, 450]

  it('is the last place at or above the reader', () => {
    const topOf = at => tops[at]
    expect(placeAmong(tops.length, topOf, 100)).toBe(2)
    expect(placeAmong(tops.length, topOf, 90)).toBe(2)
    expect(placeAmong(tops.length, topOf, 9)).toBe(-1)
    expect(placeAmong(tops.length, topOf, 1000)).toBe(4)
    expect(placeAmong(0, topOf, 100)).toBe(-1)
  })

  it('asks for a few places of many', () => {
    const many = Array.from({ length: 1000 }, (_, at) => at * 10)
    const topOf = vi.fn(at => many[at])
    expect(placeAmong(many.length, topOf, 5005)).toBe(500)
    expect(topOf.mock.calls.length).toBeLessThanOrEqual(10)
  })
})

describe('a list from somebody else’s file', () => {
  it('is the first of the entries, each still in its place', () => {
    const items = Array.from({ length: MOST_ENTRIES + 50 }, (_, at) => ({
      title: `Part ${at}`,
      level: 1,
    }))
    const entries = contentsOf(items)
    expect(entries).toHaveLength(MOST_ENTRIES)
    expect(entries[MOST_ENTRIES - 1].title).toBe(`Part ${MOST_ENTRIES - 1}`)
  })

  it('keeps the start of a title that goes on', () => {
    const [entry] = contentsOf([{ title: 'x'.repeat(MOST_TITLE * 10), level: 1 }])
    expect(entry.title).toBe(`${'x'.repeat(MOST_TITLE)}…`)
    expect(contentsOf([{ title: 'x'.repeat(MOST_TITLE), level: 1 }])[0].title).toHaveLength(
      MOST_TITLE
    )
  })

  it('cuts a title between characters, not through one', () => {
    // An emoji is two units, and the cut would fall between them.
    const title = `${'y'.repeat(MOST_TITLE - 1)}😀 and more`
    expect(contentsOf([{ title, level: 1 }])[0].title).toBe(`${'y'.repeat(MOST_TITLE - 1)}…`)
  })

  it('sets an entry in only so far, however many hold it', () => {
    const nested = Array.from({ length: 40 }, (_, at) => ({ title: `Level ${at}`, level: at + 1 }))
    const depths = contentsOf(nested).map(entry => entry.depth)
    expect(Math.max(...depths)).toBe(DEEPEST)
    expect(depths.slice(0, DEEPEST + 2)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 8])
    // And one back at the top is at the edge again.
    expect(contentsOf([...nested, { title: 'After', level: 1 }]).at(-1).depth).toBe(0)
  })
})

describe('placeFollower', () => {
  /** A view that scrolls, its frames run by hand. */
  const viewOf = (under = () => 0) => {
    const element = {
      scrollTop: 0,
      clientHeight: 400,
      scrollHeight: 2000,
      getBoundingClientRect: () => ({ top: 100 }),
    }
    /** @type {Array<() => void>} */
    const frames = []
    vi.stubGlobal('requestAnimationFrame', run => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', id => (frames[id - 1] = () => {}))
    const tell = vi.fn()
    const lines = vi.fn(under)
    const following = placeFollower({ scroller: () => element, under: lines, tell })
    const frame = () => frames.splice(0).forEach(run => run())
    return { element, following, tell, lines, frame, frames }
  }

  afterEach(() => vi.unstubAllGlobals())

  it('says where the reader is once a frame, however often the view moves', () => {
    const { following, tell, frame, frames } = viewOf(() => 3)
    following.moved()
    following.moved()
    following.moved()
    expect(tell).not.toHaveBeenCalled()
    expect(frames).toHaveLength(1)
    frame()
    expect(tell).toHaveBeenCalledTimes(1)
    expect(tell).toHaveBeenCalledWith(3)
    following.moved()
    frame()
    expect(tell).toHaveBeenCalledTimes(2)
  })

  it('asks which entry is at a line a little under the top of what shows', () => {
    const { following, lines, frame } = viewOf()
    following.moved()
    frame()
    // The view's top in the window, and the line's rest under it.
    expect(lines).toHaveBeenCalledWith(124)
  })

  it('brings the line down to the foot over the last screen', () => {
    const { element, following, lines, frame } = viewOf()
    element.scrollTop = 1600
    following.moved()
    frame()
    expect(lines).toHaveBeenCalledWith(524)
  })

  it('holds an entry gone to until the reader scrolls away', () => {
    const { element, following, tell, frame } = viewOf(() => 1)
    element.scrollTop = 1600
    following.restAt(7)
    expect(tell).toHaveBeenLastCalledWith(7)

    // What the going set off, and a pixel of settling: still there.
    following.moved()
    frame()
    element.scrollTop = 1601
    following.moved()
    frame()
    expect(tell).toHaveBeenCalledTimes(1)

    element.scrollTop = 1500
    following.moved()
    frame()
    expect(tell).toHaveBeenLastCalledWith(1)
    // And it isn't held again by coming back to where it rested.
    element.scrollTop = 1600
    following.moved()
    frame()
    expect(tell).toHaveBeenCalledTimes(3)
  })

  it('says nothing while the view has nothing to go by, and keeps what it holds', () => {
    let known = false
    const { element, following, tell, frame } = viewOf(() => (known ? 4 : null))
    following.restAt(2)
    element.scrollTop = 300
    following.moved()
    frame()
    expect(tell).toHaveBeenCalledTimes(1)
    known = true
    following.moved()
    frame()
    expect(tell).toHaveBeenLastCalledWith(4)
  })

  it('says nothing more once it is stopped, or with nothing that scrolls', () => {
    const { following, tell, frame } = viewOf()
    following.moved()
    following.stop()
    frame()
    expect(tell).not.toHaveBeenCalled()

    const gone = vi.fn()
    const none = placeFollower({ scroller: () => null, under: () => 0, tell: gone })
    none.moved()
    frame()
    expect(gone).not.toHaveBeenCalled()
  })
})
