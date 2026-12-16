import { describe, it, expect } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import { createEditorState } from '../../src/editor/state.js'
import {
  find,
  findAt,
  findMatches,
  findNext,
  inCaseOf,
  LONGEST_LOOSE,
  mark,
  replaceAll,
  replaceCurrent,
  searchOf,
} from '../../src/editor/search.js'

/** Run a command and return the state it leaves, or the same state if it did nothing. */
const run = (state, command) => {
  let next = state
  command(state, tr => {
    next = state.apply(tr)
  })
  return next
}

/** The text of every match, in order. */
const texts = state => searchOf(state).matches.map(m => state.doc.textBetween(m.from, m.to))

/** What the selection covers. */
const selected = state => state.doc.textBetween(state.selection.from, state.selection.to)

/** The caret at the start of the document. */
const atStart = state => state.apply(state.tr.setSelection(TextSelection.atStart(state.doc)))

const DOC = [
  '# The Road',
  '',
  'The road went on. The *road* went **on and on**.',
  '',
  'At the end of the road, a gate.',
].join('\n')

describe('findMatches', () => {
  it('finds every match in order, whatever the case', () => {
    const state = createEditorState(DOC)
    const matches = findMatches(state.doc, 'road')
    expect(matches.map(m => state.doc.textBetween(m.from, m.to))).toEqual([
      'Road',
      'road',
      'road',
      'road',
    ])
  })

  it('finds across marks inside a paragraph, but not across paragraphs', () => {
    const state = createEditorState(DOC)
    expect(findMatches(state.doc, 'went on and on')).toHaveLength(1)
    expect(findMatches(state.doc, 'on.At')).toHaveLength(0)
  })

  it('counts a line break as one place, so what follows it lines up', () => {
    const state = createEditorState('one  \ntwo')
    const [match] = findMatches(state.doc, 'two')
    expect(state.doc.textBetween(match.from, match.to)).toBe('two')
  })

  it('takes the query as text, not as a pattern', () => {
    const state = createEditorState('a.b and axb')
    expect(findMatches(state.doc, 'a.b')).toHaveLength(1)
  })

  it('finds nothing for nothing', () => {
    expect(findMatches(createEditorState(DOC).doc, '')).toEqual([])
  })
})

describe('find', () => {
  it('selects the first match from the caret on', () => {
    const state = atStart(createEditorState(DOC))
    const found = run(state, find('road'))
    expect(texts(found)).toHaveLength(4)
    expect(searchOf(found).current).toBe(0)
    expect(selected(found)).toBe('Road')
  })

  it('goes round to the first match from past the last', () => {
    // A new state has the caret at the end.
    const found = run(createEditorState(DOC), find('road'))
    expect(searchOf(found).current).toBe(0)
  })

  it('stays on the match it is on while the query grows and still matches it', () => {
    let state = atStart(createEditorState(DOC))
    state = run(state, find('road'))
    state = run(state, findNext())
    state = run(state, findNext())
    expect(searchOf(state).current).toBe(2)

    state = run(state, find('road '))
    expect(selected(state)).toBe('road ')
    expect(searchOf(state).current).toBe(1)
    expect(texts(state)).toEqual(['road ', 'road '])
  })

  it('draws each match, and the current one apart', () => {
    const state = run(atStart(createEditorState(DOC)), find('road'))
    const classes = searchOf(state)
      .decorations.find()
      .map(d => /** @type {any} */ (d).type.attrs.class)
    expect(classes).toEqual([
      'find-match find-match-current',
      'find-match',
      'find-match',
      'find-match',
    ])
  })

  it('puts the search away for an empty query', () => {
    let state = run(createEditorState(DOC), find('road'))
    state = run(state, find(''))
    expect(searchOf(state).matches).toEqual([])
    expect(searchOf(state).decorations.find()).toEqual([])
  })
})

describe('mark', () => {
  /** The caret inside the second "road", which is the second match. */
  const inSecond = () => {
    const state = createEditorState(DOC)
    const second = findMatches(state.doc, 'road')[1]
    return state.apply(state.tr.setSelection(TextSelection.create(state.doc, second.from + 1)))
  }

  it('marks every match, chooses none, and leaves the selection where it is', () => {
    const state = inSecond()
    const marked = run(state, mark('road'))
    expect(texts(marked)).toHaveLength(4)
    expect(searchOf(marked).current).toBe(-1)
    expect(marked.selection.eq(state.selection)).toBe(true)
    const classes = searchOf(marked)
      .decorations.find()
      .map(decoration => decoration.spec.class ?? decoration.type.attrs.class)
    expect(classes).toEqual(Array(4).fill('find-match'))
  })

  it('leaves the next match, or the one before, to be gone to from the caret', () => {
    const marked = run(inSecond(), mark('road'))
    const on = run(marked, findNext())
    expect(searchOf(on).current).toBe(2)
    expect(selected(on)).toBe('road')
    const back = run(marked, findNext(-1))
    expect(searchOf(back).current).toBe(1)
  })

  it('goes round the ends from a caret past the last match, or before the first', () => {
    const marked = run(createEditorState(DOC), mark('road'))
    expect(searchOf(run(marked, findNext())).current).toBe(0)
    const fromStart = run(atStart(createEditorState(DOC)), mark('road'))
    expect(searchOf(run(fromStart, findNext(-1))).current).toBe(3)
  })

  it('has Replace go to the next match first, replacing nothing', () => {
    const marked = run(inSecond(), mark('road'))
    const on = run(marked, replaceCurrent('path'))
    expect(serializeMarkdown(on.doc)).toBe(serializeMarkdown(marked.doc))
    expect(searchOf(on).current).toBe(2)
    expect(selected(on)).toBe('road')
  })
})

describe('findNext', () => {
  it('moves forward and back, going round at the ends', () => {
    let state = run(atStart(createEditorState(DOC)), find('road'))
    state = run(state, findNext(-1))
    expect(searchOf(state).current).toBe(3)
    state = run(state, findNext())
    expect(searchOf(state).current).toBe(0)
  })

  it('does nothing without a match', () => {
    const state = run(createEditorState(DOC), find('nowhere'))
    expect(findNext()(state)).toBe(false)
  })
})

describe('findAt', () => {
  it('goes to a match by where it comes among them, wherever the caret is', () => {
    const state = run(createEditorState(DOC), findAt('road', {}, 2))
    expect(searchOf(state).current).toBe(2)
    expect(selected(state)).toBe('road')
    expect(state.selection.from).toBe(searchOf(state).matches[2].from)
  })

  it('goes to the last for a match past it, and to none without one', () => {
    expect(searchOf(run(createEditorState(DOC), findAt('road', {}, 9))).current).toBe(3)
    expect(searchOf(run(createEditorState(DOC), findAt('nowhere', {}, 0))).current).toBe(-1)
  })

  it('looks as it is asked to', () => {
    const state = run(createEditorState(DOC), findAt('Road', { matchCase: true }, 0))
    expect(texts(state)).toEqual(['Road'])
  })
})

describe('after an edit', () => {
  it('finds the query again, staying on the match it was on', () => {
    let state = run(atStart(createEditorState(DOC)), find('road'))
    state = run(state, findNext())
    const before = searchOf(state).matches[1].from

    // Typed at the start of the document, ahead of everything.
    state = state.apply(state.tr.insertText('road ', 1))

    expect(texts(state)).toHaveLength(5)
    expect(searchOf(state).matches[searchOf(state).current].from).toBe(before + 5)
  })
})

describe('replaceCurrent', () => {
  it('replaces the match it is on and moves to the next', () => {
    let state = run(atStart(createEditorState(DOC)), find('road'))
    state = run(state, findNext())
    state = run(state, replaceCurrent('path'))

    expect(serializeMarkdown(state.doc)).toContain('The path went on. The *road*')
    expect(texts(state)).toHaveLength(3)
    expect(searchOf(state).current).toBe(1)
    expect(selected(state)).toBe('road')
  })

  it('keeps the marks of what it replaces', () => {
    let state = run(createEditorState('The *road* went on.'), find('road'))
    state = run(state, replaceCurrent('path'))
    expect(serializeMarkdown(state.doc)).toBe('The *path* went on.')
  })

  it('does not find what it put in again', () => {
    let state = run(atStart(createEditorState('a cat, a cat')), find('cat'))
    state = run(state, replaceCurrent('cats'))
    expect(serializeMarkdown(state.doc)).toBe('a cats, a cat')
    expect(searchOf(state).matches[searchOf(state).current].from).toBe(
      searchOf(state).matches.at(-1).from
    )
  })

  it('deletes for an empty replacement', () => {
    let state = run(createEditorState('a very long road'), find('very '))
    state = run(state, replaceCurrent(''))
    expect(serializeMarkdown(state.doc)).toBe('a long road')
  })
})

describe('replaceAll', () => {
  it('replaces every match as one undo', () => {
    let state = run(createEditorState(DOC), find('road'))
    state = run(state, replaceAll('path'))

    expect(serializeMarkdown(state.doc)).not.toMatch(/road/i)
    expect(serializeMarkdown(state.doc)).toContain('The *path* went')
    expect(searchOf(state).matches).toEqual([])

    state = run(state, undo)
    expect(serializeMarkdown(state.doc)).toBe(DOC)
  })

  it('does nothing without a match', () => {
    const state = run(createEditorState(DOC), find('nowhere'))
    expect(replaceAll('x')(state)).toBe(false)
  })
})

describe('matching case and whole words', () => {
  const PROSE = 'He said the keeper was there. She hesitated. THE END, he wrote.'
  const found = (query, options) => {
    const state = createEditorState(PROSE)
    return findMatches(state.doc, query, options).map(m => state.doc.textBetween(m.from, m.to))
  }

  it('finds the query inside words, in any case, unless asked not to', () => {
    expect(found('he')).toHaveLength(7)
    expect(found('he', { wholeWord: true })).toEqual(['He', 'he'])
    expect(found('he', { matchCase: true })).toHaveLength(5)
    expect(found('he', { matchCase: true, wholeWord: true })).toEqual(['he'])
  })

  it('holds a whole word only at the ends of the query that are part of a word', () => {
    expect(found('he.', { wholeWord: true })).toEqual([])
    expect(found(' he', { wholeWord: true })).toEqual([' he'])
    expect(found('the end', { wholeWord: true })).toEqual(['THE END'])
  })

  it('takes letters with accents as part of a word', () => {
    const state = createEditorState('café cafés')
    expect(findMatches(state.doc, 'caf', { wholeWord: true })).toEqual([])
    expect(findMatches(state.doc, 'café', { wholeWord: true })).toHaveLength(1)
  })

  it('keeps the options as the text changes', () => {
    let state = run(createEditorState('he and the'), find('he', { wholeWord: true }))
    state = state.apply(state.tr.insertText(' he', state.doc.content.size - 1))
    expect(texts(state)).toEqual(['he', 'he'])
  })

  it('replaces whole words without touching the words they are part of', () => {
    let state = run(createEditorState(PROSE), find('he', { wholeWord: true }))
    state = run(state, replaceAll('she'))
    expect(serializeMarkdown(state.doc)).toBe(
      'She said the keeper was there. She hesitated. THE END, she wrote.'
    )
  })
})

describe('inCaseOf', () => {
  it('gives a replacement typed in lower case the capitals of what it replaces', () => {
    expect(inCaseOf('he', 'she')).toBe('she')
    expect(inCaseOf('He', 'she')).toBe('She')
    expect(inCaseOf('HE', 'she')).toBe('SHE')
    expect(inCaseOf('The keeper', 'a keeper')).toBe('A keeper')
    expect(inCaseOf('I', 'we')).toBe('We')
  })

  it('leaves a replacement with a capital of its own as it was typed', () => {
    expect(inCaseOf('he', 'Mara')).toBe('Mara')
    expect(inCaseOf('HE', 'Mara')).toBe('Mara')
  })

  it('leaves one with no letters, or over none, as it is', () => {
    expect(inCaseOf('He', '—')).toBe('—')
    expect(inCaseOf('42', 'forty-two')).toBe('forty-two')
  })
})

describe('replacing where case does not count', () => {
  it('writes the replacement in the capitals of each match', () => {
    let state = run(createEditorState('The keeper. the keeper.'), find('the keeper'))
    state = run(state, replaceAll('a lamp'))
    expect(serializeMarkdown(state.doc)).toBe('A lamp. a lamp.')
  })

  it('writes it as typed where case counts', () => {
    let state = run(createEditorState('He and he'), find('he', { matchCase: true }))
    state = run(state, replaceCurrent('she'))
    expect(serializeMarkdown(state.doc)).toBe('He and she')
  })
})

describe('quotes and dashes', () => {
  const EN_DASH = String.fromCodePoint(0x2013)
  const MINUS = String.fromCodePoint(0x2212)
  const EM_DASH = String.fromCodePoint(0x2014)
  const found = (text, query, options) => {
    const state = createEditorState(text)
    return findMatches(state.doc, query, options).map(m => state.doc.textBetween(m.from, m.to))
  }

  it('finds a curly apostrophe or quote for a straight one, and a straight one for a curly', () => {
    expect(found('Dragon’s Breath', "dragon's breath")).toEqual(['Dragon’s Breath'])
    expect(found("Dragon's Breath", 'dragon’s')).toEqual(["Dragon's"])
    expect(found('“Run,” she said.', '"run,"')).toEqual(['“Run,”'])
  })

  it('finds the dashes a range or a minus is set with for a hyphen', () => {
    const text = `levels 1${EN_DASH}4, at ${MINUS}2`
    expect(found(text, '1-4')).toEqual([`1${EN_DASH}4`])
    expect(found(text, '-2')).toEqual([`${MINUS}2`])
  })

  it('finds an em dash for two hyphens and an ellipsis for three dots, and the other way round', () => {
    expect(found(`wait${EM_DASH}no…`, 'wait--no...')).toEqual([`wait${EM_DASH}no…`])
    expect(found('wait--no...', `wait${EM_DASH}no…`)).toEqual(['wait--no...'])
  })

  it('finds a query too long for its pattern as it is written', () => {
    const query = `the caf${'é'} - it's `.repeat(2000)
    expect(query.length).toBeGreaterThan(LONGEST_LOOSE)
    expect(found(query + 'end', query)).toEqual([query])
    expect(found(query.replaceAll("'", '’'), query)).toEqual([])
  })

  it('does not take one hyphen for an em dash', () => {
    expect(found(`wait${EM_DASH}no`, 'wait-no')).toEqual([])
  })

  it('replaces every way of writing it', () => {
    let state = run(createEditorState("Don’t, and don't."), find("don't"))
    state = run(state, replaceAll('do not'))
    expect(serializeMarkdown(state.doc)).toBe('Do not, and do not.')
  })
})

describe('accents', () => {
  const ACUTE = String.fromCodePoint(0x301)
  const found = (text, query, options) => {
    const state = createEditorState(text)
    return findMatches(state.doc, query, options).map(m => state.doc.textBetween(m.from, m.to))
  }

  it('finds a letter with an accent for the letter without, and the other way round', () => {
    expect(found('Café, cafe and CAFÉ', 'cafe')).toEqual(['Café', 'cafe', 'CAFÉ'])
    expect(found('Café, cafe', 'café')).toEqual(['Café', 'cafe'])
    expect(found('the Señor of Ærø', 'senor')).toEqual(['Señor'])
  })

  it('finds an accent written as a mark after its letter, and takes the mark in', () => {
    expect(found(`a cafe${ACUTE} here`, 'cafe')).toEqual([`cafe${ACUTE}`])
    expect(found('a café here', `cafe${ACUTE}`)).toEqual(['café'])
  })

  it('finds a letter with a stroke for the letter', () => {
    expect(found('Bjørn rode to Łódź', 'bjorn')).toEqual(['Bjørn'])
    expect(found('Bjørn rode to Łódź', 'Lodz')).toEqual(['Łódź'])
  })

  it('still counts case where asked to', () => {
    expect(found('Émile and émile', 'emile', { matchCase: true })).toEqual(['émile'])
  })

  it('keeps whole words whole', () => {
    expect(found('café cafés', 'cafe', { wholeWord: true })).toEqual(['café'])
  })

  it('leaves the marks of other scripts alone, which make other letters', () => {
    expect(found('й', 'и')).toEqual([])
    expect(found('が', 'か')).toEqual([])
  })
})
