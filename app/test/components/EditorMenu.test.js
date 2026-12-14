/* global Blob */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { parseMarkdown, serializeMarkdown } from '@/editor/markdown.js'
import { spellingPlugin } from '@/editor/spelling.js'
import { createEditorState } from '@/editor/state.js'

const touch = vi.hoisted(() => ({ on: false }))
vi.mock('@/utils/touch.js', () => ({ hasTouchKeyboard: () => touch.on }))

const toastError = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({ error: toastError, success: toastSuccess }),
}))

// Mermaid needs a browser's layout to draw: what it would have drawn is
// handed over here instead.
const diagrams = vi.hoisted(() => ({ draw: vi.fn(), of: vi.fn(), png: vi.fn() }))
vi.mock('@/utils/diagrams.js', async original => ({
  ...(await original()),
  drawDiagram: diagrams.draw,
  diagramOf: diagrams.of,
  diagramPng: diagrams.png,
}))

import EditorMenu from '@/components/writer/editor/EditorMenu.vue'

/** @typedef {import('@/spelling/engine.js').LintInfo} LintInfo */

/** @type {LintInfo[]} */
const LINTS = [
  {
    from: 4,
    to: 9,
    kind: 'Spelling',
    text: 'walkd',
    message: 'Did you mean to spell “walkd” this way?',
    suggestions: ['walk', 'walked'],
  },
  {
    from: 15,
    to: 17,
    kind: 'Agreement',
    text: 'go',
    message: 'The verb must agree with its subject.',
    suggestions: ['goes'],
    hash: '42',
  },
]

const TEXT = 'She walkd. He go home.'

/**
 * A view of the text, with a checker that finds these lints in any paragraph.
 *
 * @param {string} [text]
 * @param {LintInfo[]} [lints]
 */
const viewOf = (text = TEXT, lints = LINTS) => {
  const checker = {
    status: ref('ready'),
    active: () => true,
    cached: () => lints,
    lint: async () => {},
    shows: () => true,
    subscribe: () => () => {},
  }
  const state = EditorState.create({
    doc: parseMarkdown(text),
    plugins: [spellingPlugin(/** @type {any} */ (checker))],
  })
  const view = new EditorView(document.createElement('div'), { state })
  views.push(view)
  return view
}

/** @type {EditorView[]} */
const views = []

/** The menu, with PrimeVue's ContextMenu stood in for: what it is given to show is its model. */
const mountMenu = (props = {}) => {
  const show = vi.fn()
  const wrapper = mount(EditorMenu, {
    props,
    global: {
      stubs: {
        ContextMenu: {
          name: 'ContextMenu',
          props: ['model'],
          template: '<div />',
          methods: { show },
        },
      },
    },
  })
  return { wrapper, show }
}

/** A right-click, or with `button: 0`, the menu key. */
const click = (/** @type {Partial<MouseEvent>} */ event = {}) =>
  /** @type {MouseEvent} */ ({
    button: 2,
    clientX: 0,
    clientY: 0,
    shiftKey: false,
    ctrlKey: false,
    preventDefault: () => {},
    stopPropagation: () => {},
    ...event,
  })

/**
 * Open the menu as if the pointer were at a position in the text.
 *
 * @param {ReturnType<typeof mountMenu>['wrapper']} wrapper
 * @param {EditorView} view
 * @param {number} pos
 * @param {Partial<MouseEvent>} [event]
 */
const openAt = async (wrapper, view, pos, event) => {
  view.posAtCoords = () => ({ pos, inside: -1 })
  const opened = /** @type {any} */ (wrapper.vm).open(view, click(event))
  await nextTick()
  return opened
}

/** @param {ReturnType<typeof mountMenu>['wrapper']} wrapper */
const model = wrapper =>
  /** @type {any[]} */ (wrapper.findComponent({ name: 'ContextMenu' }).props('model'))

/** What the menu shows, a separator as a dash. */
const labels = (/** @type {any[]} */ items) =>
  items.map(item => (item.separator ? '—' : item.label))

/** The item with this label. */
const item = (
  /** @type {ReturnType<typeof mountMenu>['wrapper']} */ wrapper,
  /** @type {string} */ label
) => {
  const found = model(wrapper).find(one => one.label === label)
  if (!found) throw new Error(`No ${label}`)
  return found
}

/** Let the plugin's view check, which it does on a timer, and draw the lints. */
const draw = async (/** @type {EditorView} */ view) => {
  await vi.waitFor(() => {
    if (!view.dom.querySelector('.spelling-error, .grammar-error')) throw new Error('Not drawn yet')
  })
  return view
}

/** Select from one position to another. */
const select = (
  /** @type {EditorView} */ view,
  /** @type {number} */ from,
  /** @type {number} */ to
) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))

const CLIPBOARD = [
  'Cut',
  'Copy',
  'Copy as Markdown',
  'Paste',
  'Paste without formatting',
  'Paste from Markdown',
]

/** A drawing, as a diagram that could be drawn has one. */
const PICTURE = {
  drawing: { src: 'data:image/svg+xml;charset=utf-8,%3Csvg%3E', width: 120, height: 80 },
}

/** @type {{ read: import('vitest').Mock, write: import('vitest').Mock, writeText: import('vitest').Mock }} */
let clipboard

beforeEach(() => {
  touch.on = false
  toastError.mockClear()
  toastSuccess.mockClear()
  diagrams.draw.mockReset().mockResolvedValue(PICTURE)
  diagrams.of.mockReset().mockReturnValue(PICTURE)
  diagrams.png.mockReset().mockResolvedValue(new Blob(['picture'], { type: 'image/png' }))
  clipboard = { read: vi.fn(), write: vi.fn(async () => {}), writeText: vi.fn(async () => {}) }
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
  // What a browser puts a picture on the clipboard in.
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(parts) {
        this.parts = parts
      }
    }
  )
  document.execCommand = vi.fn(() => true)
})

afterEach(() => {
  views.splice(0).forEach(view => {
    view.destroy()
    view.dom.parentElement?.remove()
  })
  vi.unstubAllGlobals()
})

describe('EditorMenu', () => {
  it('offers the clipboard, a link and a comment anywhere in the text', async () => {
    const view = viewOf('Nothing flagged here.', [])
    const { wrapper, show } = mountMenu()
    expect(await openAt(wrapper, view, 3)).toBe(true)
    expect(show).toHaveBeenCalled()
    expect(labels(model(wrapper))).toEqual([
      ...CLIPBOARD,
      '—',
      'Insert link…',
      'Comment…',
      '—',
      'Insert',
    ])
  })

  it('offers nothing to cut, copy or comment on without a selection', async () => {
    const view = viewOf('Nothing flagged here.', [])
    const { wrapper } = mountMenu()
    await openAt(wrapper, view, 3)
    const disabled = model(wrapper)
      .filter(one => one.disabled)
      .map(one => one.label)
    // A link without a selection asks for its text as well.
    expect(disabled).toEqual(['Cut', 'Copy', 'Copy as Markdown', 'Comment\u2026'])
  })

  it('keeps a selection the click is in, and moves the caret to a click outside it', async () => {
    const view = viewOf('Nothing flagged here.', [])
    const { wrapper } = mountMenu()
    select(view, 1, 8)
    await openAt(wrapper, view, 4)
    expect([view.state.selection.from, view.state.selection.to]).toEqual([1, 8])
    await openAt(wrapper, view, 15)
    expect([view.state.selection.from, view.state.selection.to]).toEqual([15, 15])
  })

  it('leaves Shift with the right button, and a touch screen, to the browser', async () => {
    const view = viewOf('Nothing flagged here.', [])
    const { wrapper, show } = mountMenu()
    expect(await openAt(wrapper, view, 3, { shiftKey: true })).toBe(false)
    touch.on = true
    expect(await openAt(wrapper, view, 3)).toBe(false)
    expect(show).not.toHaveBeenCalled()
  })

  it('opens at the caret for the menu key', async () => {
    const view = viewOf('Nothing flagged here.', [])
    view.coordsAtPos = () => ({ left: 40, right: 40, top: 10, bottom: 30 })
    const { wrapper, show } = mountMenu()
    expect(await openAt(wrapper, view, 3, { button: 0 })).toBe(true)
    expect(show.mock.calls[0][0]).toMatchObject({ pageX: 40, pageY: 30 })
  })

  describe('the clipboard', () => {
    it('cuts and copies as the keys do', async () => {
      const view = viewOf('Nothing flagged here.', [])
      const { wrapper } = mountMenu()
      select(view, 1, 8)
      await openAt(wrapper, view, 4)
      await item(wrapper, 'Copy').command()
      await item(wrapper, 'Cut').command()
      expect(vi.mocked(document.execCommand).mock.calls).toEqual([['copy'], ['cut']])
    })

    it('copies the selection as markdown', async () => {
      const view = viewOf('The **long** road.', [])
      const { wrapper } = mountMenu()
      select(view, 1, 14)
      await openAt(wrapper, view, 4)
      await item(wrapper, 'Copy as Markdown').command()
      expect(clipboard.writeText).toHaveBeenCalledWith('The **long** road')
    })

    /** A clipboard read that finds this. */
    const holding = (/** @type {Record<string, string>} */ data) =>
      clipboard.read.mockResolvedValue([
        {
          types: Object.keys(data),
          getType: async (/** @type {string} */ type) => ({ text: async () => data[type] }),
        },
      ])

    it('pastes formatting, or text, or markdown as what it stands for', async () => {
      holding({ 'text/html': '<p><strong>Bold</strong></p>', 'text/plain': '**Plain**' })
      const pasted = async (/** @type {string} */ label) => {
        const view = viewOf('End.', [])
        const { wrapper } = mountMenu()
        await openAt(wrapper, view, 1)
        await item(wrapper, label).command()
        return serializeMarkdown(view.state.doc)
      }
      expect(await pasted('Paste')).toBe('**Bold**End.')
      expect(await pasted('Paste without formatting')).toBe('\\*\\*Plain\\*\\*End.')
      expect(await pasted('Paste from Markdown')).toBe('**Plain**End.')
    })

    it('pastes a picture copied alone as pictures, for the editor to take', async () => {
      clipboard.read.mockResolvedValue([
        { types: ['image/png'], getType: async () => new Blob(['png'], { type: 'image/png' }) },
      ])
      const view = viewOf('End.', [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1)
      await item(wrapper, 'Paste').command()
      const [[pictures]] = /** @type {any} */ (wrapper.emitted('paste-pictures'))
      expect(pictures).toHaveLength(1)
      expect(pictures[0].type).toBe('image/png')
    })

    it('says to use the keys when the clipboard can’t be read', async () => {
      const view = viewOf('End.', [])
      const { wrapper } = mountMenu()
      clipboard.read.mockRejectedValue(new Error('NotAllowedError'))
      await openAt(wrapper, view, 2)
      await item(wrapper, 'Paste').command()
      expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Paste with'))
      expect(serializeMarkdown(view.state.doc)).toBe('End.')
    })
  })

  describe('links and comments', () => {
    it('asks for the link and comment fields for a selection', async () => {
      const view = viewOf('Nothing flagged here.', [])
      const { wrapper } = mountMenu()
      select(view, 1, 8)
      await openAt(wrapper, view, 4)
      await item(wrapper, 'Insert link…').command()
      await item(wrapper, 'Comment…').command()
      expect(wrapper.emitted('link')).toHaveLength(1)
      expect(wrapper.emitted('comment')).toHaveLength(1)
    })

    it('edits, copies or removes the link the caret is in', async () => {
      const view = viewOf('See [the cast](https://example.com) first.', [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 7)
      expect(labels(model(wrapper)).slice(-6, -2)).toEqual([
        'Edit link…',
        'Copy link',
        'Remove link',
        'Comment…',
      ])
      await item(wrapper, 'Copy link').command()
      expect(wrapper.emitted('copy-link')).toHaveLength(1)
      await item(wrapper, 'Remove link').command()
      expect(wrapper.emitted('remove-link')).toHaveLength(1)
    })

    it('edits or resolves the comment the caret is in', async () => {
      const view = viewOf('It was a {==dark==}{>>c7k2m1: reword<<} night.', [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 11)
      expect(labels(model(wrapper)).slice(-4, -2)).toEqual(['Reply to comment…', 'Resolve comment'])
      await item(wrapper, 'Reply to comment…').command()
      await item(wrapper, 'Resolve comment').command()
      expect(wrapper.emitted('reply-comment')).toEqual([['c7k2m1']])
      expect(wrapper.emitted('resolve-comment')).toEqual([['c7k2m1']])
    })

    it('offers a new comment where the caret is in one that shows nothing, a resolved one', async () => {
      const view = viewOf('It was a {==dark==}{>>c7k2m1: reword<<} night.', [])
      const shownComment = vi.fn(() => false)
      const { wrapper } = mountMenu({ shownComment })
      await openAt(wrapper, view, 11)
      expect(shownComment).toHaveBeenCalledWith('c7k2m1')
      expect(labels(model(wrapper))).not.toContain('Reply to comment…')
      expect(labels(model(wrapper))).not.toContain('Resolve comment')
      expect(labels(model(wrapper))).toContain('Comment…')
    })

    it('answers the open comment around one that shows nothing', async () => {
      const view = viewOf('It {==was a {==dark==}{>>cdone1<<} night==}{>>couter<<}.', [])
      const { wrapper } = mountMenu({ shownComment: id => id === 'couter' })
      await openAt(wrapper, view, 11)
      await item(wrapper, 'Reply to comment…').command()
      expect(wrapper.emitted('reply-comment')).toEqual([['couter']])
    })

    it('copies as Markdown without a comment or a suggestion in it', async () => {
      const view = viewOf(
        'A {==cold==}{>>c7k2m1<<} night, {--damp--}{>>sabcd1<<}{++dry++}{>>sabcd1<<}.',
        []
      )
      const { wrapper } = mountMenu()
      select(view, 1, view.state.doc.content.size - 1)
      await openAt(wrapper, view, 4)
      await item(wrapper, 'Copy as Markdown').command()
      expect(clipboard.writeText).toHaveBeenCalledWith('A cold night, dampdry.')
    })
  })

  it('inserts a picture, a table, a rule, a code block, a formula or a diagram', async () => {
    const view = viewOf('Nothing flagged here.', [])
    const { wrapper } = mountMenu()
    await openAt(wrapper, view, 3)
    const insert = item(wrapper, 'Insert')
    expect(labels(insert.items)).toEqual([
      'Picture…',
      'Table',
      'Horizontal rule',
      'Code block',
      'Formula',
      'Diagram',
    ])
    insert.items[0].command()
    expect(wrapper.emitted('insert-picture')).toHaveLength(1)
    await insert.items[1].command()
    expect(view.state.doc.child(1).type.name).toBe('table')
    expect(view.state.selection.$head.parent.type.name).toBe('table_cell')
  })

  it('selects a picture right-clicked, and offers its alt text, a look and a copy', async () => {
    const view = viewOf('The gate ![](gate.png) stood.', [])
    const { wrapper } = mountMenu()
    const menu = /** @type {any} */ (wrapper.vm)
    // The picture is after 'The gate ', which starts at 1.
    view.posAtCoords = () => ({ pos: 11, inside: 10 })
    menu.open(view, click())
    await nextTick()

    expect(view.state.selection.from).toBe(10)
    expect(view.state.selection.to).toBe(11)
    expect(labels(model(wrapper)).slice(0, 4)).toEqual([
      'Alt text…',
      'View picture',
      'Save picture…',
      '—',
    ])
    item(wrapper, 'Alt text…').command()
    await item(wrapper, 'View picture').command()
    await item(wrapper, 'Save picture…').command()
    expect(Object.keys(wrapper.emitted())).toEqual(
      expect.arrayContaining(['picture-alt', 'view-picture', 'save-picture'])
    )
  })

  describe('in a table', () => {
    const TABLE = '| Name | Role |\n| --- | --- |\n| Tavrek | Pilot |'
    /** Where a cell's words start, by what they are. */
    const cellAt = (/** @type {EditorView} */ view, /** @type {string} */ text) => {
      let found = -1
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'table_cell' && node.textContent === text) found = pos + 1
        return found < 0
      })
      return found
    }
    /** The submenu of a table's item. */
    const submenu = (wrapper, /** @type {string} */ label) =>
      /** @type {any[]} */ (item(wrapper, label).items)
    const greyed = (/** @type {any[]} */ items) =>
      items.filter(one => one.disabled).map(one => one.label)

    it('puts its row, its column and Delete table first, above the clipboard', async () => {
      const view = viewOf(TABLE, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'Pilot') + 1)
      expect(labels(model(wrapper)).slice(0, 5)).toEqual([
        'Row',
        'Column',
        'Delete table',
        '—',
        'Cut',
      ])
      expect(labels(submenu(wrapper, 'Row'))).toEqual([
        'Insert above',
        'Insert below',
        'Move up',
        'Move down',
        'Duplicate',
        'Delete',
      ])
      expect(labels(submenu(wrapper, 'Column'))).toEqual([
        'Insert left',
        'Insert right',
        'Move left',
        'Move right',
        'Duplicate',
        'Delete',
        '—',
        'Align left',
        'Align center',
        'Align right',
      ])
    })

    it("comes after the spelling checker's suggestions on a word in a cell", async () => {
      const view = await draw(viewOf('| She walkd. He go home. |\n| --- |\n| x |'))
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'She walkd. He go home.') + 6)
      const shown = labels(model(wrapper))
      expect(shown.slice(0, 5)).toEqual([
        'walk',
        'walked',
        'Add to dictionary',
        'Add to project',
        '—',
      ])
      expect(shown.slice(5, 8)).toEqual(['Row', 'Column', 'Delete table'])
    })

    it('is not offered outside a table', async () => {
      const view = viewOf(`Before.\n\n${TABLE}`, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 3)
      expect(labels(model(wrapper))).not.toContain('Row')
    })

    it("greys a move past the table's edge, and a delete that would take its every row", async () => {
      const view = viewOf(TABLE, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'Pilot') + 1)
      expect(greyed(submenu(wrapper, 'Row'))).toEqual(['Move down'])
      expect(greyed(submenu(wrapper, 'Column'))).toEqual(['Move right'])

      const header = viewOf('| Name | Role |\n| --- | --- |', [])
      await openAt(wrapper, header, cellAt(header, 'Name') + 1)
      expect(greyed(submenu(wrapper, 'Row'))).toEqual(['Move up', 'Move down', 'Delete'])
      expect(greyed(submenu(wrapper, 'Column'))).toEqual(['Move left'])
    })

    it('moves, copies and deletes the row and the column it was opened on', async () => {
      const view = viewOf(TABLE, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'Pilot') + 1)
      const run = async (/** @type {string} */ menu, /** @type {string} */ label) => {
        await openAt(wrapper, view, view.state.selection.head)
        await submenu(wrapper, menu)
          .find(one => one.label === label)
          .command()
      }
      await run('Row', 'Move up')
      expect(serializeMarkdown(view.state.doc)).toBe(
        '| Tavrek | Pilot |\n| --- | --- |\n| Name | Role |'
      )
      await run('Column', 'Duplicate')
      expect(serializeMarkdown(view.state.doc)).toBe(
        '| Tavrek | Pilot | Pilot |\n| --- | --- | --- |\n| Name | Role | Role |'
      )
      await run('Column', 'Delete')
      expect(serializeMarkdown(view.state.doc)).toBe(
        '| Tavrek | Pilot |\n| --- | --- |\n| Name | Role |'
      )
    })

    it("tints the column's alignment, an unaligned one as left, and aligns it", async () => {
      const view = viewOf(TABLE, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'Role') + 1)
      const current = () =>
        submenu(wrapper, 'Column')
          .filter(one => one.current)
          .map(one => one.label)
      expect(current()).toEqual(['Align left'])
      await submenu(wrapper, 'Column')
        .find(one => one.label === 'Align center')
        .command()
      expect(serializeMarkdown(view.state.doc)).toBe(
        '| Name | Role |\n| --- | :---: |\n| Tavrek | Pilot |'
      )
      await openAt(wrapper, view, cellAt(view, 'Role') + 1)
      expect(current()).toEqual(['Align center'])
      await submenu(wrapper, 'Column')
        .find(one => one.label === 'Align left')
        .command()
      expect(serializeMarkdown(view.state.doc)).toBe(TABLE)
    })

    it('deletes the table', async () => {
      const view = viewOf(`Before.\n\n${TABLE}\n\nAfter.`, [])
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, cellAt(view, 'Name') + 1)
      await item(wrapper, 'Delete table').command()
      expect(serializeMarkdown(view.state.doc)).toBe('Before.\n\nAfter.')
    })
  })

  describe('spelling', () => {
    it('puts a misspelling first: its suggestions and the dictionaries', async () => {
      const view = await draw(viewOf())
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1 + 6)
      expect(labels(model(wrapper)).slice(0, 5)).toEqual([
        'walk',
        'walked',
        'Add to dictionary',
        'Add to project',
        '—',
      ])
    })

    it('puts a suggestion in place of the word', async () => {
      const view = await draw(viewOf())
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1 + 6)
      await item(wrapper, 'walked').command()
      expect(serializeMarkdown(view.state.doc)).toBe('She walked. He go home.')
    })

    it('hands the word to the dictionary it is added to', async () => {
      const view = await draw(viewOf())
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1 + 6)
      await item(wrapper, 'Add to project').command()
      expect(wrapper.emitted('add-to-project')).toEqual([['walkd']])
    })

    it('adds the whole of a hyphenated word, and says which', async () => {
      const view = await draw(
        viewOf('The Wi-Fi was down.', [
          {
            from: 4,
            to: 6,
            kind: 'Spelling',
            text: 'Wi',
            word: 'Wi-Fi',
            message: '',
            suggestions: [],
          },
        ])
      )
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1 + 5)
      expect(labels(model(wrapper)).slice(0, 2)).toEqual([
        'Add “Wi-Fi” to dictionary',
        'Add “Wi-Fi” to project',
      ])
      await item(wrapper, 'Add “Wi-Fi” to dictionary').command()
      expect(wrapper.emitted('add-word')).toEqual([['Wi-Fi']])
    })

    it('says what is wrong with grammar, and offers to ignore it', async () => {
      const view = await draw(viewOf())
      const { wrapper } = mountMenu()
      await openAt(wrapper, view, 1 + 16)
      const items = model(wrapper)
      expect(items[0]).toMatchObject({
        label: 'The verb must agree with its subject.',
        disabled: true,
      })
      expect(labels(items).slice(1, 4)).toEqual(['goes', 'Ignore', '—'])
      await item(wrapper, 'Ignore').command()
      expect(wrapper.emitted('ignore')).toEqual([['42']])
    })
  })

  describe('on a diagram', () => {
    const FLOW = 'flowchart LR\n  A --> B'
    const DOC = `Before.\n\n\`\`\`mermaid\n${FLOW}\n\`\`\`\n\nAfter.`

    /** A view with the editor's own plugins, in the page, its diagram drawn. */
    const diagramView = async () => {
      const place = document.createElement('div')
      document.body.append(place)
      const view = new EditorView(place, { state: createEditorState(DOC) })
      views.push(view)
      await vi.waitFor(() => {
        if (!view.dom.querySelector('.diagram-block img')) throw new Error('Not drawn yet')
      })
      return view
    }

    /** Where the diagram's node is. */
    const diagramAt = (/** @type {EditorView} */ view) => {
      let found = -1
      view.state.doc.forEach((node, pos) => {
        if (node.type.name === 'code_block') found = pos
      })
      return found
    }

    /** Open the menu with the pointer on the diagram's picture. */
    const openOnPicture = async (
      /** @type {ReturnType<typeof mountMenu>['wrapper']} */ wrapper,
      /** @type {EditorView} */ view
    ) => {
      const target = view.dom.querySelector('.diagram-block img')
      const opened = /** @type {any} */ (wrapper.vm).open(view, click({ target }))
      await nextTick()
      return opened
    }

    it('selects one right-clicked on its picture, and is for it', async () => {
      const view = await diagramView()
      const { wrapper } = mountMenu()

      expect(await openOnPicture(wrapper, view)).toBe(true)

      expect(view.state.selection).toBeInstanceOf(NodeSelection)
      expect(view.state.selection.from).toBe(diagramAt(view))
      expect(labels(model(wrapper)).slice(0, 8)).toEqual([
        'Edit diagram',
        'Delete diagram',
        '—',
        'Cut',
        'Copy',
        'Copy as Markdown',
        'Copy as picture',
        'Paste',
      ])
      expect(item(wrapper, 'Copy').disabled).toBe(false)
    })

    it('leaves one the caret is in open, where there is nothing to open', async () => {
      const view = await diagramView()
      const inside = diagramAt(view) + 3
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, inside)))
      const { wrapper } = mountMenu()

      await openOnPicture(wrapper, view)

      expect(view.state.selection.head).toBe(inside)
      expect(labels(model(wrapper)).slice(0, 2)).toEqual(['Delete diagram', '—'])
      expect(labels(model(wrapper))).toContain('Copy as picture')
    })

    it('opens its text from Edit diagram, the caret at the end of it', async () => {
      const view = await diagramView()
      const { wrapper } = mountMenu()
      await openOnPicture(wrapper, view)

      await item(wrapper, 'Edit diagram').command()

      expect(view.state.selection.$head.parent.type.name).toBe('code_block')
      expect(view.state.selection.head).toBe(diagramAt(view) + 1 + FLOW.length)
    })

    it('deletes it', async () => {
      const view = await diagramView()
      const { wrapper } = mountMenu()
      await openOnPicture(wrapper, view)

      await item(wrapper, 'Delete diagram').command()

      expect(serializeMarkdown(view.state.doc)).toBe('Before.\n\nAfter.')
    })

    it('copies it as a picture, and says so', async () => {
      const view = await diagramView()
      const { wrapper } = mountMenu()
      await openOnPicture(wrapper, view)

      await item(wrapper, 'Copy as picture').command()

      expect(diagrams.png).toHaveBeenCalledWith(FLOW)
      const [[written]] = clipboard.write.mock.calls
      expect(Object.keys(written[0].parts)).toEqual(['image/png'])
      expect((await written[0].parts['image/png']).type).toBe('image/png')
      expect(toastSuccess).toHaveBeenCalledWith('Copied', { duration: 2000 })
    })

    it('says when the picture couldn’t be copied', async () => {
      const view = await diagramView()
      clipboard.write.mockRejectedValue(new Error('NotAllowedError'))
      const { wrapper } = mountMenu()
      await openOnPicture(wrapper, view)
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

      await item(wrapper, 'Copy as picture').command()

      expect(toastError).toHaveBeenCalledWith('The diagram couldn’t be copied.')
      expect(toastSuccess).not.toHaveBeenCalled()
      logged.mockRestore()
    })

    it('greys the picture of one that can’t be drawn', async () => {
      const view = await diagramView()
      diagrams.of.mockReturnValue({ error: 'Line 2 can’t be read as a diagram.' })
      const { wrapper } = mountMenu()

      await openOnPicture(wrapper, view)

      expect(item(wrapper, 'Copy as picture').disabled).toBe(true)
      expect(item(wrapper, 'Delete diagram').disabled).toBe(false)
    })

    it('offers no picture where a browser can’t put one on the clipboard', async () => {
      const view = await diagramView()
      vi.stubGlobal('ClipboardItem', undefined)
      const { wrapper } = mountMenu()

      await openOnPicture(wrapper, view)

      expect(labels(model(wrapper))).not.toContain('Copy as picture')
      expect(labels(model(wrapper))).toContain('Delete diagram')
    })

    it('offers nothing of a diagram’s anywhere else', async () => {
      const view = await diagramView()
      const { wrapper } = mountMenu()

      await openAt(wrapper, view, 3)

      const shown = labels(model(wrapper))
      expect(shown).not.toContain('Delete diagram')
      expect(shown).not.toContain('Copy as picture')
    })
  })
})
