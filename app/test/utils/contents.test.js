import { describe, it, expect, vi } from 'vitest'
import { contentsOf, placeAmong, placeIn, readingLine, sameContents } from '@/utils/contents.js'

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
