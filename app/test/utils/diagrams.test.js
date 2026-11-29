/* global Blob, HTMLCanvasElement, queueMicrotask */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick, watchEffect } from 'vue'

vi.mock('mermaid', () => ({
  default: { initialize: vi.fn(), render: vi.fn() },
}))

/** An SVG as Mermaid writes one: as wide as it is given, with its size in its view box. */
const svg = (width = 120, height = 80) =>
  `<svg id="x" width="100%" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="max-width: ${width}px;"><g/></svg>`

/** The module, anew: it remembers what it drew. */
async function fresh() {
  vi.resetModules()
  const mermaid = (await import('mermaid')).default
  const diagrams = await import('../../src/utils/diagrams.js')
  return { mermaid: /** @type {any} */ (mermaid), ...diagrams }
}

describe('what counts as a diagram', () => {
  it('is a block whose language starts with mermaid, in any case', async () => {
    const { isDiagram } = await fresh()
    expect(isDiagram('mermaid')).toBe(true)
    expect(isDiagram('Mermaid')).toBe(true)
    expect(isDiagram('  mermaid title="Keys"')).toBe(true)
  })

  it('is no other block', async () => {
    const { isDiagram } = await fresh()
    expect(isDiagram('')).toBe(false)
    expect(isDiagram(null)).toBe(false)
    expect(isDiagram('js')).toBe(false)
    expect(isDiagram('mermaidish')).toBe(false)
  })
})

describe('the size of what was drawn', () => {
  it('is the view box’s, rounded up', async () => {
    const { sizeOf } = await fresh()
    expect(sizeOf(svg(120.4, 80))).toEqual({ width: 121, height: 80 })
  })

  it('is its own width and height where it has no view box', async () => {
    const { sizeOf } = await fresh()
    expect(sizeOf('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"/>')).toEqual({
      width: 300,
      height: 150,
    })
  })

  it('is nothing for what has no size, or is no SVG', async () => {
    const { sizeOf } = await fresh()
    expect(sizeOf('<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>')).toBeNull()
    expect(sizeOf('<div xmlns="http://www.w3.org/1999/xhtml"/>')).toBeNull()
  })
})

describe('drawing a diagram', () => {
  beforeEach(() => {
    document.documentElement.classList.remove('dark')
  })
  afterEach(() => {
    document.documentElement.classList.remove('dark')
  })

  it('gives a picture an image can show, with the size it was drawn at', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg(120, 80) })

    const drawn = await drawDiagram('flowchart LR\n  A --> B')

    expect(drawn.drawing).toMatchObject({ width: 120, height: 80 })
    expect(drawn.drawing?.src.startsWith('data:image/svg+xml;charset=utf-8,%3Csvg')).toBe(true)
    // Nothing that could end an attribute, or begin a tag.
    expect(drawn.drawing?.src).not.toMatch(/["<>\s]/)
  })

  it('asks Mermaid for its strict level, labels as text, and no error pictures', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart LR\n  A --> B')

    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        suppressErrorRendering: true,
        theme: 'neutral',
      })
    )
    // And a diagram's own text can't ask for otherwise.
    const [{ secure }] = mermaid.initialize.mock.calls[0]
    expect(secure).toEqual(
      expect.arrayContaining(['securityLevel', 'htmlLabels', 'fontFamily', 'maxTextSize'])
    )
  })

  it('draws in the dark theme’s colours when asked, and remembers each apart', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart LR\n  A --> B', { dark: false })
    await drawDiagram('flowchart LR\n  A --> B', { dark: true })

    expect(mermaid.render).toHaveBeenCalledTimes(2)
    expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }))
  })

  it('draws on the dark page in the app’s own greys, with no shadows', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart LR\n  A --> B', { dark: true })

    const [asked] = mermaid.initialize.mock.calls[0]
    // The plain look: the newer one shadows a sequence diagram's boxes whatever the theme says.
    expect(asked.look).toBe('classic')
    expect(asked.themeVariables).toMatchObject({ dropShadow: 'none', useGradient: false })
    // Each a step lighter than what it lies on: the page, a group, a box.
    const { background, clusterBkg, mainBkg } = asked.themeVariables
    const light = colour => parseInt(colour.slice(1, 3), 16)
    expect(light(background)).toBeLessThan(light(clusterBkg))
    expect(light(clusterBkg)).toBeLessThan(light(mainBkg))
  })

  it('leaves the light page to Mermaid’s own theme and look', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart LR\n  A --> B', { dark: true })
    await drawDiagram('flowchart LR\n  A --> B', { dark: false })

    const [asked] = mermaid.initialize.mock.calls[1]
    expect(asked.theme).toBe('neutral')
    expect(asked).not.toHaveProperty('themeVariables')
    expect(asked).not.toHaveProperty('look')
  })

  it('draws the same text once, asked together or again', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    const [one, two] = await Promise.all([
      drawDiagram('pie\n  "a": 1'),
      drawDiagram('pie\n  "a": 1'),
    ])
    const three = await drawDiagram('pie\n  "a": 1')

    expect(mermaid.render).toHaveBeenCalledTimes(1)
    expect(two).toBe(one)
    expect(three).toBe(one)
  })

  it('draws one at a time', async () => {
    const { mermaid, drawDiagram } = await fresh()
    let drawing = 0
    let most = 0
    mermaid.render.mockImplementation(async () => {
      most = Math.max(most, ++drawing)
      await new Promise(resolve => setTimeout(resolve, 5))
      drawing--
      return { svg: svg() }
    })

    await Promise.all([drawDiagram('pie\n  "a": 1'), drawDiagram('pie\n  "b": 2')])

    expect(most).toBe(1)
  })

  it('says which line Mermaid stopped at, and none of what it quotes back', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockRejectedValue(
      new Error("Parse error on line 3:\n...A -->   \n----------^\nExpecting 'AMP', got 'EOF'")
    )

    const drawn = await drawDiagram('flowchart TD\n  A --> B\n  B --x\n  C --> D')

    expect(drawn).toEqual({ error: 'Line 3 can’t be read as a diagram.' })
  })

  it('names the last line where Mermaid ran off the end of the text', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockRejectedValue(new Error('Parse error on line 3:\n...A -->\n-------^'))

    expect(await drawDiagram('flowchart TD\n  A -->\n')).toEqual({
      error: 'Line 2 can’t be read as a diagram.',
    })
  })

  it('says when the first line names no kind of diagram', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockRejectedValue(
      new Error('No diagram type detected matching given configuration for text: hello')
    )

    expect(await drawDiagram('hello')).toEqual({
      error: 'The first line doesn’t say what kind of diagram this is.',
    })
  })

  it('says only that it can’t be drawn for anything else, and for what is no picture', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockRejectedValueOnce(new Error('Cannot read properties of undefined'))
    mermaid.render.mockResolvedValueOnce({ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' })

    expect(await drawDiagram('pie\n  "a": 1')).toEqual({ error: 'This diagram can’t be drawn.' })
    expect(await drawDiagram('pie\n  "b": 2')).toEqual({ error: 'This diagram can’t be shown.' })
  })

  it('never asks Mermaid about nothing, or about more than it takes', async () => {
    const { mermaid, drawDiagram } = await fresh()

    expect(await drawDiagram('  \n')).toEqual({ error: '' })
    expect(await drawDiagram('x'.repeat(50_001))).toEqual({
      error: 'This diagram is too long to draw.',
    })
    expect(mermaid.render).not.toHaveBeenCalled()
  })

  it('takes away what Mermaid left in the page when it stopped halfway', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockImplementation(async id => {
      const left = document.createElement('div')
      left.id = `d${id}`
      document.body.append(left)
      throw new Error('Parse error on line 1:')
    })

    await drawDiagram('flowchart')

    expect(document.querySelector('[id^="ddiagram-"]')).toBeNull()
  })
})

describe('a diagram asked for where nothing can wait', () => {
  it('is nothing until it is drawn, and whoever asked is told when it is', async () => {
    const { mermaid, diagramOf } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg(200, 100) })
    /** @type {Array<number|null>} */
    const seen = []
    const stop = watchEffect(() => {
      seen.push(diagramOf('flowchart LR\n  A --> B')?.drawing?.width ?? null)
    })

    await vi.waitFor(() => expect(seen).toEqual([null, 200]))
    stop()
  })

  it('is asked for again in the other colours when the theme changes', async () => {
    const { mermaid, diagramOf } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })
    const stop = watchEffect(() => void diagramOf('flowchart LR\n  A --> B'))
    await vi.waitFor(() => expect(mermaid.render).toHaveBeenCalledTimes(1))

    document.documentElement.classList.add('dark')
    await nextTick()

    await vi.waitFor(() => expect(mermaid.render).toHaveBeenCalledTimes(2))
    expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }))
    stop()
  })
})

describe('a drawing as markup', () => {
  it('is an image of its size, with nothing of the diagram’s text in it', async () => {
    const { diagramHtml } = await fresh()

    expect(
      diagramHtml({ src: 'data:image/svg+xml;charset=utf-8,%3Csvg%3E', width: 12, height: 8 })
    ).toBe(
      '<img class="diagram" src="data:image/svg+xml;charset=utf-8,%3Csvg%3E" width="12" height="8" alt="Diagram">'
    )
  })
})

describe('a diagram as a picture to copy', () => {
  /** What was drawn on the canvas: its size, what filled it and the image put on it. */
  let canvas
  /** @type {Array<{mockRestore: () => void}>} */
  let spies

  beforeEach(() => {
    canvas = { size: null, fills: [], images: [] }
    // An image that loads whatever it is given, as soon as it is given it.
    vi.stubGlobal(
      'Image',
      class {
        set src(address) {
          this.address = address
          queueMicrotask(() => this.onload?.())
        }
      }
    )
    const context = {
      fillStyle: '',
      fillRect: (...box) => canvas.fills.push([context.fillStyle, ...box]),
      drawImage: (image, ...box) => canvas.images.push([image.address, ...box]),
    }
    spies = [
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context),
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done, type) {
        canvas.size = [this.width, this.height]
        done(new Blob(['picture'], { type }))
      }),
    ]
  })

  afterEach(() => {
    for (const spy of spies) spy.mockRestore()
    vi.unstubAllGlobals()
    document.documentElement.classList.remove('dark')
  })

  it('is a PNG at twice its size, on white, in the light theme’s colours', async () => {
    const { mermaid, diagramPng } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg(300, 200) })
    document.documentElement.classList.add('dark')

    const blob = await diagramPng('flowchart LR\n  A --> B')

    expect(blob.type).toBe('image/png')
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'neutral' })
    )
    expect(canvas.size).toEqual([600, 400])
    expect(canvas.fills).toEqual([['#fff', 0, 0, 600, 400]])
    expect(canvas.images).toHaveLength(1)
    expect(canvas.images[0].slice(1)).toEqual([0, 0, 600, 400])
  })

  it('gives the image a size of its own to be drawn at', async () => {
    const { mermaid, diagramPng } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg(300, 200) })

    await diagramPng('flowchart LR\n  A --> B')

    const [address] = canvas.images[0]
    const drawn = decodeURIComponent(address.slice(address.indexOf(',') + 1))
    expect(drawn).toMatch(/^<svg[^>]* width="300"/)
    expect(drawn).toMatch(/^<svg[^>]* height="200"/)
    expect(drawn).not.toMatch(/^<svg[^>]* width="100%"/)
  })

  it('is no larger than a canvas takes, for a diagram that is very large', async () => {
    const { mermaid, diagramPng } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg(4000, 3000) })

    await diagramPng('flowchart LR\n  A --> B')

    const [width, height] = canvas.size
    expect(width * height).toBeLessThanOrEqual(16_000_000 * 1.001)
    expect(width / height).toBeCloseTo(4 / 3, 2)
    expect(width).toBeGreaterThan(4000)
  })

  it('is refused for text that can’t be drawn', async () => {
    const { mermaid, diagramPng } = await fresh()
    mermaid.render.mockRejectedValue(new Error('Parse error on line 1:'))

    await expect(diagramPng('nope')).rejects.toThrow()
    expect(canvas.images).toEqual([])
  })
})
