import { describe, it, expect } from 'vitest'
import { headingsIn } from '@/editor/headings.js'
import { parseMarkdown } from '@/editor/markdown.js'

describe('headingsIn', () => {
  it('lists the headings in order, with their levels', () => {
    const doc = parseMarkdown('# The vault\n\nDark.\n\n## Getting in\n\nA window.\n\n# Aftermath')
    expect(headingsIn(doc).map(({ title, level }) => ({ title, level }))).toEqual([
      { title: 'The vault', level: 1 },
      { title: 'Getting in', level: 2 },
      { title: 'Aftermath', level: 1 },
    ])
  })

  it('says where each starts', () => {
    const doc = parseMarkdown('Before.\n\n## Getting in\n\nA window.')
    const [heading] = headingsIn(doc)
    expect(doc.nodeAt(heading.pos)?.type.name).toBe('heading')
    expect(doc.nodeAt(heading.pos)?.textContent).toBe('Getting in')
  })

  it('reads the words through their marks', () => {
    const doc = parseMarkdown('## The *second* guard')
    expect(headingsIn(doc)[0].title).toBe('The second guard')
  })

  it('finds a heading inside a quote', () => {
    const doc = parseMarkdown('> ## Quoted\n>\n> Words.')
    expect(headingsIn(doc).map(heading => heading.title)).toEqual(['Quoted'])
  })

  it('has none for a document without headings', () => {
    expect(headingsIn(parseMarkdown('Only words.\n\nAnd more.'))).toEqual([])
  })

  it('reads a document once', () => {
    const doc = parseMarkdown('# One\n\n# Two')
    expect(headingsIn(doc)).toBe(headingsIn(doc))
  })
})
