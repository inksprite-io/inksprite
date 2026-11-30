/**
 * A diagram's styles kept to its drawing while Mermaid draws it in the page.
 *
 * The rules here are made up, in the shapes a browser hands them over in: the
 * real ones are read by a browser, and were tried in two.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { keepToDrawing, ofDrawing, stylesKept } from '@/utils/diagramStyles.js'

const ID = 'diagram-3'

/** A plain rule as a stylesheet has it: its selector, and the properties it sets. */
const rule = (selectorText, properties = ['fill'], inner = []) => ({
  type: 1,
  selectorText,
  style: properties,
  cssRules: inner,
})

/** A stylesheet of rules, which can have one taken out. */
const sheetOf = rules => ({
  cssRules: rules,
  deleteRule(at) {
    rules.splice(at, 1)
  },
})

describe('a rule of a drawing’s stylesheet', () => {
  it.each([
    ['#diagram-3 .node rect'],
    ['#diagram-3 > g'],
    ['#diagram-3 .label, #diagram-3 .edgeLabel'],
    ['#diagram-3 :root'],
    ['#diagram-3 text:not(.title)'],
  ])('is the drawing’s when it styles what is inside it: %s', selector => {
    expect(ofDrawing(rule(selector, ['position', 'fill']), ID)).toBe(true)
  })

  it.each([
    [':root'],
    ['html'],
    ['*'],
    ['body > :not(#x)'],
    [':root::after'],
    // Another drawing, whose id this one's begins.
    ['#diagram-30 .node'],
    ['#diagram-3\\ .node'],
    ['#diagram-3.shown .node'],
    // What is beside the drawing, not in it.
    ['#diagram-3 ~ *'],
    ['#diagram-3 + div'],
    ['#diagram-3 ~ * .node'],
    ['#diagram-3 || td'],
    ['#diagram-3 > ~ *'],
    // One of a list is enough.
    ['#diagram-3 .node, html'],
    ['html, #diagram-3 .node'],
    ['#diagram-3 .node,body'],
    [':is(#diagram-3, html) body'],
  ])('is not when it could style anything else: %s', selector => {
    expect(ofDrawing(rule(selector), ID)).toBe(false)
  })

  it('may set on the drawing itself only what Mermaid sets there', () => {
    expect(ofDrawing(rule('#diagram-3', ['font-family', 'font-size', 'fill']), ID)).toBe(true)
    expect(ofDrawing(rule('#diagram-3', []), ID)).toBe(true)
    // Placed over the page, the drawing would cover it.
    expect(ofDrawing(rule('#diagram-3', ['fill', 'position']), ID)).toBe(false)
    expect(ofDrawing(rule('#diagram-3', ['--anything']), ID)).toBe(false)
    expect(ofDrawing(rule('#diagram-3 .node, #diagram-3', ['inset']), ID)).toBe(false)
    expect(ofDrawing(rule('#diagram-3 .node, #diagram-3', ['fill']), ID)).toBe(true)
  })

  it('is not when it holds rules of its own, which choose what they style', () => {
    const inner = [rule(':root:not(&)')]
    expect(ofDrawing(rule('#diagram-3 .node', ['fill'], inner), ID)).toBe(false)
  })

  it('is not when it is anything but a selector and what it sets', () => {
    // Keyframes, a font, a condition, an import: as `CSSRule.type` numbers them.
    for (const type of [7, 5, 4, 3, 12, 0]) {
      expect(ofDrawing({ type, cssRules: [], cssText: '' }, ID)).toBe(false)
    }
  })

  it('goes when a comma inside brackets cuts its selector short: the safe way to be wrong', () => {
    expect(ofDrawing(rule('#diagram-3 :is(.a, .b)'), ID)).toBe(false)
  })
})

describe('a drawing’s stylesheet', () => {
  it('loses every rule that isn’t the drawing’s, and keeps the rest in their order', () => {
    const rules = [
      rule('#diagram-3', ['font-family']),
      rule(':root'),
      rule('#diagram-3 .node rect'),
      { type: 7, cssRules: [{}], name: 'dash' },
      rule('#diagram-3 .label, html'),
      rule('#diagram-3 .edgeLabel'),
      rule('html'),
    ]
    keepToDrawing(sheetOf(rules), ID)
    expect(rules.map(one => one.selectorText)).toEqual([
      '#diagram-3',
      '#diagram-3 .node rect',
      '#diagram-3 .edgeLabel',
    ])
  })
})

describe('a stylesheet that won’t give a rule up', () => {
  it('still loses the others', () => {
    const rules = [
      { type: 3, cssText: '@import url(x.css)' },
      { type: 10, cssText: '@namespace svg url(http://www.w3.org/2000/svg)' },
      rule('#diagram-3 .node'),
      rule('html'),
    ]
    const sheet = {
      cssRules: rules,
      deleteRule(at) {
        // As a browser refuses a namespace's rule while the sheet has others.
        if (rules[at].type === 10) throw new Error('InvalidStateError')
        rules.splice(at, 1)
      },
    }
    keepToDrawing(sheet, ID)
    expect(rules.map(one => one.selectorText ?? one.cssText)).toEqual([
      '@namespace svg url(http://www.w3.org/2000/svg)',
      '#diagram-3 .node',
    ])
  })
})

describe('while a diagram is drawn', () => {
  /** @type {Array<() => void>} */
  const stops = []

  /** A stylesheet's element whose rules are the ones given, as the page's copy of them. */
  const styleOf = rules => {
    const style = document.createElement('style')
    Object.defineProperty(style, 'sheet', { configurable: true, value: sheetOf(rules) })
    return style
  }

  /** Mermaid's element for a drawing, in the page, and the drawing in it. */
  const drawingIn = id => {
    const around = document.createElement('div')
    around.id = `d${id}`
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.id = id
    around.append(svg)
    document.body.append(around)
    return svg
  }

  /** The page has been told of what changed in it. */
  const told = () => new Promise(done => setTimeout(done))

  const keeping = id => {
    const stop = stylesKept(id)
    stops.push(stop)
    return stop
  }

  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    document.body.innerHTML = ''
    document.head.innerHTML = ''
  })

  it('takes the page’s rules out of the stylesheet Mermaid puts in the drawing', async () => {
    keeping(ID)
    const rules = [rule('#diagram-3 .node'), rule(':root'), rule('html')]
    drawingIn(ID).append(styleOf(rules))
    await told()

    expect(rules.map(one => one.selectorText)).toEqual(['#diagram-3 .node'])
  })

  // Mermaid goes straight on to measure, and the page is told only later.
  it('looks at the stylesheet as the drawing is given it, before anything else happens', async () => {
    keeping(ID)
    const svg = drawingIn(ID)
    svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
    // Mermaid reads the diagram's text here, and the page is told of the drawing.
    await told()

    const rules = [rule('#diagram-3 .node'), rule(':root'), rule('html')]
    const style = styleOf(rules)
    const given = svg.insertBefore(style, svg.firstChild)

    // In the same turn: nothing has been waited for.
    expect(rules.map(one => one.selectorText)).toEqual(['#diagram-3 .node'])
    expect(given).toBe(style)
    expect(svg.firstChild).toBe(style)
  })

  it('takes anything else the drawing is given as it always did', async () => {
    keeping(ID)
    const svg = drawingIn(ID)
    await told()

    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    expect(svg.insertBefore(group, null)).toBe(group)
    expect(svg.lastChild).toBe(group)
  })

  it('lets what Mermaid draws in paint nothing past its own edges', async () => {
    keeping(ID)
    const svg = drawingIn(ID)
    await told()

    expect(svg.parentElement.style.contain).toBe('paint')
  })

  it('leaves alone a drawing that isn’t in Mermaid’s own element', async () => {
    keeping(ID)
    const around = document.createElement('div')
    around.id = `d${ID}`
    const elsewhere = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    elsewhere.id = ID
    document.body.append(elsewhere, around)
    await told()

    expect(Object.hasOwn(elsewhere, 'insertBefore')).toBe(false)
  })

  it('finds one that arrives inside something else', async () => {
    keeping(ID)
    const svg = drawingIn(ID)
    await told()
    const rules = [rule(':root'), rule('#diagram-3 text')]
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    group.append(styleOf(rules))
    svg.append(group)
    await told()

    expect(rules.map(one => one.selectorText)).toEqual(['#diagram-3 text'])
  })

  it('looks again when a stylesheet’s text changes, which makes it a new one', async () => {
    keeping(ID)
    const style = styleOf([rule('#diagram-3 .node')])
    drawingIn(ID).append(style)
    await told()

    const again = [rule('#diagram-3 .node'), rule('body')]
    Object.defineProperty(style, 'sheet', { configurable: true, value: sheetOf(again) })
    style.append(document.createTextNode('body { }'))
    await told()

    expect(again.map(one => one.selectorText)).toEqual(['#diagram-3 .node'])
  })

  it('looks at each stylesheet once', async () => {
    keeping(ID)
    const rules = [rule('#diagram-3 .node')]
    const svg = drawingIn(ID)
    svg.append(styleOf(rules))
    await told()

    // Put there since by something else: not looked for, with nothing new to look at.
    rules.push(rule('html'))
    svg.append(styleOf([rule('#diagram-3 .label')]))
    await told()

    expect(rules).toHaveLength(2)
  })

  it('leaves the page’s own stylesheets, and another drawing’s, alone', async () => {
    keeping(ID)
    const pages = [rule(':root'), rule('.p-button')]
    document.head.append(styleOf(pages))
    const beside = [rule('html')]
    document.body.append(styleOf(beside))
    const others = [rule(':root')]
    drawingIn('diagram-4').append(styleOf(others))
    drawingIn(ID)
    await told()

    expect(pages).toHaveLength(2)
    expect(beside).toHaveLength(1)
    expect(others).toHaveLength(1)
  })

  it('stops when the drawing is done', async () => {
    const stop = keeping(ID)
    const svg = drawingIn(ID)
    await told()
    stop()
    const rules = [rule(':root')]
    svg.append(styleOf(rules))
    await told()

    expect(rules).toHaveLength(1)
  })

  it('looks again when the text itself is written over, too', async () => {
    keeping(ID)
    const style = styleOf([rule('#diagram-3 .node')])
    const text = document.createTextNode('#diagram-3 .node { }')
    style.append(text)
    drawingIn(ID).append(style)
    await told()

    const again = [rule('html'), rule('#diagram-3 .node')]
    Object.defineProperty(style, 'sheet', { configurable: true, value: sheetOf(again) })
    text.data = 'html { } #diagram-3 .node { }'
    await told()

    expect(again.map(one => one.selectorText)).toEqual(['#diagram-3 .node'])
  })

  it('passes over an element that has no stylesheet yet, and goes on to the next', async () => {
    keeping(ID)
    const empty = document.createElement('style')
    Object.defineProperty(empty, 'sheet', { configurable: true, value: null })
    const rules = [rule(':root'), rule('#diagram-3 .node')]
    drawingIn(ID).append(empty, styleOf(rules))
    await told()

    expect(rules.map(one => one.selectorText)).toEqual(['#diagram-3 .node'])
  })
})
