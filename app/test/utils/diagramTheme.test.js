import { describe, it, expect } from 'vitest'
import { diagramTheme, mix } from '../../src/utils/diagramTheme.js'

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

describe('a flowchart', () => {
  it('has room over a group’s title, and lines of a label as long as they were written', () => {
    const { flowchart } = diagramTheme(false)
    expect(flowchart.subGraphTitleMargin.top).toBeGreaterThan(0)
    expect(flowchart.wrappingWidth).toBeGreaterThan(200)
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
