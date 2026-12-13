import { describe, it, expect } from 'vitest'
import { matchesIn, pagedMatch, pageTextOf, patternOf, placeOf } from '@/files/pdfFind.js'
import { extractPdf, openPdf } from '@/files/pdf.js'
import { minimalPdf } from './helpers.js'

/** A run that ends its line. @param {string} str */
const line = str => ({ str, hasEOL: true })

/**
 * What a query finds on a page, as the words the page shows for each match:
 * the piece of each run it covers, in the page's order.
 */
const shownFor = (items, query, options) => {
  const runs = items.filter(item => typeof item.str === 'string').map(item => item.str)
  const page = pageTextOf(items)
  return matchesIn(page, patternOf(query, options)).map(match => {
    const { from, to } = placeOf(page, match)
    const pieces = []
    for (let run = from.run; run <= to.run; run++) {
      const piece = runs[run].slice(
        run === from.run ? from.offset : 0,
        run === to.run ? to.offset : undefined
      )
      if (piece) pieces.push(piece)
    }
    return pieces
  })
}

describe('pageTextOf', () => {
  it('joins the runs of a line as they come, and puts a space where a line ends', () => {
    const page = pageTextOf([{ str: 'Night' }, { str: ' ' }, line('Markets'), { str: 'Next line' }])
    expect(page.text).toBe('Night Markets Next line')
    expect(page.runs).toEqual([0, 1, 2, 3])
    expect(page.starts).toEqual([0, 5, 6, 14])
    expect(page.lengths).toEqual([5, 1, 7, 9])
  })

  it('takes a line ended by an empty run as ended, and keeps the empty run out', () => {
    const page = pageTextOf([{ str: 'she said.' }, line(''), { str: 'Morning' }])
    expect(page.text).toBe('she said. Morning')
    expect(page.runs).toEqual([0, 2])
  })

  it('joins a word broken at a line’s end, without its hyphen', () => {
    const page = pageTextOf([line('left it on the win-'), line('dowsill and went')])
    expect(page.text).toBe('left it on the windowsill and went')
    expect(page.lengths).toEqual([18, 16])
    expect(page.starts).toEqual([0, 18])
  })

  it('keeps a hyphen the next line doesn’t go on from in lower case', () => {
    expect(pageTextOf([line('the Half-'), line('Elf')]).text).toBe('the Half- Elf')
    expect(pageTextOf([line('levels 1-'), line('4 and')]).text).toBe('levels 1- 4 and')
    expect(pageTextOf([line('a dash -'), line('then')]).text).toBe('a dash - then')
  })

  it('starts with no space on a page whose first run only ends a line', () => {
    expect(pageTextOf([line(''), { str: 'Title' }]).text).toBe('Title')
  })

  it('counts a run with no words among the runs, and marked content not at all', () => {
    const page = pageTextOf([
      { type: 'beginMarkedContent' },
      { str: '' },
      { str: 'First' },
      { type: 'endMarkedContent' },
      { str: 'Second' },
    ])
    expect(page.runs).toEqual([1, 2])
  })

  it('says how far down the page each run is', () => {
    const page = pageTextOf([{ str: 'Top', y: 0.1 }, { str: '' }, { str: 'Foot', y: 0.9 }], item =>
      Number(item.y)
    )
    expect(page.downs).toEqual([0.1, 0.9])
  })

  it('has nothing for a page with no text', () => {
    const page = pageTextOf([])
    expect(page.text).toBe('')
    expect(placeOf(page, { from: 0, to: 0 })).toBeNull()
  })
})

describe('patternOf', () => {
  it('finds nothing for a query that is only space', () => {
    expect(patternOf('')).toBeNull()
    expect(patternOf('  ')).toBeNull()
  })

  it('takes space the query starts with as one character, and is not held by a long run of it', () => {
    const page = pageTextOf([{ str: 'a   cat' }])
    expect(matchesIn(page, patternOf(' cat'))).toEqual([{ from: 3, to: 7 }])
    expect(matchesIn(page, patternOf('a cat'))).toEqual([{ from: 0, to: 7 }])

    const wide = pageTextOf([{ str: `x${' '.repeat(60000)}y` }])
    const started = Date.now()
    expect(matchesIn(wide, patternOf(' z'))).toEqual([])
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('takes the query as it is written, not as a pattern', () => {
    const page = pageTextOf([{ str: 'Roll 1d6 (or 2d6.)' }])
    expect(matchesIn(page, patternOf('(or 2d6.)'))).toEqual([{ from: 9, to: 18 }])
    expect(matchesIn(page, patternOf('.d6'))).toEqual([])
  })

  it('counts case and whole words only when asked to', () => {
    const page = pageTextOf([{ str: 'The other bother. the' }])
    expect(matchesIn(page, patternOf('the'))).toHaveLength(4)
    expect(matchesIn(page, patternOf('the', { matchCase: true }))).toHaveLength(3)
    expect(matchesIn(page, patternOf('the', { wholeWord: true }))).toHaveLength(2)
  })
})

describe('finding on a page', () => {
  it('finds a phrase that runs over a line’s end', () => {
    const items = [line('they meet at the Night'), line('Market only when')]
    expect(shownFor(items, 'night market')).toEqual([['Night', 'Market']])
  })

  it('finds a phrase over a line that ends in a space, and over more than one space', () => {
    expect(shownFor([line('magic '), { str: 'missile' }], 'magic missile')).toEqual([
      ['magic ', 'missile'],
    ])
    expect(shownFor([{ str: 'magic  missile' }], 'magic missile')).toEqual([['magic  missile']])
  })

  it('finds a word broken at a line’s end, and marks both its halves', () => {
    const items = [line('she left the letter on the win-'), line('dowsill and went out')]
    expect(shownFor(items, 'windowsill')).toEqual([['win-', 'dowsill']])
    expect(shownFor(items, 'the windowsill and')).toEqual([['the win-', 'dowsill and']])
  })

  it('marks only the letters looked for in the first half of a broken word', () => {
    const items = [line('a win-'), line('dowsill')]
    expect(shownFor(items, 'win')).toEqual([['win']])
  })

  it('finds a curly apostrophe for a straight one, over a line’s end', () => {
    const items = [line('the Dragon’s'), line('Breath recharges')]
    expect(shownFor(items, "dragon's breath")).toEqual([['Dragon’s', 'Breath']])
  })

  it('finds a word with an accent for the word without', () => {
    expect(shownFor([line('the Café Noir')], 'cafe noir')).toEqual([['Café Noir']])
  })

  it('finds a word across the runs of one line', () => {
    const items = [{ str: 'Fire' }, { str: 'ball' }, { str: ' ' }, { str: 'and fire' }]
    expect(shownFor(items, 'fireball')).toEqual([['Fire', 'ball']])
    expect(shownFor(items, 'fire')).toEqual([['Fire'], ['fire']])
  })

  it('starts a match that begins on a line’s end at the next line', () => {
    const items = [line('one'), line('two')]
    expect(shownFor(items, ' two')).toEqual([['two']])
    expect(shownFor(items, 'one ')).toEqual([['one']])
  })

  it('says how far down the page a match starts', () => {
    const items = [
      { ...line('first line'), y: 0.2 },
      { ...line('second line'), y: 0.4 },
    ]
    const page = pageTextOf(items, item => item.y)
    const [first, second] = matchesIn(page, patternOf('line'))
    expect(placeOf(page, first).down).toBe(0.2)
    expect(placeOf(page, second).down).toBe(0.4)
    const [over] = matchesIn(page, patternOf('line second'))
    expect(placeOf(page, over).down).toBe(0.2)
  })
})

describe('pagedMatch', () => {
  const text =
    '[p.1]\nA cat and a cat.\n\n[p.2]\nNo such thing.\n\n[p.3]\nThe cat, the Cat, the cat.'

  it('says which page a match in the document’s text is on, and which of the page’s it is', () => {
    const third = text.indexOf('the cat.')
    expect(pagedMatch(text, 'cat', {}, third + 4)).toEqual({ page: 3, nth: 2 })
    expect(pagedMatch(text, 'cat', {}, text.indexOf('cat'))).toEqual({ page: 1, nth: 0 })
    expect(pagedMatch(text, 'cat', {}, text.indexOf('cat.'))).toEqual({ page: 1, nth: 1 })
  })

  it('counts the page’s matches as they are looked for', () => {
    const third = text.indexOf('the cat.') + 4
    expect(pagedMatch(text, 'cat', { matchCase: true }, third)).toEqual({ page: 3, nth: 1 })
  })

  it('takes a text with no pages as one page', () => {
    expect(pagedMatch('a cat, a cat', 'cat', {}, 9)).toEqual({ page: 1, nth: 1 })
  })
})

describe('a real PDF', () => {
  it('finds in the runs pdf.js reads, the words its text has', async () => {
    const data = minimalPdf([
      ['The keeper climbed the stair.', 'The lamp was lit.'],
      ['A second page, with the lamp again.'],
    ])
    const { document: pdf, close } = await openPdf(data.slice())
    try {
      const pages = []
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number)
        pages.push(pageTextOf((await page.getTextContent()).items))
      }
      const pattern = patternOf('the lamp')
      expect(pages.map(page => matchesIn(page, pattern).length)).toEqual([1, 1])
      // A phrase over the line's end is found, which the text's own lines keep apart.
      expect(matchesIn(pages[0], patternOf('stair. The lamp'))).toHaveLength(1)
      const { text } = await extractPdf(data.slice())
      expect(pagedMatch(text, 'the lamp', {}, text.lastIndexOf('the lamp'))).toEqual({
        page: 2,
        nth: 0,
      })
    } finally {
      await close()
    }
  })
})
