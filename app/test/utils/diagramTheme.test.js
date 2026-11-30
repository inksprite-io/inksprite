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

describe.each([
  ['light', false],
  ['dark', true],
])('the words on a line, on the %s page', (_name, inDark) => {
  const { background: ground, clusterBkg: group } = diagramTheme(inDark).themeVariables

  /** The words on a line, as Mermaid draws them: a patch behind them, at a place. */
  const words = (x, y, text, width = 40) =>
    `<g class="edgeLabel" transform="translate(${x}, ${y})"><g class="label" transform="translate(0, -9)"><g>` +
    `<rect class="background" style="" x="${-width / 2}" y="-1" width="${width}" height="20"/><text>${text}</text></g></g></g>`

  /** A drawing as Mermaid makes one, in a theme whose page is `page`. */
  const drawn = (inside, page = ground) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">` +
    `<style>#d .edgeLabel rect{opacity:0.5;background-color:${page};fill:${page};}</style>` +
    `<g><g class="root">${inside}</g></g></svg>`

  /** A group's box, with its title, which has a patch of no size. */
  const groupAt = (x, y, width, height) =>
    `<g class="cluster"><rect style="" x="${x}" y="${y}" width="${width}" height="${height}"/>` +
    `<g class="cluster-label" transform="translate(${x + 20}, ${y})"><g><rect class="background" style="stroke: none"/><text>Group</text></g></g></g>`

  /** Each patch behind a line's words in a drawing, by its words. */
  const patches = svg => {
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
    return Object.fromEntries(
      [...parsed.querySelectorAll('.edgeLabel')].map(label => {
        const patch = label.querySelector('rect')
        return [
          label.textContent,
          ['style', 'x', 'width', 'rx'].map(name => patch.getAttribute(name)),
        ]
      })
    )
  }

  it('have a patch the colour of what they lie on, a group or the page, and whole', () => {
    const svg = finished(
      drawn(
        `<g class="clusters">${groupAt(10, 10, 200, 120)}</g>` +
          `<g class="edgeLabels">${words(100, 60, 'in')}${words(300, 200, 'out', 30)}</g>`
      ),
      inDark
    )

    expect(patches(svg)).toEqual({
      in: [`fill: ${group}; opacity: 1`, '-24', '48', '4'],
      out: [`fill: ${ground}; opacity: 1`, '-19', '38', '4'],
    })
  })

  it('are placed by every move of what they are in', () => {
    // A group drawn in a part of the drawing that is itself moved, and words in and out of it.
    const svg = finished(
      drawn(
        `<g class="nodes"><g class="root" transform="translate(100, 50)">` +
          `<g class="clusters">${groupAt(0, 0, 100, 100)}</g>` +
          `<g class="edgeLabels">${words(50, 50, 'within')}</g></g></g>` +
          `<g class="edgeLabels">${words(150, 100, 'over')}${words(50, 50, 'beside')}</g>`
      ),
      inDark
    )

    const found = patches(svg)
    expect(found.within[0]).toBe(`fill: ${group}; opacity: 1`)
    expect(found.over[0]).toBe(`fill: ${group}; opacity: 1`)
    expect(found.beside[0]).toBe(`fill: ${ground}; opacity: 1`)
  })

  it('leave a line with no words, and a group’s title, as they were', () => {
    const bare =
      '<g class="edgeLabel"><g class="label" transform="translate(0, 0)"><g><rect class="background" style=""/><text></text></g></g></g>'
    const before = drawn(
      `<g class="clusters">${groupAt(10, 10, 200, 120)}</g><g class="edgeLabels">${bare}</g>`
    )

    expect(finished(before, inDark)).toBe(before)
  })

  it('are left as Mermaid drew them in a diagram that asks for a theme of its own', () => {
    const before = drawn(`<g class="edgeLabels">${words(100, 60, 'in')}</g>`, '#e8e8e8')

    expect(finished(before, inDark)).toBe(before)
  })

  it('are left alone in what is no drawing', () => {
    const broken = `<svg><style>.edgeLabel rect{fill:${ground};}</style><g>`
    expect(finished(broken, inDark)).toBe(broken)
  })
})
