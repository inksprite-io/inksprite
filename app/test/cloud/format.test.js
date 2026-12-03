import { describe, it, expect } from 'vitest'
import {
  FORMAT,
  TEXT_FORMAT,
  HELD_FORMAT,
  RESOLVED_FORMAT,
  formatOf,
  keepsResolved,
} from '@/cloud/format.js'
import { schema } from '@/editor/schema.js'

/**
 * What the editor could hold at each format: its nodes and marks, with their
 * attributes. An older app's editor drops what it doesn't know as it saves a
 * document, so the editor learning a node, a mark or an attribute is the
 * likeliest change to need a new format. When the first test fails, raise
 * `TEXT_FORMAT` and `FORMAT` with it (`cloud/format.js`) and add what the
 * editor holds now under the new number; change the entry in place only if
 * an older app would keep the text as it was.
 */
const AT = {
  1: {
    nodes: {
      doc: [],
      paragraph: [],
      text: [],
      heading: ['level'],
      blockquote: [],
      bullet_list: [],
      ordered_list: ['order'],
      list_item: [],
      code_block: ['params'],
      horizontal_rule: [],
      hard_break: [],
      image: ['alt', 'src', 'title'],
      table: [],
      table_row: [],
      table_cell: ['align', 'colspan', 'rowspan'],
    },
    marks: {
      comment: ['id'],
      insertion: ['id'],
      deletion: ['id'],
      link: ['href', 'title'],
      em: [],
      strong: [],
      code: [],
      strikethrough: [],
    },
  },
}
// Formulas, which only a text that may hold one carries.
AT[3] = {
  nodes: { ...AT[1].nodes, formula: ['tex'], formula_block: ['tex'] },
  marks: AT[1].marks,
}

/** @param {Record<string, import('prosemirror-model').NodeType|import('prosemirror-model').MarkType>} types */
const withAttributes = types =>
  Object.fromEntries(
    Object.entries(types).map(([name, type]) => [name, Object.keys(type.spec.attrs ?? {}).sort()])
  )

describe('the format synced records carry', () => {
  it('names what the editor holds', () => {
    expect({ nodes: withAttributes(schema.nodes), marks: withAttributes(schema.marks) }).toEqual(
      /** @type {any} */ (AT)[TEXT_FORMAT]
    )
  })

  it('is the newest listed', () => {
    expect(Math.max(...Object.keys(AT).map(Number))).toBe(TEXT_FORMAT)
  })

  it('is the oldest that holds each record, and never newer than the app reads', () => {
    expect(formatOf('documents', { parentId: 'doc_ch1' }, 'text')).toBe(HELD_FORMAT)
    expect(formatOf('documents', { parentId: 'doc_pdf' }, 'file')).toBe(HELD_FORMAT)
    expect(formatOf('documents', { parentId: 'root_story_1' }, 'folder')).toBe(1)
    expect(formatOf('documents', { parentId: 'story_1' })).toBe(1)
    expect(formatOf('documents', { type: 'text', content: 'It cost $5 and $10.' })).toBe(1)
    expect(formatOf('documents', { type: 'text', content: 'So $x^2$.' })).toBe(TEXT_FORMAT)
    expect(formatOf('documents', { type: 'text', content: 'Not \\$x$.' })).toBe(TEXT_FORMAT)
    expect(formatOf('documents', { type: 'text', content: 'A \\[bracket\\]' })).toBe(1)
    expect(formatOf('documents', { type: 'file', content: 'So $x^2$.' })).toBe(1)
    expect(
      formatOf('documents', { type: 'text', content: '$x$', parentId: 'doc_ch1' }, 'text')
    ).toBe(TEXT_FORMAT)
    expect(formatOf('documents', null)).toBe(1)
    expect(formatOf('chats', { id: 'chat_1' })).toBe(1)
    expect(Math.max(TEXT_FORMAT, HELD_FORMAT, RESOLVED_FORMAT)).toBe(FORMAT)
  })

  // An app from before takes a marker in the text for an open comment, and
  // opens it again as it saves: so a text that keeps a resolved comment's
  // marker is one it is kept from, and no other.
  it("is the one a resolved comment's marker came with, for a text that keeps one", () => {
    const post = { author: 'writer', text: 'reword this', created: 1 }
    const thread = (/** @type {string} */ status) => ({ status, quote: 'cold', posts: [post] })
    const text = (/** @type {string} */ content, /** @type {any} */ comments) => ({
      type: 'text',
      content,
      comments,
    })
    const marked = 'A {==cold==}{>>cabcd1<<} attic.'

    expect(formatOf('documents', text(marked, { cabcd1: thread('resolved') }))).toBe(
      RESOLVED_FORMAT
    )
    // Open on its words, or resolved with its marker gone, as before the change.
    expect(formatOf('documents', text(marked, { cabcd1: thread('open') }))).toBe(1)
    expect(formatOf('documents', text('A cold attic.', { cabcd1: thread('resolved') }))).toBe(1)
    expect(formatOf('documents', text(marked, undefined))).toBe(1)
    // A settled suggestion keeps no marker, whatever its id closes in the text.
    const settled = { ...thread('resolved'), suggestion: { text: 'warm', settled: 'accepted' } }
    expect(formatOf('documents', text(marked, { cabcd1: settled }))).toBe(1)
    // What only a row from outside holds is read as it is, and never thrown on.
    for (const comments of [null, 'threads', [thread('resolved')], { cabcd1: null }]) {
      expect(keepsResolved(text(marked, comments))).toBe(false)
    }
    expect(
      keepsResolved({ type: 'text', content: null, comments: { cabcd1: thread('resolved') } })
    ).toBe(false)
    expect(keepsResolved(null)).toBe(false)
    // Resolved because its words went, and they are back: open again, as an
    // app from before would have it too.
    expect(keepsResolved(text(marked, { cabcd1: { ...thread('resolved'), gone: true } }))).toBe(
      false
    )
  })
})
