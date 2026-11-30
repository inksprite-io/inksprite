/* global Blob, Event, HTMLCanvasElement, crypto, queueMicrotask, TextEncoder */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick, watchEffect } from 'vue'

/** Mermaid, stood in for: it needs a browser's layout to draw. */
const mermaidItself = () => ({ default: { initialize: vi.fn(), render: vi.fn() } })

vi.mock('mermaid', () => mermaidItself())

/** Whether Mermaid can be loaded, and how many times it has been asked for. */
const loads = { fail: false, tries: 0 }

/** An SVG as Mermaid writes one: as wide as it is given, with its size in its view box. */
const svg = (width = 120, height = 80) =>
  `<svg id="x" width="100%" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="max-width: ${width}px;"><g/></svg>`

/** The module, anew: it remembers what it drew. */
async function fresh() {
  vi.resetModules()
  vi.doMock('mermaid', () => mermaidItself())
  const mermaid = (await import('mermaid')).default
  const diagrams = await import('../../src/utils/diagrams.js')
  return { mermaid: /** @type {any} */ (mermaid), ...diagrams }
}

/** The module anew, where Mermaid can't be loaded until `loads.fail` is put right. */
async function unreachable() {
  vi.resetModules()
  loads.fail = true
  loads.tries = 0
  vi.doMock('mermaid', () => {
    loads.tries++
    if (loads.fail) throw new Error('Failed to fetch dynamically imported module')
    return mermaidItself()
  })
  return import('../../src/utils/diagrams.js')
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
        theme: 'base',
      })
    )
    // And a diagram's own text can't ask for otherwise.
    const [{ secure, flowchart }] = mermaid.initialize.mock.calls[0]
    // Room over a group's title, which is against the group's edge otherwise.
    expect(flowchart.subGraphTitleMargin.top).toBeGreaterThan(0)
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
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeVariables: expect.objectContaining({ darkMode: true }) })
    )
  })

  it('draws in the page’s own colours, light or dark, with no shadows', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart LR\n  A --> B', { dark: false })
    await drawDiagram('flowchart LR\n  A --> B', { dark: true })

    const [[light], [dark]] = mermaid.initialize.mock.calls
    for (const asked of [light, dark]) {
      expect(asked).toMatchObject({ theme: 'base', look: 'neo' })
      expect(asked.themeVariables).toMatchObject({ dropShadow: 'none', useGradient: false })
      expect(asked.themeCSS).toContain('filter: none')
    }
    expect(light.themeVariables).toMatchObject({ darkMode: false, background: '#ffffff' })
    expect(dark.themeVariables.darkMode).toBe(true)
    expect(dark.themeVariables.background).not.toBe('#ffffff')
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
    expect(await drawDiagram('pie\n  "b": 2')).toEqual({ error: 'This diagram can’t be drawn.' })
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
    expect(mermaid.initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ themeVariables: expect.objectContaining({ darkMode: true }) })
    )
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
      expect.objectContaining({
        themeVariables: expect.objectContaining({ darkMode: false, background: '#ffffff' }),
      })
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

describe('what a label may hold', () => {
  it('is no sound, video or picture, which would be fetched while Mermaid draws', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('sequenceDiagram\n  A->>B: hi')

    const [{ dompurifyConfig, secure }] = mermaid.initialize.mock.calls[0]
    expect(dompurifyConfig.FORBID_TAGS).toEqual(
      expect.arrayContaining(['audio', 'video', 'source', 'track', 'img', 'style', 'a', 'form'])
    )
    expect(dompurifyConfig.FORBID_ATTR).toEqual(expect.arrayContaining(['src', 'href', 'poster']))
    // Nor may a diagram's own text say otherwise, or take the app's styles off itself.
    expect(secure).toEqual(expect.arrayContaining(['dompurifyConfig', 'themeCSS']))
  })

  it('takes no colours from a diagram’s own text, which Mermaid writes into the page’s styles', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    await drawDiagram('flowchart TD\n  A --> B')

    // Mermaid writes a drawing's theme into a stylesheet in the page: one a
    // diagram set for itself would be in the page's styles.
    const [{ secure, themeVariables }] = mermaid.initialize.mock.calls[0]
    expect(secure).toContain('themeVariables')
    // The app's own are still given, by the call a diagram can't make.
    expect(Object.keys(themeVariables).length).toBeGreaterThan(0)
  })
})

describe('a diagram’s styles, which are the page’s while Mermaid draws', () => {
  /** A plain rule as a stylesheet has it. */
  const rule = selectorText => ({ type: 1, selectorText, style: ['fill'], cssRules: [] })

  /** A stylesheet's element whose rules, as the page has them, are these. */
  const styleOf = rules => {
    const style = document.createElement('style')
    const sheet = { cssRules: rules, deleteRule: at => rules.splice(at, 1) }
    Object.defineProperty(style, 'sheet', { value: sheet })
    return style
  }

  /** Mermaid's element for a drawing, in the page, and the drawing in it. */
  const drawingIn = id => {
    const around = document.createElement('div')
    around.id = `d${id}`
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    drawing.id = id
    drawing.append(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
    around.append(drawing)
    document.body.append(around)
    return { around, drawing }
  }

  /** The same, with a stylesheet of these rules in it already. */
  const drawingWith = (id, rules) => {
    const { around, drawing } = drawingIn(id)
    drawing.append(styleOf(rules))
    return around
  }

  const told = () => new Promise(done => setTimeout(done))

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('are kept to the drawing for as long as it is drawn, and no longer', async () => {
    const { mermaid, drawDiagram } = await fresh()
    /** @type {string[]} */
    let during = []
    let drawn = ''
    mermaid.render.mockImplementation(async id => {
      drawn = id
      const { around, drawing } = drawingIn(id)
      // Mermaid reads the diagram's text, then gives the drawing its
      // stylesheet and goes straight on to measure by it.
      await told()
      const rules = [rule(`#${id} .node`), rule(':root'), rule('html')]
      drawing.insertBefore(styleOf(rules), drawing.firstChild)
      during = rules.map(one => one.selectorText)
      around.remove()
      return { svg: svg() }
    })

    await drawDiagram('flowchart TD\n  A --> B')
    expect(during).toEqual([`#${drawn} .node`])

    // Nothing is watched once it is drawn: this is somebody else's by then.
    const later = [rule(':root')]
    drawingWith(drawn, later)
    await told()
    expect(later).toHaveLength(1)
  })

  it('are let go of when the drawing fails, too', async () => {
    const { mermaid, drawDiagram } = await fresh()
    let drawn = ''
    mermaid.render.mockImplementation(async id => {
      drawn = id
      throw new Error('Parse error on line 2')
    })

    await drawDiagram('flowchart TD\n  A -->')
    const later = [rule(':root')]
    drawingWith(drawn, later)
    await told()
    expect(later).toHaveLength(1)
  })
})

describe('what Mermaid leaves in the page', () => {
  it('is taken away when it stops halfway, and nothing else is', async () => {
    const { mermaid, drawDiagram } = await fresh()
    const already = document.body.appendChild(document.createElement('svg'))
    let toast = null
    mermaid.render.mockImplementation(async () => {
      // What it measures with, which it would have removed itself.
      document.body.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
      const formula = document.body.appendChild(document.createElement('div'))
      formula.id = 'katex-temp'
      // Something of the app's that came up meanwhile.
      toast = document.body.appendChild(document.createElement('div'))
      throw new Error('Cannot read properties of undefined')
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    await drawDiagram('sequenceDiagram\n  A->>B: hi')

    expect(document.querySelector('#katex-temp')).toBeNull()
    expect([...document.body.children].filter(child => child.localName === 'svg')).toEqual([
      already,
    ])
    expect(toast.isConnected).toBe(true)
    already.remove()
    toast.remove()
    logged.mockRestore()
  })
})

describe('where Mermaid can’t be loaded', () => {
  afterEach(() => {
    vi.useRealTimers()
    loads.fail = false
  })

  it('says so, and asks no more until the network is back', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { drawDiagram, diagramOf } = await unreachable()

    expect(await drawDiagram('pie\n  "a": 1')).toEqual({ error: 'Diagrams couldn’t be loaded.' })
    expect(loads.tries).toBe(1)

    // Whoever shows a diagram asks whenever one is settled. Told of this
    // one, it would ask again, and be told again, without end.
    let asked = 0
    const stop = watchEffect(() => {
      asked++
      diagramOf('pie\n  "a": 1')
      diagramOf('pie\n  "b": 2')
    })
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(asked).toBe(1)
    expect(loads.tries).toBe(1)

    loads.fail = false
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(asked).toBeGreaterThan(1))
    expect(loads.tries).toBe(2)
    stop()
    logged.mockRestore()
  })

  it('asks again after a while, the network having said nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { drawDiagram, diagramsBack } = await unreachable()
    await drawDiagram('pie\n  "a": 1')
    const before = diagramsBack()

    await drawDiagram('pie\n  "a": 1')
    expect(loads.tries).toBe(1)

    vi.advanceTimersByTime(30_000)
    expect(diagramsBack()).toBe(before + 1)
    vi.useRealTimers()
    await drawDiagram('pie\n  "a": 1')
    expect(loads.tries).toBe(2)
    logged.mockRestore()
  })
})

describe('what is kept of what was drawn', () => {
  it('is everything on the screen, however many, so that none is drawn twice', async () => {
    const { mermaid, diagramOf } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })
    const texts = Array.from({ length: 130 }, (_, i) => `pie\n  "slice": ${i + 1}`)
    let drawn = 0
    const stop = watchEffect(() => {
      drawn = texts.filter(text => diagramOf(text)?.drawing).length
    })

    await vi.waitFor(() => expect(drawn).toBe(130), { timeout: 5000 })
    // Each asked for again as each was settled: pushed out, one would be
    // drawn again, and push out another.
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(mermaid.render).toHaveBeenCalledTimes(130)
    stop()
  })

  it('is not what nobody has asked for since, once there are a hundred', async () => {
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })
    for (let i = 0; i < 101; i++) await drawDiagram(`pie\n  "slice": ${i + 1}`)
    expect(mermaid.render).toHaveBeenCalledTimes(101)

    // The latest are still kept; the first went for them.
    await drawDiagram('pie\n  "slice": 101')
    expect(mermaid.render).toHaveBeenCalledTimes(101)
    await drawDiagram('pie\n  "slice": 1')
    expect(mermaid.render).toHaveBeenCalledTimes(102)
  })
})

describe('a diagram that stopped the app', () => {
  afterEach(() => localStorage.clear())

  it('is not handed to Mermaid again', async () => {
    const source = 'gantt\n  a : 2000-01-01, 90000000d'
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
    const mark = [...new Uint8Array(digest).slice(0, 12)]
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('')
    // What a window that died drawing it left behind.
    localStorage.setItem('inksprite_diagram_drawing:a-dead-window', mark)
    const { mermaid, drawDiagram } = await fresh()
    mermaid.render.mockResolvedValue({ svg: svg() })

    expect(await drawDiagram(source)).toEqual({
      error:
        'This diagram isn’t drawn, because drawing it stopped the app before. Change its text to try again.',
    })
    expect(mermaid.render).not.toHaveBeenCalled()

    expect((await drawDiagram('gantt\n  a : 2000-01-01, 9d')).drawing).toBeDefined()
  })
})
