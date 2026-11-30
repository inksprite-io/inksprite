/* global DOMParser */
import { describe, it, expect } from 'vitest'
import { finishedDrawing } from '../../src/utils/diagramSvg.js'

/** A drawing finished, as its SVG alone. */
const finishedSvg = svg => finishedDrawing(svg).svg

describe('a drawing’s size', () => {
  const sized = inside => `<svg xmlns="http://www.w3.org/2000/svg" ${inside}><g/></svg>`

  it('is its view box’s, rounded up', () => {
    expect(finishedDrawing(sized('width="100%" viewBox="0 0 120.4 80"'))).toMatchObject({
      width: 121,
      height: 80,
    })
  })

  it('is its own width and height where it has no view box', () => {
    expect(finishedDrawing(sized('width="300" height="150"'))).toMatchObject({
      width: 300,
      height: 150,
    })
  })

  it('is written on it, so that an image of it has a size wherever it is drawn', () => {
    // Mermaid's is as wide as it is given, and a canvas gives an image nothing.
    const { svg } = finishedDrawing(
      sized('width="100%" viewBox="0 0 120.4 80" style="max-width: 120.4px;"')
    )
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    expect([root.getAttribute('width'), root.getAttribute('height')]).toEqual(['121', '80'])
    expect(root.getAttribute('viewBox')).toBe('0 0 120.4 80')
  })

  it('is none for what has no size, or is no drawing', () => {
    expect(finishedDrawing(sized('width="100%"'))).toBeNull()
    expect(finishedDrawing('<div xmlns="http://www.w3.org/1999/xhtml"/>')).toBeNull()
    expect(finishedDrawing('<svg><g class="edgeLabels"><g>')).toBeNull()
  })
})

describe('a drawing written for a page, read as XML', () => {
  const XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"'

  it('is read with a link in it, which Mermaid writes without saying what xlink is', () => {
    const made = finishedDrawing(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><a xlink:href="https://example.com/"><g class="node"/></a></svg>'
    )

    expect(made).toMatchObject({ width: 40, height: 20 })
    // Said in what is shown too, which a browser reads as XML again.
    expect(made.svg).toContain(XLINK)
  })

  it('says what xlink is once, where the drawing already did', () => {
    const { svg } = finishedDrawing(
      `<svg xmlns="http://www.w3.org/2000/svg" ${XLINK} viewBox="0 0 40 20"><a xlink:href="#a"><g/></a></svg>`
    )

    expect(svg.split('xmlns:xlink=')).toHaveLength(2)
  })

  it('is read with a space written by the name HTML has for it', () => {
    const made = finishedDrawing(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><text>one&nbsp;two</text></svg>'
    )

    expect(made).toMatchObject({ width: 40, height: 20 })
    // The space kept, however the page's own writer of XML spells it.
    expect(made.svg).toMatch(/<text>one(\u00a0|&#160;|&nbsp;)two<\/text>/)
  })

  it('is left as it is where it has neither', () => {
    const plain = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><g/></svg>'
    expect(finishedDrawing(plain).svg).not.toContain('xlink')
  })
})

describe('a line under the words on it', () => {
  /** The words on a line, as Mermaid draws them: a patch behind them, at a place. */
  const words = (x, y, text, width = 40) =>
    `<g class="edgeLabel" transform="translate(${x}, ${y})"><g class="label" transform="translate(0, -9)"><g>` +
    `<rect class="background" style="" x="${-width / 2}" y="-1" width="${width}" height="20"/><text>${text}</text></g></g></g>`

  /** A line with no words: Mermaid gives it a patch of no size. */
  const bare =
    '<g class="edgeLabel"><g class="label" transform="translate(0, 0)"><g><rect class="background" style=""/><text></text></g></g></g>'

  /** A part of a drawing: its lines, and the words on them beside the lines. */
  const part = (labels, lines = '<g class="edgePaths"><path d="M0,0L100,100"/></g>') =>
    `<g class="clusters"/>${lines}<g class="edgeLabels">${labels}</g><g class="nodes"/>`

  /** A drawing as Mermaid makes one. */
  const drawn = inside =>
    `<svg xmlns="http://www.w3.org/2000/svg" id="d7" viewBox="0 0 400 300"><style>#d7 .edgeLabel rect{opacity:0.5;fill:#eee;}</style>` +
    `<g><g class="root">${inside}</g></g></svg>`

  const parsed = svg => new DOMParser().parseFromString(svg, 'image/svg+xml')

  /** What a mask lets through and what it takes out, as each rect's place and fill. */
  const cuts = mask =>
    [...mask.querySelectorAll('rect')].map(rect =>
      ['x', 'y', 'width', 'height', 'fill'].map(name => rect.getAttribute(name)).join(' ')
    )

  it('is cut where the words are, with a little room, and nothing is painted over it', () => {
    const drawing = parsed(
      finishedSvg(drawn(part(words(100, 60, 'in') + words(300, 200, 'out', 30))))
    )

    const lines = drawing.querySelector('.edgePaths')
    const mask = drawing.querySelector('mask')
    expect(lines.getAttribute('mask')).toBe(`url(#${mask.getAttribute('id')})`)
    expect(mask.getAttribute('maskUnits')).toBe('userSpaceOnUse')
    expect(cuts(mask)).toEqual([
      '-100000 -100000 200000 200000 #fff',
      // Where the words were moved to, their patch's own place in that, and room each side.
      '76 50 48 20 #000',
      '281 190 38 20 #000',
    ])
    for (const patch of drawing.querySelectorAll('.edgeLabel rect')) {
      expect(patch.getAttribute('style')).toBe('fill: none')
    }
  })

  it('is cut in each part of a drawing by that part’s own words, placed as that part is', () => {
    // A group drawn as a drawing of its own, moved as a whole, inside the first.
    const inner = `<g class="root" transform="translate(100, 50)">${part(words(50, 50, 'within'))}</g>`
    const drawing = parsed(
      finishedSvg(
        drawn(
          `<g class="clusters"/><g class="edgePaths"/><g class="edgeLabels">${words(20, 30, 'outer')}</g><g class="nodes">${inner}</g>`
        )
      )
    )

    const masks = [...drawing.querySelectorAll('mask')]
    expect(masks).toHaveLength(2)
    expect(new Set(masks.map(mask => mask.getAttribute('id'))).size).toBe(2)
    const byLines = Object.fromEntries(
      [...drawing.querySelectorAll('.edgePaths')].map(lines => {
        const mask = lines.previousElementSibling
        expect(lines.getAttribute('mask')).toBe(`url(#${mask.getAttribute('id')})`)
        return [lines.parentElement.getAttribute('transform') ?? 'outer', cuts(mask)[1]]
      })
    )
    expect(byLines).toEqual({
      outer: '-4 20 48 20 #000',
      // Not moved again by the part's own move: its lines are moved with it.
      'translate(100, 50)': '26 40 48 20 #000',
    })
  })

  it('is cut where a group’s title is, which it runs through coming into the group', () => {
    // A title has no size of its own: it is set in the middle of its group's box.
    const group = (title, rows = 1) =>
      `<g class="cluster"><rect style="" x="10" y="10" width="200" height="120"/>` +
      `<g class="cluster-label" transform="translate(60, 18)"><g><rect class="background" style="stroke: none"/><text>` +
      `${`<tspan class="text-outer-tspan row">${title}</tspan>`.repeat(rows)}</text></g></g></g>`
    const lines = '<g class="edgePaths"><path d="M110,0L110,100"/></g>'
    const drawing = titled =>
      `<svg xmlns="http://www.w3.org/2000/svg" id="d7" viewBox="0 0 400 300"><style>#d7{font-family:sans-serif;font-size:14px;}</style>` +
      `<g><g class="root"><g class="clusters">${titled}</g>${lines}<g class="edgeLabels">${bare}</g><g class="nodes"/></g></g></svg>`

    // Twice what lies between where the title starts, 60, and the box's middle, 110, wide.
    const one = parsed(finishedSvg(drawing(group('Group'))))
    expect(cuts(one.querySelector('mask'))[1]).toBe('56 18 108 18.1 #000')
    expect(one.querySelector('.edgePaths').hasAttribute('mask')).toBe(true)

    const two = parsed(finishedSvg(drawing(group('Group', 2))))
    expect(cuts(two.querySelector('mask'))[1]).toBe('56 18 108 34.2 #000')

    expect(finishedSvg(drawing(group('')))).not.toContain('<mask')
  })

  it('is left whole where it has no words', () => {
    const after = parsed(finishedSvg(drawn(part(bare))))
    expect(after.querySelector('mask')).toBeNull()
    expect(after.querySelector('.edgePaths').hasAttribute('mask')).toBe(false)
  })

  it('is left as Mermaid drew it where the words have no lines beside them', () => {
    const after = parsed(finishedSvg(drawn(part(words(100, 60, 'in'), ''))))
    expect(after.querySelector('mask')).toBeNull()
    // Its patch is as Mermaid drew it: nothing was cut in its place.
    expect(after.querySelector('.edgeLabel rect').getAttribute('style')).toBe('')
  })
})
