import { describe, it, expect } from 'vitest'
import { documentRows, documentsFound, sortDocuments } from '@/utils/documentList.js'

/**
 * A document as the tree holds it.
 * @param {string} id
 * @param {string} parentId
 * @param {Partial<import('@/types/models.js').Document>} [fields]
 */
const doc = (id, parentId, fields = {}) =>
  /** @type {import('@/types/models.js').Document} */ ({
    id,
    storyId: 'story_1',
    parentId,
    order: 0,
    type: 'text',
    title: id,
    content: '',
    summary: '',
    wordCount: 0,
    version: 1,
    created: 0,
    updated: 0,
    ...fields,
  })

/**
 * A way to a tree's children, in the order given.
 * @param {import('@/types/models.js').Document[]} documents
 */
const treeOf = documents => (/** @type {string} */ parentId) =>
  documents.filter(each => each.parentId === parentId)

const ROOT = 'root_1'

describe('documentRows', () => {
  it('lists every document that opens, with the folders above it, and no folder', () => {
    const rows = documentRows(
      treeOf([
        doc('notes', ROOT, { title: 'Notes' }),
        doc('draft', ROOT, { type: 'folder', title: 'Draft' }),
        doc('one', 'draft', { type: 'folder', title: 'Part One' }),
        doc('ch1', 'one', { title: 'Chapter 1', updated: 5, created: 2 }),
      ]),
      ROOT
    )

    expect(rows.map(row => [row.id, row.folders, row.name])).toEqual([
      ['notes', [], 'Notes'],
      ['ch1', ['Draft', 'Part One'], 'Chapter 1'],
    ])
    expect(rows[1]).toMatchObject({ edited: 5, created: 2 })
  })

  it('lists a document as edited when its text last changed, or when it last changed at all where that was not kept', () => {
    const rows = documentRows(
      treeOf([
        doc('moved', ROOT, { updated: 90, edited: 20 }),
        doc('older', ROOT, { updated: 30 }),
      ]),
      ROOT
    )
    expect(rows.map(row => row.edited)).toEqual([20, 30])
  })

  it('lists a time a little ahead as now, and none far ahead or that isn’t one, as a synced row may hold', () => {
    const now = Date.now()
    const rows = documentRows(
      treeOf([
        doc('skewed', ROOT, { edited: now + 60_000, created: 7 }),
        doc('ahead', ROOT, { edited: Date.UTC(2100, 0, 1), updated: 40 }),
        doc('word', ROOT, { edited: /** @type {any} */ ('x'), updated: 30, created: NaN }),
      ]),
      ROOT
    )
    expect(rows[0].edited).toBeGreaterThanOrEqual(now)
    expect(rows[0].edited).toBeLessThanOrEqual(Date.now())
    expect(rows[1].edited).toBe(40)
    expect(rows[2]).toMatchObject({ edited: 30, created: undefined })
  })

  it('lists what a document holds, under it, and the document too', () => {
    const rows = documentRows(
      treeOf([
        doc('paper', ROOT, { type: 'file', title: 'Paper.pdf' }),
        doc('converted', 'paper', { title: 'Paper' }),
      ]),
      ROOT
    )

    expect(rows.map(row => [row.id, row.folders])).toEqual([
      ['paper', []],
      ['converted', ['Paper.pdf']],
    ])
  })

  it('calls a document with no title Untitled', () => {
    const rows = documentRows(treeOf([doc('a', ROOT, { title: '' })]), ROOT)
    expect(rows[0].name).toBe('Untitled')
  })
})

describe('sortDocuments', () => {
  const rows = documentRows(
    treeOf([
      doc('b', ROOT, { title: 'Chapter 10', updated: 3, created: 1 }),
      doc('f', ROOT, { type: 'folder', title: 'Chapter 2' }),
      doc('a', 'f', { title: 'Notes', updated: 1, created: 3 }),
      doc('c', ROOT, { title: 'Chapter 2 notes', updated: 2, created: 2 }),
    ]),
    ROOT
  )

  it('sorts by path a folder at a time, numbers as numbers', () => {
    const sorted = sortDocuments(rows, { by: 'name', descending: false })
    // Chapter 2/Notes, then Chapter 2 notes, then Chapter 10.
    expect(sorted.map(row => row.id)).toEqual(['a', 'c', 'b'])
  })

  it('sorts by when each was edited or made, either way', () => {
    expect(sortDocuments(rows, { by: 'edited', descending: true }).map(row => row.id)).toEqual([
      'b',
      'c',
      'a',
    ])
    expect(sortDocuments(rows, { by: 'created', descending: false }).map(row => row.id)).toEqual([
      'b',
      'c',
      'a',
    ])
  })

  it('puts two of one time in order by path', () => {
    const same = rows.map(row => ({ ...row, edited: 7 }))
    expect(sortDocuments(same, { by: 'edited', descending: true }).map(row => row.id)).toEqual([
      'a',
      'c',
      'b',
    ])
  })
})

describe('documentsFound', () => {
  const rows = documentRows(
    treeOf([
      doc('part3', ROOT, { type: 'folder', title: 'Part 3' }),
      doc('p3c1', 'part3', { title: 'Chapter 1', updated: 9 }),
      doc('ch3', ROOT, { title: 'Chapter 3', updated: 1 }),
      doc('cafe', ROOT, { title: 'Café scene', updated: 5 }),
    ]),
    ROOT
  )
  const latest = /** @type {const} */ ({ by: 'edited', descending: true })

  it('lists them all, in order, for no query', () => {
    expect(documentsFound(rows, '  ', latest).map(row => row.id)).toEqual(['p3c1', 'cafe', 'ch3'])
  })

  it('finds every word somewhere in the path, without case or accents', () => {
    expect(documentsFound(rows, 'CAFE', latest).map(row => row.id)).toEqual(['cafe'])
    expect(documentsFound(rows, 'part 3/chap', latest).map(row => row.id)).toEqual(['p3c1'])
    expect(documentsFound(rows, 'chapter nothing', latest)).toEqual([])
  })

  it('puts those named so before those found by their folders', () => {
    expect(documentsFound(rows, 'chapter 3', latest).map(row => row.id)).toEqual(['ch3', 'p3c1'])
  })
})
