import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  DEEPEST,
  MOST_ENTRIES,
  MOST_TITLE,
  contentsOf,
  keysUnder,
  lookingFor,
  piecesOf,
  placeAmong,
  placeFollower,
  placeIn,
  readingLine,
  rowFor,
  rowsFound,
  rowsOf,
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

/**
 * A rulebook's contents: two chapters, the first with a section that holds
 * two more, and two sections of one name under different chapters.
 */
const RULES = contentsOf([
  { title: 'Playing the Game', level: 1 },
  { title: 'Actions', level: 2 },
  { title: 'Bonus Actions', level: 3 },
  { title: 'Reactions', level: 3 },
  { title: 'Combat', level: 2 },
  { title: 'Spells', level: 1 },
  { title: 'Casting Spells', level: 2 },
  { title: 'Actions', level: 2 },
  { title: 'Glossary', level: 1 },
])

/** The titles of rows, each set in by its depth. */
const drawn = rows => rows.map(row => `${'  '.repeat(row.depth)}${row.title}`)

describe('rowsOf', () => {
  it('shows every entry with nothing folded, and says which hold others', () => {
    const rows = rowsOf(RULES)
    expect(rows.map(row => row.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(rows.filter(row => row.holds).map(row => row.title)).toEqual([
      'Playing the Game',
      'Actions',
      'Spells',
    ])
    expect(rows.every(row => row.open)).toBe(true)
  })

  it('leaves out what is under a folded entry, however far in, and shows what comes after', () => {
    const [playing] = rowsOf(RULES)
    const rows = rowsOf(RULES, new Set([playing.key]))
    expect(drawn(rows)).toEqual([
      'Playing the Game',
      'Spells',
      '  Casting Spells',
      '  Actions',
      'Glossary',
    ])
    expect(rows[0].open).toBe(false)
    expect(rows.map(row => row.index)).toEqual([0, 5, 6, 7, 8])
  })

  it('folds an entry inside an open one, and keeps one folded inside a folded one', () => {
    const all = rowsOf(RULES)
    const actions = all[1].key
    expect(drawn(rowsOf(RULES, new Set([actions]))).slice(0, 4)).toEqual([
      'Playing the Game',
      '  Actions',
      '  Combat',
      'Spells',
    ])
    // Folded with its holder, it is still folded when the holder is opened.
    const both = new Set([all[0].key, actions])
    expect(drawn(rowsOf(RULES, both))[1]).toBe('Spells')
    both.delete(all[0].key)
    expect(drawn(rowsOf(RULES, both)).slice(0, 3)).toEqual([
      'Playing the Game',
      '  Actions',
      '  Combat',
    ])
  })

  it('folds an entry by what it is called and under, so a heading written above it changes nothing', () => {
    const [, actions] = rowsOf(RULES)
    const longer = contentsOf([{ title: 'Legal Information', level: 1 }]).concat(RULES)
    const rows = rowsOf(longer, new Set([actions.key]))
    expect(drawn(rows).slice(0, 4)).toEqual([
      'Legal Information',
      'Playing the Game',
      '  Actions',
      '  Combat',
    ])
  })

  it('tells two entries of one name apart by what holds them', () => {
    const more = contentsOf([
      { title: 'One', level: 1 },
      { title: 'Notes', level: 2 },
      { title: 'A', level: 3 },
      { title: 'Two', level: 1 },
      { title: 'Notes', level: 2 },
      { title: 'B', level: 3 },
    ])
    const rows = rowsOf(more)
    expect(rows[1].key).not.toBe(rows[4].key)
    expect(drawn(rowsOf(more, new Set([rows[4].key])))).toEqual([
      'One',
      '  Notes',
      '    A',
      'Two',
      '  Notes',
    ])
  })

  it('gives an entry that holds none nothing to fold by', () => {
    expect(rowsOf(RULES)[8]).toMatchObject({ title: 'Glossary', holds: false, key: '', open: true })
  })

  it('has no rows for no entries', () => {
    expect(rowsOf([])).toEqual([])
  })
})

describe('keysUnder', () => {
  it('names an entry and everything in it that holds others', () => {
    const rows = rowsOf(RULES)
    expect(keysUnder(RULES, 0)).toEqual([rows[0].key, rows[1].key])
    expect(keysUnder(RULES, 5)).toEqual([rows[5].key])
  })

  it('folds the whole of an entry: opened again, what it holds is folded', () => {
    const folded = new Set(keysUnder(RULES, 0))
    folded.delete(rowsOf(RULES)[0].key)
    expect(drawn(rowsOf(RULES, folded)).slice(0, 4)).toEqual([
      'Playing the Game',
      '  Actions',
      '  Combat',
      'Spells',
    ])
  })

  it('names nothing for an entry that holds none', () => {
    expect(keysUnder(RULES, 8)).toEqual([])
    expect(keysUnder(RULES, 40)).toEqual([])
  })
})

describe('a search of the list', () => {
  it('looks for nothing in a query that is only space', () => {
    expect(lookingFor('')).toBeNull()
    expect(lookingFor('   ')).toBeNull()
  })

  it('shows the entries found, in either case, each under the entries that hold it', () => {
    const rows = rowsFound(RULES, lookingFor('actions'))
    expect(drawn(rows)).toEqual([
      'Playing the Game',
      '  Actions',
      '    Bonus Actions',
      '    Reactions',
      'Spells',
      '  Actions',
    ])
    expect(rows.filter(row => row.aside).map(row => row.title)).toEqual([
      'Playing the Game',
      'Spells',
    ])
    expect(rows.map(row => row.index)).toEqual([0, 1, 2, 3, 5, 7])
  })

  it('shows a holder once, however many are found under it, and not one found itself as aside', () => {
    const rows = rowsFound(RULES, lookingFor('s'))
    expect(rows.filter(row => row.title === 'Playing the Game')).toHaveLength(1)
    expect(rows.find(row => row.title === 'Spells').aside).toBeUndefined()
  })

  it('folds nothing, and offers nothing to fold', () => {
    const rows = rowsFound(RULES, lookingFor('reactions'))
    expect(drawn(rows)).toEqual(['Playing the Game', '  Actions', '    Reactions'])
    expect(rows.some(row => row.holds)).toBe(false)
  })

  it('takes the words as they are typed, not as a pattern', () => {
    const odd = contentsOf([
      { title: 'Damage (1d6)', level: 1 },
      { title: 'Damage 1d6', level: 1 },
    ])
    expect(drawn(rowsFound(odd, lookingFor('(1d6)')))).toEqual(['Damage (1d6)'])
    expect(rowsFound(odd, lookingFor('.*'))).toEqual([])
  })

  it('finds nothing where nothing is called that', () => {
    expect(rowsFound(RULES, lookingFor('dragons'))).toEqual([])
  })
})

describe('piecesOf', () => {
  it('is the title whole with nothing looked for', () => {
    expect(piecesOf('Bonus Actions', null)).toEqual([{ text: 'Bonus Actions', found: false }])
  })

  it('marks what was found after a search whose last entry matched', () => {
    const tides = contentsOf([
      { title: 'Low tide', level: 1 },
      { title: 'High tide', level: 1 },
    ])
    const pattern = lookingFor('tide')
    expect(rowsFound(tides, pattern)).toHaveLength(2)
    expect(piecesOf('Low tide', pattern)).toEqual([
      { text: 'Low ', found: false },
      { text: 'tide', found: true },
    ])
  })

  it('sets apart each place the words are found, as the title has them', () => {
    expect(piecesOf('Actions and Reactions', lookingFor('ACTION'))).toEqual([
      { text: 'Action', found: true },
      { text: 's and Re', found: false },
      { text: 'action', found: true },
      { text: 's', found: false },
    ])
  })

  it('is the title whole where the words are not in it', () => {
    expect(piecesOf('Combat', lookingFor('spell'))).toEqual([{ text: 'Combat', found: false }])
  })
})

describe('rowFor', () => {
  const shownIn = rows => new Set(rows.map(row => row.index))

  it('is the entry itself where it shows', () => {
    expect(rowFor(RULES, shownIn(rowsOf(RULES)), 3)).toBe(3)
  })

  it('is the folded entry that holds it, the nearest that shows', () => {
    const all = rowsOf(RULES)
    expect(rowFor(RULES, shownIn(rowsOf(RULES, new Set([all[1].key]))), 3)).toBe(1)
    expect(rowFor(RULES, shownIn(rowsOf(RULES, new Set([all[0].key, all[1].key]))), 3)).toBe(0)
  })

  it('is no entry in a search that found nothing it is under', () => {
    const found = shownIn(rowsFound(RULES, lookingFor('casting')))
    expect(rowFor(RULES, found, 3)).toBe(-1)
    expect(rowFor(RULES, found, 8)).toBe(-1)
    // Under a holder the search shows, it is the holder.
    expect(rowFor(RULES, found, 7)).toBe(5)
  })

  it('is no entry above the first, or past the last', () => {
    const shown = shownIn(rowsOf(RULES))
    expect(rowFor(RULES, shown, -1)).toBe(-1)
    expect(rowFor(RULES, shown, 9)).toBe(-1)
  })
})
