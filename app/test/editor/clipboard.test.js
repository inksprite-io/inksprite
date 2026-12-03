import { describe, it, expect } from 'vitest'
import { DOMParser } from 'prosemirror-model'
import { TextSelection } from 'prosemirror-state'
import { createEditorState } from '../../src/editor/state.js'
import { serializeMarkdown } from '../../src/editor/markdown.js'
import {
  clipboardSerializer,
  pasteMarkdown,
  readClipboard,
  selectionMarkdown,
} from '../../src/editor/clipboard.js'

/** Where `words` start in the state's document, or end. */
const find = (state, words, end = false) => {
  let found = null
  state.doc.descendants((node, pos) => {
    if (found === null && node.isText && node.text.includes(words)) {
      found = pos + node.text.indexOf(words) + (end ? words.length : 0)
    }
  })
  if (found === null) throw new Error(`No "${words}"`)
  return found
}

/** The state with the selection from the start of one run of words to the end of another. */
const selecting = (markdown, from, to = from) => {
  const state = createEditorState(markdown)
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, find(state, from), find(state, to, true)))
  )
}

/** The markdown after running a command. */
const after = (state, command) => {
  let next = state
  command(state, tr => (next = state.apply(tr)))
  return serializeMarkdown(next.doc)
}

describe('selectionMarkdown', () => {
  it('writes part of a paragraph with its marks', () => {
    expect(selectionMarkdown(selecting('The **long** road home.', 'The', 'road'))).toBe(
      'The **long** road'
    )
  })

  it('writes whole blocks as they are', () => {
    const state = selecting('## The Ferry\n\n- one\n- two', 'The Ferry', 'two')
    expect(selectionMarkdown(state)).toBe('## The Ferry\n\n- one\n- two')
  })

  it('leaves comments and suggestions out, their words as they are shown', () => {
    const commented = selecting('It was a {==dark==}{>>c7k2m1<<} night.', 'It', 'night.')
    expect(selectionMarkdown(commented)).toBe('It was a dark night.')

    // Both of a suggestion's halves, as the page shows them: what it would
    // take out, then what it would put in.
    const suggested = selecting(
      'She could charge {--more--}{>>sabcd1<<}{++twice as much++}{>>sabcd1<<}, **easily**.',
      'She',
      'easily'
    )
    expect(selectionMarkdown(suggested)).toBe('She could charge moretwice as much, **easily**')
  })
})

describe('clipboardSerializer', () => {
  /** A document's content as a copy writes it. */
  const copied = markdown => {
    const { doc, schema } = createEditorState(markdown)
    const holder = document.createElement('div')
    holder.appendChild(clipboardSerializer(schema).serializeFragment(doc.content))
    return holder
  }
  /** What a paste here reads from it: each run of words with its marks. */
  const pasted = holder => {
    const { schema } = createEditorState('')
    const runs = []
    DOMParser.fromSchema(schema)
      .parse(holder)
      .descendants(node => {
        if (!node.isText) return
        const marks = node.marks.map(mark =>
          mark.attrs.id ? `${mark.type.name}:${mark.attrs.id}` : mark.type.name
        )
        runs.push([node.text, ...marks])
      })
    return runs
  }
  const MARKED =
    'A {==cold==}{>>cabcd1<<} night, {--damp--}{>>sabcd1<<}{++dry++}{>>sabcd1<<} and **dark**.'

  it("writes a comment's mark and a suggestion's halves as spans, which show nothing elsewhere", () => {
    const holder = copied(MARKED)

    expect(holder.querySelector('mark, ins, del')).toBeNull()
    expect(holder.querySelectorAll('[class]')).toHaveLength(0)
    expect(holder.textContent).toBe('A cold night, dampdry and dark.')
    expect(holder.querySelector('span[data-comment-id="cabcd1"]').textContent).toBe('cold')
    expect(
      [...holder.querySelectorAll('span[data-suggestion-id="sabcd1"]')].map(span => [
        span.getAttribute('data-suggestion'),
        span.textContent,
      ])
    ).toEqual([
      ['del', 'damp'],
      ['ins', 'dry'],
    ])
    // Everything else as the document has it.
    expect(holder.querySelector('strong').textContent).toBe('dark')
  })

  it('is read back here as the marks it was, for the paste to keep or take off', () => {
    expect(pasted(copied(MARKED))).toEqual([
      ['A '],
      ['cold', 'comment:cabcd1'],
      [' night, '],
      ['damp', 'deletion:sabcd1'],
      ['dry', 'insertion:sabcd1'],
      [' and '],
      ['dark', 'strong'],
      ['.'],
    ])
  })

  it('still reads what a copy wrote before, and what the page itself shows', () => {
    const holder = document.createElement('div')
    holder.innerHTML =
      '<p>A <mark class="comment" data-comment-id="cabcd1">cold</mark> night, ' +
      '<del class="suggestion" data-suggestion-id="sabcd1">damp</del>' +
      '<ins class="suggestion" data-suggestion-id="sabcd1">dry</ins>.</p>'
    expect(pasted(holder)).toEqual([
      ['A '],
      ['cold', 'comment:cabcd1'],
      [' night, '],
      ['damp', 'deletion:sabcd1'],
      ['dry', 'insertion:sabcd1'],
      ['.'],
    ])
  })

  it('writes a block a suggestion puts in whole as a block that names it', () => {
    const holder = copied('Before.\n\n{++\n\n---\n\n++}{>>sabcd2<<}\n\nAfter.')
    const block = holder.querySelector('[data-suggestion-id="sabcd2"]')
    expect(block?.getAttribute('data-suggestion')).toBe('ins')
    expect(holder.querySelector('ins, del')).toBeNull()
  })
})

describe('pasteMarkdown', () => {
  it('joins one paragraph of it to the line it lands in', () => {
    const state = createEditorState('It was  by then.')
    const at = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, find(state, ' by')))
    )
    expect(after(at, pasteMarkdown('**late** and *dark*'))).toBe(
      'It was **late** and *dark* by then.'
    )
  })

  it('makes blocks of blocks', () => {
    const state = createEditorState('')
    expect(after(state, pasteMarkdown('## The Ferry\n\nIt was **late**.'))).toBe(
      '## The Ferry\n\nIt was **late**.'
    )
  })

  it('does nothing with nothing', () => {
    expect(pasteMarkdown('  ')(createEditorState('Text.'))).toBe(false)
  })
})

describe('readClipboard', () => {
  /** A clipboard holding one item of these types. */
  const holding = (/** @type {Record<string, string>} */ data) => {
    /** @type {any[]} */
    const asked = []
    return {
      asked,
      read: async (/** @type {any} */ options) => {
        asked.push(options)
        return [
          {
            types: Object.keys(data),
            getType: async (/** @type {string} */ type) => ({ text: async () => data[type] }),
          },
        ]
      },
    }
  }

  it('reads the HTML and the text, asking for the HTML as it was written', async () => {
    const clipboard = holding({ 'text/html': '<p><strong>late</strong></p>', 'text/plain': 'late' })
    expect(await readClipboard(/** @type {any} */ (clipboard))).toEqual({
      html: '<p><strong>late</strong></p>',
      text: 'late',
      pictures: [],
    })
    expect(clipboard.asked).toEqual([{ unsanitized: ['text/html'] }])
  })

  it('has no HTML for plain text', async () => {
    const clipboard = holding({ 'text/plain': 'late' })
    expect(await readClipboard(/** @type {any} */ (clipboard))).toEqual({
      html: '',
      text: 'late',
      pictures: [],
    })
  })

  it('reads a picture, as a screenshot leaves one', async () => {
    const clipboard = holding({ 'image/png': 'pixels' })
    const read = await readClipboard(/** @type {any} */ (clipboard))
    expect(read.pictures).toHaveLength(1)
    expect(await read.pictures[0].text()).toBe('pixels')
  })
})
