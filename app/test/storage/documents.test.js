import { describe, it, expect } from 'vitest'
import { readTextFile, textFile } from '@/storage/documents.js'
import { LATEST_TIME } from '@/utils/times.js'
import { readFrontmatter } from '@/storage/frontmatter.js'

/** A text document as the store holds it. */
const doc = (fields = {}) => ({
  id: 'doc_1',
  storyId: 'story_1',
  parentId: 'root_story_1',
  order: 0,
  type: 'text',
  title: 'Chapter 1',
  content: 'Words.',
  summary: '',
  wordCount: 1,
  version: 1,
  created: Date.UTC(2026, 11, 1),
  updated: Date.UTC(2026, 11, 15),
  ...fields,
})

describe('a text document’s file', () => {
  it('writes its times as dates', () => {
    const { fields } = readFrontmatter(textFile(doc({ edited: Date.UTC(2026, 11, 14) })))
    expect(String(fields.edited)).toContain('2026-12-14')
    expect(String(fields.updated)).toContain('2026-12-15')
  })

  it('reads back as written a document with a time past the year 9999, leaving the time out', () => {
    const text = textFile(doc({ edited: 1e15 }))
    const place = { storyId: 'story_1', parentId: 'root_story_1', order: 0 }
    const { document, adopted } = readTextFile(
      text,
      place,
      'Chapter 1',
      () => true,
      () => 'doc_new'
    )
    expect(adopted).toBe(false)
    expect(document).toMatchObject({ id: 'doc_1', title: 'Chapter 1', content: 'Words.' })
    expect(document.edited).toBeUndefined()
    expect(document.updated).toBe(Date.UTC(2026, 11, 15))
  })

  it('keeps a document in the trash whose time there is no time, never old enough to empty', () => {
    const place = { storyId: 'story_1', parentId: 'root_story_1', order: 0 }
    for (const trashed of [-1, 1.5, 1e300, 'x']) {
      const text = textFile(doc({ trashed }))
      const { document } = readTextFile(
        text,
        place,
        'Chapter 1',
        () => true,
        () => 'doc_new'
      )
      expect(document.trashed).toBe(LATEST_TIME)
    }
  })

  it('leaves out a time no date can hold, as another device may have synced it, and writes the rest', () => {
    const text = textFile(doc({ edited: 1e300, created: -Infinity }))
    const { fields, body } = readFrontmatter(text)
    expect(fields.edited).toBeUndefined()
    expect(fields.created).toBeUndefined()
    expect(String(fields.updated)).toContain('2026-12-15')
    expect(body).toBe('Words.')
  })
})
