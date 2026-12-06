import { describe, it, expect } from 'vitest'
import { filled, forConnection, hasPromptText, partsOf, promptText } from '@/ai/prompts/text.js'

/** Every prompt file, as the loader sees them. */
const FILES = import.meta.glob('/src/ai/prompts/**/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('promptText', () => {
  it('is a prompt file, trimmed, by its path from the prompts folder', () => {
    expect(promptText('jobs/title')).toMatch(/^You are a helpful assistant/)
    expect(promptText('jobs/title')).toBe(promptText('jobs/title').trim())
    expect(hasPromptText('jobs/title')).toBe(true)
  })

  it('refuses a file there is not', () => {
    expect(hasPromptText('tools/nothing/here')).toBe(false)
    expect(() => promptText('tools/nothing/here')).toThrow('No prompt file tools/nothing/here.md')
  })

  it('has every file there is', () => {
    expect(Object.keys(FILES).length).toBeGreaterThan(30)
    for (const path of Object.keys(FILES)) {
      const name = path.replace('/src/ai/prompts/', '').replace(/\.md$/, '')
      expect(hasPromptText(name), name).toBe(true)
    }
  })
})

describe('partsOf', () => {
  it('is the text before the first heading, and the text under each', () => {
    const { body, parts } = partsOf(
      'What it does.\n\nIn two paragraphs.\n\n## path\n\nWhere it is.\n\n## edits.old\n\nA passage,\nover two lines.\n'
    )
    expect(body).toBe('What it does.\n\nIn two paragraphs.')
    expect([...parts]).toEqual([
      ['path', 'Where it is.'],
      ['edits.old', 'A passage,\nover two lines.'],
    ])
  })

  it('is all body, for a file with no headings', () => {
    expect(partsOf('Only this.')).toEqual({ body: 'Only this.', parts: new Map() })
  })

  it('takes a heading only at the start of a line, and only of level two', () => {
    const { body, parts } = partsOf('Say ## this.\n\n### Not a part\n\n## part\n\nText.')
    expect(body).toBe('Say ## this.\n\n### Not a part')
    expect([...parts.keys()]).toEqual(['part'])
  })
})

describe('filled', () => {
  it('puts in the values a text names', () => {
    expect(filled('From 1 to {{most}}, {{spread}} by default.', { most: 78, spread: 3 })).toBe(
      'From 1 to 78, 3 by default.'
    )
  })

  it('puts in a value as it is, braces and all', () => {
    expect(filled('Title: {{message}}', { message: 'about {{this}}' })).toBe(
      'Title: about {{this}}'
    )
  })

  it('refuses a name it was given no value for', () => {
    expect(() => filled('Up to {{most}}.', {})).toThrow('No value for {{most}}')
  })
})

describe('forConnection', () => {
  const text = [
    'For everyone.',
    '- To read and write. <!-- writes -->',
    '- To read only. <!-- reads -->',
    '- For everyone too.',
  ].join('\n')

  it('keeps the lines for a connection that writes, without their marks', () => {
    expect(forConnection(text, true)).toBe(
      'For everyone.\n- To read and write.\n- For everyone too.'
    )
  })

  it('keeps the lines for one that only reads', () => {
    expect(forConnection(text, false)).toBe('For everyone.\n- To read only.\n- For everyone too.')
  })
})
