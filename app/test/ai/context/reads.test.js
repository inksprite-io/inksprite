import { describe, it, expect } from 'vitest'
import { changedSinceRead, readInView, readsInView, textHash } from '@/ai/context/reads.js'

/**
 * An assistant turn that read these documents, each `[callId, id, path, text, args]`.
 * Marked as keeping its document calls unless told otherwise.
 */
const turn = (id, reads, { kept = true, mark = 'documentCallsKept' } = {}) => ({
  id,
  role: 'assistant',
  content: 'Read.',
  metadata: {
    ...(kept ? { [mark]: true } : {}),
    apiTrajectory: reads.flatMap(([callId, doc, path, text, args = {}]) => [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: callId,
            type: 'function',
            function: { name: 'read_document', arguments: JSON.stringify({ path, ...args }) },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: callId,
        content: '{}',
        _document: doc,
        _path: path,
        _hash: textHash(text),
      },
    ]),
  },
})

/**
 * An assistant turn whose calls were these, each the pair of entries `read`
 * or `write` makes.
 */
const turnOf = (id, calls) => ({
  id,
  role: 'assistant',
  content: 'Done.',
  metadata: { callsKept: true, apiTrajectory: calls.flat() },
})

const call = (callId, name, args, notes) => [
  {
    role: 'assistant',
    content: null,
    tool_calls: [
      { id: callId, type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  },
  { role: 'tool', tool_call_id: callId, content: '{}', ...notes },
]

/** A read of a document that said `text`. */
const read = (callId, doc, path, text) =>
  call(callId, 'read_document', { path }, { _document: doc, _path: path, _hash: textHash(text) })

/** The model's own change to a document, from `before` to `after`; from nothing, one it made. */
const write = (callId, doc, path, before, after) =>
  call(
    callId,
    before === null ? 'create_document' : 'append_document',
    { path },
    {
      _document: doc,
      _path: path,
      _hash: textHash(after),
      _from: before === null ? '' : textHash(before),
    }
  )

const summary = id => ({
  id,
  role: 'assistant',
  content: '',
  metadata: { command: { name: 'compact', input: '', result: 'Summary.', keep: 0 } },
})

const opening = { id: 'o', role: 'user', content: 'opening' }

describe('textHash', () => {
  it('tells two texts apart, and the same text the same', () => {
    expect(textHash('A knight.')).toBe(textHash('A knight.'))
    expect(textHash('A knight.')).not.toBe(textHash('A knight!'))
    expect(textHash('')).toBe(textHash(''))
  })
})

describe('readsInView', () => {
  it('finds the reads of marked turns, with what each asked for', () => {
    const reads = readsInView([
      turn('m1', [['c1', 'd1', 'Notes/Elara', 'A knight.', { section: 'past' }]]),
    ])

    expect(reads).toEqual([
      {
        id: 'd1',
        path: 'Notes/Elara',
        hash: textHash('A knight.'),
        args: { path: 'Notes/Elara', section: 'past' },
      },
    ])
  })

  it('finds the reads of a turn that keeps every call', () => {
    const found = readsInView([
      turn('m1', [['c1', 'd1', 'Notes/Elara', 'x']], { mark: 'callsKept' }),
    ])

    expect(found.map(one => one.id)).toEqual(['d1'])
  })

  it('leaves out a turn from before document calls stayed', () => {
    expect(readsInView([turn('m1', [['c1', 'd1', 'Notes/Elara', 'x']], { kept: false })])).toEqual(
      []
    )
  })

  it('leaves out what a summary stands in for', () => {
    const chat = [opening, turn('m1', [['c1', 'd1', 'Notes/Elara', 'x']]), summary('s')]

    expect(readsInView(chat)).toEqual([])
  })
})

describe('readInView', () => {
  const chat = [turn('m1', [['c1', 'd1', 'Notes/Elara', 'A knight.', { section: 'Past' }]])]

  it('is the same part of the same text', () => {
    expect(readInView(chat, 'd1', { section: 'past' }, textHash('A knight.'))).toBe(true)
  })

  it('is not another part, another text, or another document', () => {
    expect(readInView(chat, 'd1', {}, textHash('A knight.'))).toBe(false)
    expect(readInView(chat, 'd1', { section: 'past' }, textHash('A queen.'))).toBe(false)
    expect(readInView(chat, 'd2', { section: 'past' }, textHash('A knight.'))).toBe(false)
  })

  it('is not a change the model made, which sent no text', () => {
    const made = [turnOf('m1', [write('c1', 'd1', 'Log', null, 'Day one.')])]

    expect(readsInView(made)).toEqual([])
    expect(readInView(made, 'd1', { path: 'Log' }, textHash('Day one.'))).toBe(false)
  })

  it('is not a read from before the model changed the document itself, though the text is back as it was read', () => {
    // The model read it and added a day, and the writer took the day back.
    const undone = [
      turnOf('m1', [
        read('c1', 'd1', 'Log', 'Day one.'),
        write('c2', 'd1', 'Log', 'Day one.', 'Day one. Day two.'),
      ]),
    ]
    expect(readInView(undone, 'd1', { path: 'Log' }, textHash('Day one.'))).toBe(false)

    // A read since the change is one the model has, and of another document too.
    const readAgain = [
      ...undone,
      turnOf('m2', [read('c3', 'd1', 'Log', 'Day one.'), read('c4', 'd2', 'Map', 'A river.')]),
    ]
    expect(readInView(readAgain, 'd1', { path: 'Log' }, textHash('Day one.'))).toBe(true)
    const other = [
      turnOf('m1', [
        read('c1', 'd2', 'Map', 'A river.'),
        write('c2', 'd1', 'Log', 'Day one.', 'Day one. Day two.'),
      ]),
    ]
    expect(readInView(other, 'd2', { path: 'Map' }, textHash('A river.'))).toBe(true)
  })
})

describe('changedSinceRead', () => {
  const locateFrom = docs => id => docs[id] || null

  it('says what was edited, moved, or is gone, by the path it was read at', () => {
    const chat = [
      turn('m1', [
        ['c1', 'same', 'Notes/Same', 'Still.'],
        ['c2', 'edited', 'Notes/Edited', 'Before.'],
        ['c3', 'moved', 'Notes/Moved', 'Here.'],
        ['c4', 'both', 'Notes/Both', 'Before.'],
        ['c5', 'gone', 'Notes/Gone', 'Bye.'],
      ]),
    ]
    const locate = locateFrom({
      same: { path: 'Notes/Same', text: 'Still.' },
      edited: { path: 'Notes/Edited', text: 'After.' },
      moved: { path: 'Old/Moved', text: 'Here.' },
      both: { path: 'Old/Both', text: 'After.' },
    })

    expect(changedSinceRead(chat, locate)).toEqual([
      { path: 'Notes/Edited', since: 'edited' },
      { path: 'Notes/Moved', since: 'moved to Old/Moved' },
      { path: 'Notes/Both', since: 'moved to Old/Both and edited' },
      { path: 'Notes/Gone', since: 'deleted or hidden' },
    ])
  })

  it('goes by the latest read of each document', () => {
    const chat = [
      turn('m1', [['c1', 'd1', 'Notes/Elara', 'Before.']]),
      turn('m2', [['c2', 'd1', 'Notes/Elara', 'After.']]),
    ]

    expect(
      changedSinceRead(chat, locateFrom({ d1: { path: 'Notes/Elara', text: 'After.' } }))
    ).toEqual([])
  })

  it('says nothing of a read a summary stands in for', () => {
    const chat = [opening, turn('m1', [['c1', 'd1', 'Notes/Elara', 'Before.']]), summary('s')]

    expect(changedSinceRead(chat, () => null)).toEqual([])
  })

  describe("the model's own changes", () => {
    const log = text => locateFrom({ d1: { path: 'Log', text } })

    it('are not changes: a document it read and then added to', () => {
      const chat = [
        turnOf('m1', [
          read('c1', 'd1', 'Log', 'Day one.'),
          write('c2', 'd1', 'Log', 'Day one.', 'Day one. Day two.'),
        ]),
        turnOf('m2', [
          write('c3', 'd1', 'Log', 'Day one. Day two.', 'Day one. Day two. Day three.'),
        ]),
      ]

      expect(changedSinceRead(chat, log('Day one. Day two. Day three.'))).toEqual([])
    })

    it("leave the writer's change after them to be told", () => {
      const chat = [
        turnOf('m1', [
          read('c1', 'd1', 'Log', 'Day one.'),
          write('c2', 'd1', 'Log', 'Day one.', 'Day one. Day two.'),
        ]),
      ]

      expect(changedSinceRead(chat, log('Day 1. Day two.'))).toEqual([
        { path: 'Log', since: 'edited' },
      ])
    })

    it("leave the writer's change before them to be told, until the document is read", () => {
      // The writer changed the text between the read and the model's change.
      const over = [
        turnOf('m1', [read('c1', 'd1', 'Log', 'Day one.')]),
        turnOf('m2', [write('c2', 'd1', 'Log', 'Day 1.', 'Day 1. Day two.')]),
        turnOf('m3', [write('c3', 'd1', 'Log', 'Day 1. Day two.', 'Day 1. Day two. Day three.')]),
      ]
      expect(changedSinceRead(over, log('Day 1. Day two. Day three.'))).toEqual([
        { path: 'Log', since: 'edited' },
      ])

      const reread = [
        ...over,
        turnOf('m4', [
          read('c4', 'd1', 'Log', 'Day 1. Day two. Day three.'),
          write(
            'c5',
            'd1',
            'Log',
            'Day 1. Day two. Day three.',
            'Day 1. Day two. Day three. Day four.'
          ),
        ]),
      ]
      expect(changedSinceRead(reread, log('Day 1. Day two. Day three. Day four.'))).toEqual([])
    })

    it('start with a document it made', () => {
      const chat = [
        turnOf('m1', [write('c1', 'd1', 'Log', null, 'Day one.')]),
        turnOf('m2', [write('c2', 'd1', 'Log', 'Day one.', 'Day one. Day two.')]),
      ]

      expect(changedSinceRead(chat, log('Day one. Day two.'))).toEqual([])
      expect(changedSinceRead(chat, log('Day one. Day 2.'))).toEqual([
        { path: 'Log', since: 'edited' },
      ])
    })

    it('say nothing of a document it never had', () => {
      const chat = [turnOf('m1', [write('c1', 'd1', 'Log', 'Day one.', 'Day one. Day two.')])]

      expect(changedSinceRead(chat, log('Something else.'))).toEqual([])
    })

    it('go on from a document the writer attached', () => {
      const chat = [
        {
          id: 'u1',
          role: 'user',
          content: 'Add today.',
          segments: [
            {
              type: 'text',
              text: 'Add today.',
              attachments: [{ id: 'd1', path: 'Log', hash: textHash('Day one.') }],
            },
          ],
        },
        turnOf('m1', [write('c1', 'd1', 'Log', 'Day one.', 'Day one. Day two.')]),
      ]

      expect(changedSinceRead(chat, log('Day one. Day two.'))).toEqual([])
    })

    it('are had at the path they were made at', () => {
      const chat = [
        turnOf('m1', [
          read('c1', 'd1', 'Log', 'Day one.'),
          write('c2', 'd1', 'Journal', 'Day one.', 'Day one. Day two.'),
        ]),
      ]

      expect(
        changedSinceRead(chat, locateFrom({ d1: { path: 'Journal', text: 'Day one. Day two.' } }))
      ).toEqual([])
    })
  })
})
