/* global DOMParser */
import { describe, it, expect } from 'vitest'
import { diagramTheme, finished, mix } from '../../src/utils/diagramTheme.js'

/** How light a colour is: its three parts added up. */
const lightness = colour =>
  [1, 3, 5].reduce((sum, at) => sum + parseInt(colour.slice(at, at + 2), 16), 0)

/** How far a colour stands from the page it is on. */
const apart = (colour, page) => Math.abs(lightness(colour) - lightness(page))

describe('one colour laid into another', () => {
  it('is the ground with none of it, the colour with all of it, and between the two otherwise', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('#ffffff')
    expect(mix('#000000', '#ffffff', 1)).toBe('#000000')
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mix('#ff0000', '#0000ff', 0.25)).toBe('#4000bf')
  })
})

describe.each([
  ['light', false],
  ['dark', true],
])('how a diagram looks on the %s page', (_name, inDark) => {
  const { theme, look, themeVariables: colours, themeCSS } = diagramTheme(inDark)
  const page = /** @type {string} */ (colours.background)

  it('is laid over Mermaid’s plain theme, in its newer look', () => {
    expect(theme).toBe('base')
    expect(look).toBe('neo')
    expect(colours.darkMode).toBe(inDark)
  })

  it('has no shadows and no gradients, and rounds the boxes Mermaid draws square', () => {
    expect(colours).toMatchObject({ dropShadow: 'none', useGradient: false })
    expect(themeCSS).toMatch(/\[filter\][^}]*\{ filter: none; \}/)
    expect(themeCSS).toMatch(/\.node rect\.basic[^}]*\{ rx: 8px; ry: 8px; \}/)
  })

  it('lifts a group a little off the page, and a box a little more', () => {
    expect(apart(colours.clusterBkg, page)).toBeGreaterThan(0)
    expect(apart(colours.mainBkg, page)).toBeGreaterThan(apart(colours.clusterBkg, page))
    // A box's edge is what says where it ends: its fill is nearly the page.
    expect(apart(colours.nodeBorder, page)).toBeGreaterThan(apart(colours.mainBkg, page) * 2)
  })

  it('draws lines quieter than the words, and a box’s words as the page’s own', () => {
    expect(apart(colours.lineColor, page)).toBeLessThan(apart(colours.textColor, page))
    expect(apart(colours.textColor, page)).toBeLessThan(apart(colours.nodeTextColor, page))
    expect(colours.nodeTextColor).toBe(colours.primaryTextColor)
  })

  it('draws a sequence diagram’s notes as it draws a group, not as yellow paper', () => {
    expect(colours.noteBkgColor).toBe(colours.clusterBkg)
    expect(colours.noteBorderColor).toBe(colours.clusterBorder)
  })

  it('tells a chart’s parts apart by twelve colours, with the page’s words on each', () => {
    const slices = Array.from({ length: 12 }, (_, i) => colours[`pie${i + 1}`])
    expect(new Set(slices).size).toBe(12)
    expect(slices).toEqual(Array.from({ length: 12 }, (_, i) => colours[`cScale${i}`]))
    for (let i = 0; i < 12; i++) expect(colours[`cScaleLabel${i}`]).toBe(colours.primaryTextColor)
    expect(colours.pieStrokeColor).toBe(page)
  })
})

describe('the two pages', () => {
  it('are not the same colours', () => {
    const light = diagramTheme(false).themeVariables
    const dark = diagramTheme(true).themeVariables
    expect(light.background).toBe('#ffffff')
    expect(lightness(dark.background)).toBeLessThan(lightness(dark.mainBkg))
    expect(lightness(light.background)).toBeGreaterThan(lightness(light.mainBkg))
    expect(dark.pie1).not.toBe(light.pie1)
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
    const drawing = parsed(finished(drawn(part(words(100, 60, 'in') + words(300, 200, 'out', 30)))))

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
      finished(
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
    const one = parsed(finished(drawing(group('Group'))))
    expect(cuts(one.querySelector('mask'))[1]).toBe('56 18 108 18.1 #000')
    expect(one.querySelector('.edgePaths').hasAttribute('mask')).toBe(true)

    const two = parsed(finished(drawing(group('Group', 2))))
    expect(cuts(two.querySelector('mask'))[1]).toBe('56 18 108 34.2 #000')

    const untitled = drawing(group(''))
    expect(finished(untitled)).toBe(untitled)
  })

  it('is left whole where it has no words', () => {
    const before = drawn(part(bare))
    expect(finished(before)).toBe(before)
  })

  it('is left as Mermaid drew it where the words have no lines beside them', () => {
    const before = drawn(part(words(100, 60, 'in'), ''))
    expect(finished(before)).toBe(before)
  })

  it('is left alone in what is no drawing', () => {
    const broken = '<svg><g class="edgeLabels"><g>'
    expect(finished(broken)).toBe(broken)
  })
})
